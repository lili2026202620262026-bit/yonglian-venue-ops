@echo off
setlocal
chcp 65001 >nul
pushd "%~dp0"
set "YLENV=D:\YLMiniconda3\envs\maxiaohei"
if not exist "%YLENV%\python.exe" set "YLENV=%USERPROFILE%\miniconda3\envs\maxiaohei"
if not exist "%YLENV%\python.exe" (
    echo Please set YLENV in this script to the maxiaohei environment path.
    pause
    exit /b 1
)
set "PATH=%YLENV%;%YLENV%\Library\bin;%PATH%"
set "PYTHONUTF8=1"
"%YLENV%\python.exe" backend\launcher.py --open %*
if errorlevel 1 pause
popd
endlocal
