@echo off
setlocal
title GalZone 图标缓存刷新

echo.
echo   GalZone 图标缓存刷新
echo   ---------------------------------------------
echo   作用：清掉 Windows 资源管理器缓存的旧图标，
echo         让 exe 文件图标和桌面快捷方式图标重新生成。
echo   注意：桌面和任务栏会闪一下（explorer 被重启），属正常现象。
echo.

choice /c YN /n /m "  继续？[Y/N] "
if errorlevel 2 goto :eof

echo.
echo   [1/5] 结束资源管理器...
taskkill /f /im explorer.exe >nul 2>&1
ping -n 3 127.0.0.1 >nul

echo   [2/5] 删除 IconCache.db ...
del /a /f /q "%LOCALAPPDATA%\IconCache.db" >nul 2>&1

echo   [3/5] 删除 iconcache_*.db / thumbcache_*.db ...
del /a /f /q "%LOCALAPPDATA%\Microsoft\Windows\Explorer\iconcache_*.db" >nul 2>&1
del /a /f /q "%LOCALAPPDATA%\Microsoft\Windows\Explorer\thumbcache_*.db" >nul 2>&1

echo   [4/5] 重新启动资源管理器...
start "" explorer.exe
ping -n 3 127.0.0.1 >nul

echo   [5/5] 通知外壳刷新图标关联...
ie4uinit.exe -show >nul 2>&1
ie4uinit.exe -ClearIconCache >nul 2>&1

echo.
echo   完成。
echo   若桌面快捷方式仍显示旧图标：删除该快捷方式，
echo   重新运行安装程序（它会重新创建快捷方式）。
echo.
pause
