# VisionLab 接续开发

仓库地址为 https://github.com/hjlxjx/-.git ，主分支为 `main`。当前版本 0.2.1。克隆时建议显式指定本地目录名 VisionLab。

## 换电脑后可直接发给 Codex

> 请接续维护 VisionLab 工业算法工具箱，仓库 https://github.com/hjlxjx/-.git ，分支 main。先检查当前工作区。首次使用就在合适的空目录执行 git clone https://github.com/hjlxjx/-.git VisionLab，之后进入项目。若已有本地副本，请核对 origin、git status 和当前分支，在工作区干净且位于 main 时执行 git pull --ff-only。若有未提交修改或分支分叉，先保留并说明，禁止覆盖和强推。读取 README.md、HANDOFF.md 和最近 5 条提交。运行 node tests/core.cjs 和 node tests/matching.cjs，按 README 启动本地网页并检查 tests/smoke.html。在 Windows 上检查 Qt、MSVC 和 OpenCV 环境，条件具备就用 build.cmd 编译和自检，再重跑网页核心测试。用中文汇报当前版本、验证结果和下一步建议，等我指定本次开发功能。后续功能要同步考虑网页和 C++ 桌面端。每次完成后更新 HANDOFF.md，确认没有客户资料、模型、密钥或构建产物混入，按我的授权提交并推送，核对远端提交号。

## 当前状态

- `web/` 是静态站点。分割、形态学、音频逻辑位于 core.js，界面和交互位于 app.js。
- `desktop/` 是独立的 Qt Widgets 工程。engines.h 包含 OpenCV 和 WAV 逻辑，main.cpp 包含交互和自检。
- 两端已做 3 张原创示例图、颜色阈值、形态学、通道与掩码预览、C++ 代码生成、WAV 分析。程序化样图由 tests/fixtures.mjs 生成。
- 基准样图大小 960 × 780。默认 HSV 掩码应有 165803 个前景像素。合成示例在 4096 点 FFT 下主峰为 1000 Hz。测试入口见 README。
- 当前工具不含企业源码、生产图片、客户模型。仓库中的案例均可独立运行。

- 匹配入口在 web/app.js 和 desktop/matchwindow.h。两端支持滚轮缩放、原图 ROI、橡皮擦、透明 PNG、形状、灰度和像素匹配。desktop/matcher.h 和 fastshape.h 是原生算法，desktop/pipe.cpp 和 tests/native.mjs 为 127.0.0.1 网页提供同源本机加速。重启后用 node tests/serve.mjs 18767 打开本地预览。独立 HTML 走网页内核。
- 复测时分开记录换图准备、算法计算和含传输及标绘的时间。记录模板大小、搜索图大小、旋转、尺度、极性和目标上限。查看 tests/results 下的三组报告，勿承诺所有分辨率都能达到 100 ms。

- 多图批量模式对所有输入使用同一份模型，缩略图显示命中、未命中、异常。运行 node tests/batch.cjs 和 node tests/transport.mjs。桌面自检会额外生成 build/batch.png。重启旧预览服务后刷新网页，确保程序和网页都是同一版本。
- 大模板保留至少约 20 像素短边的粗搜层，以减少有宽背景边缘的模板漏检。测时需区分图像准备、搜索、整批完成和网页实际点击到显示的耗时。

- 桌面端安装包通过 `installer/build.ps1` 生成，使用按用户安装的中文 x64 MSI，构建前请读 `installer/README.md`。打包只取允许清单，不加入私有模板、报告、网页辅助进程。交付单个 MSI 即可，Git 仅同步构建脚本和说明。

## 已验证结果

- Windows x64 通过原生自检。默认样图的网页算法与 OpenCV 在 748800 个像素上全部一致，另有形态学、WAV 和 FFT 测试。
- Edge 通过本机网页交互测试，输出 PASS 165803 pixels。本机直接使用 file 协议打开测试 HTML 曾出现乱码，推荐按 README 使用本机预览。

## 接下来可选的方向

1. 优先考虑双端共用 JSON 参数方案及批量统计 CSV，验证同一组参数在不同产品图上的稳定性。
2. 再考虑框选 ROI 统计分位数、双区间红色分割和小连通域过滤。再补充卡尺和形状定位后的局部缺陷复检。
3. 声学可扩展时频图或频带能量。与线上算法对接前先约定输入输出，使用独立样例测试。

## 同步约定

Git 保存的是已提交并推送的项目文件。聊天记录、未提交修改、本机 SDK、dist 下的 EXE、MSI 和 HTML 成品都不会随 Git 同步。换电脑前确认 git status 干净，git rev-parse HEAD 与 git ls-remote origin refs/heads/main 的哈希一致。不要使用 git push --force。
