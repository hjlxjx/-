# VisionLab · 工业算法工具箱

一个方便视觉算法工程师、视觉应用工程师调试图像效果的小工具。可在本地离线使用，不需要服务器。网页端使用 JavaScript 和 Canvas，可选本机原生加速。Windows 桌面端使用 C++17、Qt Widgets 和 OpenCV。

## 先试一下

1. 下载完整仓库并解压。在仓库根目录使用 Node.js 运行 `node tests/serve.mjs 18767`，打开 [本机预览](http://127.0.0.1:18767/web/index.html)。服务只监听本机，关闭终端或按 Ctrl+C 即可停止。推荐使用近期的 Edge 或 Chrome。
2. 在橙色齿轮样图上把「不处理」改成「闭运算」，选择 5 × 5 矩形核，对比齿轮内部细缝的变化。切换为「彩色叠加」检查边缘。
3. 点击「取色设阈值」，再点原图中的目标区域。继续拖动滑块或填写上下限。导入多张图片可用同一组参数切换验证。切回内置样图会套用对应预设。
4. 右侧可生成 OpenCV C++ 片段，输入变量为 8 位三通道 BGR 图像 `bgr`。生成的是分割和形态学逻辑，输出二值 `mask`。保存图片则会保存当前选择的结果视图。
5. 切换「声学分析」可直接测试合成音或载入 WAV。

## 参数和范围

- 视觉支持 PNG、JPEG、BMP，双侧联动缩放、拖动平移和原图像素查询。主画面点击「像素」可放大查看单个像素的数值。桌面右键、网页双击可复位。网页以适应窗口为 100%。导出分辨率与输入一致。
- HSV 使用 OpenCV 8 位范围，H 为 0–179，S、V 及 RGB 为 0–255。上下限均包含端点。点取色的初值为 H ±10，其他通道 ±45，截断到有效范围。当前仅支持单区间，跨色相零点的红色可能需要分两次测试。
- 支持灰度、单通道查看、二值掩码、原色提取和颜色叠加。形态学作用于二值掩码，矩形核为 1 至 15 的奇数，迭代 1 至 5 次。包括腐蚀、膨胀、开闭运算、梯度、顶帽和黑帽。
- 网页颜色分割在图像超过 2000 万像素或单边超过 16384 时会转到模板匹配。直接在匹配窗口打开搜索图可跳过分割和 HSV 转换。大图和长批次会占用更多内存。
- WAV 支持 16 位 PCM，至少 32 个采样点，最大 64 MiB。取第一通道，显示当前窗口的线性 RMS、Hann 窗单边幅度谱和最大非直流频点。短片段补零。幅度单位相对数字满量程，未进行声压级校准。

## 模板匹配

1. 打开「模板匹配」，点「打开搜索图」。滚轮以鼠标为中心缩放，中键拖动平移，左键拖出矩形。坐标从 0 开始，框选包含首尾像素。「1:1」按原图像素显示，「适应窗口」复位。放大后出现像素网格。模板直接从原图裁切，导出结果保留原尺寸。
2. 右键选「橡皮擦」或点编辑按钮。调笔径后用左键涂抹。红色区域不参与打分，可以撤销、切换恢复笔或取消。完成后保存透明 PNG，导入时读取透明区。浏览器重新加载 PNG 后无法还原已透明区域的原色，建议另存原模板。
3. 打开其他搜索图会保留模板。角度按顺时针为正，尺度 1 表示原尺寸。分数与选用的算法有关，不代表概率。形状匹配用边缘方向，灰度用抽样零均值归一化互相关，像素用 1 减归一化均方根差。前两种支持极性反转，形状匹配会排除靠近擦除区的梯度，避免掩膜边界生成虚假轮廓。
4. 角度可设至 ±180°，尺度可设至 ±50%，最多 10 个目标。模板宽高至少 12 像素，面积最多 400 万像素。搜索图没有应用层的固定像素上限。根据金字塔最粗层大小选择整图或带重叠的分块搜索，再在原始分辨率上精定位。可处理的最大图仍取决于解码器、浏览器画布、可用内存和模板形状。
5. 桌面版和本机加速网页共享 C++ 内核。网页在显示「本机 C++ 已就绪」后点击匹配，可复用灰度图、金字塔和方向响应。每次搜索都会重新生成候选并精定位。准备时间单列，点击到标绘包含尚未完成的准备、请求、计算和绘制调用，不包括屏幕实际刷新。切图或缓存失效会重新准备。桌面版分别显示准备和计算时间。

### 本机加速与离线网页

运行下文的 `build.cmd` 后，启动 `node tests/serve.mjs 18767`，打开 [本机加速版](http://127.0.0.1:18767/web/index.html)。只监听 127.0.0.1。浏览器把灰度帧、模板及可选掩膜交给同源本机进程，进程只在内存保存最近一帧，空闲约 3 分钟后释放。多标签页切换可能重新准备。重新构建前请停止预览服务并退出正在运行的桌面版。

独立 HTML、其他静态站点和未安装本机组件的网页使用 JavaScript Web Worker。本机接口的单次消息上限为 512 MiB，超过后回退到浏览器。网页端的形状粗搜采用边缘点对几何哈希，C++ 使用量化方向响应和向量化扫描。两种实现的速度、候选和得分可能不同。建议用桌面或本机加速版测试大图。

### 测试和局限

- [留出集报告](tests/results/shape-report.md) 覆盖 18 组共 1152 张合成图。报告分开统计遮挡、相似负样本、误报、漏检、中心误差和时间。局部孔位或缺口变化的相似零件仍可能匹配成功，定位后应另行检测关键结构。
- [四目标压力测试](tests/results/stress.txt) 同时启用 ±180°、0.5–1.5 倍、允许反色和每图 4 个目标。[逐帧记录](tests/results/stress.csv) 采用 2 px、3°、5 个百分点的一对一判定。误差统计只覆盖正确检出的目标。
- [8192 × 8000 测试](tests/results/large.csv) 覆盖直接整图、预先准备金字塔和强制分块三种情况。每组 4 帧，后两组让目标靠近四个块的交界。表中 ms 为灰度搜索耗时，prepare_ms 为单独准备耗时。大图测试是单个模板的小范围扰动，不能外推到任意工件或节拍。
- 算法思路参考 [Steger 的形状定位论文](https://mv.in.tum.de/_media/members/steger/publications/2002/isprs-comm-iii-steger.pdf)、[HALCON 的缩放形状模型接口](https://www.mvtec.com/doc/halcon/2311/en/find_scaled_shape_model.html) 和 [OpenCV 的模板匹配资料](https://docs.opencv.org/4.13.0/de/da9/tutorial_template_matching.html)。实现不依赖 HALCON，未与其做同机对照。

```powershell
node tests/matching.cjs
.\tests\run-suite.cmd dev
.\tests\run-suite.cmd holdout
node tests/report.cjs
.\tests\stress.cmd 48 final 1779651
.\tests\stress.cmd 48 fixtures 1779651
node tests/webstress.cjs fixtures 48
.\tests\check-model.cmd
node tests/webstress.cjs large
```

## 构建 Windows x64 版

在 Windows 上准备 Visual Studio 2019 的 C++ 桌面工具、Windows SDK、Qt 5.14.2 MSVC 2017 x64 和 OpenCV 4.7.0 x64 的 Release 库。Qt 需安装 qmake 和 windeployqt。按本机路径设置环境变量后，在项目根目录运行以下命令。

```powershell
$env:VS_ROOT = 'C:\Program Files (x86)\Microsoft Visual Studio\2019\Community'
$env:QT_ROOT = 'E:\qt5.14\5.14.2\msvc2017_64'
$env:OPENCV_ROOT = 'D:\opencv-4.7.0'
.\build.cmd
```

OpenCV 根目录应包含 `include/opencv2/`、`lib/opencv_world470.lib` 和 `opencv_world470.dll`。如使用官方不同目录结构，请调整路径。桌面入口为 `dist/VisionLab/VisionLab.exe`，本机网页辅助程序为 `dist/VisionLab/VisionMatch.exe`。请保留文件夹内依赖，目标机需有兼容的 MSVC x64 运行库。个人测试用构建产物未提交到 Git。对外分发前请检查所用 Qt、OpenCV 和运行库的许可及随附文件。

## 网页打包与测试

离线单文件可在浏览器内独立计算。只要有静态文件服务器就能托管 web 目录。直接用 file 协议打开分散的源码文件可能会遇到本机文件读取或浏览器画布限制。开发测试建议用 Node.js 24，无需 npm 依赖。

```powershell
node tests/core.cjs
node tests/package.mjs --check
```

- `dist/VisionLab.html` 为含样图的离线单文件。若本机直接打开显示乱码，请使用上面的本机预览。
- 构建桌面版会先执行 `--self-test` 并生成 `build/mask.png`。此后运行 `node tests/core.cjs` 会额外逐像素比对该掩码。
- `build/smoke.html` 为独立浏览器测试页面，运行后在页面底部显示 PASS 或失败原因。本机服务启动后，也可访问 [浏览器测试](http://127.0.0.1:18767/tests/smoke.html)。
- `node tests/fixtures.mjs` 可选，重新生成程序化样图和应用图标。

跨电脑同步请看 [HANDOFF.md](HANDOFF.md)。
