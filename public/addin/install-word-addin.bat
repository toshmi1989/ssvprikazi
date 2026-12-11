@echo off
rem Buyruq: Word plaginini shu kompyuterga ulaydi (administrator va umumiy papka shart emas).
rem Foydalanish: ikki marta bosing. Boshqa manzil uchun: install-word-addin.bat https://sizning-domen/addin/manifest.xml
setlocal
set "URL=%~1"
if "%URL%"=="" set "URL=https://prikaz.testuchun.uz/addin/manifest.xml"
set "ID=b4c1f0e2-6d1a-4c53-9e37-5a0f2c1d8a41"
set "DIR=%LOCALAPPDATA%\BuyruqAddin"
if not exist "%DIR%" mkdir "%DIR%"
echo Downloading manifest from %URL%
curl.exe -fsSL "%URL%" -o "%DIR%\manifest.xml"
if errorlevel 1 goto fail
findstr /c:"%ID%" "%DIR%\manifest.xml" >nul
if errorlevel 1 goto fail
reg add "HKCU\Software\Microsoft\Office\16.0\WEF\Developer" /v "%ID%" /t REG_SZ /d "%DIR%\manifest.xml" /f >nul
if errorlevel 1 goto fail
echo.
echo OK. Close Word completely and open it again.
echo Then: Insert - My Add-ins - Developer Add-ins - Buyruq.
echo.
pause
exit /b 0
:fail
echo.
echo FAILED. Check the address, internet access and that the server is updated.
echo.
pause
exit /b 1
