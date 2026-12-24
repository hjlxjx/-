@echo off
setlocal
cd /d "%~dp0.." || exit /b 1
set "SUITE=dev"
if /i "%~1"=="holdout" set "SUITE=holdout"
if not "%~1"=="" if /i not "%~1"=="dev" if /i not "%~1"=="holdout" (
    echo Usage: tests\run-suite.cmd [dev^|holdout]
    exit /b 2
)
if not defined OPENCV_ROOT set "OPENCV_ROOT=D:\opencv-4.7.0"
if not defined QT_ROOT set "QT_ROOT=E:\qt5.14\5.14.2\msvc2017_64"
if not defined VS_ROOT set "VS_ROOT=%ProgramFiles(x86)%\Microsoft Visual Studio\2019\Community"
call "%VS_ROOT%\VC\Auxiliary\Build\vcvars64.bat" || exit /b 1
set "PATH=%QT_ROOT%\bin;%OPENCV_ROOT%;%PATH%"
if not exist build mkdir build
cl /nologo /EHsc /O2 /std:c++17 /utf-8 /I "%OPENCV_ROOT%\include" tests\suite.cpp "%OPENCV_ROOT%\lib\opencv_world470.lib" /Fo:build\suite.obj /Fe:build\suite.exe || exit /b 1
build\suite.exe %SUITE%
exit /b %ERRORLEVEL%
