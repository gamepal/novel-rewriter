@echo off
echo === 构建墨工坊便携版 ===

set OUT=dist-portable\墨工坊
set EXE=src-tauri\target\release\ink-workshop.exe

if not exist "%EXE%" (
    echo 请先运行 npm run tauri build 生成 exe
    exit /b 1
)

echo [1/4] 创建输出目录...
if exist dist-portable rmdir /s /q dist-portable
mkdir "%OUT%"

echo [2/4] 复制主程序...
copy "%EXE%" "%OUT%\墨工坊.exe" >nul

echo [3/4] 复制 sidecar...
mkdir "%OUT%\sidecar\dist"
xcopy /s /e /q "sidecar\dist\*" "%OUT%\sidecar\dist\" >nul
xcopy /s /e /q "sidecar\node_modules\*" "%OUT%\sidecar\node_modules\" >nul
copy "sidecar\package.json" "%OUT%\sidecar\" >nul

echo [4/4] 创建启动脚本...
(
echo @echo off
echo cd /d "%%~dp0"
echo set NODE_PATH=%%~dp0sidecar\node_modules
echo start "" "%%~dp0墨工坊.exe"
) > "%OUT%\启动墨工坊.bat"

echo.
echo === 构建完成 ===
echo 输出目录: dist-portable\墨工坊\
echo 直接运行: dist-portable\墨工坊\启动墨工坊.bat
echo.
echo 注意：运行需要系统已安装 Node.js (v18+)
