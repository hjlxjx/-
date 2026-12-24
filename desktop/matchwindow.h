#pragma once
#include "matcher.h"
#include <QtWidgets>
#include <memory>
#include <QtConcurrent/QtConcurrentRun>

struct MatchCanvas:QWidget {
    QImage image;
    std::function<void(QPainter&,double)> overlay;
    QPoint first{-1,-1};
    QRect selection;
    QPointF offset,grabPoint;
    bool panning=false,panMoved=false,canSelect=true;
    QPoint panStart;
    std::function<void(QPoint)> templateMenu;
    double zoom=1;
    std::function<void(QRect)> selected;
    QLabel *readout=new QLabel;
    MatchCanvas(){
        setMinimumSize(350,260);setCursor(Qt::CrossCursor);setMouseTracking(true);
        setSizePolicy(QSizePolicy::Expanding,QSizePolicy::Expanding);
    }
    double fitScale()const{
        return image.isNull()?1.:std::min(double(width())/image.width(),double(height())/image.height());
    }
    QRectF target()const{
        QSizeF s=QSizeF(image.size())*(fitScale()*zoom);
        return QRectF(QPointF(width()-s.width(),height()-s.height())*.5+offset,s);
    }
    void clamp(){
        const auto size=target().size();
        double x=qMax(0.,(size.width()+width())/2.-24.),y=qMax(0.,(size.height()+height())/2.-24.);
        offset={qBound(-x,offset.x(),x),qBound(-y,offset.y(),y)};
        update();
    }
    void describe(QPoint pt={-1,-1}){
        if(image.isNull())return;
        QString s=QString("%1%    %2 × %3").arg(fitScale()*zoom*100,0,'f',1).arg(image.width()).arg(image.height());
        if(pt.x()>=0)s+=QString("    X %1   Y %2").arg(pt.x()).arg(pt.y());
        if(!selection.isEmpty())s+=QString("    ROI   X %1   Y %2    W %3   H %4").arg(selection.x()).arg(selection.y()).arg(selection.width()).arg(selection.height());
        readout->setText(s);
    }
    void reset(){zoom=1;offset={};first={-1,-1};panning=false;setCursor(Qt::CrossCursor);describe();update();}
    void magnify(double factor,QPointF at){
        if(image.isNull())return;
        auto next=qBound(std::min(1.,1./fitScale()),zoom*factor,std::max(1.,128./fitScale()));
        auto focus=at-QPointF(width(),height())*.5;
        offset=focus-(focus-offset)*next/zoom;zoom=next;
        clamp();describe(point(at));
    }
    void resizeEvent(QResizeEvent*)override{clamp();describe();}
    QPoint point(QPointF p)const{
        if(image.isNull())return {-1,-1};
        auto v=(p-target().topLeft())/(fitScale()*zoom);
        return {qBound(0,int(std::floor(v.x())),image.width()-1),qBound(0,int(std::floor(v.y())),image.height()-1)};
    }
    void wheelEvent(QWheelEvent* e)override{
        magnify(std::pow(1.35,e->angleDelta().y()/120.),e->posF());e->accept();
    }
    void mousePressEvent(QMouseEvent* e)override{
        if(image.isNull())return;
        if(e->button()==Qt::MiddleButton||e->button()==Qt::RightButton){
            panning=true;panMoved=false;panStart=e->pos();grabPoint=e->localPos();setCursor(Qt::ClosedHandCursor);return;
        }
        if(!canSelect||e->button()!=Qt::LeftButton||!target().contains(e->localPos()))return;
        first=point(e->localPos());selection={};update();
    }
    void mouseMoveEvent(QMouseEvent* e)override{
        if(image.isNull())return;
        if(panning){if((e->pos()-panStart).manhattanLength()>3)panMoved=true;offset+=e->localPos()-grabPoint;grabPoint=e->localPos();clamp();}
        auto pt=point(e->localPos());
        if(!panning&&first.x()>=0){
            selection=QRect(first,pt).normalized();update();
        }
        describe(pt);
    }
    void mouseReleaseEvent(QMouseEvent* e)override{
        if(e->button()!=Qt::LeftButton){
            bool menu=e->button()==Qt::RightButton&&panning&&!panMoved&&(e->pos()-panStart).manhattanLength()<=3;
            panning=false;setCursor(Qt::CrossCursor);
            if(menu&&templateMenu)templateMenu(e->globalPos());
            return;
        }
        if(first.x()<0)return;
        mouseMoveEvent(e);first={-1,-1};selected(selection);describe();update();
    }
    void paintEvent(QPaintEvent*)override{
        QPainter g(this);g.fillRect(rect(),QColor("#0c1119"));
        if(image.isNull())return;
        double k=fitScale()*zoom;
        g.setRenderHint(QPainter::SmoothPixmapTransform,k<1.);
        auto r=target(),visible=r.intersected(rect());
        QRectF src((visible.topLeft()-r.topLeft())/k,visible.size()/k);
        g.drawImage(visible,image,src);
        if(k>=10){
            g.setPen(QColor(175,197,222,85));
            for(int i=int(src.left());i<=src.right();i++)g.drawLine(QPointF(r.left()+i*k,visible.top()),QPointF(r.left()+i*k,visible.bottom()));
            for(int j=int(src.top());j<=src.bottom();j++)g.drawLine(QPointF(visible.left(),r.top()+j*k),QPointF(visible.right(),r.top()+j*k));
        }
        if(first.x()<0&&overlay){
            g.save();g.setClipRect(visible);g.translate(r.topLeft());g.scale(k,k);
            overlay(g,1.7/k);g.restore();
        }
        if((first.x()>=0||!overlay)&&!selection.isEmpty()){
            g.setPen(QPen(QColor("#ffd178"),2,Qt::DashLine));
            g.drawRect(QRectF(r.topLeft()+QPointF(selection.topLeft())*k,QSizeF(selection.size())*k));
        }
    }
};

// Mask bytes are lookup indices. 0 draws a translucent red overlay and
// 255 draws nothing. Editing the mask never paints into the source template.
inline QImage templateMask(QSize size){
    QImage mask(size,QImage::Format_Indexed8);
    mask.setColorTable(QVector<QRgb>(256,qRgba(0,0,0,0)));
    mask.setColor(0,qRgba(255,42,58,155));mask.fill(255);
    return mask;
}
inline cv::Mat maskView(QImage& mask){
    return cv::Mat(mask.height(),mask.width(),CV_8UC1,mask.bits(),mask.bytesPerLine());
}
struct EraserCanvas:MatchCanvas {
    QImage mask;
    QVector<QImage> history;
    int diameter=24;
    bool drawing=false,restore=false;
    QPoint last,cursorPoint{-1,-1};
    std::function<void()> changed;
    EraserCanvas(const QImage& src,const QImage& current){
        image=src;mask=current;
    }
    void snapshot(){
        if(history.size()>=10)history.removeFirst();
        history.append(mask);
    }
    void undo(){
        if(history.isEmpty())return;
        drawing=false;mask=history.takeLast();update();changed();
    }
    void clearMask(){
        drawing=false;snapshot();mask.fill(255);update();changed();
    }
    void stroke(QPoint next){
        auto data=maskView(mask);
        cv::line(data,{last.x(),last.y()},{next.x(),next.y()},cv::Scalar(restore?255:0),
                 diameter==1?1:std::max(1,diameter-1),cv::LINE_8);
        last=next;update();
    }
    void mousePressEvent(QMouseEvent* e) override {
        if(e->button()!=Qt::LeftButton){MatchCanvas::mousePressEvent(e);return;}
        if(panning||!target().contains(e->localPos()))return;
        snapshot();drawing=true;cursorPoint=e->pos();last=point(e->localPos());stroke(last);changed();
    }
    void mouseMoveEvent(QMouseEvent* e) override {
        MatchCanvas::mouseMoveEvent(e);cursorPoint=e->pos();
        if(drawing&&!panning&&target().contains(e->localPos()))stroke(point(e->localPos()));
        update();
    }
    void mouseReleaseEvent(QMouseEvent* e) override {
        if(e->button()!=Qt::LeftButton){MatchCanvas::mouseReleaseEvent(e);return;}
        if(drawing&&target().contains(e->localPos()))stroke(point(e->localPos()));
        drawing=false;changed();
    }
    void leaveEvent(QEvent*) override {cursorPoint={-1,-1};update();}
    void paintEvent(QPaintEvent* ev) override {
        MatchCanvas::paintEvent(ev);
        QPainter g(this);const auto r=target(),visible=r.intersected(rect());
        const double k=fitScale()*zoom;
        g.drawImage(visible,mask,QRectF((visible.topLeft()-r.topLeft())/k,visible.size()/k));
        if(!panning&&cursorPoint.x()>=0&&r.contains(cursorPoint)){
            g.setRenderHint(QPainter::Antialiasing);
            auto rad=qMax(1.,diameter*k*.5);
            g.setPen(QPen(Qt::black,3));g.drawEllipse(QPointF(cursorPoint),rad,rad);
            g.setPen(QPen(restore?QColor("#53ffd9"):QColor("#ffffff"),1.4));
            g.drawEllipse(QPointF(cursorPoint),rad,rad);
        }
    }
};
struct EraserDialog:QDialog {
    EraserCanvas* view;
    QSpinBox* brush;
    QPushButton *undoButton,*apply;
    QLabel* message=new QLabel;
    EraserDialog(QWidget* parent,const QImage& image,const QImage& mask):QDialog(parent){
        setWindowTitle("橡皮擦   /   编辑模板有效区域");resize(940,700);
        auto col=new QVBoxLayout(this);auto tools=new QHBoxLayout;col->addLayout(tools);
        view=new EraserCanvas(image,mask);
        tools->addWidget(new QLabel("直径  px"));
        brush=number(1,qMin(1024,qMax(image.width(),image.height())),24);
        view->diameter=brush->value();tools->addWidget(brush);
        connect(brush,qOverload<int>(&QSpinBox::valueChanged),this,[this](int n){view->diameter=n;view->update();});
        auto restore=new QCheckBox("恢复笔");tools->addWidget(restore);
        connect(restore,&QCheckBox::toggled,this,[this](bool on){view->restore=on;view->update();});
        undoButton=button("撤销",[this]{view->undo();});undoButton->setShortcut(QKeySequence::Undo);
        tools->addWidget(undoButton);tools->addWidget(button("全部恢复",[this]{view->clearMask();}));
        tools->addStretch();
        tools->addWidget(button("放大",[this]{view->magnify(1.5,view->rect().center());}));
        tools->addWidget(button("缩小",[this]{view->magnify(1./1.5,view->rect().center());}));
        tools->addWidget(button("适应窗口",[this]{view->reset();}));
        col->addWidget(new QLabel("左键涂抹，红色区域不参与匹配。滚轮缩放，右键或中键拖动。Ctrl+Z 撤销。"));
        col->addWidget(view,1);col->addWidget(view->readout);
        auto bar=new QHBoxLayout;col->addLayout(bar);bar->addWidget(message,1);
        bar->addWidget(button("取消",[this]{reject();}));
        apply=button("完成",[this]{if(apply->isEnabled())accept();});apply->setObjectName("primary");bar->addWidget(apply);
        view->changed=[this]{
            undoButton->setEnabled(!view->history.isEmpty());
            const int valid=cv::countNonZero(maskView(view->mask));
            apply->setEnabled(valid>=8);
            message->setText(valid<8?"有效区域太少，请撤销或恢复部分区域":
                QString("有效区域 %1%").arg(100.*valid/view->mask.width()/view->mask.height(),0,'f',1));
        };
        view->reset();view->changed();
    }
};

// The window and the running worker own one cache per immutable search image.
// The watcher's last result must not retain the full image after switching files.
struct MatchFrame {
    explicit MatchFrame(qint64 id):key(id){}
    const qint64 key;
    cv::Mat gray;
    vl::FramePyramid pyramid;

    // Only the shape matcher consumes a full-frame pyramid. A tiled search
    // generates its own patch pyramids, so skip the extra full-frame allocation.
    bool needsPyramid(const cv::Mat& tile,const vl::Options& o)const{
        const size_t n=gray.total();
        if(o.mode!=0||n<=32000||std::min(gray.rows,gray.cols)<20)return false;
        const int shortSide=std::min(tile.rows,tile.cols);
        const int minSide=vl::shapePyramidLimit(shortSide,n,o.scaleRange);
        if(shortSide<minSide)return false;
        // Mirrors the full-frame decision in vl::search.
        int factor=1;
        while(shortSide/factor>=minSide)factor*=2;
        const int step=std::clamp(factor*352,352,8192);
        return (n<=size_t(factor)*factor*1450000)
            ||n<=size_t(step)*step*2||std::max(gray.cols,gray.rows)<=step;
    }
};
struct MatchJob {
    QImage thumbnail;
    vl::Result result;
    QString error;
    std::weak_ptr<MatchFrame> frame;
    bool reusedGray=false,usedPyramid=false,reusedPyramid=false;
    qint64 ms=0,prepare=0;
};
struct MatchWindow:QDialog {
    QImage model,validMask;
    QPushButton* eraser=nullptr;
    std::shared_ptr<MatchFrame> cachedFrame;
    MatchCanvas* canvas=new MatchCanvas;
    QLabel *preview=new QLabel,*status=new QLabel;
    QPlainTextEdit* report=new QPlainTextEdit;
    QComboBox* mode=choices({"形状 · 边缘方向","灰度 · ZNCC","像素 · 均方根差"});
    QSpinBox *angle=number(0,180,30),*scale=number(0,50,0),*minScore=number(1,100,65),
        *maxCount=number(1,10,1),*contrast=number(1,255,18);
    QCheckBox *invert=new QCheckBox("允许极性反转");
    QFutureWatcher<MatchJob> watcher;
    QWidget *controls=new QWidget;
    QPushButton* run=nullptr;
    struct BatchEntry {
        QString path;
        QPixmap thumbnail;
        std::shared_ptr<MatchJob> job;
    };
    QVector<BatchEntry> entries;
    QListWidget* strip=new QListWidget;
    QLabel* progress=new QLabel;
    QPushButton *startAll=nullptr,*stopAll=nullptr,*openSearch=nullptr,*openTemplate=nullptr;
    QFutureWatcher<MatchJob> batchWatcher;
    bool batchActive=false,stopRequested=false;
    int batchIndex=-1,thumbIndex=0;
    QTimer thumbnails;
    bool singleActive=false;
    explicit MatchWindow(QWidget* parent):QDialog(parent){
        setWindowTitle("VisionLab   /   模板匹配");resize(1130,770);
        auto root=new QHBoxLayout(this);auto col=new QVBoxLayout;root->addLayout(col,1);
        auto tools=new QHBoxLayout;col->addLayout(tools);
        openSearch=button("打开搜索图 · 多选",[this]{choose(false);});tools->addWidget(openSearch);
        openTemplate=button("导入模板",[this]{choose(true);});tools->addWidget(openTemplate);
        tools->addWidget(button("保存模板",[this]{save(templatePng(),"template.png");}));
        tools->addWidget(button("导出结果",[this]{exportResult();}));
        tools->addStretch();
        tools->addWidget(button("1:1",[this]{canvas->magnify(1./(canvas->fitScale()*canvas->zoom),QPointF(canvas->rect().center()));}));
        tools->addWidget(button("适应窗口",[this]{canvas->reset();}));
        col->addWidget(new QLabel("滚轮缩放  ·  右键或中键平移  ·  左键框选模板  ·  切换搜索图保留模板，顺时针为正"));
        col->addWidget(canvas,1);col->addWidget(canvas->readout);col->addWidget(status);
        auto queue=new QHBoxLayout;col->addLayout(queue);
        startAll=button("批量匹配",[this]{startBatch();});
        stopAll=button("停止",[this]{stopBatch();});
        startAll->setEnabled(false);stopAll->setEnabled(false);
        startAll->setToolTip("按列表顺序处理全部搜索图");
        stopAll->setToolTip("完成当前图后停止，保留已完成结果");
        queue->addWidget(startAll);queue->addWidget(stopAll);queue->addWidget(progress,1);
        strip->setFlow(QListView::LeftToRight);strip->setViewMode(QListView::IconMode);
        strip->setMovement(QListView::Static);strip->setWrapping(false);strip->setSpacing(3);
        strip->setIconSize({80,54});strip->setGridSize({112,80});strip->setFixedHeight(108);
        strip->setHorizontalScrollMode(QAbstractItemView::ScrollPerPixel);
        strip->setVerticalScrollBarPolicy(Qt::ScrollBarAlwaysOff);
        strip->setStyleSheet("QListWidget{border:1px solid #304057;border-radius:4px;background:#101824} QListWidget::item:selected{background:#31465c;color:#fff} QListWidget::item{padding:2px;font-size:12px}");
        strip->hide();col->addWidget(strip);
        connect(strip,&QListWidget::currentRowChanged,this,[this](int row){selectFile(row);});
        connect(&batchWatcher,&QFutureWatcher<MatchJob>::finished,this,[this]{completeBatchFrame();});
        // Decode previews lazily, never retaining all full-resolution images in RAM.
        thumbnails.setInterval(10);
        connect(&thumbnails,&QTimer::timeout,this,[this]{
            if(batchActive||singleActive)return;
            if(thumbIndex>=entries.size()){thumbnails.stop();return;}
            auto& e=entries[thumbIndex];
            if(e.thumbnail.isNull()&&!e.job){
                QImageReader reader(e.path);reader.setAutoTransform(true);
                auto sz=reader.size();
                if(sz.isValid())reader.setScaledSize(sz.scaled(80,54,Qt::KeepAspectRatio));
                e.thumbnail=QPixmap::fromImage(reader.read().scaled(80,54,Qt::KeepAspectRatio,Qt::SmoothTransformation));
                paintEntry(thumbIndex);
            }
            ++thumbIndex;
        });
        auto side=new QVBoxLayout;root->addLayout(side);
        controls->setFixedWidth(310);side->addWidget(controls);
        auto form=new QFormLayout(controls);
        preview->setAlignment(Qt::AlignCenter);preview->setFixedHeight(96);
        form->addRow(preview);
        eraser=button("橡皮擦   ·   忽略模板区域",[this]{editTemplate();});
        eraser->setEnabled(false);form->addRow(eraser);
        auto menu=new QMenu(this);
        menu->addAction("橡皮擦",[this]{editTemplate();});
        canvas->templateMenu=[this,menu](QPoint pos){if(!model.isNull())menu->popup(pos);};
        preview->setContextMenuPolicy(Qt::CustomContextMenu);
        preview->setToolTip("右键使用橡皮擦");
        connect(preview,&QWidget::customContextMenuRequested,this,[this](QPoint p){
            canvas->templateMenu(preview->mapToGlobal(p));
        });
        form->addRow("匹配算法",mode);form->addRow("角度 ± °",angle);form->addRow("尺度 ± %",scale);
        form->addRow("最低分 %",minScore);form->addRow("最多目标",maxCount);form->addRow("边缘阈值",contrast);
        form->addRow(invert);
        run=button("开始匹配",[this]{search();});run->setObjectName("primary");form->addRow(run);
        side->addWidget(new QLabel("中心 X / Y    ·    角度    ·    尺度    ·    分数"));
        report->setReadOnly(true);report->setMinimumHeight(75);side->addWidget(report,1);
        canvas->selected=[this](QRect r){
            if(r.width()<12||r.height()<12){canvas->selection={};status->setText("选区过小，仍使用原模板");return;}
            if(qint64(r.width())*r.height()>4000000){canvas->selection={};status->setText("模板面积最多 400 万像素，请缩小选区");return;}
            useTemplate(canvas->image.copy(r));
        };
        connect(mode,qOverload<int>(&QComboBox::currentIndexChanged),this,[this](int i){
            contrast->setEnabled(i==0);invert->setEnabled(i!=2);minScore->setValue(i==2?90:i==1?82:65);clearResult();
        });
        for(auto n:{angle,scale,minScore,maxCount,contrast})connect(n,qOverload<int>(&QSpinBox::valueChanged),this,[this]{clearResult();});
        connect(invert,&QCheckBox::toggled,this,[this]{clearResult();});
        connect(&watcher,&QFutureWatcher<MatchJob>::finished,this,[this]{finish(watcher.result());});
    }
    void clearView(){
        canvas->overlay={};canvas->update();report->clear();
        status->setText("等待匹配");
    }
    void clearResult(){
        clearView();
        for(int i=0;i<entries.size();i++){
            if(!entries[i].job)continue;
            entries[i].job.reset();paintEntry(i);
        }
        progress->setText(entries.isEmpty()?"打开搜索图可多选":QString("共 %1 张   ·   点击缩略图可切换").arg(entries.size()));
        startAll->setEnabled(!batchActive&&!singleActive&&!entries.isEmpty()&&!model.isNull());
    }
    void resetFiles(){
        thumbnails.stop();thumbIndex=0;
        QSignalBlocker silent(strip);
        entries.clear();strip->clear();strip->hide();
    }
    void paintEntry(int i){
        auto& e=entries[i];
        QString name="待匹配";QColor color("#66788e");
        if(batchActive&&batchIndex==i&&!e.job){name="匹配中";color=QColor("#56b3ff");}
        if(e.job){
            if(!e.job->error.isEmpty()){name="错误";color=QColor("#ffbc55");}
            else if(e.job->result.hits.empty()){name="未命中";color=QColor("#ff6778");}
            else{name=QString("命中 %1").arg(int(e.job->result.hits.size()));color=QColor("#45e7ae");}
        }
        QPixmap tile(80,54);tile.fill(QColor("#0a101a"));
        QPainter p(&tile);
        if(!e.thumbnail.isNull())p.drawPixmap((80-e.thumbnail.width())/2,(54-e.thumbnail.height())/2,e.thumbnail);
        p.setPen(QPen(color,3));p.drawRect(1,1,77,51);p.end();
        auto item=strip->item(i);
        item->setIcon(QIcon(tile));item->setText(QString("%1  %2").arg(i+1).arg(name));
        item->setToolTip(e.path+(e.job&&!e.job->error.isEmpty()?"\n"+e.job->error:QString()));
        item->setForeground(color);
    }
    void openFiles(const QStringList& paths){
        if(paths.isEmpty()||batchActive||singleActive)return;
        resetFiles();entries.reserve(paths.size());
        {
            QSignalBlocker silent(strip);
            for(const auto& path:paths){
                BatchEntry e;e.path=path;
                entries.push_back(e);
                strip->addItem(new QListWidgetItem);
                paintEntry(entries.size()-1);
            }
            strip->setCurrentRow(0);
        }
        strip->show();clearResult();selectFile(0);thumbnails.start();
    }
    static QImage readScene(const QString& path){
        QImageReader reader(path);reader.setAutoTransform(true);
        return reader.read().convertToFormat(QImage::Format_RGB888);
    }
    void selectFile(int row){
        if(row<0||row>=entries.size())return;
        auto& e=entries[row];
        auto img=readScene(e.path);
        clearView();cachedFrame.reset();
        canvas->image=img;canvas->selection={};canvas->reset();canvas->readout->clear();
        if(img.isNull()){
            if(!e.job){e.job=std::make_shared<MatchJob>();e.job->error="搜索图读取失败";paintEntry(row);}
            status->setText("搜索图读取失败");return;
        }
        canvas->describe();canvas->readout->setToolTip(e.path);
        if(e.thumbnail.isNull()){
            e.thumbnail=QPixmap::fromImage(img.scaled(80,54,Qt::KeepAspectRatio,Qt::SmoothTransformation));
            paintEntry(row);
        }
        if(e.job)display(*e.job);
        else status->setText(QString("%1 / %2   ·   %3").arg(row+1).arg(entries.size()).arg(QFileInfo(e.path).fileName()));
    }

    void setImage(QImage img,bool demo=false){
        if(batchActive||singleActive)return;
        resetFiles();
        if(cachedFrame&&cachedFrame->key!=img.cacheKey())cachedFrame.reset();
        canvas->image=img;canvas->selection={};canvas->reset();clearResult();
        if(model.isNull()&&demo){
            canvas->selection={84,70,432,440};useTemplate(img.copy(canvas->selection));
        }else if(model.isNull())status->setText("请在左侧图像上框选目标，或导入模板");
    }
    void updateTemplate(){
        QImage shown=model.convertToFormat(QImage::Format_RGB32);
        QPainter painter(&shown);painter.drawImage(0,0,validMask);painter.end();
        preview->setPixmap(QPixmap::fromImage(shown).scaled(272,94,Qt::KeepAspectRatio,Qt::SmoothTransformation));
        canvas->describe();eraser->setEnabled(true);clearResult();
        int valid=cv::countNonZero(maskView(validMask));
        status->setText(QString("模板  %1 × %2 px   ·   有效 %3%   ·   右键编辑").arg(model.width()).arg(model.height())
                        .arg(100.*valid/model.width()/model.height(),0,'f',1));
    }
    void useTemplate(QImage img){
        if(img.isNull()||qint64(img.width())*img.height()>4000000){status->setText("无效模板或超过 400 万像素");return;}
        auto mask=templateMask(img.size());
        if(img.hasAlphaChannel()){
            img=img.convertToFormat(QImage::Format_RGBA8888);
            for(int y=0;y<img.height();y++){
                auto src=img.scanLine(y);auto dst=mask.scanLine(y);
                for(int x=0;x<img.width();x++){dst[x]=src[4*x+3]?255:0;src[4*x+3]=255;}
            }
            if(cv::countNonZero(maskView(mask))<8){status->setText("模板有效区域太少，已保留原模板");return;}
            img=img.convertToFormat(QImage::Format_RGB888);
        }
        model=img;validMask=mask;updateTemplate();
    }
    QImage templatePng() const {
        if(model.isNull())return {};
        auto rgba=model.convertToFormat(QImage::Format_RGBA8888);
        for(int y=0;y<rgba.height();y++){
            auto dst=rgba.scanLine(y);auto src=validMask.constScanLine(y);
            for(int x=0;x<rgba.width();x++)dst[4*x+3]=src[x];
        }
        return rgba;
    }
    void editTemplate(){
        if(model.isNull()||batchActive||singleActive)return;
        EraserDialog editor(this,model,validMask);
        if(editor.exec()==QDialog::Accepted){validMask=editor.view->mask;updateTemplate();}
    }
    cv::Mat matchMask(){
        auto view=maskView(validMask);
        if(size_t(cv::countNonZero(view))==view.total())return {};
        return view.clone();
    }
    void choose(bool isTemplate){
        if(!isTemplate){openFiles(QFileDialog::getOpenFileNames(this,"选择搜索图，可多选",{},"Images (*.png *.jpg *.jpeg *.bmp)"));return;}
        auto path=QFileDialog::getOpenFileName(this,"选择图片",{},"Images (*.png *.jpg *.jpeg *.bmp)");
        if(path.isEmpty())return;
        QImageReader reader(path);reader.setAutoTransform(true);
        QSize sz=reader.size();
        if(isTemplate&&qint64(sz.width())*sz.height()>4000000){status->setText("图片过大，请先裁剪");return;}
        auto img=reader.read();
        if(img.isNull()){status->setText("图片读取失败");return;}
        if(isTemplate){canvas->selection={};useTemplate(img);}else setImage(img.convertToFormat(QImage::Format_RGB888));
    }
    void save(const QImage& img,QString name){
        if(img.isNull()){status->setText("请先建立模板或执行匹配");return;}
        auto f=QFileDialog::getSaveFileName(this,"保存",name,"PNG (*.png)");
        if(!f.isEmpty()&&!img.save(f,"PNG"))status->setText("保存失败");
    }
    static cv::Mat gray(QImage img){
        cv::Mat out;img=img.convertToFormat(QImage::Format_RGB888);
        cv::cvtColor(cv::Mat(img.height(),img.width(),CV_8UC3,const_cast<uchar*>(img.constBits()),img.bytesPerLine()),out,cv::COLOR_RGB2GRAY);
        return out;
    }
    vl::Options options(){
        vl::Options o;o.angle=angle->value();o.scaleRange=scale->value()/100.;o.count=maxCount->value();
        o.mask=matchMask();o.mode=mode->currentIndex();o.threshold=minScore->value()/100.;o.contrast=contrast->value();o.invert=invert->isChecked();
        return o;
    }
    void search(){
        if(watcher.isRunning()||singleActive||batchActive)return;
        if(model.isNull()){status->setText("请先建立模板");return;}
        if(canvas->image.isNull()){status->setText("搜索图读取失败");return;}
        auto o=options();
        const QImage img=canvas->image,tile=model;
        if(!cachedFrame||cachedFrame->key!=img.cacheKey())
            cachedFrame=std::make_shared<MatchFrame>(img.cacheKey());
        auto frame=cachedFrame;
        clearView();singleActive=true;setEnabled(false);status->setText("正在匹配…");
        watcher.setFuture(QtConcurrent::run([img,tile,o,frame]{return evaluate(img,tile,o,frame);}));
    }
    void setBatchState(bool active){
        batchActive=active;
        controls->setEnabled(!active);openSearch->setEnabled(!active);openTemplate->setEnabled(!active);
        startAll->setEnabled(!active&&!entries.isEmpty()&&!model.isNull());stopAll->setEnabled(active);
        canvas->canSelect=!active;
    }
    vl::Options batchOptions;
    void startBatch(){
        if(batchActive||singleActive||entries.isEmpty())return;
        if(model.isNull()){status->setText("请先建立模板");return;}
        batchOptions=options();clearResult();stopRequested=false;
        batchIndex=0;setBatchState(true);nextBatchFrame();
    }
    void stopBatch(){
        if(!batchActive)return;
        stopRequested=true;stopAll->setEnabled(false);progress->setText("正在停止，等待当前图片处理完成…");
    }
    void reject() override {
        if(batchActive){stopBatch();return;}
        if(!singleActive)QDialog::reject();
    }
    void nextBatchFrame(){
        const int index=batchIndex;
        const auto path=entries[index].path;
        const auto tile=model;const auto o=batchOptions;
        progress->setText(QString("正在匹配 %1 / %2").arg(index+1).arg(entries.size()));
        paintEntry(index);
        batchWatcher.setFuture(QtConcurrent::run([path,tile,o]{
            try{
                QImage image=readScene(path);
                if(image.isNull()){MatchJob job;job.error="搜索图读取失败";return job;}
                auto frame=std::make_shared<MatchFrame>(image.cacheKey());
                auto job=evaluate(image,tile,o,frame);
                job.thumbnail=image.scaled(80,54,Qt::KeepAspectRatio,Qt::SmoothTransformation);
                return job;
            }catch(const std::exception& ex){
                MatchJob job;job.error=QString::fromUtf8(ex.what());return job;
            }
        }));
    }
    void completeBatchFrame(){
        if(!batchActive||batchIndex<0||batchIndex>=entries.size())return;
        auto& e=entries[batchIndex];
        e.job=std::make_shared<MatchJob>(batchWatcher.result());
        if(!e.job->thumbnail.isNull()){
            e.thumbnail=QPixmap::fromImage(e.job->thumbnail);
            e.job->thumbnail={};
        }
        paintEntry(batchIndex);
        if(batchIndex==strip->currentRow()){
            clearView();display(*e.job);
        }
        ++batchIndex;
        if(!stopRequested&&batchIndex<entries.size()){nextBatchFrame();return;}
        int hit=0,miss=0,err=0;
        for(int i=0;i<batchIndex;i++){
            const auto& job=*entries[i].job;
            if(!job.error.isEmpty())++err;else if(job.result.hits.empty())++miss;else ++hit;
        }
        setBatchState(false);
        progress->setText(QString("%1  %2/%3   命中 %4   未命中 %5   错误 %6")
            .arg(stopRequested?"已停止":"已完成").arg(batchIndex).arg(entries.size()).arg(hit).arg(miss).arg(err));
        batchIndex=-1;
    }
    static MatchJob evaluate(const QImage& img,const QImage& tile,const vl::Options& o,const std::shared_ptr<MatchFrame>& frame){
            MatchJob job;job.frame=frame;
            QElapsedTimer timer;timer.start();
            try{
                job.reusedGray=!frame->gray.empty();
                if(!job.reusedGray)frame->gray=gray(img);
                auto tpl=gray(tile);
                auto options=o;
                if(frame->needsPyramid(tpl,o)){
                    job.usedPyramid=true;
                    job.reusedPyramid=!frame->pyramid.levels.empty();
                    if(!job.reusedPyramid){
                        // Publish only complete levels if an allocation fails.
                        vl::FramePyramid prepared;
                        prepared.prepare(frame->gray);
                        frame->pyramid=std::move(prepared);
                    }
                    options.prepared=&frame->pyramid;
                }
                job.prepare=timer.restart();
                job.result=vl::search(frame->gray,tpl,options);
            }
            catch(const std::exception& e){job.error=QString::fromUtf8(e.what());}
            job.ms=timer.elapsed();return job;
    }
    void exportResult(){
        if(!canvas->overlay){status->setText("请先执行匹配");return;}
        auto out=canvas->image.copy();
        if(out.isNull()){status->setText("内存不足，无法导出");return;}
        QPainter p(&out);canvas->overlay(p,qMax(1.,out.width()/1200.));p.end();
        save(out,"found.png");
    }
    void finish(const MatchJob& job){
        singleActive=false;setEnabled(true);
        if(!cachedFrame||job.frame.lock()!=cachedFrame||cachedFrame->key!=canvas->image.cacheKey())return;
        int row=strip->currentRow();
        if(row>=0&&row<entries.size()){entries[row].job=std::make_shared<MatchJob>(job);paintEntry(row);}
        display(job);
    }
    void display(const MatchJob& job){
        if(!job.error.isEmpty()){status->setText(job.error);return;}
        canvas->overlay=[this,result=job.result](QPainter& p,double weight){
        p.setRenderHint(QPainter::Antialiasing);
        int num=0;
        for(auto hit:result.hits){
            p.save();p.translate(hit.x+.5,hit.y+.5);p.rotate(hit.a);p.scale(hit.s,hit.s);
            p.setPen(QPen(QColor("#48ffd7"),weight/hit.s));
            p.drawRect(QRectF(-model.width()*.5,-model.height()*.5,model.width(),model.height()));
            for(auto pt:result.outline)p.drawPoint(QPointF(pt.x,pt.y));
            p.setPen(QPen(QColor("#ffce65"),weight/hit.s));p.drawLine(0,0,model.width()/3,0);p.drawLine(0,-6,0,6);
            p.restore();
            auto font=p.font();font.setPixelSize(qMax(1,int(9*weight)));font.setBold(true);p.setFont(font);
            p.setPen(QColor("#ffce65"));p.drawText(QPointF(hit.x+3*weight,hit.y-4*weight),QString::number(++num));
        }
        };
        int num=0;
        for(auto hit:job.result.hits){
            ++num;
            report->appendPlainText(QString("%1   %2 / %3   %4°   ×%5   %6").arg(num).arg(hit.x,0,'f',2).arg(hit.y,0,'f',2).arg(hit.a,0,'f',2).arg(hit.s,0,'f',3).arg(hit.score,0,'f',3));
        }
        QString source=job.reusedGray?"复用灰度":"新建灰度";
        if(job.usedPyramid)source+=job.reusedPyramid?"，复用金字塔":"，新建金字塔";
        status->setText(QString("找到 %1 个目标   ·   计算 %2 ms   ·   准备 %3 ms   ·   %4")
            .arg(num).arg(job.ms).arg(job.prepare).arg(source));canvas->update();
    }
};
