# API Authentication & Authorization Fix

This document records the security gap where backend API routes were accessible without logging in, why it needed to be fixed, and the changes applied.

---

## 1. Before the Changes

- `apps/web/src/middleware.ts` only protected frontend page routes (`/dashboard`, `/calls`, `/counselors`, `/device-health`, `/settings`, `/activity`).
- Its matcher explicitly excluded all `/api/*` routes (`/((?!api|_next/static|...))`), leaving API route handlers responsible for their own authentication.
- Only `/api/v1/auth/session`, `/api/v1/auth/logout-all`, and `/api/v1/cron/daily-report` performed authentication/authorization checks.
- All other dashboard, admin, CRM, user management, call log, audio streaming, team, and device listing endpoints executed directly without verifying a session cookie (`recordhub_session`) or `Authorization: Bearer <token>` header.

---

## 2. Reason for Fixing

Leaving these endpoints unauthenticated posed critical security and data-integrity risks:

1. **Unauthorized Data Access**: Anyone could query call logs (`/api/v1/calls`), dashboard KPIs (`/api/v1/dashboard/summary`), counselor lists (`/api/v1/auth/counselors`), device inventories (`/api/v1/devices`), teams (`/api/v1/teams`), user activity/audit sessions (`/api/v1/activity`), and stream call audio recordings (`/api/v1/recordings/[id]/audio`) without logging in.
2. **Unauthorized Account & Team Manipulation**: Unauthenticated callers could create, edit, deactivate, or delete counselor accounts (`/api/v1/auth/register`, `/api/v1/auth/counselors`, `/api/v1/auth/counselors/[id]`), or modify/delete teams (`/api/v1/teams`).
3. **Sensitive Configuration & Admin Actions Exposed**: Unauthenticated requests could read or overwrite Pharmlly CRM settings and retention policies (`/api/v1/settings/crm`, `/api/v1/settings/retention`, `/api/v1/crm/*`), trigger S3/DB reconciliation (`/api/v1/recordings/reconcile`), upload/delete APK releases (`/api/v1/app/releases`), or wipe all activity and audit logs (`DELETE /api/v1/activity`).

---

## 3. After the Fix

### Shared Auth Guard
Added `apps/web/src/lib/require-session.ts` exporting:
- `requireSession(req, allowedRoles?)`: Extracts the session token from `Authorization: Bearer <token>` or the `recordhub_session` cookie, validates it via `checkSession()` (signature, expiry, revocation timestamp, active user, non-guest role), and returns `401` if invalid/missing or `403` if the user's role is not in `allowedRoles`.
- `requireAdmin(req)`: Enforces `SUPER_ADMIN`, `ADMIN`, `COMPANY_ADMIN`, or `MANAGER` roles.

### Secured Endpoints

| Endpoint | Methods Secured | Guard Level |
|---|---|---|
| `/api/v1/activity` | `GET` | `requireSession` |
| `/api/v1/activity` | `DELETE` | `requireAdmin` |
| `/api/v1/app/releases` | `GET`, `POST`, `DELETE`, `PATCH` | `requireAdmin` |
| `/api/v1/auth/register` | `POST` | `requireAdmin` |
| `/api/v1/auth/counselors` | `GET`, `PUT`, `PATCH`, `DELETE` | `requireSession` |
| `/api/v1/auth/counselors/[id]` | `PUT`, `DELETE` | `requireSession` |
| `/api/v1/calls` | `GET`, `POST`, `PUT`, `DELETE` | `requireSession` |
| `/api/v1/calls/assign` | `POST` | `requireSession` |
| `/api/v1/calls/review` | `POST` | `requireSession` |
| `/api/v1/crm/status` | `GET` | `requireAdmin` |
| `/api/v1/crm/test-connection` | `POST` | `requireAdmin` |
| `/api/v1/crm/verify-week` | `POST` | `requireAdmin` |
| `/api/v1/dashboard/summary` | `GET` | `requireSession` |
| `/api/v1/devices` | `GET` | `requireSession` |
| `/api/v1/recordings/reconcile` | `GET`, `POST` | `requireAdmin` |
| `/api/v1/recordings/[id]/audio` | `GET` | `requireSession` |
| `/api/v1/settings/crm` | `GET`, `POST` | `requireAdmin` |
| `/api/v1/settings/retention` | `GET`, `POST` | `requireAdmin` |
| `/api/v1/teams` | `GET`, `POST`, `PUT`, `DELETE` | `requireSession` |

### Intentionally Public / Separate-Auth Endpoints
These routes remain accessible without a web session cookie because they handle login, Android app updates/syncing, or cron jobs:
- **Authentication**: `/api/v1/auth/login`, `/api/v1/auth/validate`, `/api/v1/auth/session`
- **Android App Updates**: `/api/v1/app/check-update`, `/api/v1/app/download`
- **Android Device & Call/Recording Sync**: `/api/v1/devices/register`, `POST /api/v1/devices`, `/api/v1/calls/batch-sync`, `/api/v1/recordings/upload-initiate`, `/api/v1/recordings/upload-complete`, `/api/v1/recordings/[id]/upload-data`, `/api/v1/recordings/[id]/upload-complete`
- **Activity Heartbeat**: `POST /api/v1/activity`
- **Scheduled Cron**: `/api/v1/cron/daily-report` (protected by `CRON_SECRET`)
