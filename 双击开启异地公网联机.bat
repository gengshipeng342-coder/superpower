@echo off
chcp 65001 >nul
title 超能力飞行棋 · 异地公网穿透联机（游玩期间请勿关闭此窗口）
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\start_tunnel.ps1"
pause
