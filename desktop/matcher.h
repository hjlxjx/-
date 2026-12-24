#pragma once
#include <opencv2/imgproc.hpp>
#include <algorithm>
#include <vector>
#include <cmath>
#include <emmintrin.h>
#include <stdexcept>
#include <memory>

// Angles are clockwise in image coordinates. X and Y denote pixel centers.
namespace vl {
// Optional immutable frame pyramid, owned by the caller for the lifetime of search().
struct ShapeCache;
struct FramePyramid {
    std::shared_ptr<ShapeCache> shape;
    std::vector<cv::Mat> levels;
    void prepare(const cv::Mat& image){
        shape.reset();levels={image};
        while(levels.back().total()>32000&&std::min(levels.back().cols,levels.back().rows)>=20){
            cv::Mat f;cv::pyrDown(levels.back(),f);levels.push_back(f);
        }
    }
};
struct Options {
    int mode=0; // gradient directions, ZNCC, intensity RMS
    double angle=30, scaleRange=0, threshold=.65;
    int count=1, contrast=18;
    bool invert=false;
    FramePyramid* prepared=nullptr;
    int blockStep=0; // Optional sensor-space tile size. Zero selects automatically.
    cv::Mat mask; // Model-space, CV_8UC1. Zero pixels never contribute to scores.
};
// Large ROIs can include wide untextured margins. Keep at least 20 pixels
// across the short side at the coarsest level to preserve interior features.
inline int shapePyramidLimit(int shortSide,size_t pixels,double scaleRange){
    if(shortSide>=256)return 40;
    return scaleRange>.2&&pixels<=4000000?28:24;
}
struct Pose {double x=0,y=0,a=0,s=1,score=-2;};
struct Point {float x,y,u,v;};
using List=std::vector<Pose>;
struct Result {List hits;std::vector<Point> outline;};
struct Plane {
    cv::Mat g,x,y,mag,valid;
    Plane()=default;
    Plane(cv::Mat gray,int contrast,bool reuse=false):g(gray){
        if(g.type()==CV_8U && g.cols>=12 && g.rows>=3){
            // Fused Sobel and normalization. Work directly on the 8-bit pyramid.
            const int w=g.cols,h=g.rows;
            if(reuse&&g.total()<2400000){
                // Reuse only the storage. Every new frame recomputes every value.
                static thread_local cv::Mat scratch;
                scratch.create(h*3,w,CV_32F);
                x=scratch.rowRange(0,h);y=scratch.rowRange(h,2*h);mag=scratch.rowRange(2*h,3*h);
            }else{
                x.create(h,w,CV_32F);y.create(h,w,CV_32F);mag.create(h,w,CV_32F);
            }
            auto scan=[&](const cv::Range& range){
                for(int j=range.start;j<range.end;j++){
                    auto a=g.ptr<uchar>(j?j-1:1),b=g.ptr<uchar>(j),c=g.ptr<uchar>(j==h-1?h-2:j+1);
                    auto px=x.ptr<float>(j),py=y.ptr<float>(j),pm=mag.ptr<float>(j);
                    px[0]=py[0]=pm[0]=px[w-1]=py[w-1]=pm[w-1]=0;
                    for(int i=1;i<w-1;i+=8){
                        int l=std::min(i,w-9);
                        auto load=[](const uchar* p){return _mm_unpacklo_epi8(_mm_loadl_epi64((const __m128i*)p),_mm_setzero_si128());};
                        auto al=load(a+l-1),ar=load(a+l+1),cl=load(c+l-1),cr=load(c+l+1);
                        auto d1=_mm_sub_epi16(cr,al),d2=_mm_sub_epi16(ar,cl);
                        auto gx=_mm_add_epi16(_mm_add_epi16(d1,d2),_mm_slli_epi16(_mm_sub_epi16(load(b+l+1),load(b+l-1)),1));
                        auto gy=_mm_add_epi16(_mm_sub_epi16(d1,d2),_mm_slli_epi16(_mm_sub_epi16(load(c+l),load(a+l)),1));
                        auto store=[&](int u,__m128i ix,__m128i iy){
                            auto X=_mm_cvtepi32_ps(_mm_srai_epi32(ix,16)),Y=_mm_cvtepi32_ps(_mm_srai_epi32(iy,16));
                            auto m=_mm_sqrt_ps(_mm_add_ps(_mm_mul_ps(X,X),_mm_mul_ps(Y,Y)));
                            auto t=_mm_and_ps(_mm_cmpge_ps(m,_mm_set1_ps(contrast*1.8f)),_mm_rcp_ps(_mm_max_ps(m,_mm_set1_ps(contrast*4.f))));
                            _mm_storeu_ps(px+u,_mm_mul_ps(X,t));_mm_storeu_ps(py+u,_mm_mul_ps(Y,t));
                            _mm_storeu_ps(pm+u,_mm_mul_ps(m,_mm_set1_ps(.25f)));
                        };
                        store(l,_mm_unpacklo_epi16(gx,gx),_mm_unpacklo_epi16(gy,gy));
                        store(l+4,_mm_unpackhi_epi16(gx,gx),_mm_unpackhi_epi16(gy,gy));
                        if(l<i)break;
                    }
                }
            };
            if(g.total()>190000)cv::parallel_for_(cv::Range(0,h),scan,8);
            else scan({0,h});
            return;
        }
        cv::Sobel(g,x,CV_32F,1,0,3,.25);
        cv::Sobel(g,y,CV_32F,0,1,3,.25);
        cv::magnitude(x,y,mag);
        // Normalize four gradients together. Unstable directions below the
        // contrast floor contribute zero to the oriented correlation.
        const auto floor=_mm_set1_ps(float(contrast));
        const auto low=_mm_set1_ps(float(contrast)*.45f);
        int i=0,n=int(g.total());
        float* xx=x.ptr<float>(),*yy=y.ptr<float>(),*mm=mag.ptr<float>();
        for(;i+4<=n;i+=4){
            auto m=_mm_loadu_ps(mm+i);
            auto t=_mm_and_ps(_mm_cmpge_ps(m,low),_mm_div_ps(_mm_set1_ps(1.f),_mm_max_ps(m,floor)));
            _mm_storeu_ps(xx+i,_mm_mul_ps(_mm_loadu_ps(xx+i),t));
            _mm_storeu_ps(yy+i,_mm_mul_ps(_mm_loadu_ps(yy+i),t));
        }
        for(;i<n;i++){
            float t=mm[i]<contrast*.45f?0.f:1.f/std::max(mm[i],float(contrast));
            xx[i]*=t;yy[i]*=t;
        }
    }
};
// Discard any sample whose pyramid kernel touches a removed pixel.
inline cv::Mat downMask(const cv::Mat& src){
    if(src.empty())return {};
    cv::Mat valid,dst((src.rows+1)/2,(src.cols+1)/2,CV_8U);
    cv::erode(src,valid,cv::Mat(),cv::Point(-1,-1),2);
    for(int y=0;y<dst.rows;y++)for(int x=0;x<dst.cols;x++)
        dst.at<uchar>(y,x)=valid.at<uchar>(2*y,2*x);
    return dst;
}
inline std::vector<Point> features(const Plane& t,const Options& opt,int limit){
    int w=t.g.cols,h=t.g.rows;
    std::vector<Point> all;
    if(!opt.mode){
        for(int j=1;j<h-1;j++)for(int i=1;i<w-1;i++){
            if(!t.valid.empty()&&!t.valid.at<uchar>(j,i))continue;
            float m=t.mag.at<float>(j,i),u=t.x.at<float>(j,i),v=t.y.at<float>(j,i);
            if(m<opt.contrast)continue;
            int dx=std::lround(u),dy=std::lround(v);
            if(m<t.mag.at<float>(j+dy,i+dx)||m<=t.mag.at<float>(j-dy,i-dx))continue;
            all.push_back({i-(w-1)*.5f,j-(h-1)*.5f,u,v});
        }
    }else{
        int step=std::max(1,int(std::sqrt((t.valid.empty()?double(w)*h:cv::countNonZero(t.valid))/limit)));
        for(int j=step/2;j<h;j+=step)for(int i=step/2;i<w;i+=step)
            if(t.valid.empty()||t.valid.at<uchar>(j,i))all.push_back({i-(w-1)*.5f,j-(h-1)*.5f,t.g.at<float>(j,i),0});
    }
    if(all.size()<=size_t(limit))return all;
    std::vector<Point> subset;
    for(int i=0;i<limit;i++)subset.push_back(all[(size_t(i)*all.size()+all.size()/2)/limit]);
    return subset;
}
inline std::vector<Point> rotate(const std::vector<Point>& model,double a,double s){
    double c=std::cos(a*CV_PI/180),b=std::sin(a*CV_PI/180);
    std::vector<Point> pts;pts.reserve(model.size());
    for(auto p:model)pts.push_back({float((c*p.x-b*p.y)*s),float((b*p.x+c*p.y)*s),
        float(c*p.u-b*p.v),float(b*p.u+c*p.v)});
    return pts;
}
struct Scorer {
    const Plane& f;
    const Options& o;
    const std::vector<Point>& model;
    std::vector<Point> pts;
    double mean=0,var=0;
    Scorer(const Plane& f,const Options& o,const std::vector<Point>& m,double a,double s)
        :f(f),o(o),model(m),pts(rotate(m,a,s)){
        if(o.mode==1){
            for(auto p:m)mean+=p.u;
            mean/=m.size();
            for(auto p:m)var+=(p.u-mean)*(p.u-mean);
        }
    }
    static float interp(const cv::Mat& plane,int idx,float dx,float dy){
        const float* p=plane.ptr<float>()+idx;
        const float* q=p+plane.cols;
        return (p[0]+dx*(p[1]-p[0]))*(1-dy)+(q[0]+dx*(q[1]-q[0]))*dy;
    }
    double evaluate(double x,double y) const {
        double sum=0,sq=0,dot=0;
        int w=f.g.cols,h=f.g.rows;
        for(size_t j=0;j<pts.size();j++){
            const auto& p=pts[j];
            double X=x+p.x,Y=y+p.y;
            if(X<-.001||Y<-.001||X>w-.999||Y>h-.999){if(!o.mode)continue;return -2;}
            int i=std::min(int(X),w-2),k=std::min(int(Y),h-2),index=k*w+i;
            float dx=float(X-i),dy=float(Y-k);
            if(!o.mode){
                double v=p.u*interp(f.x,index,dx,dy)+p.v*interp(f.y,index,dx,dy);
                dot+=o.invert?std::abs(v):v;
            }else{
                double v=interp(f.g,index,dx,dy),u=model[j].u;
                if(o.mode==1){sum+=v;sq+=v*v;dot+=v*(u-mean);}
                else dot+=(v-u)*(v-u);
            }
        }
        double n=pts.size();
        if(o.mode==1){
            double d=var*(sq-sum*sum/n);
            if(d<1e-5)return -2;
            return std::min(1.,(o.invert?std::abs(dot):dot)/std::sqrt(d));
        }
        return o.mode==2?1-std::sqrt(dot/n)/255:std::min(1.,dot/n);
    }
};
inline void retain(List& list,Pose p,int maxCount,double radius,bool separateAngle){
    if(list.size()==size_t(maxCount)&&p.score<=list.back().score)return;
    for(auto it=list.begin();it!=list.end();++it){
        double dx=it->x-p.x,dy=it->y-p.y;
        if(dx*dx+dy*dy<radius*radius&&(!separateAngle||std::abs(it->a-p.a)<18)){
            if(p.score<=it->score)return;
            list.erase(it);break;
        }
    }
    auto pos=std::lower_bound(list.begin(),list.end(),p,[](Pose a,Pose b){return a.score>b.score;});
    list.insert(pos,p);if(int(list.size())>maxCount)list.pop_back();
}
inline Pose refine(const Plane& f,const Options& o,const std::vector<Point>& m,Pose start,
                   double step,double da,double ds,int rounds){
    Pose best=start;best.score=-2;
    for(int round=0;round<rounds;round++){
        const Pose base=best;
        // Alternate translation, angle and scale. Reuse each rotated point set for translations.
        for(int axis=0;axis<3;axis++){
            if((axis==1&&!da)||(axis==2&&!ds))continue;
            Pose center=axis?best:base;
            int range=axis?1:0;
            for(int k=-range;k<=range;k++){
                double a=center.a+(axis==1?k*da:0),s=center.s+(axis==2?k*ds:0);
                if(o.angle==180.)a=std::remainder(a,360.);
                if(std::abs(a)>o.angle+1e-6||std::abs(s-1)>o.scaleRange+1e-6)continue;
                Scorer score(f,o,m,a,s);
                int extent=axis?0:1;
                for(int j=-extent;j<=extent;j++)for(int i=-extent;i<=extent;i++){
                    double x=center.x+step*i,y=center.y+step*j;
                    double value=score.evaluate(x,y);
                    if(value>best.score)best={x,y,a,s,value};
                }
            }
        }
        step*=.5;da*=.5;ds*=.5;
    }
    return best;
}
// Fit the pose to local edge maxima along the predicted normals.
// Subtract the model edge's own sampling bias before solving the normal equations.
inline double sample(const cv::Mat& m,double x,double y){
    int i=int(x),j=int(y);
    if(x<0||y<0||i>=m.cols-1||j>=m.rows-1)return 0;
    return Scorer::interp(m,j*m.cols+i,float(x-i),float(y-j));
}
inline double peakOffset(double l,double v,double r){
    double d=2*v-l-r;
    return d<=1.e-6?0:std::clamp(.5*(r-l)/d,-.5,.5);
}
inline Pose polish(const Plane& f,const Plane& t,const Options& opt,const std::vector<Point>& m,Pose p){
    const Pose original=p;
    if(p.score>.99999||p.score<.36)return p;
    for(int iteration=0;iteration<5;iteration++){
        double a=p.a*CV_PI/180,c=std::cos(a),b=std::sin(a);
        cv::Matx44d H=cv::Matx44d::eye()*.001;
        cv::Vec4d rhs(0,0,0,0),d;
        int inliers=0;
        for(auto q:m){
            double u=q.u*c-q.v*b,v=q.u*b+q.v*c;
            double tx=q.x+(t.g.cols-1)*.5,ty=q.y+(t.g.rows-1)*.5;
            double bias=peakOffset(sample(t.mag,tx-q.u,ty-q.v),sample(t.mag,tx,ty),sample(t.mag,tx+q.u,ty+q.v));
            double x=p.s*(q.x*c-q.y*b+u*bias),y=p.s*(q.x*b+q.y*c+v*bias);
            double g[9];
            for(int j=-4;j<=4;j++)g[j+4]=sample(f.mag,p.x+x+j*u,p.y+y+j*v);
            double best=4,res=0;
            for(int j=-3;j<=3;j++){
                if(g[j+4]<opt.contrast*.65||g[j+4]<g[j+3]||g[j+4]<g[j+5])continue;
                double r=j+peakOffset(g[j+3],g[j+4],g[j+5]);
                if(std::abs(r)>=best)continue;
                double X=p.x+x+r*u,Y=p.y+y+r*v;
                double dot=sample(f.x,X,Y)*u+sample(f.y,X,Y)*v;
                if((opt.invert?std::abs(dot):dot)<.80)continue;
                best=std::abs(r);res=r;
            }
            if(best>=3.5)continue;
            double weight=1./(1.+res*res*.65);
            cv::Vec4d J(u,v,opt.angle?x*v-y*u:0.,opt.scaleRange?x*u+y*v:0.);
            for(int i=0;i<4;i++){
                rhs[i]+=weight*res*J[i];
                for(int j=0;j<4;j++)H(i,j)+=weight*J[i]*J[j];
            }
            ++inliers;
        }
        if(inliers<12||inliers<int(m.size()/5)||!cv::solve(H,rhs,d,cv::DECOMP_CHOLESKY))break;
        p.x+=std::clamp(d[0],-1.,1.);p.y+=std::clamp(d[1],-1.,1.);
        p.a+=std::clamp(d[2]*180/CV_PI,-1.5,1.5);
        p.a=opt.angle==180?std::remainder(p.a,360.):std::clamp(p.a,-opt.angle,opt.angle);
        p.s=std::clamp(p.s*(1+std::clamp(d[3],-.025,.025)),1-opt.scaleRange,1+opt.scaleRange);
        if(cv::norm(d)<.003)break;
    }
    p.score=Scorer(f,opt,m,p.a,p.s).evaluate(p.x,p.y);
    return p.score>=original.score-.035&&p.score>=opt.threshold?p:original;
}
#include "fastshape.h"
inline Result searchBlock(cv::Mat image,cv::Mat tile,Options opt){
    if(tile.cols<12||tile.rows<12||image.cols<12||image.rows<12)
        throw std::runtime_error("模板和搜索图的宽高至少 12 像素");
    cv::Scalar avg,sd;cv::meanStdDev(tile,avg,sd,opt.mask);
    if(sd[0]<1&&opt.mode!=2)throw std::runtime_error("模板灰度变化不足");
    if(!opt.mode)return searchShape(image,tile,opt);
    tile.convertTo(tile,CV_32F);image.convertTo(image,CV_32F);
    std::vector<cv::Mat> images{image},tiles{tile},masks{opt.mask};
    while(std::min(tiles.back().cols,tiles.back().rows)>=32&&std::max(tiles.back().cols,tiles.back().rows)>26
        &&std::min(images.back().cols,images.back().rows)>=20){
        cv::Mat t,f;cv::pyrDown(tiles.back(),t);cv::pyrDown(images.back(),f);
        tiles.push_back(t);images.push_back(f);masks.push_back(downMask(masks.back()));
    }
    Result result;
    List beam;
    int cap=std::max(12,opt.count*5);
    int na=int(std::ceil(opt.angle/6)),ns=int(std::ceil(opt.scaleRange/.08));
    double da=na?opt.angle/na:0,ds=ns?opt.scaleRange/ns:0;
    int top=int(tiles.size())-1;
    for(int level=top;level>=0;level--){
        auto& t=tiles[level];auto& img=images[level];
        Plane model(t,opt.contrast),f(img,opt.contrast);
        model.valid=masks[level];
        auto m=features(model,opt,level?220:1400);
        if(m.size()<8){
            if(level>0&&beam.empty()){top--;continue;}
            throw std::runtime_error("可用边缘过少，请降低边缘阈值或重新框选");
        }
        double radius=std::min(t.cols,t.rows)*.3;
        if(level==top){
            auto coarse=features(model,opt,56);
            if(coarse.size()<8)coarse=m;
            int width=img.cols,height=img.rows;
            double budget=double(width)*height*(na*2+1)*(ns*2+1);

            int stride=budget>450000?2:1;
            int jobs=(na*2+1)*(ns*2+1);
            std::vector<List> candidates(jobs);
            cv::parallel_for_(cv::Range(0,jobs),[&](const cv::Range& range){
            for(int job=range.start;job<range.end;job++){
                int ia=job/(2*ns+1)-na,is=job%(2*ns+1)-ns;
                auto& local=candidates[job];
                double a=ia*da,s=1+is*ds;
                Scorer sc(f,opt,coarse,a,s);
                int off[56],xmin=0,xmax=0,ymin=0,ymax=0;
                double fx=(t.cols%2?0:.5),fy=(t.rows%2?0:.5);
                for(size_t j=0;j<coarse.size();j++){
                    int x=int(std::floor(sc.pts[j].x+fx+.5)),y=int(std::floor(sc.pts[j].y+fy+.5));
                    off[j]=y*width+x;
                    xmin=std::min(x,xmin);xmax=std::max(x,xmax);
                    ymin=std::min(y,ymin);ymax=std::max(y,ymax);
                }
                const float* X=f.x.ptr<float>(),*Y=f.y.ptr<float>(),*G=f.g.ptr<float>();
                int n=int(coarse.size());
                for(int y=-ymin;y<height-ymax;y+=stride)for(int x=-xmin;x<width-xmax;x+=stride){
                    int base=y*width+x;
                    double sum=0,sq=0,dot=0;
                    if(!opt.mode){
                        for(int j=0;j<n;j++){
                            int idx=base+off[j];
                            double v=X[idx]*sc.pts[j].u+Y[idx]*sc.pts[j].v;
                            dot+=opt.invert?std::abs(v):v;
                        }
                    }else for(int j=0;j<n;j++){
                        double v=G[base+off[j]],u=coarse[j].u;
                        if(opt.mode==1){sum+=v;sq+=v*v;dot+=v*(u-sc.mean);}
                        else dot+=(v-u)*(v-u);
                    }
                    double value=dot/n;
                    if(opt.mode==1){
                        double d=sc.var*(sq-sum*sum/n);
                        if(d<=1.e-6)continue;
                        value=(opt.invert?std::abs(dot):dot)/std::sqrt(d);
                    }else if(opt.mode==2)value=1-std::sqrt(dot/n)/255;
                    if(value>.08)retain(local,{x+fx,y+fy,a,s,value},cap,radius,true);
                }
            }
            });
            for(auto& local:candidates)for(auto p:local)retain(beam,p,cap,radius,true);
        }
        List next;
        for(auto candidate:beam){
            if(level!=top){
                candidate.x*=2;candidate.y*=2;
                // pyrDown samples even coordinates. Correct the model center for even dimensions.
                double dx=(t.cols%2?0:.5)*candidate.s,dy=(t.rows%2?0:.5)*candidate.s;
                double a=candidate.a*CV_PI/180;
                candidate.x+=dx*std::cos(a)-dy*std::sin(a);
                candidate.y+=dy*std::cos(a)+dx*std::sin(a);
            }
            Pose best=refine(f,opt,m,candidate,1,da*.5,ds*.5,level?2:5);
            if(best.score>=0)retain(next,best,cap,radius,true);
        }
        da*=.5;ds*=.5;
        beam.swap(next);
        if(level==0&&!opt.mode){
            result.outline=m;
            int left=opt.count*2;
            for(auto& p:beam)if(left-->0&&p.score>opt.threshold-.12)p=polish(f,model,opt,m,p);
        }
    }
    for(auto p:beam)if(p.score>=opt.threshold)
        retain(result.hits,p,opt.count,std::min(tile.cols,tile.rows)*.50,false);
    return result;
}
// Search the complete field. Adjacent tiles share the rotated template's
// circumradius, then detections are merged in original sensor coordinates.
inline Result search(const cv::Mat& image,const cv::Mat& tile,Options opt){
    if(tile.cols<12||tile.rows<12||image.cols<12||image.rows<12)
        throw std::runtime_error("模板和搜索图的宽高至少 12 像素");
    if(tile.total()>4000000)throw std::runtime_error("模板请限制在 400 万像素以内");
    if(image.type()!=CV_8UC1||tile.type()!=CV_8UC1)
        throw std::runtime_error("请使用 8 位灰度图");
    if(!opt.mask.empty()){
        if(opt.mask.size()!=tile.size()||opt.mask.type()!=CV_8UC1)throw std::runtime_error("模板掩膜尺寸或类型错误");
        if(cv::countNonZero(opt.mask)<8)throw std::runtime_error("模板有效像素过少，请恢复部分区域");
    }
    int factor=1;
    while(std::min(tile.cols,tile.rows)/factor>=(opt.mode?32:shapePyramidLimit(std::min(tile.cols,tile.rows),image.total(),opt.scaleRange)))factor*=2;
    const int step=opt.blockStep>0?opt.blockStep:opt.mode?std::clamp(factor*140,128,2048):std::clamp(factor*352,352,8192);
    // Avoid running the full candidate/refinement pipeline per tile if the
    // whole top layer fits the working set. The original image is never resized away.
    const bool compact=!opt.mode&&image.total()<=size_t(factor)*factor*1450000;
    if((!opt.blockStep&&(compact||image.total()<=size_t(step)*step*2))||std::max(image.cols,image.rows)<=step){
        return searchBlock(image,tile,opt);
    }
    const int margin=int(std::ceil(.5*std::hypot(tile.cols,tile.rows)*(1+opt.scaleRange)))+factor*3+4;
    Result all;
    for(int y=0;y<image.rows;y+=step)for(int x=0;x<image.cols;x+=step){
        const int l=std::max(x-margin,0),t=std::max(y-margin,0);
        int w=std::min(image.cols,x+step+margin)-l,h=std::min(image.rows,y+step+margin)-t;
        auto region=image(cv::Rect(l,t,w,h));
        auto r=searchBlock(region,tile,opt);
        if(all.outline.empty())all.outline=std::move(r.outline);
        for(auto p:r.hits){
            p.x+=l;p.y+=t;
            // Let subpixel estimates on both sides of a shared seam compete in global NMS.
            if(p.x<x-2||p.y<y-2||p.x>=x+step+2||p.y>=y+step+2)continue;
            retain(all.hits,p,opt.count,.5*std::min(tile.cols,tile.rows),false);
        }
    }
    return all;
}
}
