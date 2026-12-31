@echo off
chcp 65001 >nul
title 超能力飞行棋 · 游戏服务器（游玩时请勿关闭此窗口）
cd /d "%~dp0"
echo ============================================
echo   超能力飞行棋 正在启动...
echo   游戏网页会自动在浏览器中打开！
echo   玩的时候不要关掉这个黑框窗口哦～
echo ============================================
start "" "http://localhost:3088"
node server/index.mjs
pause
