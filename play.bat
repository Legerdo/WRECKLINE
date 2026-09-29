@echo off
rem ============================================================
rem  폭쇄특급 WRECKLINE - 원클릭 실행 (Windows)
rem  1) 의존성 설치(최초 1회)  2) 빌드(없거나 오래됐을 때)
rem  3) 로컬 서버 실행 후 브라우저 열기
rem ============================================================
chcp 65001 >nul
setlocal
cd /d "%~dp0"
title WRECKLINE

where node >nul 2>nul
if errorlevel 1 (
  echo [오류] Node.js 가 설치되어 있지 않습니다.
  echo        https://nodejs.org 에서 LTS 버전^(20 이상^)을 설치한 뒤 다시 실행하세요.
  pause
  exit /b 1
)

if not exist "node_modules\" (
  echo [1/3] 의존성 설치 중... ^(최초 1회, 1~2분^)
  call npm ci --no-fund --no-audit
  if errorlevel 1 (
    echo [오류] npm 설치에 실패했습니다. 인터넷 연결을 확인하세요.
    pause
    exit /b 1
  )
) else (
  echo [1/3] 의존성 확인 완료
)

set NEED_BUILD=0
if not exist "dist\index.html" set NEED_BUILD=1
if "%~1"=="--rebuild" set NEED_BUILD=1
if %NEED_BUILD%==1 (
  echo [2/3] 게임 빌드 중...
  call npm run build
  if errorlevel 1 (
    echo [오류] 빌드에 실패했습니다.
    pause
    exit /b 1
  )
) else (
  echo [2/3] 빌드 결과 있음 ^(소스를 고쳤다면 play.bat --rebuild^)
)

echo [3/3] 게임 서버 시작: http://localhost:4173
echo        이 창을 닫으면 게임 서버가 종료됩니다.
start "" "http://localhost:4173/"
call npx vite preview --port 4173 --strictPort
if errorlevel 1 (
  echo.
  echo [오류] 4173 포트를 사용할 수 없습니다. 이미 실행 중인 WRECKLINE 창이 있는지 확인하세요.
  pause
)
endlocal
