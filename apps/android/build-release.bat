@echo off
echo ========================================
echo RecordHub Android - Release Build
echo ========================================
echo.

REM Check if keystore.properties exists
if not exist "keystore.properties" (
    echo [WARNING] keystore.properties not found!
    echo The APK will be signed with debug keys.
    echo For production, create keystore.properties first.
    echo.
    echo Run: generate-keystore.bat
    echo.
    pause
)

echo Cleaning previous builds...
call gradlew.bat clean

echo.
echo Building release APK...
call gradlew.bat assembleRelease

if %ERRORLEVEL% EQU 0 (
    echo.
    echo ========================================
    echo BUILD SUCCESS!
    echo ========================================
    echo.
    echo APK Location:
    echo app\build\outputs\apk\release\app-release.apk
    echo.
    echo To install on device:
    echo adb install -r app\build\outputs\apk\release\app-release.apk
    echo.
) else (
    echo.
    echo ========================================
    echo BUILD FAILED!
    echo ========================================
    echo Check the error messages above.
    echo.
)

pause
