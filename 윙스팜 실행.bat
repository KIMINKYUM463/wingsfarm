@echo off
chcp 65001 >nul
title 윙스팜AI
cd /d "%~dp0"

echo.
echo  ===== 윙스팜AI 실행 =====
echo.

rem 1) Node.js 확인
where node >nul 2>nul
if errorlevel 1 (
  echo  [!] Node.js가 없어요. 열리는 페이지에서 LTS 버전을 설치한 뒤 이 파일을 다시 실행하세요.
  start "" https://nodejs.org/ko/download
  pause
  exit /b 1
)

rem 이미 켜져 있으면 브라우저만 열기 (켜진 채로 설치하면 파일이 잠겨 망가짐)
powershell -NoProfile -Command "try{Invoke-WebRequest http://localhost:3000 -UseBasicParsing -TimeoutSec 3 | Out-Null; exit 0}catch{if($_.Exception.Response){exit 0}; exit 1}" >nul 2>nul
if not errorlevel 1 (
  echo  윙스팜이 이미 켜져 있어요. 브라우저를 열어요.
  start "" http://localhost:3000
  exit /b 0
)

rem 2) 깃허브로 받은 폴더면 최신 버전으로 (실패해도 그냥 진행)
where git >nul 2>nul
if not errorlevel 1 if exist ".git" (
  echo  [1/3] 최신 버전 확인 중...
  git pull --ff-only >nul 2>nul
)

rem 3) 필요한 부품 설치 - 처음이거나 package-lock.json이 바뀌었을 때만
set NEED_INSTALL=0
if not exist "node_modules\.wingsfarm-lock" set NEED_INSTALL=1
if exist "node_modules\.wingsfarm-lock" (
  fc /b package-lock.json "node_modules\.wingsfarm-lock" >nul 2>nul || set NEED_INSTALL=1
)
if "%NEED_INSTALL%"=="0" goto :installed
echo  [2/3] 필요한 부품 설치 중... 처음엔 몇 분 걸려요.
call npm ci
if errorlevel 1 goto :installfail
copy /y package-lock.json "node_modules\.wingsfarm-lock" >nul
:installed

rem 4) 키 파일이 없으면 예시로 만들기 (키는 화면의 설정 - 연결 상태에서 넣어요)
if not exist ".env.local" if exist ".env.example" copy ".env.example" ".env.local" >nul

if /i "%~1"=="--check" (
  echo  점검 완료 - 서버는 켜지 않았어요.
  exit /b 0
)

rem 5) 서버가 뜨면 브라우저 열기
echo  [3/3] 윙스팜을 켜는 중... 이 창을 닫으면 윙스팜이 꺼져요.
start "" /b powershell -NoProfile -WindowStyle Hidden -Command "for($i=0;$i -lt 90;$i++){try{Invoke-WebRequest http://localhost:3000/api/health -UseBasicParsing -TimeoutSec 3 | Out-Null; Start-Process http://localhost:3000; break}catch{Start-Sleep 2}}"
call npm run dev
pause
exit /b 0

:installfail
echo  [!] 설치에 실패했어요. 윙스팜 창을 모두 닫고, 인터넷 연결을 확인한 뒤 다시 실행하세요.
pause
exit /b 1
