# Windows x64 安装包

`dist/VisionLab-0.2.1-x64.msi` 是完全离线的中文桌面版安装程序。接收者只需要这一个文件。在 Windows 10 或 11 上双击安装，默认安装到当前用户的 `%LOCALAPPDATA%\Programs\VisionLab`。可以通过桌面或开始菜单启动，在 Windows 设置的“应用”中卸载。开始菜单还提供使用说明。试用包未做数字签名。

## 在开发机上生成

1. 按 [主说明](../README.md) 在 Windows x64 下准备 Node.js、Qt、OpenCV、MSVC，运行根目录的 `build.cmd`，确认自检通过。先关闭正在运行的桌面版。
2. 解压 [WiX 3.14.1 NuGet 包](https://www.nuget.org/packages/WiX/3.14.1) 到 `build/wix-nuget`，或将 `WIX_TOOLS` 指向包含 candle.exe、light.exe 和 WixUIExtension.dll 的目录。链接时需要 Windows Installer 服务进行标准验证。
3. 准备 [OpenCV 4.7.0 许可文本](https://github.com/opencv/opencv/blob/4.7.0/LICENSE) 到 `build/opencv-license-4.7.0.txt`。Qt 5.14.2 的源码和 HTML 文档默认按官方 SDK 目录查找，也可用 `QT_SRC` 指向有 LICENSE.LGPLv3 和 LICENSE.GPLv3 的目录、`QT_DOCS` 指向包含 qtcore 等子目录的 Qt-5.14.2 文档目录。VC++ 运行库默认从 VS 2019 14.29.30133 的 x64 重分发目录补齐，可通过 `VC_REDIST` 指定 Microsoft.VC142.CRT 目录。
4. 在仓库根目录的 PowerShell 中运行 `.\installer\build.ps1`。检查输出文件名和 SHA-256。给不同电脑试用前，建议在独立测试账户完成一次安装、启动、打开图片、批量匹配和卸载。

## 发版检查

- `prepare.mjs` 只读取列出的依赖和说明。禁止直接打包整个 dist，那里可能有使用者保存的模板和测试记录。安装包不包含网页服务、开发环境或独立测试图。
- `build/msi-stage/manifest.json` 列出每个安装文件的大小和 SHA-256，可与安装目录逐项比较。重做安装包后再次验证。
- `VisionLab.exe --self-test <已有输出目录>` 可在独立目录运行，检查输出的 test.txt 和界面截图。验证桌面、开始菜单、说明快捷方式，并检查卸载保留用户另存的文件。
- 发布新版时同步修改 Product Version、Product Id、脚本输出名及文档版本。保留 UpgradeCode 和现有组件标识，复核升级、降级和签名。更换 Qt、OpenCV 或运行库版本需同步更新允许列表和许可材料。
