#pragma once
// Included inside namespace vl in matcher.h. The coarse search uses quantized
// gradient responses. All retained poses are reranked on floating-point data.
struct ResponseBank {
    int width,height,pitch,pad,dirs;
    std::vector<unsigned char> memory;
    std::vector<const unsigned char*> maps;
    std::vector<std::vector<int>> active;
    ResponseBank(const Plane& scene,int radius,bool flip):
        width(scene.g.cols),height(scene.g.rows),pitch((width+2*radius+31)&~15),pad(radius),dirs(flip?8:16),
        maps(dirs) {
        const size_t span=size_t(pitch)*(height+pad*2);
        if(span*dirs>size_t(512)*1024*1024)throw std::runtime_error("粗搜工作区过大，请缩小模板范围或保留更多轮廓");
        memory.resize(span*dirs);
        float cosines[16],sines[16];
        for(int k=0;k<dirs;k++){
            maps[k]=memory.data()+span*k+size_t(pitch)*pad+pad;
            cosines[k]=float(std::cos(CV_PI*k/8));sines[k]=float(std::sin(CV_PI*k/8));
        }
        // A vector of candidate centers is impossible only if the entire
        // swept template neighborhood has zero gradient. Preserve the halo.
        cv::Mat occupied=cv::Mat::zeros((height+15)/16,(width+15)/16,CV_8U);
        for(int y=0;y<height;y++){
            auto gx=scene.x.ptr<float>(y),gy=scene.y.ptr<float>(y);
            auto row=occupied.ptr<uchar>(y/16);
            for(int x=0;x<width;x++){
                if(gx[x]==0&&gy[x]==0)continue;
                row[x/16]=255;
                auto out=memory.data()+size_t(y+pad)*pitch+x+pad;
                for(int k=0;k<dirs;k++){
                    float v=cosines[k]*gx[x]+sines[k]*gy[x];
                    if(!flip)v=std::max(0.f,v);
                    out[span*k]=(unsigned char)std::min(8,int(8.f*v*v+.5f));
                }
            }
        }
        cv::dilate(occupied,occupied,cv::Mat(),cv::Point(-1,-1),(pad+15)/16);
        active.resize(occupied.rows);
        for(int y=0;y<occupied.rows;y++)for(int x=0;x<occupied.cols;x++)
            if(occupied.at<uchar>(y,x))active[y].push_back(x*16);
    }
};
// Keep at most two immutable coarse response maps per prepared frame.
// A different angle interval only changes the offsets, not the responses.
struct ShapeCache {
    struct Entry {
        int level,contrast;
        bool invert;
        Plane gradient;
        ResponseBank bank;
        Entry(int l,int c,bool inv,const cv::Mat& img,int pad):
            level(l),contrast(c),invert(inv),gradient(img,c),bank(gradient,pad,inv){}
    };
    std::shared_ptr<Entry> recent,other;
    static std::shared_ptr<Entry> get(FramePyramid& frame,int level,int contrast,bool invert,int pad){
        if(!frame.shape)frame.shape=std::make_shared<ShapeCache>();
        auto& s=*frame.shape;
        auto fits=[&](const std::shared_ptr<Entry>& p){
            return p&&p->level==level&&p->contrast==contrast&&p->invert==invert&&p->bank.pad>=pad;
        };
        if(fits(s.other))s.other.swap(s.recent);
        if(!fits(s.recent)){
            s.other=s.recent;
            s.recent=std::make_shared<Entry>(level,contrast,invert,frame.levels[level],std::max(40,pad));
        }
        return s.recent;
    }
    static void warm(FramePyramid& frame){
        if(frame.levels.empty()||frame.levels[0].total()<4000000)return;
        for(int k=1;k<int(frame.levels.size());k++){
            auto& f=frame.levels[k];
            if(f.total()>360000||f.total()<60000||std::min(f.rows,f.cols)<20)continue;
            get(frame,k,18,false,40);
        }
    }
};
struct Lookup { int x,y,dir; };
struct ShapePose {
    double a,s;
    int n;
    Lookup lookup[31];
};
struct ShapeGrid {
    std::vector<ShapePose> poses;
    double da,ds;
    int pad;
    ShapeGrid(const std::vector<Point>& points,const Options& o){
        const int na=int(std::ceil(o.angle/9)),ns=int(std::ceil(o.scaleRange/.1));
        da=na?o.angle/na:0;
        ds=ns?o.scaleRange/ns:0;
        pad=1;
        int n=std::min(31,int(points.size()));
        // An angular interval of 360 degrees has identical first and last poses.
        poses.reserve((na*2+1)*(ns*2+1));
        for(int i=-na;i<=na-(o.angle==180);i++){
            double a=i*da,c=std::cos(a*CV_PI/180),s=std::sin(a*CV_PI/180);
            for(int j=-ns;j<=ns;j++){
                ShapePose p;
                p.a=a;p.s=1+j*ds;p.n=n;
                for(int k=0;k<n;k++){
                    auto pt=points[((k*size_t(points.size())+points.size()/2)/n)];
                    auto& q=p.lookup[k];
                    q.dir=int(std::lround((std::atan2(pt.v,pt.u)+a*CV_PI/180)*8/CV_PI)) & (o.invert?7:15);
                    q.x=int(std::lround(p.s*(pt.x*c-pt.y*s)));
                    q.y=int(std::lround(p.s*(pt.x*s+pt.y*c)));
                    pad=std::max(pad,std::max(std::abs(q.x),std::abs(q.y))+1);
                }
                poses.push_back(p);
            }
        }
    }
};
inline List propose(const ShapeGrid& grid,int cap,double radius,const ResponseBank& bank){
    // Run multiple poses per task. Keep separate top lists to avoid locks.
    int jobs=std::min(16,int(grid.poses.size()));
    std::vector<List> buckets(jobs);
    auto run=[&](cv::Range range){
        for(int task=range.start;task<range.end;task++){
            auto& list=buckets[task];list.reserve(cap+1);
            for(int k=task;k<int(grid.poses.size());k+=jobs){
                const auto& pose=grid.poses[k];
                const int n=pose.n;
                const unsigned char* ptr[31];
                for(int j=0;j<n;j++){
                    auto t=pose.lookup[j];
                    ptr[j]=bank.maps[t.dir]+t.x+bank.pitch*t.y;
                }
                double boost=1.+.15*std::max(0.,1.-pose.s);
                int minimum=int(n*8*.26/boost);
                for(int y=0;y<bank.height;y++){
                    if(int(list.size())==cap)minimum=std::max(minimum,int(list.back().score*n*8/boost+.5));
                    for(int x:bank.active[y/16]){
                        int idx=y*bank.pitch+x;
                        __m128i score=_mm_setzero_si128();
                        int j=0;
                        for(;j<8;j++)score=_mm_add_epi8(score,_mm_loadu_si128((const __m128i*)(ptr[j]+idx)));
                        if(_mm_movemask_epi8(_mm_cmpeq_epi8(score,_mm_setzero_si128()))==65535)continue;
                        for(;j<n;j++)score=_mm_add_epi8(score,_mm_loadu_si128((const __m128i*)(ptr[j]+idx)));
                        auto cut=_mm_set1_epi8(char(minimum));
                        unsigned mask=65535u^_mm_movemask_epi8(_mm_cmpeq_epi8(_mm_subs_epu8(score,cut),_mm_setzero_si128()));
                        if(!mask)continue;
                        alignas(16) unsigned char values[16];
                        _mm_store_si128((__m128i*)values,score);
                        for(int bit=0;mask;bit++,mask>>=1)if((mask&1)&&x+bit<bank.width){
                            retain(list,{double(x+bit),double(y),pose.a,pose.s,boost*values[bit]/double(8*n)},cap,radius,true);
                        }
                    }
                }
            }
        }
    };
    if(grid.poses.size()>20)cv::parallel_for_(cv::Range(0,jobs),run);else run(cv::Range(0,jobs));
    List all;
    for(auto& bucket:buckets)for(auto p:bucket)retain(all,p,cap,radius,true);
    return all;
}
// Nearly circular outlines can have strong aliases (keyway on an otherwise
// symmetric part). Verify alternative orientations with the same center/radius.
inline Pose resolveRotation(const Plane& f,const Plane& model,const Options& opt,
                       const std::vector<Point>& edge,const std::vector<Point>& full,Pose best){
    if(opt.angle<30||best.score<.52||best.score>.974)return best;
    Pose seed=best;
    auto polarity=[&](double v){return opt.invert?std::abs(v):v;};
    double top=.48;
    const Pose base=best;
    for(int i=1;i<72;i++){
        double a=std::remainder(base.a+5*i,360.);
        if(std::abs(a)>opt.angle+1e-6)continue;
        double b=std::sin(a*CV_PI/180),c=std::cos(a*CV_PI/180);
        double v=0;
        for(size_t j=0;j<edge.size();j+=3){
            auto q=edge[j];
            double x=base.x+base.s*(q.x*c-q.y*b),y=base.y+base.s*(q.x*b+q.y*c);
            v+=polarity((q.u*c-q.v*b)*sample(f.x,x,y)+(q.u*b+q.v*c)*sample(f.y,x,y));
        }
        v/=std::ceil(edge.size()/3.);
        if(v>top){top=v;seed.a=a;seed.score=v;}
    }
    if(seed.a!=best.a){
        Pose alt=polish(f,model,opt,edge,seed);
        alt.score=Scorer(f,opt,full,alt.a,alt.s).evaluate(alt.x,alt.y);
        if(alt.score>best.score)best=alt;
    }
    // Quadrant aliases can be verified particularly cheaply.
    if(best.score<.976&&opt.angle>=45)for(int k=1;k<=3;k++){
        auto q=base;q.a=std::remainder(q.a+90*k,360.);
        if(std::abs(q.a)>opt.angle)continue;
        q.score=Scorer(f,opt,edge,q.a,q.s).evaluate(q.x,q.y);
        if(q.score<best.score-.18)continue;
        q=polish(f,model,opt,edge,q);
        q.score=Scorer(f,opt,full,q.a,q.s).evaluate(q.x,q.y);
        if(q.score>best.score)best=q;
    }
    return best;
}
// Keep spatially distinct objects alive when a strong, rotationally
// symmetric part also produces many high scores at the same position.
inline List distribute(const List& values,int cap,double radius){
    List keep,extra;
    for(auto p:values){
        int neighbors=0;
        for(auto q:keep){
            const double x=p.x-q.x,y=p.y-q.y;
            neighbors+=(x*x+y*y)<radius*radius;
        }
        if(neighbors<2)keep.push_back(p);else extra.push_back(p);
        if(int(keep.size())>=cap)break;
    }
    for(auto p:extra)if(int(keep.size())<cap)keep.push_back(p);else break;
    std::sort(keep.begin(),keep.end(),[](Pose a,Pose b){return a.score>b.score;});
    return keep;
}
inline Result searchShape(cv::Mat image,cv::Mat tile,const Options& opt){
    Result result; List beam;
#ifdef VL_PROFILE
    double prev=double(cv::getTickCount());
    auto lap=[&](const char* label){double t=double(cv::getTickCount());std::fprintf(stderr,"%s %.2f ",label,(t-prev)*1000/cv::getTickFrequency());prev=t;};
#else
    auto lap=[](const char*){};
#endif
    const int cap=std::max(14,opt.count*6);
    std::vector<cv::Mat> images{image},tiles{tile},masks{opt.mask};
    auto* cache=opt.prepared;
    if(cache&&(cache->levels.empty()||image.data!=cache->levels[0].data||image.size()!=cache->levels[0].size()))cache=nullptr;
    const int limit=shapePyramidLimit(std::min(tile.cols,tile.rows),image.total(),opt.scaleRange);
    // An integer pyramid for the scan keeps the working set small.
    while(std::min(tiles.back().cols,tiles.back().rows)>=limit&&
          std::min(images.back().cols,images.back().rows)>=20){
        cv::Mat t,f;cv::pyrDown(tiles.back(),t);
        if(cache&&cache->levels.size()>images.size())f=cache->levels[images.size()];
        else cv::pyrDown(images.back(),f);
        tiles.push_back(t);images.push_back(f);masks.push_back(downMask(masks.back()));
    }
    lap("pyramid");
    int top=int(tiles.size())-1;
    double da=0,ds=0;
    for(int level=top;level>=0;level--){
        auto& t=tiles[level];auto& img=images[level];
        Plane model(t,opt.contrast);
        // Sobel, non-maximum suppression and normal fitting need a two-pixel halo.
        if(!masks[level].empty())cv::erode(masks[level],model.valid,cv::Mat(),cv::Point(-1,-1),2);
        auto full=features(model,opt,level?160:1200);
        if(full.size()<8){
            if(level>0&&beam.empty()){top--;continue;}
            throw std::runtime_error("可用边缘过少，请降低边缘阈值或重新框选");
        }
        const bool local=level!=top&&(img.total()>1200000||(image.total()>4000000&&img.total()>180000));
        if(level==top&&img.total()>size_t(512)*1024*1024/(opt.invert?8:16))
            throw std::runtime_error("有效轮廓过少，粗搜工作区过大，请保留更多轮廓");
        Plane f;
        if(level!=top&&!local)f=Plane(img,opt.contrast,level==0);
        lap("grad");
        double radius=std::min(t.cols,t.rows)*.27;
        if(level==top){
            ShapeGrid grid(full,opt);
            da=grid.da;ds=grid.ds;
            std::shared_ptr<ShapeCache::Entry> entry;
            if(cache&&level<int(cache->levels.size())&&img.total()<=1450000&&grid.pad<=128){
                entry=ShapeCache::get(*cache,level,opt.contrast,opt.invert,grid.pad);
                f=entry->gradient;
            }else f=Plane(img,opt.contrast,level==0);
            const auto scan=[&](const ResponseBank& bank){return propose(grid,cap*2,radius,bank);};
            beam=distribute(entry?scan(entry->bank):scan(ResponseBank(f,grid.pad,opt.invert)),cap,radius);lap("coarse");
        }
        const auto sparse=features(model,opt,level?64:112);
        const auto fitPoints=level?std::vector<Point>():features(model,opt,240);
        // Untextured borders should not force every fine candidate to build
        // gradients for a full circumscribed circle of background.
        double modelRadius=0;
        if(local)for(const std::vector<Point>* points:{static_cast<const std::vector<Point>*>(&full),&sparse,&fitPoints})for(const auto& pt:*points)
            modelRadius=std::max(modelRadius,std::hypot(double(pt.x),double(pt.y)));
        List next;
        int maxN=level?cap:std::max(4,opt.count*2);
        List improved(beam.size());
        auto process=[&](const cv::Range& range){
            for(int index=range.start;index<range.end;index++){
                auto candidate=beam[index];
                if(level!=top){
                    candidate.x*=2;candidate.y*=2;
                    double dx=(t.cols%2?0:.5)*candidate.s,dy=(t.rows%2?0:.5)*candidate.s;
                    double a=candidate.a*CV_PI/180;
                    candidate.x+=dx*std::cos(a)-dy*std::sin(a);
                    candidate.y+=dy*std::cos(a)+dx*std::sin(a);
                }
                cv::Rect region(0,0,img.cols,img.rows);
                if(local){
                    // The radius covers a rotating window, refinement motion and the Sobel halo.
                    int r=int(std::ceil(modelRadius*(candidate.s+ds+.05)))+16;
                    region &= cv::Rect(int(candidate.x)-r,int(candidate.y)-r,2*r+2,2*r+2);
                    if(region.width<12||region.height<12)continue;
                    candidate.x-=region.x;candidate.y-=region.y;
                }
                Plane patch=local?Plane(img(region),opt.contrast,true):f;
                auto p=refine(patch,opt,sparse,candidate,level==top?.5:1.,da*.5,ds*.5,2);
                if(!level&&p.score>opt.threshold-.24){
                    p=polish(patch,model,opt,fitPoints,p);
                    p.score=Scorer(patch,opt,full,p.a,p.s).evaluate(p.x,p.y);
                    if(local&&p.score>=opt.threshold)p=resolveRotation(patch,model,opt,fitPoints,full,p);
                }
                p.x+=region.x;p.y+=region.y;
                improved[index]=p;
            }
        };
        if(beam.size()>2)cv::parallel_for_(cv::Range(0,int(beam.size())),process,8);
        else process({0,int(beam.size())});
        for(auto p:improved){
            if(p.score>.12)retain(next,p,maxN,radius,true);
        }
        da*=.5;ds*=.5;
        if(level==1)next=distribute(next,std::min(cap,std::max(5,opt.count*3)),radius);
        beam.swap(next);lap("refine");
        if(!level){
            result.outline=full;
            for(auto p:beam)if(p.score>=opt.threshold)
                retain(result.hits,p,opt.count,std::min(tile.cols,tile.rows)*.50,false);
            if(!local)for(auto& p:result.hits)p=resolveRotation(f,model,opt,fitPoints,full,p);
            std::sort(result.hits.begin(),result.hits.end(),[](Pose a,Pose b){return a.score>b.score;});
        }
        if(beam.empty())break;
    }
    lap("polish\n");
    return result;
}
