@echo off
cd /d "%~dp0"
title DUCK RACE - AACC
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js chua duoc cai tren may nay.
  echo Vui long cai Node.js LTS mot lan duy nhat, sau do bam lai START_GAME.bat
  pause
  exit /b 1
)
if not exist node_modules (
  echo Dang chuan bi game lan dau. Vui long doi...
  call npm install
  if errorlevel 1 (
    echo Khong the cai thu vien. Kiem tra ket noi Internet va thu lai.
    pause
    exit /b 1
  )
)
start "" http://localhost:3000
node server.js
pause
