# VisionLab · 工业算法工具箱

一个方便视觉算法工程师、视觉应用工程师调试图像效果的小工具。可在本地离线使用，不需要服务器。网页端使用 JavaScript 和 Canvas，Windows 桌面端使用 C++17、Qt Widgets 和 OpenCV。

## 先试一下

1. 下载完整仓库并解压。在仓库根目录使用 Node.js 运行 `node tests/serve.mjs 18766`，打开 [本机预览](http://127.0.0.1:18766/web/index.html)。服务只监听本机，关闭终端或按 Ctrl+C 即可停止。推荐使用近期的 Edge 或 Chrome。
2. 在橙色齿轮样图上把「不处理」改成「闭运算」，选择 5 × 5 矩形核，对比齿轮内部细缝的变化。切换为「彩色叠加」检查边缘。
3. 点击「取色设阈值」，再点原图中的目标区域。继续拖动滑块或填写上下限。导入多张图片可用同一组参数切换验证。切回内置样图会套用对应预设。
4. 右侧可生成 OpenCV C++ 片段，输入变量为 8 位三通道 BGR 图像 `bgr`。生成的是分割和形态学逻辑，输出二值 `mask`。保存图片则会保存当前选择的结果视图。
5. 切换「声学分析」可直接测试合成音或载入 WAV。切换「SOP 校验」后修改示例步骤即可实时对比。

## 参数和范围

- 视觉支持 PNG、JPEG、BMP，双侧联动缩放、拖动平移和原图像素查询。桌面右键、网页双击可复位。网页以适应窗口为 100%。导出分辨率与输入一致。
- HSV 使用 OpenCV 8 位范围，H 为 0–179，S、V 及 RGB 为 0–255。上下限均包含端点。点取色的初值为 H ±10，其他通道 ±45，截断到有效范围。当前仅支持单区间，跨色相零点的红色可能需要分两次测试。
- 支持灰度、单通道查看、二值掩码、原色提取和颜色叠加。形态学作用于二值掩码，矩形核为 1 至 15 的奇数，迭代 1 至 5 次。包括腐蚀、膨胀、开闭运算、梯度、顶帽和黑帽。
- 网页限制单图 2000 万像素和单边 16384，桌面限制 3200 万像素。大图、长批次会占用更多内存，界面刷新速度取决于机器性能。图片和参数仅在当前会话中使用。
- WAV 支持 16 位 PCM，至少 32 个采样点，最大 64 MiB。取第一通道，显示当前窗口的线性 RMS、Hann 窗单边幅度谱和最大非直流频点。短片段补零。幅度单位相对数字满量程，未进行声压级校准。
- SOP 根据标准和实测文本比较漏步、重复、额外和乱序。相同名称按出现次数匹配。若步骤顺序号比此前已匹配的最大顺序号小，标为乱序。当前不包含相机接入、动作识别或客户模型。

## 构建 Windows x64 版

在 Windows 上准备 Visual Studio 2019 的 C++ 桌面工具、Windows SDK、Qt 5.14.2 MSVC 2017 x64 和 OpenCV 4.7.0 x64 的 Release 库。Qt 需安装 qmake 和 windeployqt。按本机路径设置环境变量后，在项目根目录运行以下命令。

```powershell
$env:VS_ROOT = 'C:\Program Files (x86)\Microsoft Visual Studio\2019\Community'
$env:QT_ROOT = 'E:\qt5.14\5.14.2\msvc2017_64'
$env:OPENCV_ROOT = 'D:\opencv-4.7.0'
.\build.cmd
```

OpenCV 根目录应包含 `include/opencv2/`、`lib/opencv_world470.lib` 和 `opencv_world470.dll`。如使用官方不同目录结构，请调整路径。输出入口为 `dist/VisionLab/VisionLab.exe`。请保留文件夹内依赖，目标机需有兼容的 MSVC x64 运行库。个人测试用构建产物未提交到 Git。对外分发前请检查所用 Qt、OpenCV 和运行库的许可及随附文件。

## 网页打包与测试

网页所有计算都在浏览器本地完成。只要有静态文件服务器就能托管 web 目录。直接用 file 协议打开分散的源码文件可能会遇到本机文件读取或浏览器画布限制。开发测试建议用 Node.js 24，无需 npm 依赖。

```powershell
node tests/core.cjs
node tests/package.mjs --check
```

- `dist/VisionLab.html` 为含样图的离线单文件。若本机直接打开显示乱码，请使用上面的本机预览。
- 构建桌面版会先执行 `--self-test` 并生成 `build/mask.png`。此后运行 `node tests/core.cjs` 会额外逐像素比对该掩码。
- `build/smoke.html` 为独立浏览器测试页面，运行后在页面底部显示 PASS 或失败原因。本机服务启动后，也可访问 [浏览器测试](http://127.0.0.1:18766/tests/smoke.html)。
- `node tests/fixtures.mjs` 可选，重新生成程序化样图和应用图标。

跨电脑同步请看 [HANDOFF.md](HANDOFF.md)。
