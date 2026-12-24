@echo off
setlocal
cd /d "%~dp0"
if not defined OPENCV_ROOT set "OPENCV_ROOT=D:\opencv-4.7.0"
if not defined QT_ROOT set "QT_ROOT=E:\qt5.14\5.14.2\msvc2017_64"
if not defined VS_ROOT set "VS_ROOT=%ProgramFiles(x86)%\Microsoft Visual Studio\2019\Community"
call "%VS_ROOT%\VC\Auxiliary\Build\vcvars64.bat" || exit /b 1
set "PATH=%QT_ROOT%\bin;%OPENCV_ROOT%;%PATH%"
if not exist build mkdir build
if not exist dist\VisionLab mkdir dist\VisionLab
cl /nologo /EHsc /O2 /fp:fast /DNDEBUG /std:c++17 /utf-8 /I "%OPENCV_ROOT%\include" desktop\pipe.cpp "%OPENCV_ROOT%\lib\opencv_world470.lib" /Fo:build\pipe.obj /Fe:build\VisionMatch.exe || exit /b 1
copy /y build\VisionMatch.exe dist\VisionLab\ >nul || exit /b 1
cd build
qmake ..\desktop\VisionLab.pro -spec win32-msvc "CONFIG+=release" || exit /b 1
nmake /NOLOGO release || exit /b 1
cd ..
copy /y build\release\VisionLab.exe dist\VisionLab\ >nul || exit /b 1
copy /y "%OPENCV_ROOT%\opencv_world470.dll" dist\VisionLab\ >nul || exit /b 1
windeployqt --release --no-translations --no-compiler-runtime --no-opengl-sw --no-angle dist\VisionLab\VisionLab.exe || exit /b 1
start "" /wait /b dist\VisionLab\VisionLab.exe --self-test "%cd%\build"
if errorlevel 1 exit /b 1
type build\test.txt
