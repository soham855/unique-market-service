# Cloudflare migration — phase 1

This directory contains the Cloudflare Worker deployed as `unique-market-api`.

## Infrastructure
- Worker: `https://unique-market-api.uniquemarket-amc.workers.dev`
- D1: `unique-market-core`
- R2: `unique-market-files` (private bucket; no public access configured)
- Firebase Identity project expected by the Worker: `service-hub-222ho`

## Implemented endpoints
- `GET /health` — D1/R2 binding health.
- `GET /v1/auth/me` — validates Firebase ID token and resolves existing profile by verified phone.
- `GET /v1/customer/tickets`
- `POST /v1/customer/complaints`
- `GET /v1/technician/jobs`
- `PATCH /v1/technician/jobs/:id/status`
- `GET /v1/admin/complaints`
- `GET /v1/admin/technicians`
- `POST /v1/admin/complaints/:id/assign`
- `GET /v1/notifications`
- `POST /v1/files?key=...` — authenticated technician/admin upload; 10 MB limit; JPEG/PNG/WebP/PDF only.

## Important migration boundary
The Worker is deployed, but the three Flutter apps still use `supabase_flutter`. Do not point the apps at this API until their service layer and authentication are migrated and tested. This is a phase-1 API foundation, not a production cutover.

The D1 schema was generated from the current Supabase public table metadata. Operational records were copied for the non-auth application tables. Ephemeral OTP/session/push-token tables were intentionally excluded. Supabase remains the source of truth until reconciliation, file migration, authentication and full app testing pass.

## Required before production
1. Configure and test Firebase Phone Authentication for the intended customer, technician and admin accounts.
2. Populate a verified mobile number for the Admin profile. The current Admin profile has no phone number, so phone-based Admin role resolution cannot succeed yet.
3. Add all remaining report, evidence retrieval, payments, AMC, notification write, audit and bank-AMC endpoints with server-side role/ownership checks.
4. Migrate existing private service files to R2 and verify object counts/checksums.
5. Replace direct Supabase calls in all three Flutter apps; add API integration tests and device E2E tests.
6. Reconcile row counts and critical records; only then plan a controlled cutover.

Never put Firebase service-account keys, Supabase service-role keys, or Cloudflare API tokens in source control or mobile apps.


## Flutter API client foundation

`flutter_app/lib/services/cloudflare_api.dart` provides a typed, authenticated HTTP client for the currently deployed phase-1 Worker routes. It expects a Firebase ID token provider and includes customer tickets/complaints, technician jobs/status, admin complaints/technicians/assignment, notifications, and private file upload. This is an additive migration layer only: current Flutter screens and service classes still use Supabase. Do not switch production apps to Cloudflare until remaining workflows are implemented, authentication and authorization are tested, and data/storage reconciliation is signed off.
