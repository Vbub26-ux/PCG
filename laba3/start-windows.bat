@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"

where node >nul 2>&1
if %ERRORLEVEL%==0 (
    echo Запуск через Node.js...
    node serve.mjs
    echo.
    echo Сервер остановлен.
    pause
    exit /b 0
)

py -3 -c "import sys" >nul 2>&1
if %ERRORLEVEL%==0 (
    echo Node.js не найден. Запуск через Python 3...
    start "laba3 server" py -3 -m http.server 8000 --bind 127.0.0.1
    timeout /t 1 /nobreak >nul
    start "" "http://127.0.0.1:8000/"
    echo Приложение запущено: http://127.0.0.1:8000/
    echo Остановить сервер: закройте окно "laba3 server" или нажмите Ctrl+C в нём.
    pause
    exit /b 0
)

python -c "import sys" >nul 2>&1
if %ERRORLEVEL%==0 (
    echo Node.js не найден. Запуск через Python...
    start "laba3 server" python -m http.server 8000 --bind 127.0.0.1
    timeout /t 1 /nobreak >nul
    start "" "http://127.0.0.1:8000/"
    echo Приложение запущено: http://127.0.0.1:8000/
    echo Остановить сервер: закройте окно "laba3 server" или нажмите Ctrl+C в нём.
    pause
    exit /b 0
)

echo.
echo Не найдены Node.js или Python 3.
echo Установите одно из них:
echo   Node.js: https://nodejs.org/  (рекомендуется)
echo   Python 3: https://www.python.org/downloads/
echo.
echo После установки запустите этот файл снова.
pause
exit /b 1
