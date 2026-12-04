# 🔒 API Security Test - Local Verification Guide

## Issue: `/api/v1/calls` endpoint is exposing data

### What I Changed (Not Pushed Yet):
1. ✅ Restricted CORS from `origin: '*'` to specific allowed domains
2. ✅ Added origin validation with logging

---

## 🧪 Test 1: Verify Current Issue (Before Fix)

### Test if endpoint is accessible WITHOUT authentication:

```bash
# Test from command line (PowerShell)
curl http://65.2.4.209/api/v1/calls

# Or using Invoke-WebRequest
Invoke-RestMethod -Uri "http://65.2.4.209/api/v1/calls" -Method GET
```

**Expected Result if VULNERABLE:**
- Returns call data (BAD ❌)

**Expected Result if SECURE:**
- Returns 401 Unauthorized (GOOD ✅)

---

## 🧪 Test 2: Check with Authentication Header

```bash
# Test WITH a valid JWT token
curl -H "Authorization: Bearer YOUR_JWT_TOKEN" http://65.2.4.209/api/v1/calls
```

**Expected Result:**
- Returns call data (GOOD ✅ - this means auth works)

---

## 🔍 Diagnosis: Why It Might Be Exposing Data

### Reason 1: JWT Guard Not Working
**Problem:** The `@UseGuards(AuthGuard('jwt'))` decorator is not functioning

**Check:**
```bash
# In your production server, check logs:
pm2 logs api

# Look for any JWT errors or warnings
```

**Verify JWT_SECRET is set:**
```bash
# On production server:
echo $JWT_SECRET

# Or check in your .env file
cat /path/to/.env | grep JWT_SECRET
```

### Reason 2: Global Middleware Bypass
**Problem:** Some middleware might be bypassing guards

**Solution Applied:** Added stricter CORS validation in `main.ts`

### Reason 3: CORS Wildcard Allowing Anyone
**Problem:** `origin: '*'` allows ANY website to call your API

**Solution Applied:** Restricted to specific domains only

---

## 📋 Steps to Test the Fix Locally

### Step 1: Start your API server locally

```bash
cd apps/api
npm run start:dev
```

### Step 2: Test WITHOUT authentication (should fail)

```bash
# This should return 401 Unauthorized
curl http://localhost:4000/api/v1/calls
```

### Step 3: Test WITH authentication (should work)

First, login to get a token:
```bash
curl -X POST http://localhost:4000/api/v1/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"your-email@example.com","password":"your-password"}'
```

Copy the JWT token from response, then:
```bash
curl -H "Authorization: Bearer YOUR_JWT_TOKEN" http://localhost:4000/api/v1/calls
```

### Step 4: Test from browser (simulate external access)

Open browser console (F12) and run:
```javascript
// This should fail with CORS or 401
fetch('http://localhost:4000/api/v1/calls')
  .then(r => r.json())
  .then(d => console.log(d))
  .catch(e => console.error('Expected error:', e));
```

---

## 🛠️ Additional Security Fixes Needed

### 1. Add Rate Limiting
Create `apps/api/src/guards/throttle.guard.ts`:
```typescript
import { ThrottlerGuard } from '@nestjs/throttler';
```

### 2. Add IP Whitelisting (Optional)
If your Android app always comes from specific IPs, whitelist them.

### 3. Check Production Environment Variables

Create a `.env` file if missing (DO NOT COMMIT THIS):
```env
# Production Environment Variables
JWT_SECRET=your-super-secret-key-here-change-this
MONGODB_URI=mongodb://your-mongodb-connection
PORT=4000
NODE_ENV=production

# Allowed Origins for CORS
ALLOWED_ORIGINS=http://65.2.4.209,http://13.233.193.42
```

---

## 🚨 CRITICAL: What to Check on Production Server

### SSH into your production server:
```bash
ssh user@65.2.4.209
```

### Check 1: Is JWT_SECRET set?
```bash
# Check environment variables
env | grep JWT

# Or check PM2 environment
pm2 env 0  # Replace 0 with your app ID
```

### Check 2: Check API logs for errors
```bash
# View real-time logs
pm2 logs api

# Check for authentication errors
pm2 logs api | grep -i "unauthorized\|jwt\|auth"
```

### Check 3: Test the actual endpoint
```bash
# From the production server itself
curl http://localhost:4000/api/v1/calls
```

---

## 🔧 If It's Still Exposing Data After Fix

### Emergency Hot Fix (Add to controller directly):

Edit `apps/api/src/modules/calls/calls.controller.ts`:

```typescript
import { Controller, Get, Post, Patch, Body, Param, Query, UseGuards, Request, UnauthorizedException } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { CallsService } from './calls.service';
import { AuthGuard } from '@nestjs/passport';

@ApiTags('Calls')
@ApiBearerAuth()
@Controller('calls')
export class CallsController {
  constructor(private readonly callsService: CallsService) {}

  // Add manual check in each method
  private verifyAuth(req: any) {
    if (!req.user || !req.user.organizationId) {
      throw new UnauthorizedException('Authentication required');
    }
  }

  @ApiOperation({ summary: 'List and filter calls with server-side pagination' })
  @UseGuards(AuthGuard('jwt'))
  @Get()
  async findAll(@Request() req, @Query() query: any) {
    this.verifyAuth(req); // Double-check authentication
    return this.callsService.findAll(
      req.user.organizationId,
      query,
      req.user.role,
      req.user.userId,
    );
  }

  // ... rest of the methods
}
```

---

## 📊 Expected Test Results

| Test | Without Auth | With Valid Auth | With Invalid Auth |
|------|--------------|-----------------|-------------------|
| GET /api/v1/calls | ❌ 401 Error | ✅ Returns data | ❌ 401 Error |
| POST /api/v1/calls/batch-sync | ❌ 401 Error | ✅ Success | ❌ 401 Error |
| GET /api/v1/calls/:id | ❌ 401 Error | ✅ Returns data | ❌ 401 Error |

---

## 📝 Next Steps

1. ✅ Test locally using the commands above
2. ✅ Verify authentication is working
3. ✅ Check production environment variables
4. ✅ Monitor logs for any JWT errors
5. ⚠️ **ONLY AFTER CONFIRMING LOCALLY**, deploy to production

---

## 🔐 Production Deployment Checklist

- [ ] JWT_SECRET is set and strong (32+ characters)
- [ ] MONGODB_URI is correct
- [ ] ALLOWED_ORIGINS includes only your domains
- [ ] No `.env` file is committed to git
- [ ] PM2 is restarted after changes: `pm2 restart api`
- [ ] Test the endpoint after deployment
- [ ] Monitor logs: `pm2 logs api --lines 100`

---

**STATUS: Changes made locally, NOT pushed to GitHub yet.**
**Next: Test locally first, then we'll deploy to production.**
