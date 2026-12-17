@echo off
setlocal
chcp 65001 >nul
pushd "%~dp0"
set "PYTHONUTF8=1"
set "YLENV=D:\YLMiniconda3\envs\maxiaohei"
if not exist "%YLENV%\python.exe" set "YLENV=%USERPROFILE%\miniconda3\envs\maxiaohei"
if exist "%YLENV%\python.exe" (
    set "PATH=%YLENV%;%YLENV%\Library\bin;%PATH%"
    "%YLENV%\python.exe" backend\quick_demo.py %*
) else (
    python backend\quick_demo.py %*
)
if errorlevel 1 pause
popd
endlocal
