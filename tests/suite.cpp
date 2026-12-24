// Deterministic synthetic pose benchmark. No company images or trained weights.
#include "../desktop/matcher.h"
#include <opencv2/imgcodecs.hpp>
#include <cstdio>
#include <ctime>
#include <string>
#include <fstream>
#include <iomanip>
using namespace cv;
namespace {
const char* cases[]={"clean","rotation180","scale","lighting","noise","blur","occlude15","occlude35","reverse","clutter","two","negative","distractor","near","large","wide","border","mixed"};
constexpr int groups=int(sizeof(cases)/sizeof(cases[0]));
Mat makePart(int type,int size,int variation){
    Mat a(128,128,CV_8U,Scalar(34));
    auto box=[&](int x,int y,int w,int h,int v){rectangle(a,{x,y,w,h},Scalar(v),-1);};
    auto dot=[&](int x,int y,int r,int v){circle(a,{x,y},r,Scalar(v),-1,LINE_AA);};
    const int d=variation;
    switch(type){
    case 0: // flanged bearing, asymmetric key
        dot(64,64,53,209);dot(64,64,29,35);box(57,8,15,21,34);
        for(int i=0;i<3;i++)dot(64+(i-1)*39,i==1?104:64,6+d,36);
        break;
    case 1:
        box(11,15,105,92,196);dot(39,46,17+d,34);box(70,42,52,21,34);box(24,83,50,8,58);break;
    case 2: // terminal
        box(13,26,85,78,164);box(24,15,27,20,222);
        for(int i=0;i<5;i++){box(35,33+i*14,79,7,232);dot(23,36+i*14,4,44);}
        box(68,74,15+d,34,34);break;
    case 3:
        for(int i=0;i<11;i++){
            double p=i*CV_PI*2/11;dot(cvRound(64+46*std::cos(p)),cvRound(64+46*std::sin(p)),10,204);
        }
        dot(64,64,46,204);dot(64,64,23+d,34);dot(97,61,9,34);box(50,26,23,8,34);break;
    case 4:
        line(a,{14,104},{45,16},Scalar(205),13,LINE_AA);line(a,{45,16},{110,94},Scalar(205),13,LINE_AA);
        dot(90,62,19+d,171);dot(90,62,9,41);box(9,89,56,20,219);break;
    case 5:
        ellipse(a,{65,64},{52,39},-29,0,360,Scalar(171),-1,LINE_AA);
        ellipse(a,{65,64},{44,29},-29,0,360,Scalar(46),-1,LINE_AA);
        dot(40,65,14,213);dot(40,65,6+d,36);box(68,36,17,31,169);break;
    case 6:
        box(17,16,29,95,214);box(32,81,79,30,214);box(42,34,43,14,185);
        dot(31,31,7,32);dot(96,95,7+d,32);break;
    default:
        box(13,24,101,80,197);box(22,31,83,66,38);
        for(int j=0;j<3;j++)for(int i=0;i<4;i++)if(i!=3||j!=0)dot(33+i*20,44+j*19,5+d,202);
        box(12,19,42,15,213);break;
    }
    Mat tile;resize(a,tile,{size,size},0,0,INTER_AREA);GaussianBlur(tile,tile,{3,3},.7);
    return tile;
}
void paste(Mat& frame,const Mat& part,vl::Pose p){
    Point2f ctr((part.cols-1)*.5f,(part.rows-1)*.5f);
    Mat tr=getRotationMatrix2D(ctr,-p.a,p.s);
    tr.at<double>(0,2)+=p.x-ctr.x;tr.at<double>(1,2)+=p.y-ctr.y;
    Mat placed;
    warpAffine(part,placed,tr,frame.size(),INTER_LINEAR,BORDER_CONSTANT,Scalar(34));
    placed.copyTo(frame,placed!=34);
}
void boxes(Mat& f,RNG& rng,int n){
    for(int j=0;j<n;j++){
        Point pt(rng.uniform(0,f.cols),rng.uniform(0,f.rows));
        auto col=Scalar(rng.uniform(55,225));
        if(j%2)circle(f,pt,rng.uniform(5,27),col,rng.uniform(1,5),LINE_AA);
        else rectangle(f,Rect(pt.x,pt.y,rng.uniform(8,57),rng.uniform(6,59)),col,-1);
    }
}
double angleErr(double x){return std::abs(std::remainder(x,360.));}
}
int main(int argc,char** argv){
    bool hold=argc>1&&std::string(argv[1])=="holdout";
    int n=hold?64:8;
    std::string prefix=hold?"build/holdout":"build/dev";
    std::ofstream csv(prefix+".csv");
    if(!csv){std::fprintf(stderr,"Could not write %s.csv\n",prefix.c_str());return 2;}
    csv<<std::setprecision(10);
    csv<<"group,id,part,width,height,template,truth,hits,tp,fp,miss,dxypx,angledeg,scalePct,ms,minScore,seed,error,templateHeight,angleRange,scaleRange,allowFlip,maxCount,threshold";
    for(const char* role:{"gt1","gt2","pred1","pred2"})
        for(const char* field:{"X","Y","Angle","Scale","Score"})csv<<','<<role<<field;
    csv<<'\n';
    Mat atlas(4*200,5*260,CV_8UC3,Scalar(22,18,17));
    int errors=0;
    for(int k=0;k<groups;k++){
        int matched=0,total=0,fps=0;double sum=0;
        for(int idx=0;idx<n;idx++){
            int seed=(hold?1809917:61037)+k*10000+idx*23;
            RNG r(seed);
            int side=idx%4==0?72:idx%4==1?84:idx%4==2?96:112;
            // Every eight images cover all eight shapes. Subsequent blocks rotate size assignments.
            int part=(idx%8+(idx/8)*3+k)%8;
            if(k==14)side=164;
            if(k==15)side=144;
            Mat tile=makePart(part,side,hold?(idx/8)%3:0);
            if(k==15)resize(tile,tile,{144,50});
            int w=k==14?1280:384,h=k==14?720:288;
            Mat image(h,w,CV_8U,Scalar(34));
            vl::Options opt;
            opt.angle=k==1?180:30;opt.scaleRange=(k==2||k==17)?.25:0;
            opt.count=k==10?2:1;opt.threshold=.65;opt.invert=k==8;
            double ang=r.uniform(-opt.angle,opt.angle),s=1+r.uniform(-opt.scaleRange,opt.scaleRange);
            double margin=.71*side*s+3;
            vl::Pose p{r.uniform(margin,w-margin),r.uniform(margin,h-margin),ang,s};
            if(k==10){p.x=91.2;p.y=128.3;}
            if(k==16)p.x=side*.38;
            std::vector<vl::Pose> truth;
            if(k==9||k==17||k==11)boxes(image,r,48);
            if(k!=11&&k!=12&&k!=13){paste(image,tile,p);truth.push_back(p);}
            if(k==10){vl::Pose q{288.4,158.8,-ang,1};paste(image,tile,q);truth.push_back(q);}
            if(k==12)paste(image,makePart((part+1)%8,side,0),p);
            if(k==13){
                // Hard negative: a similar component with an additional notch or hole.
                Mat similar=tile.clone();
                rectangle(similar,{side/4,0,side/3,side/2},Scalar(34),-1);
                circle(similar,{side/2,side/2},side/7,Scalar(225),-1);
                paste(image,similar,p);
            }
            if(k==3||k==17)image.convertTo(image,-1,r.uniform(.45,1.2),r.uniform(-12.,48.));
            if(k==5||k==17)GaussianBlur(image,image,{0,0},r.uniform(1.1,2.6));
            if(k==6||k==7||k==17){
                double ratio=k==7?.35:.15;
                rectangle(image,Rect(int(p.x-side*.5),int(p.y-side*.55),int(side*ratio),int(side*1.1)),Scalar(41),-1);
            }
            if(k==8)image=255-image;
            Mat noise(h,w,CV_16S),tmp;
            r.fill(noise,RNG::NORMAL,0,k==4?18:(k==17?10:2));image.convertTo(tmp,CV_16S);tmp+=noise;tmp.convertTo(image,CV_8U);
            if(idx==0){
                imwrite(prefix+"-"+cases[k]+"-template.png",tile);
                imwrite(prefix+"-"+cases[k]+"-scene.png",image);
            }
            if(k==0&&idx==0)vl::search(image,tile,opt);
            int64 begin=getTickCount();
            vl::List hits;bool failed=false;
            try{hits=vl::search(image,tile,opt).hits;}catch(const std::exception& err){failed=true;errors++;std::fprintf(stderr,"%s id=%d seed=%d: %s\n",cases[k],idx,seed,err.what());}
            double ms=(getTickCount()-begin)*1000./getTickFrequency();sum+=ms;
            double xy=-1,aa=-1,ss=-1,minScore=-1;
            int tp=0;
            std::vector<bool> used(truth.size());
            for(auto z:hits){
                int best=-1;double e=1e8;
                for(int j=0;j<int(truth.size());j++)if(!used[j]){
                    double err=std::hypot(z.x-truth[j].x,z.y-truth[j].y);
                    if(err<e){best=j;e=err;}
                }
                if(best<0)continue;
                auto q=truth[best];double a=angleErr(z.a-q.a),sc=100*std::abs(z.s-q.s);
                if(e<=2&&a<=3&&sc<=5){
                    tp++;used[best]=true;xy=std::max(xy,e);aa=std::max(aa,a);ss=std::max(ss,sc);
                }
            }
            int fp=int(hits.size())-tp;
            if(!hits.empty())minScore=hits.back().score;
            matched+=tp;total+=int(truth.size());fps+=fp;
            csv<<cases[k]<<','<<idx<<','<<part<<','<<w<<','<<h<<','<<side<<','<<truth.size()<<','<<hits.size()<<','<<tp<<','<<fp<<','<<(int(truth.size())-tp)<<','<<xy<<','<<aa<<','<<ss<<','<<ms<<','<<minScore<<','<<seed<<','<<failed
               <<','<<tile.rows<<','<<opt.angle<<','<<opt.scaleRange<<','<<opt.invert<<','<<opt.count<<','<<opt.threshold;
            // Empty cells are absent poses. A ground-truth pose does not have a score.
            auto appendPoses=[&](const std::vector<vl::Pose>& poses,bool predicted){
                for(size_t j=0;j<2;j++){
                    if(j>=poses.size()){csv<<",,,,,";continue;}
                    const auto& z=poses[j];
                    csv<<','<<z.x<<','<<z.y<<','<<z.a<<','<<z.s<<',';
                    if(predicted)csv<<z.score;
                }
            };
            appendPoses(truth,false);appendPoses(hits,true);csv<<'\n';
            if(idx==0){
                Mat frame;cvtColor(image,frame,COLOR_GRAY2BGR);
                for(auto z:hits){
                    Point2f pts[4];RotatedRect(Point2f(float(z.x),float(z.y)),Size2f(float(tile.cols*z.s),float(tile.rows*z.s)),float(z.a)).points(pts);
                    for(int j=0;j<4;j++)line(frame,pts[j],pts[(j+1)%4],Scalar(186,245,67),2,LINE_AA);
                }
                Mat cell=atlas(Rect(k%5*260,k/5*200,258,172));
                resize(frame,cell,cell.size(),0,0,INTER_AREA);
                putText(atlas,cases[k],{k%5*260+6,k/5*200+191},FONT_HERSHEY_SIMPLEX,.52,Scalar(235,234,232),1,LINE_AA);
            }
        }
        csv.flush();
        std::printf("%s %d/%d fp=%d avg=%.1f ms\n",cases[k],matched,total,fps,sum/n);std::fflush(stdout);
    }
    if(!csv||!imwrite(prefix+"-examples.png",atlas))return 2;
    return errors?1:0;
}
