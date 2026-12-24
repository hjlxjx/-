#define main visionlab_suite
#include "suite.cpp"
#undef main
#include <chrono>
int main(){
    const int w=8192,h=8000;
    auto tile=makePart(1,320,1);
    vl::Options opt;opt.angle=180;opt.scaleRange=.5;opt.invert=true;opt.count=4;opt.threshold=.65;
    int errors=0;
    std::ofstream log("build/large.csv");
    if(!log)return 2;
    log<<"frame,width,height,ms,tp,fp,miss,maxXY,maxAngle,maxScalePP,prepare_ms,mode\n";
    // Frames 0..3 keep the original benchmark. A 320 px template at +/-50%
    // uses a factor of 16, hence the four-block junction at (5632, 5632).
    constexpr int junction=16*352;
    for(int i=0;i<12;i++){
        cv::Mat f(h,w,CV_8U);
        cv::RNG rng(1456120+i);
        rng.fill(f,RNG::UNIFORM,121,130);
        double d=i*1.27;
        vl::Pose truth[]={{2048+d,2048+d,-159+d,.75},{5632+d,4096-d,86.8-d,1.21},
                          {7334+d,7334-d,176.2-d,.55},{1018+d,6101+d,-16+d,1.49}};
        if(i>=4){
            // Exercise all four sides of the ownership test for a subpixel center.
            truth[0].x=junction+(((i-4)&1) ? .2 : -.2);
            truth[0].y=junction+(((i-4)&2) ? .2 : -.2);
        }
        for(int k=0;k<4;k++){
            auto p=truth[k];
            cv::Rect area(int(p.x)-400,int(p.y)-400,800,800);
            cv::Mat patch=f(area);
            auto tr=cv::getRotationMatrix2D(cv::Point2f(159.5f,159.5f),-p.a,p.s);
            tr.at<double>(0,2)+=p.x-159.5-area.x;tr.at<double>(1,2)+=p.y-159.5-area.y;
            cv::Mat draw;cv::warpAffine(tile,draw,tr,area.size(),cv::INTER_LINEAR,cv::BORDER_CONSTANT,cv::Scalar(34));
            draw.convertTo(draw,CV_8U,k%2?-.55:.55,k%2?143.7:106.3);
            draw.copyTo(patch,draw!=125);
        }
        if(i==0){
            cv::imwrite("build/large-scene.png",f);
            cv::imwrite("build/large-template.png",tile);
        }
        vl::FramePyramid prepared;
        opt.prepared=nullptr;opt.blockStep=i>=8?junction:0;
        auto t0=std::chrono::steady_clock::now();
        if(i>=4&&i<8){prepared.prepare(f);opt.prepared=&prepared;}
        auto start=std::chrono::steady_clock::now();
        double prep=std::chrono::duration<double,std::milli>(start-t0).count();
        const char* path=i>=8?"tiled":i>=4?"prepared":"full";
        auto r=vl::search(f,tile,opt);
        double ms=std::chrono::duration<double,std::milli>(std::chrono::steady_clock::now()-start).count();
        int tp=0;
        double xy=-1,da=-1,ds=-1; // Sentinel when no valid pose is returned.
        std::vector<bool> used(r.hits.size());
        for(const auto& p:truth){
            for(size_t j=0;j<r.hits.size();j++){
                if(used[j])continue;
                const auto& q=r.hits[j];
                const double e=std::hypot(q.x-p.x,q.y-p.y),a=angleErr(q.a-p.a),s=std::abs(q.s-p.s)*100;
                if(e<=2&&a<=3&&s<=5){
                    used[j]=true;++tp;
                    xy=std::max(xy,e);da=std::max(da,a);ds=std::max(ds,s);
                    break;
                }
            }
        }
        const int fp=int(r.hits.size())-tp;
        errors+=4-tp+fp;
        log<<i<<','<<w<<','<<h<<','<<ms<<','<<tp<<','<<fp<<','<<4-tp<<','<<xy<<','<<da<<','<<ds<<','<<prep<<','<<path<<'\n';
        log.flush();if(!log)return 2;
        std::printf("%d (%s) %.2f ms %d/4 fp=%d %.3f px %.3f deg %.3f pp\n",
                    i,path,ms,tp,fp,xy,da,ds);
    }
    return errors;
}
