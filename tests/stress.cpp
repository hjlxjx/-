// Purposefully shares the eight public procedural parts with the single-factor suite.
#define main visionlab_single_factor_entry
#include "suite.cpp"
#undef main
#include <array>
#include <chrono>
#include <filesystem>
#include <iomanip>
#include <map>
#include <numeric>
#include <sstream>
#include <iostream>

namespace stress {
namespace fs=std::filesystem;
using Clock=std::chrono::steady_clock;
struct Sample {
    Mat tile,scene;
    std::array<vl::Pose,4> truth;
    std::array<bool,4> reverse;
    int type,seed;
};

Sample generate(int w,int h,int i,int seedBase){
    const int id=i/6, variation=i%6;
    // Every 48 frames contain all 8 part families, six new scenes per template.
    int kind=id%8, seed=seedBase+w*937+i*101;
    RNG rng(seed);
    int side=(w==640?88:144)+(id%4)*(w==640?6:7);
    Sample f; f.seed=seed; f.type=kind;
    f.tile=makePart(kind,side,(id/8)%3);
    f.scene=Mat(h,w,CV_8UC1,Scalar(125));
    if(i%3)boxes(f.scene,rng,w/36);
    if(i%2){
        for(int y=0;y<h;y++)for(int x=0;x<w;x++){
            auto& v=f.scene.at<uchar>(y,x);
            v=saturate_cast<uchar>(v+(x-w/2)*38./w+(y-h/2)*12./h);
        }
    }
    for(int j=0;j<4;j++){
        // One sample per angular quadrant and scale quartile. Scramble the pairing.
        int quadrant=(j+id+variation)%4;
        int band=(j*(i%2?1:3)+variation/2+id)%4;
        double angle=-180.+90*(quadrant+rng.uniform(.0,1.));
        double scale=.5+.25*(band+rng.uniform(.0,1.));
        if(variation==0){
            if(band==0)scale=.50;
            if(band==3)scale=1.50;
            if(quadrant==0)angle=-179.75;
            if(quadrant==3)angle=179.75;
        }
        f.reverse[j]=((j+variation/2+id/2)%2)==0;
        int cx=(j%2)*(w/2),cy=(j/2)*(h/2);
        double a=CV_PI*angle/180;
        int margin=cvCeil(side*.5*scale*(std::abs(std::cos(a))+std::abs(std::sin(a))))+3;
        if(margin*2>=std::min(w/2,h/2))throw std::runtime_error("template would clip");
        double x=cx+rng.uniform(double(margin),double(w/2-margin));
        double y=cy+rng.uniform(double(margin),double(h/2-margin));
        f.truth[j]={x,y,angle,scale};
        // Draw positive and negative contrast objects against a neutral background.
        Point2f c((side-1)*.5f,(side-1)*.5f);
        Mat affine=getRotationMatrix2D(c,-angle,scale);
        affine.at<double>(0,2)+=x-c.x;affine.at<double>(1,2)+=y-c.y;
        Mat placed;
        warpAffine(f.tile,placed,affine,f.scene.size(),INTER_LINEAR,BORDER_CONSTANT,Scalar(34));
        double gain=(f.reverse[j]?-1:1)*rng.uniform(.48,.67);
        for(int r=0;r<h;r++){
            const auto* in=placed.ptr<uchar>(r);
            auto* out=f.scene.ptr<uchar>(r);
            for(int col=0;col<w;col++)if(in[col]!=34)
                out[col]=saturate_cast<uchar>(125+gain*(int(in[col])-34));
        }
    }
    if(i%3==2)GaussianBlur(f.scene,f.scene,{5,5},.85);
    Mat noise(h,w,CV_16S),tmp;
    rng.fill(noise,RNG::NORMAL,0,2+i%6);
    f.scene.convertTo(tmp,CV_16S);tmp+=noise;tmp.convertTo(f.scene,CV_8U);
    return f;
}

struct Stats {
    int tp=0,fp=0,miss=0,complete=0,exceptions=0,reverse=0,below100=0;
    std::vector<double> ms,xy,ang,scale;
    double pct(std::vector<double> a,double p)const{
        if(a.empty())return -1;
        std::sort(a.begin(),a.end());
        return a[std::max(0,cvCeil(a.size()*p)-1)];
    }
    void print(std::ostream& out,int w,int h)const{
        out<<std::fixed<<std::setprecision(3)<<w<<"x"<<h
           <<" frames="<<ms.size()<<" TP="<<tp<<" FP="<<fp<<" FN="<<miss
           <<" recall="<<100.*tp/(4*ms.size())<<"% precision="<<(tp+fp?100.*tp/(tp+fp):0.)
           <<"% invertedTP="<<reverse<<"/"<<2*ms.size()<<" complete="<<complete
           <<" exceptions="<<exceptions<<" <=100ms="<<below100<<"\n";
        auto row=[&](const char* label,const std::vector<double>& v){
            out<<label<<" P50="<<pct(v,.50)<<" P95="<<pct(v,.95)<<" max="<<pct(v,1.)<<"\n";
        };
        row("time_ms",ms);row("error_px",xy);row("error_deg",ang);row("error_scale_pp",scale);
    }
};

void score(const Sample& f,const vl::List& hits,int i,double ms,const fs::path& prefix,Stats& s,
           std::ostream& poses,std::ostream& frames,const std::string& error){
    // Distinct quadrants separated by >50 px. A detection can satisfy only one target.
    std::vector<bool> used(hits.size());
    int matched=0;
    int w=f.scene.cols;
    s.ms.push_back(ms);s.below100+=(ms<=100.);
    for(int t=0;t<4;t++){
        const auto p=f.truth[t];
        int best=-1;double dx=0,da=0,ds=0,cost=1e30;
        bool ok=false;
        for(int j=0;j<int(hits.size());j++)if(!used[j]){
            auto q=hits[j];
            double e=std::hypot(p.x-q.x,p.y-q.y),a=angleErr(q.a-p.a),z=100*std::abs(q.s-p.s);
            bool accepted=e<=2&&a<=3&&z<=5;
            double d=accepted?e:e+1e6;
            if(d<cost){cost=d;best=j;ok=accepted;dx=e;da=a;ds=z;}
        }
        poses<<w<<','<<i<<','<<t<<','<<f.reverse[t]<<','<<p.x<<','<<p.y<<','<<p.a<<','<<p.s<<','<<ok<<',';
        if(ok){
            used[best]=true;++matched;s.reverse+=f.reverse[t];
            s.xy.push_back(dx);s.ang.push_back(da);s.scale.push_back(ds);
            poses<<best<<','<<dx<<','<<da<<','<<ds;
        }else poses<<",,,";
        poses<<'\n';
    }
    int fp=int(hits.size())-matched,miss=4-matched;
    s.tp+=matched;s.fp+=fp;s.miss+=miss;s.exceptions+=!error.empty();
    s.complete+=(matched==4&&fp==0);
    frames<<w<<','<<f.scene.rows<<','<<i<<','<<f.seed<<','<<f.type<<','<<f.tile.cols<<','
          <<ms<<','<<matched<<','<<fp<<','<<miss<<','<<(!error.empty())<<'\n';
    { // Keep the whole corpus for direct browser/native comparisons.
        auto base=(prefix/(std::to_string(w)+"-"+std::to_string(i))).string();
        imwrite(base+"-scene.png",f.scene);
        imwrite(base+"-template.png",f.tile);
        std::ofstream out(base+"-predictions.csv");
        out<<"id,x,y,angle,scale,score,matched\n"<<std::setprecision(12);
        for(int j=0;j<int(hits.size());j++){
            auto q=hits[j];out<<j<<','<<q.x<<','<<q.y<<','<<q.a<<','<<q.s<<','<<q.score<<','<<used[j]<<'\n';
        }
        if(!error.empty())std::ofstream(base+"-exception.txt")<<error;
    }
}
int run(int argc,char** argv){
    int n=argc>1?std::stoi(argv[1]):48;
    std::string tag=argc>2?argv[2]:"final";
    int seedBase=argc>3?std::stoi(argv[3]):1779651;
    if(n<1||n>1024||seedBase<0||seedBase>100000000||tag.empty()||
       tag.find_first_not_of("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-")!=std::string::npos)
       throw std::invalid_argument("stress.exe [frames 1..1024] [tag] [seed]");
    auto dir=fs::path("build")/("stress-"+tag);
    fs::create_directories(dir);
    if(tag=="fixtures"){
        if(argc<=3)seedBase=510249;
        std::ofstream truth(dir/"truth.csv");
        truth<<"width,id,slot,reverse,x,y,angle,scale\n"<<std::setprecision(12);
        for(int w:{640,1280})for(int i=0;i<n;i++){
            auto f=generate(w,w==640?480:720,i,seedBase);
            auto base=(dir/(std::to_string(w)+"-"+std::to_string(i))).string();
            if(!imwrite(base+"-scene.png",f.scene)||!imwrite(base+"-template.png",f.tile))
                throw std::runtime_error("fixture PNG write failed");
            for(int j=0;j<4;j++){
                auto p=f.truth[j];
                truth<<w<<','<<i<<','<<j<<','<<f.reverse[j]<<','<<p.x<<','<<p.y<<','<<p.a<<','<<p.s<<'\n';
            }
            truth.flush();
        }
        std::cout<<"Wrote "<<2*n<<" images, seed "<<seedBase<<", no matching.\n";
        return truth?0:1;
    }
    std::ofstream report(dir/"summary.txt"),poses(dir/"targets.csv"),frames(dir/"frames.csv");
    if(!report||!poses||!frames)throw std::runtime_error("cannot open stress outputs");
    poses<<"width,id,slot,reverse,x,y,angle,scale,matched,hit,err_px,err_deg,err_scale_pp\n"<<std::setprecision(12);
    frames<<"width,height,id,seed,part,side,ms,tp,fp,fn,exception\n"<<std::setprecision(12);
    vl::Options opt;opt.mode=0;opt.angle=180;opt.scaleRange=.5;opt.count=4;
    opt.invert=true;opt.contrast=18;opt.threshold=.65;
    report<<"seed="<<seedBase<<" OpenCV="<<CV_VERSION<<" threads="<<getNumThreads()
          <<" angle=+/-180 scale=0.50..1.50 invert=1 maxHits=4 minScore=0.65 contrast=18\n";
    report<<"Search from grayscale images. Includes pyramid/model creation inside vl::search. "
          <<"No I/O, synthesis, rendering or scoring. Percentiles use nearest rank. "
          <<"One-to-one true positive requires <=2 px, <=3 deg and <=5 scale pp. Errors cover TPs only.\n";
    int exceptions=0;
    for(int w:{640,1280}){
        int h=w==640?480:720;
        Stats totals;
        for(int i=-2;i<n;i++){
            auto f=generate(w,h,i<0?i+2:i,seedBase+(i<0?36437:0));
            std::string error;
            vl::Result result;
            auto start=Clock::now();
            try{result=vl::search(f.scene,f.tile,opt);}catch(const std::exception& e){error=e.what();}
            auto end=Clock::now();
            double ms=std::chrono::duration<double,std::milli>(end-start).count();
            if(i<0){report<<"warmup "<<w<<" "<<ms<<" ms\n";continue;}
            score(f,result.hits,i,ms,dir,totals,poses,frames,error);
            if(i%6==5||i==n-1){
                frames.flush();poses.flush();
                std::cout<<w<<" "<<i+1<<"/"<<n<<" last "<<ms<<" ms\n"<<std::flush;
            }
        }
        totals.print(report,w,h);totals.print(std::cout,w,h);report.flush();exceptions+=totals.exceptions;
    }
    return exceptions?1:0;
}
}
int main(int argc,char** argv){
    try{return stress::run(argc,argv);}
    catch(const std::exception& e){std::cerr<<e.what()<<'\n';return 2;}
}
