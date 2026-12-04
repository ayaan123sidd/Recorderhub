# 🌐 Update RecordHub IP Address Guide

## Current IP Address Configuration

### Production Server IP: `65.2.4.209`

This IP is configured in multiple places:

---

## 📱 Android App

### File: `apps/android/gradle.properties`

**Current Configuration:**
```properties
PROD_BASE_URL=http://65.2.4.209
DEV_BASE_URL=http://65.2.4.209
```

**To Change:**
1. Open `apps/android/gradle.properties`
2. Update both URLs to your new IP:
```properties
PROD_BASE_URL=http://YOUR_NEW_IP
DEV_BASE_URL=http://YOUR_NEW_IP
```

### File: `apps/android/app/src/main/res/xml/network_security_config.xml`

**Current Configuration:**
```xml
<domain includeSubdomains="true">65.2.4.209</domain>
<domain includeSubdomains="true">13.233.193.42</domain>
```

**To Change:**
Add your new IP to the allowed domains:
```xml
<domain includeSubdomains="true">YOUR_NEW_IP</domain>
```

---

## 🌐 Backend API

### File: `apps/api/src/main.ts`

**Current Configuration:**
```typescript
const allowedOrigins = process.env.ALLOWED_ORIGINS?.split(',') || [
  'http://localhost:3000',
  'http://localhost:3001',
  'http://65.2.4.209',
  'http://13.233.193.42',
];
```

**To Change:**
Add your new IP to the allowed origins array:
```typescript
const allowedOrigins = process.env.ALLOWED_ORIGINS?.split(',') || [
  'http://localhost:3000',
  'http://localhost:3001',
  'http://65.2.4.209',
  'http://13.233.193.42',
  'http://YOUR_NEW_IP',  // Add this line
];
```

---

## 📋 Summary of Files to Update

| File | What to Change | Why |
|------|----------------|-----|
| `apps/android/gradle.properties` | PROD_BASE_URL and DEV_BASE_URL | Android app API endpoint |
| `apps/android/app/src/main/res/xml/network_security_config.xml` | Add new domain | Allow HTTP traffic to new IP |
| `apps/api/src/main.ts` | Add to allowedOrigins | Allow CORS from new IP |

---

## 🛠️ Quick Update Script

Would you like me to create a script that updates all these files automatically?

**What's your new IP address?**

---

## ⚠️ Important Notes

1. **After changing IP in Android:**
   - Clean and rebuild the APK
   - Reinstall on all devices

2. **After changing IP in backend:**
   - Restart the API server
   - Update environment variables if using them

3. **Don't forget to:**
   - Update DNS records if using domain names
   - Update firewall rules to allow traffic from new IP
   - Update load balancer configuration if applicable

---

## 🧪 Test After Changes

```bash
# Test Android app can reach new API
curl http://YOUR_NEW_IP/api/v1

# Test from production server
curl http://YOUR_NEW_IP/api/v1/calls -H "Authorization: Bearer TOKEN"
```

---

**Current Status:** Waiting for new IP address to proceed with updates.
