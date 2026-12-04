# RecordHub Android - Build & Production Setup Guide

## Issue: "Package appears to be invalid" Error

This error typically occurs when:
1. **Missing or incorrect app signing configuration**
2. **ProGuard/R8 minification issues**
3. **Corrupted APK file**
4. **Architecture mismatch**

## Solutions Applied

### 1. Build Configuration Fixed ✅

The `build.gradle.kts` has been updated to:
- Fallback to debug signing if release keystore is missing
- Disabled minification temporarily (can re-enable after testing)
- Properly configured BuildConfig fields for production URLs

### 2. Create Release Keystore (Required for Production)

#### Option A: Using the provided script

```bash
cd apps/android
.\generate-keystore.bat
```

#### Option B: Manual keystore generation

```bash
keytool -genkey -v -keystore recordhub-release.keystore -alias recordhub -keyalg RSA -keysize 2048 -validity 10000
```

**Important**: Save the passwords you enter! You'll need them for the next step.

### 3. Configure Keystore Properties

Create `apps/android/keystore.properties` file (see `keystore.properties.example`):

```properties
storeFile=recordhub-release.keystore
storePassword=YOUR_STORE_PASSWORD
keyAlias=recordhub
keyPassword=YOUR_KEY_PASSWORD
```

**Security Note**: This file contains sensitive information. Never commit it to version control!

### 4. Build Commands

#### For Testing (Debug Build)
```bash
cd apps/android
.\gradlew assembleDebug
```
Output: `app/build/outputs/apk/debug/app-debug.apk`

#### For Production (Release Build)
```bash
cd apps/android
.\gradlew assembleRelease
```
Output: `app/build/outputs/apk/release/app-release.apk`

#### Clean Build (if issues persist)
```bash
cd apps/android
.\gradlew clean
.\gradlew assembleRelease
```

### 5. Installation Testing

After building, install manually:
```bash
adb install -r app/build/outputs/apk/release/app-release.apk
```

Or drag and drop the APK to your device.

## Configuration Summary

### Production Server
- **IP**: 65.2.4.209
- **API Base URL**: http://65.2.4.209/api/v1/
- **Dashboard URL**: http://65.2.4.209/dashboard
- **Protocol**: HTTP (cleartext enabled in network_security_config.xml)

### App Details
- **Package**: com.academically.recordhub
- **Version Code**: 116
- **Version Name**: 1.1.6-prod
- **Min SDK**: 26 (Android 8.0)
- **Target SDK**: 35 (Android 15)

## Troubleshooting

### If installation still fails:

1. **Enable Unknown Sources**
   - Settings → Security → Install unknown apps → Allow from your file manager

2. **Check Device Architecture**
   - Ensure your app supports the device's CPU architecture
   - Current build supports all architectures (no ABI filters)

3. **Verify APK Signature**
   ```bash
   jarsigner -verify -verbose -certs app-release.apk
   ```

4. **Check logcat for detailed errors**
   ```bash
   adb logcat | grep -i "package"
   ```

5. **Uninstall old version first**
   ```bash
   adb uninstall com.academically.recordhub
   ```

### If minification causes runtime crashes:

Re-enable minification gradually:
1. In `build.gradle.kts`, change `isMinifyEnabled = false` to `true`
2. Test thoroughly
3. Add ProGuard rules for any classes that crash

## Security Notes

⚠️ **HTTP vs HTTPS**: Your app currently uses HTTP. Consider switching to HTTPS for production:
1. Set up SSL certificate on your server (65.2.4.209)
2. Update PROD_BASE_URL in `gradle.properties` to use `https://`
3. Remove the IP from cleartext allowed domains in `network_security_config.xml`

## Quick Fix Checklist

- [x] Build configuration updated with fallback signing
- [x] Minification disabled temporarily
- [x] ProGuard rules enhanced
- [ ] Create keystore file (you need to do this)
- [ ] Create keystore.properties with credentials
- [ ] Build release APK
- [ ] Test installation on device

## Next Steps

1. Run: `cd apps/android && .\generate-keystore.bat`
2. Create `keystore.properties` file with your credentials
3. Build: `.\gradlew assembleRelease`
4. Install and test the APK

---

**Files Modified:**
- `app/build.gradle.kts` - Build configuration with fallback signing
- `app/proguard-rules.pro` - Enhanced ProGuard rules

**Files Created:**
- `generate-keystore.bat` - Keystore generation script
- `keystore.properties.example` - Template for signing configuration
- `BUILD_SETUP.md` - This guide
