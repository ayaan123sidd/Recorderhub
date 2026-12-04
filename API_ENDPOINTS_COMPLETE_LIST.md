# 📡 RecordHub API - Complete Endpoint Reference

**Base URL:** `http://65.2.4.209/api/v1`

---

## 🏥 Health Check

### Root Health Check
- **Endpoint:** `GET /api/v1`
- **Auth Required:** ❌ No
- **Description:** API health check
- **Response:**
  ```json
  {
    "status": "ok",
    "service": "RecordHub REST API",
    "version": "1.0.0",
    "docs": "/docs",
    "timestamp": "2024-11-30T..."
  }
  ```

---

## 🔐 Authentication Module (`/api/v1/auth`)

### 1. Login
- **Endpoint:** `POST /api/v1/auth/login`
- **Auth Required:** ❌ No (Public)
- **Security Status:** ✅ Public (OK)
- **Description:** User authentication
- **Request Body:**
  ```json
  {
    "email": "user@example.com",
    "pass": "password123"
  }
  ```
- **Response:**
  ```json
  {
    "accessToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
    "user": {
      "id": "...",
      "email": "user@example.com",
      "role": "SALES_AGENT"
    }
  }
  ```

### 2. Register Counselor ⚠️ CRITICAL VULNERABILITY
- **Endpoint:** `POST /api/v1/auth/register`
- **Auth Required:** ❌ **NO (EXPOSED!)**
- **Security Status:** 🔴 **CRITICAL - ANYONE CAN CREATE ADMIN ACCOUNTS**
- **Should Require:** COMPANY_ADMIN role + JWT token
- **Description:** Register new counselor/user account
- **Request Body:**
  ```json
  {
    "email": "newuser@example.com",
    "firstName": "John",
    "lastName": "Doe",
    "role": "COMPANY_ADMIN",
    "pass": "password123"
  }
  ```

### 3. Get All Counselors ⚠️ CRITICAL VULNERABILITY
- **Endpoint:** `GET /api/v1/auth/counselors`
- **Auth Required:** ❌ **NO (EXPOSED!)**
- **Security Status:** 🔴 **CRITICAL - ANYONE CAN VIEW ALL USERS**
- **Should Require:** COMPANY_ADMIN or SALES_MANAGER role + JWT token
- **Description:** List all registered counselors
- **Response:**
  ```json
  [
    {
      "id": "...",
      "email": "user@example.com",
      "firstName": "John",
      "lastName": "Doe",
      "role": "SALES_AGENT",
      "isActive": true
    }
  ]
  ```

### 4. Update Counselor ⚠️ CRITICAL VULNERABILITY
- **Endpoint:** `PUT /api/v1/auth/counselors/:id`
- **Auth Required:** ❌ **NO (EXPOSED!)**
- **Security Status:** 🔴 **CRITICAL - ANYONE CAN MODIFY USER ACCOUNTS**
- **Should Require:** COMPANY_ADMIN role + JWT token
- **Description:** Update counselor details/role
- **Request Body:**
  ```json
  {
    "firstName": "Jane",
    "lastName": "Smith",
    "role": "COMPANY_ADMIN",
    "email": "newemail@example.com",
    "pass": "newpassword"
  }
  ```

### 5. Delete Counselor ⚠️ CRITICAL VULNERABILITY
- **Endpoint:** `DELETE /api/v1/auth/counselors/:id`
- **Auth Required:** ❌ **NO (EXPOSED!)**
- **Security Status:** 🔴 **CRITICAL - ANYONE CAN DELETE USER ACCOUNTS**
- **Should Require:** COMPANY_ADMIN role + JWT token
- **Description:** Delete counselor account
- **Response:**
  ```json
  {
    "success": true,
    "message": "Counselor deleted successfully"
  }
  ```

---

## 📞 Calls Module (`/api/v1/calls`)

### 6. List Calls with Filters
- **Endpoint:** `GET /api/v1/calls`
- **Auth Required:** ✅ Yes (JWT Bearer token)
- **Security Status:** ✅ Protected
- **Roles:** All authenticated users
- **Description:** List and filter calls with pagination
- **Query Parameters:**
  - `page` (number, default: 1)
  - `limit` (number, default: 20)
  - `agentId` (string, optional)
  - `direction` (string: INCOMING/OUTGOING, optional)
  - `channel` (string: CELLULAR/WHATSAPP, optional)
  - `status` (string: ANSWERED/UNANSWERED/MISSED, optional)
- **Example:** `GET /api/v1/calls?page=1&limit=20&direction=OUTGOING`
- **Response:**
  ```json
  {
    "items": [
      {
        "id": "...",
        "agentName": "John Doe",
        "phoneNumberMasked": "******5678",
        "direction": "OUTGOING",
        "status": "ANSWERED",
        "channel": "CELLULAR",
        "startTime": "2024-11-30T10:00:00Z",
        "durationSeconds": 180,
        "disposition": "New Contact"
      }
    ],
    "total": 150,
    "page": 1,
    "totalPages": 8
  }
  ```

### 7. Batch Sync Call Events
- **Endpoint:** `POST /api/v1/calls/batch-sync`
- **Auth Required:** ✅ Yes (JWT Bearer token)
- **Security Status:** ✅ Protected
- **Roles:** All authenticated users
- **Description:** Sync offline call events from mobile app
- **Request Body:**
  ```json
  {
    "callEvents": [
      {
        "deviceId": "device123",
        "idempotencyKey": "call_abc123",
        "phoneNumber": "+919876543210",
        "direction": "OUTGOING",
        "status": "ANSWERED",
        "channel": "CELLULAR",
        "startTime": "2024-11-30T10:00:00Z",
        "endTime": "2024-11-30T10:03:00Z",
        "durationSeconds": 180,
        "simSlot": 1,
        "disposition": "New Contact"
      }
    ]
  }
  ```
- **Response:**
  ```json
  {
    "syncedCount": 1,
    "duplicateCount": 0,
    "syncedIds": ["call_abc123"],
    "duplicates": []
  }
  ```

### 8. Get Single Call Details
- **Endpoint:** `GET /api/v1/calls/:id`
- **Auth Required:** ✅ Yes (JWT Bearer token)
- **Security Status:** ✅ Protected
- **Roles:** All authenticated users
- **Description:** Get detailed call information with recording status
- **Response:**
  ```json
  {
    "call": {
      "id": "...",
      "agentName": "John Doe",
      "direction": "OUTGOING",
      "status": "ANSWERED",
      "channel": "CELLULAR",
      "startTime": "2024-11-30T10:00:00Z",
      "durationSeconds": 180,
      "phoneNumberMasked": "******5678",
      "disposition": "New Contact",
      "recordingStatus": "UPLOADED"
    },
    "recording": {
      "id": "...",
      "durationSeconds": 178,
      "fileSizeBytes": 2048000,
      "mimeType": "audio/mp4",
      "checksumSha256": "abc123..."
    }
  }
  ```

### 9. Update Call Disposition
- **Endpoint:** `PATCH /api/v1/calls/:id/disposition`
- **Auth Required:** ✅ Yes (JWT Bearer token)
- **Security Status:** ✅ Protected
- **Roles:** All authenticated users
- **Description:** Update call disposition/notes
- **Request Body:**
  ```json
  {
    "disposition": "Follow-up Required"
  }
  ```
- **Response:**
  ```json
  {
    "success": true,
    "disposition": "Follow-up Required"
  }
  ```

---

## 🎙️ Recordings Module (`/api/v1/recordings`)

### 10. Initiate Recording Upload
- **Endpoint:** `POST /api/v1/recordings/upload-initiate`
- **Auth Required:** ✅ Yes (JWT Bearer token)
- **Security Status:** ✅ Protected
- **Roles:** All authenticated users
- **Description:** Get S3 presigned URL for uploading recording
- **Request Body:**
  ```json
  {
    "callId": "call_id_here",
    "fileSizeBytes": 2048000,
    "mimeType": "audio/mp4",
    "checksumSha256": "abc123...",
    "durationSeconds": 180
  }
  ```
- **Response:**
  ```json
  {
    "recordingId": "...",
    "uploadUrl": "https://s3.amazonaws.com/...",
    "expiresIn": 3600
  }
  ```

### 11. Complete Recording Upload
- **Endpoint:** `POST /api/v1/recordings/:id/upload-complete`
- **Auth Required:** ✅ Yes (JWT Bearer token)
- **Security Status:** ✅ Protected
- **Roles:** All authenticated users
- **Description:** Mark recording upload as complete
- **Response:**
  ```json
  {
    "success": true,
    "status": "UPLOADED"
  }
  ```

### 12. Get Recording Stream URL
- **Endpoint:** `GET /api/v1/recordings/:id/stream`
- **Auth Required:** ✅ Yes (JWT Bearer token)
- **Security Status:** ✅ Protected
- **Roles:** All authenticated users
- **Description:** Get short-lived presigned URL for playback (5 minutes)
- **Response:**
  ```json
  {
    "streamUrl": "https://s3.amazonaws.com/...",
    "expiresIn": 300
  }
  ```

---

## 📱 Devices Module (`/api/v1/devices`)

### 13. Register Device
- **Endpoint:** `POST /api/v1/devices/register`
- **Auth Required:** ✅ Yes (JWT Bearer token)
- **Security Status:** ✅ Protected
- **Roles:** All authenticated users
- **Description:** Register mobile device and capabilities
- **Request Body:**
  ```json
  {
    "deviceId": "device123",
    "model": "Samsung Galaxy S21",
    "osVersion": "Android 13",
    "appVersion": "1.1.6",
    "hasDualSim": true,
    "hasWhatsAppAccess": true
  }
  ```
- **Response:**
  ```json
  {
    "success": true,
    "deviceId": "device123"
  }
  ```

### 14. Device Heartbeat
- **Endpoint:** `POST /api/v1/devices/:deviceId/heartbeat`
- **Auth Required:** ✅ Yes (JWT Bearer token)
- **Security Status:** ✅ Protected
- **Roles:** All authenticated users
- **Description:** Send device health status
- **Request Body:**
  ```json
  {
    "batteryLevel": 85,
    "isCharging": false,
    "storageAvailableMB": 5000,
    "lastSyncTime": "2024-11-30T10:00:00Z"
  }
  ```
- **Response:**
  ```json
  {
    "success": true
  }
  ```

### 15. Get Team Device Health
- **Endpoint:** `GET /api/v1/devices`
- **Auth Required:** ✅ Yes (JWT Bearer token)
- **Security Status:** ✅ Protected
- **Roles:** All authenticated users (filtered by organization)
- **Description:** View device health for entire team
- **Response:**
  ```json
  [
    {
      "deviceId": "device123",
      "agentName": "John Doe",
      "model": "Samsung Galaxy S21",
      "batteryLevel": 85,
      "lastSeen": "2024-11-30T10:00:00Z",
      "status": "ACTIVE"
    }
  ]
  ```

---

## 📊 Analytics Module (`/api/v1/analytics`)

### 16. Get Executive KPIs
- **Endpoint:** `GET /api/v1/analytics/kpis`
- **Auth Required:** ✅ Yes (JWT Bearer token)
- **Security Status:** ✅ Protected
- **Roles:** All authenticated users (org-scoped)
- **Description:** Get key performance indicators
- **Response:**
  ```json
  {
    "totalCalls": 1500,
    "totalDuration": 180000,
    "answeredCalls": 1200,
    "missedCalls": 300,
    "averageDuration": 120
  }
  ```

### 17. Get Time Series Data
- **Endpoint:** `GET /api/v1/analytics/time-series`
- **Auth Required:** ✅ Yes (JWT Bearer token)
- **Security Status:** ✅ Protected
- **Roles:** All authenticated users (org-scoped)
- **Description:** Get call volume and duration over time
- **Response:**
  ```json
  {
    "series": [
      {
        "date": "2024-11-30",
        "callCount": 150,
        "totalDuration": 18000
      }
    ]
  }
  ```

### 18. Get Agent Leaderboard
- **Endpoint:** `GET /api/v1/analytics/leaderboard`
- **Auth Required:** ✅ Yes (JWT Bearer token)
- **Security Status:** ✅ Protected
- **Roles:** All authenticated users (org-scoped)
- **Description:** Get agent performance rankings
- **Response:**
  ```json
  [
    {
      "agentName": "John Doe",
      "totalCalls": 200,
      "totalDuration": 24000,
      "rank": 1
    }
  ]
  ```

---

## 📚 Documentation

### 19. Swagger/OpenAPI Docs
- **Endpoint:** `GET /docs`
- **Auth Required:** ❌ No
- **Security Status:** ✅ Public (OK for docs)
- **Description:** Interactive API documentation
- **Access:** http://65.2.4.209/docs

---

## 🔢 Summary Statistics

### Total Endpoints: 19

### Security Status Breakdown:

| Status | Count | Endpoints |
|--------|-------|-----------|
| 🔴 **CRITICAL (Exposed)** | **4** | `/auth/register`, `/auth/counselors`, `/auth/counselors/:id` (PUT), `/auth/counselors/:id` (DELETE) |
| ✅ **Protected (Good)** | **13** | All `/calls/*`, `/recordings/*`, `/devices/*`, `/analytics/*` |
| 🟢 **Public (OK)** | **2** | `/`, `/auth/login`, `/docs` |

### By Module:

| Module | Endpoints | Protected | Exposed |
|--------|-----------|-----------|---------|
| Health | 1 | 0 | 1 (OK) |
| Auth | 5 | 1 | 4 ⚠️ |
| Calls | 4 | 4 ✅ | 0 |
| Recordings | 3 | 3 ✅ | 0 |
| Devices | 3 | 3 ✅ | 0 |
| Analytics | 3 | 3 ✅ | 0 |
| **Total** | **19** | **14** | **5** |

---

## 🚨 CRITICAL ISSUES

### Exposed Admin Endpoints (IMMEDIATE FIX REQUIRED):

1. ❌ `POST /api/v1/auth/register` - **Anyone can create admin accounts**
2. ❌ `GET /api/v1/auth/counselors` - **Anyone can view all users**
3. ❌ `PUT /api/v1/auth/counselors/:id` - **Anyone can modify users**
4. ❌ `DELETE /api/v1/auth/counselors/:id` - **Anyone can delete users**

### Attack Scenario Example:

```bash
# Step 1: Attacker creates admin account (NO AUTH REQUIRED!)
curl -X POST http://65.2.4.209/api/v1/auth/register \
  -H "Content-Type: application/json" \
  -d '{
    "email": "hacker@evil.com",
    "firstName": "Hacker",
    "lastName": "Evil",
    "role": "COMPANY_ADMIN",
    "pass": "hacked123"
  }'

# Step 2: Attacker logs in with their new admin account
curl -X POST http://65.2.4.209/api/v1/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email": "hacker@evil.com", "pass": "hacked123"}'

# Step 3: Attacker now has full admin access to everything!
```

---

## 🔧 Testing Commands

### Test Protected Endpoint (Should Return 401):
```bash
curl http://65.2.4.209/api/v1/calls
```

### Test Exposed Admin Endpoint (CURRENTLY WORKS - BAD!):
```bash
curl http://65.2.4.209/api/v1/auth/counselors
```

### Test With Valid Token (Should Work):
```bash
# Login first
TOKEN=$(curl -X POST http://65.2.4.209/api/v1/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"your@email.com","pass":"password"}' \
  | jq -r '.accessToken')

# Use token
curl -H "Authorization: Bearer $TOKEN" http://65.2.4.209/api/v1/calls
```

---

## 📝 Notes

- **Base URL:** All endpoints are prefixed with `/api/v1`
- **Authentication:** Most endpoints require JWT Bearer token in `Authorization` header
- **CORS:** Currently allows all origins (fixed locally, not deployed)
- **Rate Limiting:** ❌ Not implemented (recommended to add)
- **Request Logging:** ❌ Not implemented (recommended to add)

---

**Last Updated:** November 30, 2024  
**Security Status:** 🔴 HIGH RISK - 4 critical vulnerabilities found  
**Action Required:** Apply security fixes IMMEDIATELY
