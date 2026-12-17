#!/bin/sh
# Если файл не запускается двойным кликом, выполните один раз:
#   chmod +x start-macos.command
# В любом случае работает и так:
#   sh start-macos.command
cd "$(dirname "$0")" || exit 1

URL="http://127.0.0.1:8000/"

if command -v node >/dev/null 2>&1; then
    exec node serve.mjs
fi

if command -v python3 >/dev/null 2>&1; then
    echo "Node.js не найден. Запуск через Python 3..."
    python3 -m http.server 8000 --bind 127.0.0.1 &
    SERVER_PID=$!
    trap 'kill "$SERVER_PID" 2>/dev/null' EXIT INT TERM
    sleep 1
    open "$URL" >/dev/null 2>&1 || true
    echo "Приложение запущено: $URL"
    echo "Остановить: Ctrl+C"
    wait "$SERVER_PID"
    exit $?
fi

echo ""
echo "Не найдены Node.js или Python 3."
echo "Установите одно из них:"
echo "  Node.js:  https://nodejs.org/  (рекомендуется)"
echo "  Python 3: https://www.python.org/downloads/"
echo ""
echo "После установки запустите этот файл снова: sh start-macos.command"
exit 1
