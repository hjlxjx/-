#include "../desktop/matcher.h"
#include <cstdio>
int main(){
    cv::Mat pattern(96,112,CV_8U,cv::Scalar(26));
    cv::rectangle(pattern,{12,13,75,64},cv::Scalar(186),-1);
    cv::circle(pattern,{38,37},15,cv::Scalar(38),-1);
    cv::rectangle(pattern,{70,42,29,19},cv::Scalar(239),-1);
    cv::line(pattern,{23,79},{53,59},cv::Scalar(91),5);
    cv::GaussianBlur(pattern,pattern,{3,3},.8);
    int failures=0;
    for(int mode:{0,1,2})for(int i=0;i<6;i++){
        vl::Options p;
        p.mode=mode;p.angle=30;p.scaleRange=.16;p.threshold=mode==2?.90:mode==1?.82:.65;
        double x=298.3+i*19,y=202.7+i*9,a=i==0?0:i==1?-17.6:23.3,s=i==0?1.:i==1?.91:1.09;
        cv::Mat image(480,640,CV_8U,cv::Scalar(26));
        cv::Point2f center(55.5f,47.5f);
        auto M=cv::getRotationMatrix2D(center,-a,s);
        M.at<double>(0,2)+=x-center.x;M.at<double>(1,2)+=y-center.y;
        if(i!=5)cv::warpAffine(pattern,image,M,image.size(),cv::INTER_LINEAR,cv::BORDER_CONSTANT,cv::Scalar(26));
        if(i==3)cv::rectangle(image,{int(x)-60,int(y)-50,35,115},cv::Scalar(32),-1);
        if(i==4)image.convertTo(image,-1,.70,42);
        cv::RNG rng(77+i);
        cv::Mat noise(image.size(),CV_16S),temp;
        rng.fill(noise,cv::RNG::NORMAL,0,4);image.convertTo(temp,CV_16S);temp+=noise;temp.convertTo(image,CV_8U);
        cv::rectangle(image,{30,50,78,67},cv::Scalar(192),-1);
        cv::circle(image,{521,352},42,cv::Scalar(174),-1);
        const double start=cv::getTickCount();
        auto result=vl::search(image,pattern,p);
        double ms=(cv::getTickCount()-start)*1000/cv::getTickFrequency();
        std::printf("%d case %d %.1fms ",mode,i,ms);
        if(result.hits.empty()){
            std::puts("no hit");
            if(i<3||(!mode&&i==4))failures++;
        }else{
            auto q=result.hits.front();
            double e=std::hypot(q.x-x,q.y-y);
            std::printf("score %.3f err %.2fpx %.2fdeg %.4f scale\n",q.score,e,q.a-a,q.s-s);
            if(i==5||e>2||std::abs(q.a-a)>3)failures++;
        }
    }
    return failures;
}