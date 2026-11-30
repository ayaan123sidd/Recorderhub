# Project Changes Log (What Changed, Why, and Necessity)

This document tracks all changes made to **RecorderHub** across the Web Dashboard/API, Chrome Extension, and Android App, why each change was made, and whether it is **necessary for production** or **local-testing only**.

---

## 1. API Security & Role-Based Access Control (Web Backend)

| File(s) | What Changed | Why | Necessary? |
|---|---|---|---|
| `apps/web/src/lib/require-session.ts` *(new)* | Added `requireSession()` and `requireAdmin()` auth guards checking `Authorization: Bearer` or `recordhub_session` cookie. | Middleware only protected UI pages; `/api/v1/*` routes were previously open without login. | **Yes (Critical)** |
| `apps/web/src/app/api/v1/auth/counselors/route.ts`, `[id]/route.ts`, `register/route.ts` | Added `requireSession` (`GET`) and `requireAdmin` (`POST`, `PUT`, `PATCH`, `DELETE`). | Prevented unauthenticated users or regular counselors from creating, editing, promoting, or deleting user accounts. | **Yes (Critical)** |
| `apps/web/src/app/api/v1/teams/route.ts` | Added `requireSession` (`GET`) and `requireAdmin` (`POST`, `PUT`, `DELETE`), plus `escapeRegex()`. | Prevented unauthorized team changes and MongoDB regex injection. | **Yes (Critical)** |
| `apps/web/src/app/api/v1/calls/route.ts`, `assign/route.ts`, `review/route.ts` | Added `requireSession` on `GET`/`POST`/`PUT` and `requireAdmin` on `DELETE`. | Prevented unauthenticated access to call logs and unauthorized deletion of call records. | **Yes (Critical)** |
| `apps/web/src/app/api/v1/dashboard/summary/route.ts`, `devices/route.ts`, `activity/route.ts`, `recordings/[id]/audio/route.ts` | Added `requireSession` (and `requireAdmin` on `DELETE /activity`). | Prevented unauthenticated access to dashboard KPIs, device lists, activity logs, and audio recordings. | **Yes (Critical)** |
| `apps/web/src/app/api/v1/app/releases/route.ts`, `crm/*`, `settings/*`, `recordings/reconcile/route.ts` | Added `requireAdmin` on all handlers. | Protected APK release management, Pharmlly CRM credentials/sync, S3 retention rules, and DB reconciliation. | **Yes (Critical)** |
| `apps/web/src/app/api/v1/cron/daily-report/route.ts` | Changed missing `CRON_SECRET` check to fail closed in production (`NODE_ENV !== 'production'`). | Prevented open cron execution if `CRON_SECRET` is unset in production. | **Yes (Critical)** |
| `apps/web/src/app/api/v1/calls/batch-sync/route.ts` | Removed `stack: err.stack` from HTTP 500 error responses. | Prevented leaking internal server file paths/stack traces. | **Yes (Security)** |
| `apps/web/src/app/api/v1/recordings/[id]/audio/route.ts`, `upload-complete/route.ts`, `[id]/upload-complete/route.ts` | Escaped dynamic `id` / `recordingId` strings before passing into MongoDB `$regex`. | Prevented regex injection / ReDoS errors on malformed IDs. | **Yes (Security)** |

---

## 2. Forgot Password & Change Password (Web + Android)

| File(s) | What Changed | Why | Necessary? |
|---|---|---|---|
| `apps/web/src/lib/models.ts` | Added `resetPasswordTokenHash` and `resetPasswordExpiresAt` to `UserSchema`. | Stores hashed 6-digit OTP and 15-minute expiry for password resets. | **Yes (Required for feature)** |
| `apps/web/src/app/api/v1/auth/forgot-password/route.ts` *(new)* | Validates email, checks user exists & is active (`404`/`403` otherwise), generates 6-digit OTP, and emails it via `mailer.ts`. | Enables email-based password reset requested by team lead. | **Yes (Required for feature)** |
| `apps/web/src/app/api/v1/auth/reset-password/route.ts` *(new)* | Validates 6-digit OTP + expiry and updates `passwordHash` with `bcryptjs`. | Completes the email password reset flow. | **Yes (Required for feature)** |
| `apps/web/src/app/api/v1/auth/change-password/route.ts` *(new)* | Protected by `requireSession`; verifies current password and updates to new password. | Allows logged-in users to change their own password. | **Yes (Required for feature)** |
| `apps/web/src/components/ui/login-form.tsx`, `apps/web/src/app/page.tsx` | Added **Forgot password?** link and 2-step reset modal on web login. | User interface for Forgot Password on web. | **Yes (Required for feature)** |
| `apps/web/src/components/UserProfileMenu.tsx` | Added **Change Password** button and modal in profile menu. | User interface for Change Password on web. | **Yes (Required for feature)** |
| `apps/android/.../RecordHubApi.kt`, `OnboardingScreen.kt`, `SettingsScreen.kt` | Added `forgotPassword`, `resetPassword`, `changePassword` API calls and Compose dialogs with email/OTP/password validation. | User interface for Forgot Password & Change Password in Android app. | **Yes (Required for feature)** |

---

## 3. Storage & Environment Configuration

| File(s) | What Changed | Why | Necessary? |
|---|---|---|---|
| `apps/web/src/lib/aws.ts` | Added optional `S3_ENDPOINT` + `forcePathStyle: true` support to `S3Client`. | Allows local MinIO (`http://localhost:9000`) to work without breaking AWS S3 in production (where `S3_ENDPOINT` is empty). | **Yes (For local MinIO; safe in prod)** |
| `.env`, `apps/web/.env` *(git-ignored)* | Configured production template for MongoDB Atlas, AWS S3 (`ap-south-1`), and Zoho Mail (`smtppro.zoho.in`). | Standardizes production deployment config without code changes. | **Yes (Production config)** |
| `.env.local`, `apps/web/.env.local` *(git-ignored)* | Configured local test environment (MongoDB URI, local `JWT_SECRET`, `CRON_SECRET`, MinIO, Gmail SMTP). | Enables local testing of web, email, and Android app. | **Local testing only** |

---

## 4. Chrome Extension Bug Fixes (`extensions/whatsapp-web-tracker`)

| File(s) | What Changed | Why | Necessary? |
|---|---|---|---|
| `extensions/whatsapp-web-tracker/background.js` | Declared `let isRecording = false;` and `let offscreenDocExists = false;`; saved `accessToken`; fixed `FORCE_SYNC` not to wipe queue on failure. | Fixed MV3 strict-mode `ReferenceError` crash during recording and prevented silent loss of unsynced calls. | **Yes (Bug fix)** |
| `extensions/whatsapp-web-tracker/popup.js` | Updated **Sync Now** button to read `remainingPending` from `FORCE_SYNC` instead of unconditionally clearing storage. | Prevents losing unsynced calls when server is offline. | **Yes (Bug fix)** |

---

## 5. Local-Only Changes (Must Revert Before Production Release)

| File(s) | What Changed | Why | Necessary? |
|---|---|---|---|
| `apps/android/app/src/main/java/com/academically/recordhub/data/remote/ApiConstants.kt` | Changed `DEFAULT_BASE_URL` and `DASHBOARD_URL` from `http://13.233.193.42/...` to `http://localhost:3000/...`. | Needed so your USB-connected phone (`adb reverse tcp:3000 tcp:3000`) tests against your local PC server instead of AWS. | **Local testing ONLY — revert to your production URL before building a release APK** |
| `apps/android/local.properties` *(git-ignored)* | Set `sdk.dir` to your local Android SDK path. | Required by Gradle on your PC to compile Android APKs. | **Local machine only** |
| `apps/web/src/app/api/v1/auth/login/route.ts` | Added `akhilesh.rawat@academically.com` to `DEFAULT_ACCOUNTS`. | Added your test manager account for first-login testing. | **Optional (Remove if not wanted in prod)** |
| `package-lock.json` | Updated after `npm install`. | Records installed workspace dependencies. | **Optional / Standard** |
