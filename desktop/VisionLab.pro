QT += widgets concurrent
CONFIG += c++17 release
CONFIG -= debug
TARGET = VisionLab
TEMPLATE = app
SOURCES += ../desktop/main.cpp
HEADERS += ../desktop/engines.h ../desktop/matcher.h ../desktop/fastshape.h ../desktop/matchwindow.h
RESOURCES += ../desktop/assets.qrc
win32-msvc*:QMAKE_CXXFLAGS += /utf-8
OPENCV = $$(OPENCV_ROOT)
isEmpty(OPENCV): OPENCV = D:/opencv-4.7.0
INCLUDEPATH += $$OPENCV/include
LIBS += -L$$OPENCV/lib -lopencv_world470
RC_ICONS = ../web/icon.ico

win32-msvc*:QMAKE_CXXFLAGS_RELEASE += /fp:fast
