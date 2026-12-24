@echo off
setlocal
cd /d "%~dp0.." || exit /b 1
if not defined OPENCV_ROOT set "OPENCV_ROOT=D:\opencv-4.7.0"
if not defined VS_ROOT set "VS_ROOT=%ProgramFiles(x86)%\Microsoft Visual Studio\2019\Community"
call "%VS_ROOT%\VC\Auxiliary\Build\vcvars64.bat" || exit /b 1
if not exist build mkdir build
set "PATH=%OPENCV_ROOT%;%PATH%"
for %%T in (masked large) do (
    cl /nologo /EHsc /O2 /fp:fast /DNDEBUG /std:c++17 /utf-8 /I "%OPENCV_ROOT%\include" tests\%%T.cpp "%OPENCV_ROOT%\lib\opencv_world470.lib" /Fo:build\%%T.obj /Fe:build\%%T.exe || exit /b 1
    build\%%T.exe || exit /b 1
)
