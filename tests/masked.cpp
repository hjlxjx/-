// Regression for template-space masks. The target is copied to integer offsets
// so the exact expected center is known even for an even-sized template.
#include "../desktop/matcher.h"
#include <cstdio>
#include <stdexcept>

namespace {
constexpr int side=128, left=112, top=72;
constexpr double cx=left+(side-1)*.5,cy=top+(side-1)*.5;
const cv::Rect hidden(44,40,48,48);

cv::Mat makeTile(){
    cv::Mat tile(side,side,CV_8UC1,cv::Scalar(26));
    cv::rectangle(tile,cv::Rect(10,12,105,100),cv::Scalar(197),-1);
    cv::circle(tile,{27,31},11,cv::Scalar(32),-1);
    cv::rectangle(tile,cv::Rect(97,33,24,29),cv::Scalar(26),-1);
    cv::rectangle(tile,cv::Rect(21,92,58,10),cv::Scalar(69),-1);
    // Strong alternating features make ignoring the mask detectable in all modes.
    for(int j=0;j<6;j++)for(int i=0;i<6;i++)
        cv::rectangle(tile,cv::Rect(hidden.x+8*i,hidden.y+8*j,8,8),
                      cv::Scalar((i+j)%2?246:8),-1);
    cv::GaussianBlur(tile,tile,{3,3},.7);
    return tile;
}
cv::Mat scene(const cv::Mat& target){
    cv::Mat image(288,384,CV_8UC1,cv::Scalar(26));
    target.copyTo(image(cv::Rect(left,top,side,side)));
    return image;
}
vl::Pose locate(const char* name,const cv::Mat& image,const cv::Mat& tile,const vl::Options& o){
    auto r=vl::search(image,tile,o);
    if(r.hits.size()!=1){
        std::fprintf(stderr,"%s: expected 1 hit, got %zu\n",name,r.hits.size());
        throw std::runtime_error("unexpected hit count");
    }
    const auto p=r.hits.front();
    std::printf("mode=%d %s x=%.4f y=%.4f score=%.6f\n",o.mode,name,p.x,p.y,p.score);
    if(!(std::hypot(p.x-cx,p.y-cy)<=.35 && std::abs(p.a)<1e-6 &&
         std::abs(p.s-1)<1e-6 && p.score>=o.threshold && p.score<=1.00001))
        throw std::runtime_error("incorrect pose or score");
    return p;
}
void run(int mode){
    const cv::Mat tile=makeTile(), original=scene(tile);
    cv::Mat changedTile=tile.clone(), changedScene=tile.clone();
    changedTile(hidden).setTo(cv::Scalar(17));
    changedScene(hidden).setTo(cv::Scalar(252));
    const cv::Mat changed=scene(changedScene);

    vl::Options o;o.mode=mode;o.angle=0;o.scaleRange=0;o.count=1;o.threshold=.80;
    locate("unmasked",original,tile,o);
    o.mask=cv::Mat(tile.size(),CV_8UC1,cv::Scalar(255));
    o.mask(hidden).setTo(0);
    const auto ref=locate("reference",original,tile,o);
    auto compare=[&](const char* name,const cv::Mat& img,const cv::Mat& model){
        const auto p=locate(name,img,model,o);
        if(std::hypot(p.x-ref.x,p.y-ref.y)>.15 || std::abs(p.score-ref.score)>.01)
            throw std::runtime_error("ignored pixels changed localization or score");
    };
    compare("template changed",original,changedTile);
    compare("scene changed",changed,tile);
    compare("both changed",changed,changedTile);
    o.mask.setTo(0);
    bool rejected=false;
    try{rejected=vl::search(original,tile,o).hits.empty();}
    catch(const cv::Exception&){throw;} // Do not count a failed OpenCV assertion as validation.
    catch(const std::invalid_argument&){rejected=true;}
    catch(const std::runtime_error&){rejected=true;}
    if(!rejected)throw std::runtime_error("all-zero mask returned a match");
}
}
int main(){
    int failures=0;
    for(int mode=0;mode<3;mode++){
        try{run(mode);std::printf("PASS mode=%d\n",mode);}
        catch(const std::exception& e){
            std::fprintf(stderr,"FAIL mode=%d: %s\n",mode,e.what());++failures;
        }
    }
    return failures;
}
