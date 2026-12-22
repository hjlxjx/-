#pragma once
#include <QtWidgets>
#include <QtEndian>
#include <opencv2/core.hpp>
#include <opencv2/imgproc.hpp>
#include <cmath>

struct Params {
    int space=0, op=0, kernel=3, iterations=1, view=0, opacity=55;
    int lo[3]={3,100,65}, hi[3]={24,255,255};
    QColor tint="#35dec1";
};
inline cv::Mat channels(const cv::Mat& rgb,int space){
    cv::Mat src;
    if(space==0)cv::cvtColor(rgb,src,cv::COLOR_RGB2HSV);
    else if(space==2)cv::cvtColor(rgb,src,cv::COLOR_RGB2GRAY);
    else src=rgb;
    return src;
}
inline cv::Mat segment(const cv::Mat& src,const Params& p){
    cv::Mat mask;
    cv::inRange(src,cv::Scalar(p.lo[0],p.lo[1],p.lo[2]),cv::Scalar(p.hi[0],p.hi[1],p.hi[2]),mask);
    if(p.op)cv::morphologyEx(mask,mask,p.op-1,cv::getStructuringElement(cv::MORPH_RECT,{p.kernel,p.kernel}),{-1,-1},p.iterations);
    return mask;
}
inline cv::Mat render(const cv::Mat& rgb,const cv::Mat& src,const cv::Mat& mask,const Params& p){
    cv::Mat out;
    if(p.view==0)cv::cvtColor(mask,out,cv::COLOR_GRAY2RGB);
    else if(p.view==1)rgb.copyTo(out,mask);
    else if(p.view==2){
        cv::Mat tint(rgb.size(),rgb.type(),cv::Scalar(p.tint.red(),p.tint.green(),p.tint.blue())),mix;
        double a=p.opacity/100.;
        cv::addWeighted(rgb,1-a,tint,a,0,mix);
        out=rgb.clone(); mix.copyTo(out,mask);
    }else{
        cv::Mat plane;
        cv::extractChannel(src,plane,std::min(p.view-3,src.channels()-1));
        cv::cvtColor(plane,out,cv::COLOR_GRAY2RGB);
    }
    return out;
}
inline QString snippet(const Params& p){
    QString s="// input: CV_8UC3 BGR\ncv::Mat src, mask;\ncv::cvtColor(bgr, src, cv::COLOR_BGR2"+QStringList{"HSV","RGB","GRAY"}[p.space]+");\n";
    auto scalar=[&](const int* v){return QString("cv::Scalar(%1, %2, %3)").arg(v[0]).arg(v[1]).arg(v[2]);};
    s+="cv::inRange(src, "+scalar(p.lo)+", "+scalar(p.hi)+", mask);\n";
    if(p.op)s+=QString("auto k = cv::getStructuringElement(cv::MORPH_RECT, {%1, %1});\ncv::morphologyEx(mask, mask, cv::MORPH_%2, k, {-1,-1}, %3);\n").arg(p.kernel).arg(QStringList{"","ERODE","DILATE","OPEN","CLOSE","GRADIENT","TOPHAT","BLACKHAT"}[p.op]).arg(p.iterations);
    return s;
}
struct Signal {
    int rate=16000;
    QVector<double> data;
    bool load(const QByteArray& b){
        auto u32=[&](int i){return qFromLittleEndian<quint32>(b.constData()+i);};
        auto u16=[&](int i){return qFromLittleEndian<quint16>(b.constData()+i);};
        if(b.left(4)!="RIFF"||b.mid(8,4)!="WAVE")return false;
        int start=0,len=0,ch=0,hz=0;
        for(qint64 i=12;i+8<=b.size();){
            qint64 size=u32(i+4);
            if(i+8+size>b.size())return false;
            if(b.mid(i,4)=="fmt "&&size>=16){
                if(u16(i+8)!=1||u16(i+22)!=16)return false;
                ch=u16(i+10);hz=u32(i+12);
            }else if(b.mid(i,4)=="data"){start=i+8;len=size;}
            i+=8+size+(size%2);
        }
        if(ch<1||ch>32||hz<=0||hz>768000||len<64*ch)return false;
        rate=hz;data.resize(len/(2*ch));
        for(int i=0;i<data.size();i++)data[i]=qFromLittleEndian<qint16>(b.constData()+start+i*2*ch)/32768.;
        return true;
    }
    QVector<double> fft(int from,int n,double& peak,double& rms) const {
        cv::Mat in=cv::Mat::zeros(n,1,CV_64F),out;
        int count=qMin(n,data.size()-from);
        rms=0;
        for(int i=0;i<count;i++){
            double v=data[from+i];
            rms+=v*v;
            in.at<double>(i)=v*(0.5-0.5*std::cos(6.283185307*i/(count-1)));
        }
        rms=std::sqrt(rms/count);
        cv::dft(in,out,cv::DFT_COMPLEX_OUTPUT);
        QVector<double> bins(n/2+1);
        int k=0;
        for(int i=0;i<bins.size();i++){
            auto v=out.at<cv::Vec2d>(i);
            bins[i]=20*std::log10(std::max(1e-6,cv::norm(v)*(i==0||i==n/2?2.:4.)/(count-1)));
            if(i&&bins[i]>-120&&(k==0||bins[i]>bins[k]))k=i;
        }
        peak=double(k)*rate/n;
        return bins;
    }
};
inline QStringList steps(QString s){
    return s.split(QRegularExpression("[,，、>→\\s]+"),QString::SkipEmptyParts);
}
// Match repeated step names by occurrence; compare order among matched steps.
inline QStringList audit(QStringList spec,QStringList actual){
    QStringList issues;QSet<int> used;int last=-1;
    if(spec.empty())return {"请先输入标准步骤"};
    for(int j=0;j<actual.size();j++){
        int i=-1;
        do{i=spec.indexOf(actual[j],i+1);}while(i>=0&&used.contains(i));
        QString error;
        if(i<0)error=spec.contains(actual[j])?"重复":"额外";
        else{
            if(i<last)error="乱序";
            used.insert(i);last=qMax(last,i);
        }
        if(!error.isEmpty())issues<<QString("实测第 %1 步  ·  %2  ·  %3").arg(j+1).arg(error,actual[j]);
    }
    for(int i=0;i<spec.size();i++)if(!used.contains(i))issues<<QString("标准第 %1 步  ·  漏步  ·  %2").arg(i+1).arg(spec[i]);
    return issues;
}
