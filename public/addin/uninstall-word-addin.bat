@echo off
reg delete "HKCU\Software\Microsoft\Office\16.0\WEF\Developer" /v "b4c1f0e2-6d1a-4c53-9e37-5a0f2c1d8a41" /f
rd /s /q "%LOCALAPPDATA%\BuyruqAddin"
echo Done. Restart Word.
pause
