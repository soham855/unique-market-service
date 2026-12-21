# Cloudflare Web Migration Parity Audit

Branch: `cloudflare/web-migration-audit`  
Baseline: `84bdac764ec052b74b1a592da8277400cab85fcf`  
Status: audit only; no production cutover or live data changes.

## Executive status

The Cloudflare Worker already has a partial authenticated API backed by D1 and R2. The React web portal is still materially coupled to Supabase Auth, PostgREST, Realtime, Storage, and Edge Functions. Replacing environment variables or changing DNS is not a complete migration.

## Confirmed web dependencies

| Area | Current Supabase dependency | Migration requirement |
|---|---|---|
| Authentication | `src/lib/auth.js`, `src/lib/supabase.js`; email/password login, phone OTP registration/verification, session persistence | Decide and implement a supported web identity flow; preserve existing accounts and role mapping |
| Profile | `src/lib/profile.js` | Authenticated profile read/update API, including email update/verification behavior |
| Role | `src/lib/role.js` and app bootstrap | Resolve role from verified identity and D1 profile |
| Complaint create/list/update | `ComplaintForm.jsx`, `ComplaintList.jsx`, `ComplaintModule.jsx`, `CustomerComplaintModule.jsx` | Customer/admin/technician CRUD, filters, assignment, status history, service access settings |
| Admin operations | `AdminModule.jsx`, `AdminComplaintKanban.jsx`, `TechnicianAdmin.jsx`, `CustomerRegister.jsx` | Generic CRUD must become explicit allow-listed endpoints; replace `admin-create-account` Edge Function |
| Bank AMC | `BankAmcModule.jsx` | Sites, contracts, visits, scheduling, technician assignment, email/reminder workflows |
| Payments | `CustomerPayment.jsx`, `TechnicianModule.jsx`, `TechnicianPayment.jsx`, `PaymentLedger.jsx` | Customer payment requests, UTR verification, cash OTP request/verify, payment ledger/settings |
| Service reports | `ServiceReportModule.jsx`, `TechnicianServiceHistory.jsx`, `CustomerServiceHistory.jsx` | Report create/update, completion transition, report PDF, before/after images, signatures |
| Attachments | `src/lib/attachments.js`, complaint modules | Authenticated upload/download, metadata, object ownership checks, signed/private access |
| Notifications | `NotificationBell.jsx`, `src/lib/notifications.js`, `TechnicianModule.jsx` | List, mark-one-read, mark-all-read, delivery and realtime/polling strategy |
| Realtime | `src/lib/realtime.js`, complaint and notification components | Cloudflare-compatible event delivery or bounded polling; preserve authorization per user |
| WhatsApp | `src/lib/whatsapp.js`, complaint flow | Replace Supabase Edge Function invocation with authenticated server-side Cloudflare workflow; do not expose provider credentials |

## Existing Worker routes observed

The current `cloudflare/worker.js` includes health, Firebase-token verification, customer profile/tickets/complaint create, technician profile/jobs/payments/completed-jobs/reports, admin complaints/technicians/customers/payments/summary/reports/AMC renewals, notifications list/read-all, device tokens, and R2 file access/upload.

This is partial parity only. Existing routes must be tested against the actual web component request/response contracts before wiring the portal to them.

## Known gaps to close before web cutover

1. Web authentication/session bridge and account migration plan.
2. Profile read/update and email-change verification.
3. Complaint list filters, details, update, assignment, status history and admin/technician actions.
4. Allow-listed admin CRUD for customers, technicians, settings, sites, AMC contracts and visits.
5. Customer registration/admin account creation replacement.
6. Payment settings, customer payment submission, cash OTP flow, and payment approval/reconciliation.
7. Service report creation/update and PDF generation.
8. Complaint attachment upload, metadata and customer/technician/admin authorization.
9. Notification mark-one-read and realtime/polling behavior.
10. Bank AMC reminders, completion notifications and email delivery parity.
11. WhatsApp notification delivery and idempotency.
12. D1 foreign-key/unique/check constraints, indexes, RLS-equivalent authorization and transactional behavior.
13. Automated browser tests for Customer, Technician, Admin and Bank AMC workflows.

## Storage and continuity blockers

- The legacy storage manifest contains 19 files; previously observed copy count was 0 and the migration record failed on a Supabase Storage HTTP 402 response.
- The API Worker previously had no `MIGRATION_SECRET` binding. Do not set an arbitrary value or repeatedly retry source reads while the Supabase project returns quota/payment errors.
- WhatsApp OpenWA/Baileys session data must remain untouched. Meta Cloud API webhook and OpenWA session persistence are separate systems and must not be conflated.
- Firebase Android app registration/package IDs remain a separate mobile release blocker; a successful debug build is not proof of three independently installable apps.

## Safe migration order

1. Implement and test missing Cloudflare API endpoints behind Firebase-authenticated authorization.
2. Build a web auth bridge and verify existing user-to-profile mapping without disabling Supabase Auth.
3. Migrate one portal workflow at a time behind a feature flag; retain rollback to Supabase.
4. Validate D1/R2 permissions, data parity, notifications, payments, AMC reminders and WhatsApp.
5. Migrate/export legacy files using a quota-safe source path and verify checksums.
6. Run end-to-end tests and operational monitoring.
7. Only after all gates pass, plan DNS and production cutover. Do not delete or disable the old system until rollback is no longer required.

## Acceptance gates

- No production user loses login or role access.
- All migrated records and files reconcile with source counts and checksums.
- No cross-customer, cross-technician or unauthorized admin data access.
- Payment and cash OTP workflows are idempotent and auditable.
- AMC reminders and complaint notifications are delivered once, with retry visibility.
- Customer, Technician, Admin and Bank AMC critical paths pass automated and real-device tests.
- Rollback path is documented and verified.
