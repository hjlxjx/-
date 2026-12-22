#include "engines.h"

struct Viewer:QWidget{
    QImage img;
    double zoom=1;
    QPointF offset,anchor;
    std::function<void(QPoint,bool)> inspect;
    std::function<void(double,QPointF)> sync;
    Viewer(){setMouseTracking(true);setMinimumSize(180,180);setCursor(Qt::CrossCursor);}
    QRectF rectImg() const{
        if(img.isNull())return {};
        QSizeF s=QSizeF(img.size()).scaled(size(),Qt::KeepAspectRatio)*zoom;
        return {QPointF(width()-s.width(),height()-s.height())/2+offset,s};
    }
    void paintEvent(QPaintEvent*) override{
        QPainter p(this);p.fillRect(rect(),QColor("#0c1119"));
        p.setRenderHint(QPainter::SmoothPixmapTransform,rectImg().width()<img.width());
        p.drawImage(rectImg(),img);
    }
    void wheelEvent(QWheelEvent* e)override{
        double z=qBound(1.,zoom*(e->angleDelta().y()>0?1.25:.8),16.);
        sync(z,offset*z/zoom);
    }
    void mousePressEvent(QMouseEvent* e)override{
        anchor=e->pos();
        if(e->button()==Qt::RightButton)sync(1,{});
        else pixel(e->pos(),true);
    }
    void mouseMoveEvent(QMouseEvent* e)override{
        if(e->buttons()&Qt::LeftButton&&zoom>1){
            sync(zoom,offset+e->pos()-anchor);
            anchor=e->pos();
        }
        pixel(e->pos(),false);
    }
    void pixel(QPoint pt,bool click){
        auto r=rectImg();
        if(!img.isNull()&&r.contains(pt)){
            auto pos=((pt-r.topLeft())*img.width()/r.width());
            QPoint px(int(pos.x()),int(pos.y()));
            if(img.rect().contains(px))inspect(px,click);
        }
    }
};
struct Chart:QWidget{
    QVector<double> y;
    bool spectrum=false;
    Chart(){setMinimumHeight(100);setSizePolicy(QSizePolicy::Expanding,QSizePolicy::Expanding);}
    void paintEvent(QPaintEvent*) override{
        QPainter p(this);
        p.fillRect(rect(),QColor("#0e151f"));
        p.setPen(QColor("#243244"));
        for(int i=1;i<10;i++)p.drawLine(i*width()/10,0,i*width()/10,height());
        for(int i=1;i<4;i++)p.drawLine(0,i*height()/4,width(),i*height()/4);
        p.setPen(QColor(spectrum?"#ffb365":"#43debf"));
        for(int x=0;x<width()&&!y.empty();x++){
            int a=x*qint64(y.size())/width(),b=qMax(a+1,int((x+1)*qint64(y.size())/width()));
            auto range=std::minmax_element(y.begin()+a,y.begin()+b);
            auto py=[&](double u){return int(height()*(spectrum?qBound(0.,-u/110.,1.):(1-u)*.5));};
            p.drawLine(x,py(*range.second),x,spectrum?height():py(*range.first)+1);
        }
    }
};
QPushButton* button(QString text,std::function<void()> action){
    auto b=new QPushButton(text);
    QObject::connect(b,&QPushButton::clicked,b,action);
    return b;
}
QComboBox* choices(QStringList list){
    auto c=new QComboBox;c->addItems(list);return c;
}
QSpinBox* number(int min,int max,int val){
    auto n=new QSpinBox;n->setRange(min,max);n->setValue(val);return n;
}
struct Lab:QWidget{
    QTabWidget* tabs=new QTabWidget;
    Viewer *left=new Viewer,*right=new Viewer;
    QComboBox *files=new QComboBox,*space=choices({"HSV","RGB","灰度"}),*view=new QComboBox,
        *op=choices({"不处理","腐蚀","膨胀","开运算","闭运算","形态学梯度","顶帽","黑帽"}),
        *kernel=choices({"1 × 1","3 × 3","5 × 5","7 × 7","9 × 9","11 × 11","13 × 13","15 × 15"});
    QSpinBox *iterations=number(1,5,1),*opacity=number(0,100,55),*nums[6];
    QSlider* bars[6];
    QLabel *names[6],*info=new QLabel,*stats=new QLabel;
    QPushButton *tint,*sample;
    QWidget* rows[6];
    QImage original;
    cv::Mat rgb,src;
    Params p;
    Signal audio;
    bool busy=false;
    Lab(){
        setWindowTitle("VisionLab   /   工业算法工具箱");setWindowIcon(QIcon(":/icon.ico"));resize(1280,800);
        setAcceptDrops(true);
        auto root=new QVBoxLayout(this);root->setContentsMargins(18,10,18,14);
        auto top=new QHBoxLayout;
        auto logo=new QLabel("VisionLab");logo->setStyleSheet("font: bold 22px 'Segoe UI'; color:#4ce0c0");
        top->addWidget(logo);top->addWidget(new QLabel("   /   工业算法工具箱"));top->addStretch();
        top->addWidget(new QLabel("●   本地处理     ·     v0.1"));
        root->addLayout(top);root->addWidget(tabs);
        auto panel=new QWidget;tabs->addTab(panel,"  视觉调试  ");
        auto layout=new QHBoxLayout(panel);
        auto main=new QVBoxLayout;layout->addLayout(main,1);
        auto bar=new QHBoxLayout;main->addLayout(bar);
        auto open=button("＋  导入图片",[this]{addImages(QFileDialog::getOpenFileNames(this,"导入图片",{},"Images (*.png *.jpg *.jpeg *.bmp)"));});
        open->setObjectName("primary");bar->addWidget(open);
        for(int i=0;i<3;i++)files->addItem(QString("齿轮样图  0%1").arg(i+1),QString(":/sample%1.png").arg(i));
        files->setMinimumContentsLength(10);files->setSizeAdjustPolicy(QComboBox::AdjustToMinimumContentsLengthWithIcon);
        bar->addWidget(files,1);
        bar->addWidget(button("适应窗口",[this]{left->sync(1,{});}));
        bar->addWidget(button("保存结果",[this]{
            auto f=QFileDialog::getSaveFileName(this,"导出当前预览","result.png","PNG (*.png)");
            if(!f.isEmpty()&&!right->img.save(f,"PNG"))QMessageBox::warning(this,"导出失败","请检查保存路径");
        }));
        auto pics=new QHBoxLayout;main->addLayout(pics,1);
        for(auto v:{left,right}){
            auto col=new QVBoxLayout;pics->addLayout(col,1);
            auto title=new QHBoxLayout;col->addLayout(title);
            auto heading=new QLabel(v==left?"原始图像":"处理结果");heading->setFixedHeight(38);title->addWidget(heading,1);
            if(v==right)title->addWidget(view);
            title->setContentsMargins(0,4,0,4);
            col->addWidget(v,1);
            v->sync=[this](double z,QPointF offset){
                for(auto item:{left,right}){
                    item->zoom=z;
                    QSizeF s=item->rectImg().size();
                    double dx=qMax(0.,(s.width()-item->width())/2),dy=qMax(0.,(s.height()-item->height())/2);
                    item->offset={qBound(-dx,offset.x(),dx),qBound(-dy,offset.y(),dy)};
                    item->update();
                }
            };
            v->inspect=[this,v](QPoint pt,bool pick){
                QColor c=original.pixelColor(pt);
                cv::Mat pix;cv::cvtColor(rgb(cv::Rect(pt.x(),pt.y(),1,1)),pix,cv::COLOR_RGB2HSV);
                auto a=pix.at<cv::Vec3b>(0,0);
                info->setText(QString("X %1    Y %2      RGB   %3, %4, %5      HSV   %6, %7, %8").arg(pt.x()).arg(pt.y()).arg(c.red()).arg(c.green()).arg(c.blue()).arg(a[0]).arg(a[1]).arg(a[2]));
                if(v==left&&pick&&sample->isChecked()){
                    busy=true;
                    for(int i=0;i<src.channels();i++){
                        int value=src.ptr<uchar>(pt.y())[pt.x()*src.channels()+i];
                        int delta=(space->currentIndex()==0&&i==0)?10:45;
                        nums[2*i]->setValue(value-delta);nums[2*i+1]->setValue(value+delta);
                    }
                    busy=false;sample->setChecked(false);refresh();
                }
            };
        }
        main->addWidget(info);main->addWidget(stats);
        auto scroll=new QScrollArea;scroll->setWidgetResizable(true);scroll->setFixedWidth(320);layout->addWidget(scroll);
        auto controls=new QWidget;scroll->setWidget(controls);auto box=new QVBoxLayout(controls);box->setSpacing(5);
        auto row=new QHBoxLayout;box->addLayout(row);row->addWidget(new QLabel("颜色分割"),1);row->addWidget(space);
        sample=new QPushButton("取色设阈值   ·   点原图");sample->setCheckable(true);box->addWidget(sample);
        for(int i=0;i<6;i++){
            rows[i]=new QWidget;box->addWidget(rows[i]);auto line=new QHBoxLayout(rows[i]);line->setContentsMargins(0,0,0,0);
            names[i]=new QLabel;names[i]->setFixedWidth(46);line->addWidget(names[i]);
            bars[i]=new QSlider(Qt::Horizontal);line->addWidget(bars[i],1);
            nums[i]=number(0,255,0);line->addWidget(nums[i]);
            connect(bars[i],&QSlider::valueChanged,nums[i],&QSpinBox::setValue);
            connect(nums[i],qOverload<int>(&QSpinBox::valueChanged),this,[this,i](int value){
                bars[i]->setValue(value);
                if(busy)return;
                if((i%2==0&&nums[i+1]->value()<value)||(i%2&&nums[i-1]->value()>value))nums[i^1]->setValue(value);
                refresh();
            });
        }
        kernel->setCurrentIndex(1);
        auto form=new QFormLayout;box->addLayout(form);
        form->addRow("形态学",op);form->addRow("矩形核",kernel);form->addRow("迭代次数",iterations);
        tint=button("选择颜色",[this]{auto c=QColorDialog::getColor(p.tint,this);if(c.isValid()){p.tint=c;refresh();}});
        form->addRow("叠加颜色",tint);form->addRow("不透明度 %",opacity);
        box->addStretch();
        box->addWidget(button("重置参数",[this]{preset(true);}));
        auto copy=button("复制 OpenCV C++ 代码",[this]{QApplication::clipboard()->setText(snippet(p));info->setText("已复制分割与形态学代码");});
        copy->setObjectName("primary");box->addWidget(copy);
        connect(files,qOverload<int>(&QComboBox::currentIndexChanged),this,[this]{loadImage();});
        connect(space,qOverload<int>(&QComboBox::currentIndexChanged),this,[this]{preset(false);});
        for(auto c:{view,op,kernel})connect(c,qOverload<int>(&QComboBox::currentIndexChanged),this,[this]{refresh();});
        for(auto n:{opacity,iterations})connect(n,qOverload<int>(&QSpinBox::valueChanged),this,[this]{refresh();});
        soundPage();sopPage();loadImage();
    }
    void addImages(QStringList paths){
        int idx=files->count();
        for(auto f:paths)if(QImageReader(f).canRead())files->addItem(QFileInfo(f).fileName(),f);
        if(files->count()>idx){files->setCurrentIndex(idx);tabs->setCurrentIndex(0);}
        else if(!paths.empty())QMessageBox::warning(this,"无法导入","请使用有效的 PNG、JPG 或 BMP 图片");
    }
    void dragEnterEvent(QDragEnterEvent* e)override{if(e->mimeData()->hasUrls())e->acceptProposedAction();}
    void dropEvent(QDropEvent* e)override{
        QStringList f;for(auto url:e->mimeData()->urls())if(url.isLocalFile())f<<url.toLocalFile();addImages(f);
    }
    void loadImage(){
        QImageReader decoder(files->currentData().toString());decoder.setAutoTransform(true);
        if(qint64(decoder.size().width())*decoder.size().height()>32000000){info->setText("超过 3200 万像素，请选择较小的图片");return;}
        auto loaded=decoder.read().convertToFormat(QImage::Format_RGB888);
        if(loaded.isNull()){info->setText("加载失败，仍显示上一张图片");return;}
        original=loaded;
        rgb=cv::Mat(original.height(),original.width(),CV_8UC3,original.bits(),original.bytesPerLine());
        left->img=original;left->sync(1,{});info->setText("移动查看原图像素   ·   滚轮缩放   ·   拖动平移   ·   右键复位");
        if(files->currentIndex()<3)preset(true);
        else{src=channels(rgb,space->currentIndex());refresh();}
    }
    void preset(bool reset){
        if(busy)return;busy=true;
        if(reset){
            op->setCurrentIndex(0);space->setCurrentIndex(0);kernel->setCurrentIndex(1);iterations->setValue(1);
            p.tint=QColor("#35dec1");opacity->setValue(55);
        }
        int mode=space->currentIndex(),i=files->currentIndex();
        src=channels(rgb,mode);
        QString tags=QStringList{"HSV","RGB","灰"}[mode];
        view->clear();view->addItems({"二值掩码","提取原色","彩色叠加"});
        for(auto t:tags)view->addItem(QString(t)+" 通道");
        int a[6]={3,24,100,255,65,255};
        if(i==1){a[0]=87;a[1]=115;}if(i==2){a[0]=49;a[1]=83;}
        for(int j=0;j<6;j++){
            bool visible=j/2<tags.size();
            rows[j]->setVisible(visible);
            if(visible)names[j]->setText(QString(tags[j/2])+(j%2?" 上限":" 下限"));
            int max=!mode&&j<2?179:255;
            bars[j]->setMaximum(max);nums[j]->setMaximum(max);
            nums[j]->setValue(mode?(j%2?255:(j==0?125:0)):a[j]);bars[j]->setValue(nums[j]->value());
        }
        busy=false;refresh();
    }
    void refresh(){
        if(busy||src.empty())return;
        QElapsedTimer timer;timer.start();
        p.space=space->currentIndex();p.view=view->currentIndex();
        p.op=op->currentIndex();p.iterations=iterations->value();p.kernel=kernel->currentIndex()*2+1;
        p.opacity=opacity->value();tint->setStyleSheet("border-left: 14px solid "+p.tint.name());
        tint->setEnabled(p.view==2);opacity->setEnabled(p.view==2);
        for(int i=0;i<3;i++){p.lo[i]=nums[2*i]->value();p.hi[i]=nums[2*i+1]->value();}
        auto m=segment(src,p),dst=::render(rgb,src,m,p);
        right->img=QImage(dst.data,dst.cols,dst.rows,int(dst.step),QImage::Format_RGB888).copy();
        right->update();
        double fraction=cv::countNonZero(m)*100./m.total();
        stats->setText(QString("%1 × %2     |     选中 %3%     |     耗时 %4 ms").arg(rgb.cols).arg(rgb.rows).arg(fraction,0,'f',2).arg(timer.elapsed()));
    }
    void soundPage(){
        auto page=new QWidget;tabs->addTab(page,"  声学分析  ");
        auto box=new QVBoxLayout(page);auto bar=new QHBoxLayout;box->addLayout(bar);
        auto filename=new QLabel("合成示例   /   1000 Hz + 2400 Hz");
        auto wave=new Chart;auto freq=new Chart;freq->spectrum=true;
        auto pos=new QSlider(Qt::Horizontal);pos->setRange(0,100);
        auto n=choices({"512","1024","2048","4096","8192"});n->setCurrentIndex(3);
        auto status=new QLabel;auto caption=new QLabel;
        for(int i=0;i<audio.rate;i++)audio.data<<.65*sin(6.283185307*i/16)+.2*sin(6.283185307*.15*i);
        auto updateFFT=[=]{
            int count=n->currentText().toInt(),from=int(qint64(pos->value())*qMax(0,audio.data.size()-count)/100);
            double peak,rms;freq->y=audio.fft(from,count,peak,rms);freq->update();
            wave->y=audio.data.mid(from,count);wave->update();
            status->setText(QString("%1 Hz    /    起点 %2 s    /    峰值频率 %3 Hz    /    RMS %4 FS").arg(audio.rate).arg(double(from)/audio.rate,0,'f',3).arg(peak,0,'f',2).arg(rms,0,'f',4));
            caption->setText(QString("幅度谱   ·   Hann 窗   ·   −110 至 0 dBFS   ·   0 – %1 Hz").arg(audio.rate*.5));
        };
        bar->addWidget(button("导入 WAV",[=]{
            QFile f(QFileDialog::getOpenFileName(this,"导入 WAV",{},"音频 (*.wav)"));
            if(f.fileName().isEmpty())return;
            if(!f.open(QIODevice::ReadOnly)||f.size()>64*1024*1024||!audio.load(f.readAll())){
                QMessageBox::warning(this,"无法读取","请使用不超过 64 MiB 的 16 位 PCM WAV，至少 32 个采样点");return;
            }
            filename->setText(QFileInfo(f).fileName());pos->setValue(0);updateFFT();
        }));
        bar->addWidget(filename,1);bar->addWidget(new QLabel("FFT 点数"));bar->addWidget(n);
        box->addWidget(status);box->addWidget(new QLabel("当前窗口波形   ·   第一通道"));box->addWidget(wave);
        box->addWidget(caption);box->addWidget(freq);box->addWidget(new QLabel("分析窗口位置"));box->addWidget(pos);
        connect(pos,&QSlider::valueChanged,page,updateFFT);
        connect(n,qOverload<int>(&QComboBox::currentIndexChanged),page,updateFFT);updateFFT();
    }
    void sopPage(){
        auto page=new QWidget;tabs->addTab(page,"  SOP 校验  ");
        auto box=new QVBoxLayout(page);
        box->addWidget(new QLabel("对比标准工序和已识别的事件序列，使用逗号、空格或换行分隔步骤。"));
        auto fields=new QHBoxLayout;box->addLayout(fields);
        auto reference=new QPlainTextEdit("上料\n定位\n锁付\n复检\n下料");
        auto actual=new QPlainTextEdit("上料\n锁付\n定位\n锁付\n下料");
        for(auto t:{reference,actual}){
            auto col=new QVBoxLayout;fields->addLayout(col,1);
            col->addWidget(new QLabel(t==reference?"标准步骤":"实测步骤"));col->addWidget(t);
        }
        auto result=new QPlainTextEdit;result->setReadOnly(true);
        auto check=[=]{
            auto issues=audit(steps(reference->toPlainText()),steps(actual->toPlainText()));
            result->setPlainText(issues.empty()?"通过 · 步骤与顺序一致":issues.join("\n"));
        };
        box->addWidget(button("校验步骤",check));box->addWidget(result);
        for(auto t:{reference,actual})connect(t,&QPlainTextEdit::textChanged,page,check);
        check();
    }
};
int main(int argc,char** argv){
    QApplication::setAttribute(Qt::AA_EnableHighDpiScaling);
    QApplication app(argc,argv);
    app.setStyle("Fusion");
    QPalette palette=app.palette();palette.setColor(QPalette::ButtonText,QColor("#dbe8f6"));palette.setColor(QPalette::Base,QColor("#1b2734"));palette.setColor(QPalette::Text,QColor("#e2ebf5"));app.setPalette(palette);
    app.setStyleSheet(R"(
        QWidget{background:#151e2a;color:#ebf1fa;font:14px 'Microsoft YaHei UI'}
        QTabWidget::pane,QScrollArea{border:1px solid #2d3c4f}
        QTabBar::tab{border:none;padding:12px 20px;color:#9eacc0}
        QTabBar::tab:selected{color:#50e4c6;border-bottom:2px solid #50e4c6}
        QPushButton,QComboBox,QSpinBox,QPlainTextEdit{border:1px solid #38495e;border-radius:5px;background:#202e3e;padding:7px}
        QPushButton:hover,QPushButton:checked{border-color:#48d8bc;color:#48d8bc}
        QPushButton#primary{background:#4ddfc1;color:#0b211e;font-weight:bold}
        QSlider::groove:horizontal{background:#36455a;height:4px}
        QSlider::sub-page:horizontal{background:#49dcbf}
        QSlider::handle:horizontal{background:#ecfffc;width:12px;margin:-4px 0;border-radius:6px}
        QScrollBar:vertical{width:10px} QScrollBar::handle:vertical{background:#42556f}
    )");
    Lab w;
    if(app.arguments().contains("--self-test")){
        if(w.rgb.empty()||w.right->img.isNull())return 1;
        int count=cv::countNonZero(segment(w.src,w.p));if(count<100000||count>230000)return 2;
        w.op->setCurrentIndex(4);w.view->setCurrentIndex(2);
        if(!snippet(w.p).contains("MORPH_CLOSE"))return 3;
        w.space->setCurrentIndex(1);w.space->setCurrentIndex(2);w.view->setCurrentIndex(3);
        if(w.right->img.pixelColor(0,0).red()!=w.src.at<uchar>(0,0))return 4;
        if(audit(steps("a b c d"),steps("c a a")).size()!=4||audit(steps("a b a"),steps("a b a")).size())return 5;
        double peak,rms;w.audio.fft(0,4096,peak,rms);if(fabs(peak-1000)>.1)return 6;
        w.files->setCurrentIndex(1);w.files->setCurrentIndex(0);
        w.show();app.processEvents();
        if(app.arguments().size()>2){
            QDir dir(app.arguments().last());
            w.grab().save(dir.filePath("native.png"));
            w.right->img.save(dir.filePath("mask.png"));
            QFile f(dir.filePath("test.txt"));f.open(QIODevice::WriteOnly);
            QTextStream(&f)<<"PASS selected="<<count<<" peak="<<peak;
        }
        return 0;
    }
    w.show();return app.exec();
}
