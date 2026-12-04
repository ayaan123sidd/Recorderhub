@echo off
echo Creating Android keystore for RecordHub...
keytool -genkey -v -keystore recordhub-release.keystore -alias recordhub -keyalg RSA -keysize 2048 -validity 10000
echo.
echo Keystore created successfully!
echo Now create keystore.properties file with the credentials you just entered.
pause
