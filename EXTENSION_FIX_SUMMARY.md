# ✅ Chrome Extension - Default URL Fixed

## 🔧 What Was Fixed

### File: `extensions/whatsapp-web-tracker/popup.html`

**Before (Line 34):**
```html
<input type="url" id="serverUrl" placeholder="https://your-recordhub-domain.com" required value="http://localhost:3000">
```

**After:**
```html
<input type="url" id="serverUrl" placeholder="http://65.2.4.209" required value="http://65.2.4.209">
```

---

## ✅ Change Summary

| Field | Old Value | New Value |
|-------|-----------|-----------|
| Default URL | `http://localhost:3000` | `http://65.2.4.209` |
| Placeholder | `https://your-recordhub-domain.com` | `http://65.2.4.209` |

---

## 📦 How to Repackage the Extension

### Option 1: Load Unpacked (For Testing)

1. Open Chrome and go to: `chrome://extensions/`
2. Enable "Developer mode" (toggle in top right)
3. Click "Load unpacked"
4. Select folder: `C:\Users\A\Desktop\Recorderhub\extensions\whatsapp-web-tracker`
5. The extension will be installed with the new default URL

### Option 2: Create ZIP for Distribution

**Using PowerShell:**
```powershell
cd C:\Users\A\Desktop\Recorderhub\extensions
Compress-Archive -Path "whatsapp-web-tracker\*" -DestinationPath "RecordHub-WhatsApp-Tracker-v1.0.8.zip" -Force
```

**Using Windows Explorer:**
1. Navigate to: `C:\Users\A\Desktop\Recorderhub\extensions\whatsapp-web-tracker`
2. Select all files and folders inside
3. Right-click → "Send to" → "Compressed (zipped) folder"
4. Name it: `RecordHub-WhatsApp-Tracker-v1.0.8.zip`

### Option 3: Create CRX Package (For Chrome Web Store)

1. Go to: `chrome://extensions/`
2. Enable "Developer mode"
3. Click "Pack extension"
4. Extension root directory: `C:\Users\A\Desktop\Recorderhub\extensions\whatsapp-web-tracker`
5. Click "Pack Extension"
6. You'll get a `.crx` file and `.pem` key (keep the .pem file secret!)

---

## 🚀 Distribute to Users

### Method 1: Share ZIP File
- Send the ZIP file to users
- They extract and load it as "unpacked extension"

### Method 2: Host on Chrome Web Store
- Upload the ZIP to Chrome Web Store Developer Dashboard
- Users can install directly from Chrome Web Store

### Method 3: Enterprise Deployment
- Use Chrome Enterprise policy to push the extension
- Configure via Group Policy or MDM

---

## 🧪 Test the Extension

### Step 1: Install the Extension
1. Load the extension in Chrome (see above)
2. Pin the extension to toolbar

### Step 2: Open Extension Popup
1. Click the RecordHub icon in Chrome toolbar
2. You should see: **Default URL is now `http://65.2.4.209`** ✅

### Step 3: Login
1. Enter counselor email
2. Enter password
3. Click "Connect Extension"
4. Should connect to your production server

### Step 4: Test Call Tracking
1. Open WhatsApp Web: https://web.whatsapp.com
2. Make or receive a WhatsApp call
3. Extension should capture it and sync to server

---

## 📋 Extension Version

- **Name:** RecordHub - WhatsApp Web Call Tracker
- **Version:** 1.0.8
- **Default Server:** http://65.2.4.209
- **Manifest Version:** 3 (Chrome MV3)

---

## 🔐 Permissions Required

The extension requires these permissions:
- ✅ **tabs** - To detect WhatsApp Web tabs
- ✅ **storage** - To store credentials and call logs
- ✅ **alarms** - For background sync
- ✅ **tabCapture** - To record call audio
- ✅ **offscreen** - For audio processing

---

## 🌐 Supported Domains

The extension has permission to access:
- ✅ `https://web.whatsapp.com/*`
- ✅ `http://localhost:*/*` (for local development)
- ✅ `http://127.0.0.1:*/*` (for local development)
- ✅ `https://*.vercel.app/*` (if you deploy on Vercel)
- ✅ `<all_urls>` (to sync with your server)

---

## ⚠️ Important Notes

### For Users:
1. The extension will now **default to `http://65.2.4.209`** instead of localhost
2. Users don't need to manually type the URL anymore
3. They can still change it if needed (e.g., for testing)

### For Production:
1. **Consider HTTPS:** You're using HTTP (not secure)
   - Recommended: Get SSL certificate and use `https://65.2.4.209`
   - Or use a domain name: `https://recordhub.yourdomain.com`

2. **Update Server CORS:** Make sure your API allows the extension
   - Already configured in `apps/api/src/main.ts` ✅

3. **Distribute to Team:** 
   - Send the ZIP or CRX file to all counselors
   - Provide installation instructions

---

## 🛠️ Quick Distribution Script

Create this script to package and distribute:

```powershell
# Package Extension Script
# Save as: package-extension.ps1

$extensionPath = "C:\Users\A\Desktop\Recorderhub\extensions\whatsapp-web-tracker"
$outputPath = "C:\Users\A\Desktop\RecordHub-Extension-v1.0.8.zip"

# Create ZIP
Write-Host "Packaging RecordHub Chrome Extension..." -ForegroundColor Cyan
Compress-Archive -Path "$extensionPath\*" -DestinationPath $outputPath -Force

Write-Host "✅ Extension packaged successfully!" -ForegroundColor Green
Write-Host "📦 Location: $outputPath" -ForegroundColor Yellow
Write-Host ""
Write-Host "Next steps:" -ForegroundColor Cyan
Write-Host "1. Send this ZIP to your team"
Write-Host "2. They extract and load in Chrome"
Write-Host "3. Default URL is now http://65.2.4.209"
Write-Host ""

# Open folder
explorer.exe (Split-Path $outputPath)
```

**Run it:**
```powershell
.\package-extension.ps1
```

---

## 📝 Installation Instructions for Users

Share this with your team:

### Installing RecordHub WhatsApp Tracker Extension

1. **Download the Extension**
   - Get the `RecordHub-WhatsApp-Tracker-v1.0.8.zip` file
   - Extract it to a folder (e.g., `C:\RecordHub-Extension`)

2. **Install in Chrome**
   - Open Chrome
   - Go to: `chrome://extensions/`
   - Enable "Developer mode" (top right toggle)
   - Click "Load unpacked"
   - Select the extracted folder
   - Extension should appear in your toolbar

3. **Login**
   - Click the RecordHub icon
   - Enter your work email
   - Enter your password
   - Click "Connect Extension"
   - ✅ Default server is already set to: `http://65.2.4.209`

4. **Use WhatsApp Web**
   - Open: https://web.whatsapp.com
   - Scan QR code to login
   - Make or receive calls
   - Calls are automatically tracked!

---

## ✅ Summary

| Item | Status |
|------|--------|
| Default URL Changed | ✅ From `localhost:3000` to `65.2.4.209` |
| Extension Version | ✅ 1.0.8 |
| Ready for Distribution | ✅ Yes |
| Tested | ⚠️ Please test before distributing |

---

**Next Steps:**
1. ✅ Load extension in Chrome to test
2. ✅ Verify login works with 65.2.4.209
3. ✅ Test call tracking on WhatsApp Web
4. ✅ Package and distribute to team

---

**Files Modified:**
- `extensions/whatsapp-web-tracker/popup.html` - Default URL changed

**Status:** ✅ READY TO DEPLOY
