@echo off
chcp 65001 >nul
call "%~dp0启动演示.cmd" --stop
powershell.exe -NoProfile -NonInteractive -Command "Start-Sleep -Seconds 2"
