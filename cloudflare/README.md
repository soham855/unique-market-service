# Cloudflare migration — phase 1

This directory contains the Cloudflare Worker deployed as `unique-market-api`.

## Infrastructure
- Worker: `https://unique-market-api.uniquemarket-amc.workers.dev`
- D1: `unique-market-core`
- R2: `unique-market-files` (private bucket; no public access configured)
- Firebase Identity project expected by the Worker: `service-hub-222ho`

## Implemented endpoints
- `GET /health` — D1/R2 binding health.
- `GET /v1/auth/me` — validates Firebase ID token and resolves role from the migrated profile.
- Customer: profile, tickets, complaint creation/detail, visit, service report, payments, reviews, AMC contracts and renewal requests.
- Technician: profile, assigned/completed jobs, status transitions, service visit/report lifecycle, customer OTP verification, before/after/signature metadata.
- Admin: complaints, technician list, assignment, dashboard summary, customers, payments and verification, reports, AMC renewal queue and status updates.
- Notifications: list, mark one read, mark all read.
- Device tokens: authenticated Firebase Messaging token registration/removal in D1.
- `POST /v1/files?key=...` — private R2 upload; authenticated technician/admin; 10 MB limit; JPEG/PNG/WebP/PDF only.
- `GET /v1/files?key=...` — private R2 retrieval with admin, technician-owner and customer-ticket ownership checks.

## Ticket-number parity update
The Worker source now allocates complaint numbers using the D1 global counter and the Supabase financial-year format `UM-YYZZ/NN`. The counter is atomic (SQLite upsert with `RETURNING`) and does not reset at financial-year rollover. Existing ticket numbers are not rewritten. The D1 migration `migrations/0002_ticket_number_integrity.sql` adds a unique partial index and a trigger that rejects ticket-number changes. This migration was applied and verified on the empty `unique-market-staging` database: allocation returned sequential values 1 and 2, duplicate numbers were rejected, and ticket-number edits were blocked. Synthetic test rows and the test counter were removed afterward. The Worker source change is on this migration branch only; it has not been deployed to the production Worker or applied to the production D1 database.

## Technician payment submission API
The Technician app now has a Payments navigation screen, a payment-history list, and a job-detail `Record Customer Payment` form. Cash submissions are clearly labeled `Pending OTP`; UPI submissions require a UTR and are labeled `Pending Verification`. Successful submissions create in-app notifications for the linked customer profile and all admin profiles. These screens and notifications are source-branch changes and require the current CI build and end-to-end testing before release.
Cash collection verification now has two authenticated Worker routes: technicians request a 6-digit OTP for their own pending Cash payment, and only the owning customer profile can verify it. The OTP is HMAC-SHA256 hashed using the Worker secret `PAYMENT_OTP_SECRET` (minimum 32 characters), expires after five minutes, is one-time-use, and locks after five failed attempts. The OTP is delivered only in the customer's in-app notification feed; it is not returned to the technician. Configure the secret with the Cloudflare Worker secret manager before enabling this flow. Without it, request/verify endpoints deliberately return HTTP 503. This in-app delivery is not WhatsApp/SMS delivery.


The Worker now exposes `GET /v1/technician/payments` and `POST /v1/technician/jobs/:id/payments`. Submission is limited to the technician assigned to that complaint; it validates amount and mode, requires a UPI reference for UPI, records `source='technician'` and `recorded_by`, and leaves both Cash and UPI in a pending state. Duplicate pending technician payments for the same complaint are rejected. The Flutter Cloudflare API client and TechnicianService expose matching methods. The payment UI is not yet wired to these methods, and Cash OTP request/delivery/verification is not implemented on Cloudflare; do not confirm Cash payments until that workflow is completed. Source branch only; not deployed.

## Technician OTP response hardening
The Worker response normalizer now removes the raw `customer_otp` field before any service-report object is returned to an app. This covers technician report lists/details as well as customer report reads; the OTP remains delivered only through the customer's authenticated in-app notification, and technician verification still accepts an OTP submitted by the customer. This is a source-branch security fix only and has not been deployed. The cash-payment OTP workflow remains separate and incomplete.

## Cash-payment database guard update
The D1 migration `migrations/0003_cash_payment_otp_guard.sql` adds a database-level guard against technician-originated Cash payments being moved into a successful terminal status without a verified, in-window OTP challenge. It blocks `confirmed`, `approved`, `paid` and `completed` status variants. The migration was applied to `unique-market-staging` and tested with synthetic payments; all four transitions were blocked without a challenge, and test rows were removed. This is a protective database guard only: the Worker still needs authenticated OTP issuance/verification and technician cash-payment workflow endpoints before cash collection is operational on Cloudflare. Do not treat the cash OTP workflow as complete.

## Flutter migration status
The Customer, Technician and Admin Flutter entrypoints now initialize Firebase, use Firebase Phone OTP, resolve roles through the Worker, and use Cloudflare-backed service classes for operational data. Supabase Flutter has been removed from `pubspec.yaml`. This work is on the `cloudflare/migration-phase-1` branch and its Draft PR; it is not merged into the release branch.

The shared Cloudflare API client and primary Admin, Customer, Technician service adapters use Cloudflare endpoints. A source audit of the three app entrypoints and core service adapters found no direct Supabase SDK calls. Runtime workflow coverage, Firebase OTP, and live data validation are still required before cutover. Device-token and operational API routes exist in the Worker, but device delivery still requires end-to-end validation.

## Important migration boundary
This is a migration build, not yet a production cutover. Existing Supabase data remains intact and is not deleted. The D1 schema was generated from Supabase public table metadata. Exact row counts match across all 49 migrated operational tables; primary-key sets were also compared for profiles, customers, complaints, payments, notifications, AMC contracts, technicians and ticket status history, with no missing or extra IDs. PostgreSQL-specific constraints, RLS, triggers and defaults still need explicit parity review. Supabase Storage inventory shows 19 PDF objects (107,648 bytes) in the public `service-reports` bucket. The first R2 copy attempt failed because Supabase returned HTTP 402 (project egress quota); D1 migration ledger therefore remains at 0 copied objects / 0 bytes. Worker retry logic has been fixed. The internal legacy-copy route is now locked behind the `MIGRATION_SECRET` Worker secret and the `CLOUDFLARE_MIGRATION_SECRET` GitHub Actions secret; those secrets must be provisioned before the workflow can call it. Even after that, the source quota must permit reads before the files can be copied. Other listed storage buckets contain no objects. Firebase Phone Authentication must be enabled and tested on physical Android devices.

## Required before production release
1. Verify D1 table-by-table row counts and critical record integrity against Supabase.
2. Migrate private service files to R2 with object-count and checksum reconciliation; add authenticated file retrieval for app previews/downloads.
3. Test Firebase OTP and role resolution for real customer and technician accounts. The current Admin profile has no verified phone number, so Admin sign-in remains blocked until an authorized admin identity is provisioned.
4. Run API integration tests and end-to-end tests on Android devices for all three apps, including camera evidence, GPS, OTP approval, payments and notification delivery.
5. Complete production Android signing and register distinct Firebase Android app IDs for independently installable Customer, Technician and Admin packages.
6. Only after those checks, prepare a controlled production cutover. Do not disable or delete Supabase before sign-off.

Never put Firebase service-account keys, Supabase service-role keys, migration secrets, or Cloudflare API tokens in source control or mobile apps.


## Flutter API client foundation

`flutter_app/lib/services/cloudflare_api.dart` provides a typed, authenticated HTTP client for the currently deployed phase-1 Worker routes. It expects a Firebase ID token provider and includes customer tickets/complaints, technician jobs/status, admin complaints/technicians/assignment, notifications, and private file upload. The primary Admin, Customer and Technician service adapters have been audited and route through the Cloudflare API provider; no direct Supabase SDK calls were found in those service files or app entrypoints. This source audit is not a substitute for runtime tests: validate every screen and workflow against live D1 data before production cutover.

The Admin Payments screen separates `Pending OTP`, `Pending Verification`, `Confirmed`, `Approved`, and `Rejected` queues. Technician-originated Cash payments cannot be approved/paid/completed through the Admin PATCH route until the customer OTP challenge has a successful in-window `used_at` timestamp; the Admin UI therefore offers rejection only for pending technician Cash items. UPI pending-verification items can be approved or rejected. Dashboard pending totals include both Pending OTP and Pending Verification, and collected totals include customer-verified `Confirmed` cash payments.
