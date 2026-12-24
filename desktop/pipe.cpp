// Private binary pipe used by the loopback web preview. No file or network access.
#include "matcher.h"
#include <cstdio>
#include <chrono>
#include <io.h>
#include <fcntl.h>
#include <cstdint>

static bool readImage(cv::Mat& dst,int width,int height){
    dst.create(height,width,CV_8UC1);
    return std::fread(dst.data,1,dst.total(),stdin)==dst.total();
}
int main(){
    _setmode(_fileno(stdin),_O_BINARY);
    _setmode(_fileno(stdout),_O_BINARY);
    cv::Mat frame;vl::FramePyramid pyramid;
    int32_t a[12];
    while(std::fread(a,sizeof(a),1,stdin)==1){
        try{
            // The server validates lengths before passing a message to this process.
            if(a[0]>0){
                cv::Mat staged;
                if(!readImage(staged,a[0],a[1]))return 2;
                frame=std::move(staged);pyramid.prepare(frame);vl::ShapeCache::warm(pyramid);
            }
            if(a[2]==0){std::puts("{}");std::fflush(stdout);continue;}
            cv::Mat tile;
            if(!readImage(tile,a[2],a[3]))return 2;
            vl::Options opt;opt.prepared=&pyramid;
            if(a[4]&&!readImage(opt.mask,a[2],a[3]))return 2;
            opt.mode=a[5];opt.angle=a[6];opt.scaleRange=a[7]/100.;
            opt.threshold=a[8]/100.;opt.count=a[9];opt.contrast=a[10];opt.invert=a[11]!=0;
            auto start=std::chrono::steady_clock::now();
            auto result=vl::search(frame,tile,opt);
            double elapsed=std::chrono::duration<double,std::milli>(std::chrono::steady_clock::now()-start).count();
            std::printf("{\"computeMs\":%.3f,\"hits\":[",elapsed);
            bool first=true;
            for(auto p:result.hits){
                std::printf("%s{\"x\":%.6f,\"y\":%.6f,\"a\":%.6f,\"s\":%.6f,\"score\":%.6f}",
                    first?"":",",p.x,p.y,p.a,p.s,p.score);
                first=false;
            }
            std::printf("],\"outline\":[");
            first=true;
            for(auto p:result.outline){
                std::printf("%s{\"x\":%.1f,\"y\":%.1f}",first?"":",",p.x,p.y);
                first=false;
            }
            std::puts("]}");
        }catch(const std::exception& e){
            // Do not include build or system paths in browser messages.
            std::fputs("{\"error\":\"",stdout);
            for(auto s=e.what();*s&&*s!='\n'&&*s!='\r'&&*s!='\\'&&*s!='"';s++)std::putchar((unsigned char)*s);
            std::puts("\"}");
        }
        std::fflush(stdout);
    }
}
