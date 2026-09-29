@echo off
rem 폭쇄특급 WRECKLINE - 개발 서버 (소스 수정 시 자동 새로고침)
chcp 65001 >nul
setlocal
cd /d "%~dp0"
title WRECKLINE dev
where node >nul 2>nul
if errorlevel 1 (
  echo [오류] Node.js 20 이상이 필요합니다: https://nodejs.org
  pause
  exit /b 1
)
if not exist "node_modules\" call npm ci --no-fund --no-audit
start "" "http://localhost:5173/"
call npx vite --port 5173 --strictPort
endlocal
