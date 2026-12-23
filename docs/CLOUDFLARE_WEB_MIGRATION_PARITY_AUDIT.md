# Cloudflare Web Migration Parity Audit

Branch: `cloudflare/web-migration-audit`  
Baseline: `84bdac764ec052b74b1a592da8277400cab85fcf`  
Status: audit only; no production cutover or live data changes.

## Executive status

The Cloudflare Worker has a substantial but incomplete authenticated API backed by D1 and R2. The React web portal is still materially coupled to Supabase Auth, PostgREST, Realtime, Storage, and Edge Functions. Replacing environment variables or changing DNS is not a complete migration.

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

## Worker routes verified in source

The source-level route audit found these routes in `cloudflare/worker.js`:

- Identity/profile: `GET /v1/auth/me`, `GET /v1/customer/profile`, `GET /v1/technician/profile`.
- Customer: ticket list, complaint create/detail, visit lookup, complaint payments GET/POST, service report lookup, service review GET/POST, AMC contracts, AMC renewal list/request.
- Technician: jobs list/status, payments list/submission, cash OTP request, completed jobs, reports list/detail/create/update, customer OTP verification, job completion.
- Admin: complaint list/assignment, technician list, customer list, dashboard summary, payment list/status updates, complaint/payment/visit/technician reports, AMC renewal queue/status updates, legacy file manifest.
- Shared: notifications list/read-one/read-all, device token register/remove, R2 file upload/download.
- Internal: health and guarded legacy-storage-copy.

These are route-presence findings only. They do not establish full behavioral parity with the web UI, deployed Worker version, secrets, schema constraints, or end-to-end correctness.

## Specific web parity gaps

1. **Web identity:** Worker verifies Firebase ID tokens; current web login uses Supabase email/password and Supabase phone OTP. No web Firebase app configuration or identity bridge was confirmed. Existing web users cannot be switched safely without account linking and role validation.
2. **Profiles:** Worker exposes customer/technician profile reads, but no verified web profile update or email-change flow was found.
3. **Complaints:** Worker supports customer create/detail/list and technician status/admin assignment. Web modules also need their exact filters, editable fields, status history, access settings, search, and attachment metadata. Verify every component contract before switching.
4. **Admin CRUD:** Worker has selected read/update routes, not a safe replacement for the generic `AdminModule.jsx` CRUD over its configured tables.
5. **Registration:** `CustomerRegister.jsx` invokes Supabase Edge Function `admin-create-account`; a Cloudflare replacement and identity provisioning process are not confirmed.
6. **Payments:** Worker includes customer complaint payments, technician submission, cash OTP, and admin status updates. The web UI additionally reads payment settings, challans, and ledger fields; route/schema compatibility and UPI verification need testing. Cash OTP currently depends on a configured `PAYMENT_OTP_SECRET` and customer in-app notification delivery.
7. **Reports/files:** Worker supports R2 evidence upload/download and report lifecycle routes, but the web flow also writes report rows and generates PDFs. `complaint_attachments` metadata and its ownership policy need explicit API coverage.
8. **Notifications/realtime:** Worker has list/read routes; web currently subscribes to Supabase Realtime. A polling or push/event strategy is still needed for browser updates.
9. **Bank AMC:** Worker exposes customer AMC and renewal endpoints plus admin renewal queue, but the web Bank AMC module directly manages sites, contracts, visits, staff assignments, visit completion, and reminder markers. Full admin/technician visit CRUD and email/WhatsApp reminder parity are not confirmed.
10. **WhatsApp:** web helper invokes Supabase Edge Function `send-whatsapp-notification`; Cloudflare replacement, retries, idempotency and delivery observability need verification.

## Data protection and continuity blockers

- The legacy storage manifest contains 19 files; previously observed copy count was 0 and the migration record failed on a Supabase Storage HTTP 402 response.
- The API Worker previously had no `MIGRATION_SECRET` binding. Do not set an arbitrary value or repeatedly retry source reads while the Supabase project returns quota/payment errors.
- WhatsApp OpenWA/Baileys session data must remain untouched. Meta Cloud API webhook and OpenWA session persistence are separate systems and must not be conflated.
- Firebase Android app registration/package IDs remain a separate mobile release blocker; a successful debug build is not proof of three independently installable apps.
- D1 table counts alone do not prove PostgreSQL constraints, RLS policies, triggers, transactional behavior, or default-value parity.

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


## Deployed Worker versus source-branch drift

A read-only Cloudflare inspection found the live `unique-market-api` deployment at 100% traffic on version `8af856ae-df73-4db9-a905-d80d7a93317e`, created 2026-12-20 12:53:07 UTC. Its D1 and R2 bindings point to the expected production resources.

The downloaded deployed Worker source allocates ticket IDs as `UMWA-YYYYMMDD-######` using a random candidate. The current migration branch source instead uses an atomic D1 counter and the financial-year format `UM-YYZZ/NN`, protected by the ticket-number integrity migration. Therefore the latest branch source is not identical to the deployed Worker. Do not assume a GitHub source change is live, and do not deploy the branch blindly: first review the full version diff, validate the production D1 migration prerequisites, and run a controlled smoke test. Existing ticket IDs must remain unchanged.

The deployed Worker settings currently show only the expected D1 `DB` and R2 `FILES` bindings. This read did not change Worker code, bindings, traffic percentages, D1 data, secrets, DNS, or deployment state.


## Production D1 ticket-counter verification (read-only, 2026-12-21)

The production API D1 database was queried without writes:

- 64 complaint rows exist; no duplicate `ticket_no` values were found in the grouped result.
- 38 rows use the current financial-year pattern `UM-2627/NN`; the maximum existing sequence is 48.
- `complaint_ticket_counter` exists with `id=1,next_number=49`. This is exactly the next unused sequence after the observed maximum, so the branch's atomic counter would allocate 49 on its next successful insert.
- The table is present in production even though `schema_migrations` currently records only the initial public-schema/data import; the ticket-specific migration is not recorded there. Verify the unique index and immutable-ticket trigger directly before deployment.
- Other historical ticket formats remain in the same table (`C/NO-*`, `UM-2026-*`, `UM-WA-*`, `UMWA-*`). Existing values must not be rewritten.

This reduces one uncertainty: the counter row is seeded consistently with existing financial-year ticket numbers. It does not authorize a production deployment. The live Worker still uses random `UMWA-YYYYMMDD-######` generation, so the deployed-versus-branch behavior remains different. Next read-only gate is to verify the production unique index and immutability trigger, then review route behavior and auth before any rollout.


### Ticket integrity constraints confirmed in production

A second read-only D1 inspection confirms `complaints.ticket_no` is already covered by a UNIQUE constraint (SQLite auto-index, origin `u`), and the column is `NOT NULL`. A grouped duplicate scan returned no duplicate ticket numbers. No trigger on `complaints` currently enforces ticket-number immutability. The branch migration `0002_ticket_number_integrity.sql` adds a partial unique index and a before-update immutability trigger; because production already has a table-level unique constraint, review whether the additional partial index is redundant before applying it. The immutability trigger is a separate behavioral change and needs an explicit update-path audit first.


## Production D1 integrity and Worker authorization review (read-only, 2026-12-22)

### D1 relational integrity

A read-only inspection of the production API D1 schema found:

- The inspected operational tables (complaints, customers, payments, service_reports, service_visits, notifications, technicians, and cash_payment_otp_challenges) have no declared SQLite REFERENCES constraints.
- No database triggers are currently present in the production API D1 database.
- SQLite reports foreign-key enforcement enabled, but with no declared foreign-key relationships this does not provide referential-integrity protection for these tables.
- The branch migration 0003_cash_payment_otp_guard.sql is not reflected in the production database: the required payments_require_cash_otp trigger is absent. The API admin payment route separately checks the OTP challenge before approval, but the database-level guard is not active. The trigger migration must be reviewed against current payment status transitions and existing records before application.
- The branch migration 0002_ticket_number_integrity.sql is likewise not applied in production. Its extra unique index appears redundant with the existing complaints.ticket_no UNIQUE constraint; the immutability trigger remains an additional behavioral rule and should not be applied until all ticket update paths are checked.

### Worker authorization findings

1. **R2 upload key scope is insufficiently restricted (high priority).** POST /v1/files permits both technicians and admins to upload to any syntactically valid key. It checks for traversal markers and file type/size, but does not require technician keys to be under the authenticated technician's namespace or prove that the target belongs to an assigned job. A technician can therefore overwrite another user's object if its key is known or guessed. The corresponding GET path applies a technician prefix check, so upload and download authorization are inconsistent. Fix and test the key ownership policy before exposing this route to production clients.
2. **Phone-to-profile resolution can be ambiguous.** Firebase identity is verified, then a profile is selected by matching the last ten digits of the token phone number using a suffix LIKE lookup with LIMIT 1. There is no deterministic ordering or uniqueness check in this lookup. Duplicate or overlapping phone values could resolve to an unintended profile/role. Normalize phone numbers and enforce a unique verified-phone mapping or fail closed when multiple profiles match.
3. **Database integrity currently relies heavily on Worker code.** With no declared foreign keys or triggers, direct D1 writes and future routes can create orphaned complaint/payment/report relationships or bypass invariants. Add constraints only after a read-only orphan audit and migration plan; do not run broad schema changes against production as part of this audit.
4. **Payment OTP enforcement is split across application and intended database layers.** The admin route checks OTP before confirming technician cash payments, but production has no database trigger enforcing the invariant. Verify every payment update path and then apply a tested guard migration with rollback planning.

### Safety status

This review was read-only. No production D1 rows, schema, Worker code, secrets, bindings, traffic percentages, DNS, R2 objects, WhatsApp session files, or deployments were changed. These findings are audit evidence, not a claim that the branch or production is fixed.


### Follow-up orphan and phone-uniqueness checks (read-only, 2026-12-22)

A further production D1 read-only scan found zero duplicate profile phone groups after stripping common formatting characters and comparing the final ten digits. This reduces the observed collision concern for the current dataset, but the Worker lookup still does not fail closed on multiple matches and the database does not enforce a unique normalized phone key.

The following orphan checks returned zero rows: complaints with a missing customer; complaints with a missing technician profile; payments with a missing complaint; service reports with a missing complaint; service reports with a missing technician profile; and service visits with a missing complaint. These clean current counts do not replace declarative foreign-key constraints or protect future writes.


## File-key contract and payment guard follow-up (2026-12-22)

### R2 file-key contract is not yet defined end-to-end

A source review of `cloudflare/worker.js` and `flutter_app/lib/services/cloudflare_api.dart` confirms:

- The Flutter client exposes generic `uploadFile(key, bytes, contentType)` and `downloadFile(key)`; it does not construct or validate a canonical object key.
- Worker upload currently accepts any valid key from a technician or admin and stores `uploadedBy` metadata, but does not enforce that a technician's key begins with their Firebase UID, nor verify that the complaint ID in the key belongs to that technician or that the report is linked to that complaint. A technician can therefore submit another user's UID/complaint key and overwrite an object if its key is known or guessed.
- Worker download authorizes technicians only when the key begins with the Firebase token subject (`claims.sub + "/" `). This is a different identity namespace from the profile ID used for job assignment and `uploadedBy` metadata. No source evidence currently establishes that all client-generated keys use the Firebase UID prefix.
- Customer download authorization checks only the three URL columns in `service_reports`; it does not consult attachment metadata or other object references.

Therefore a prefix-only change would be unsafe until every caller and stored reference is inventoried. Define a canonical key schema (including owner type, owner ID, complaint/report ID, and random object ID), persist object metadata, and authorize uploads/downloads against the associated complaint/report ownership. Add tests for cross-technician overwrite, cross-customer read, admin access, malformed keys, and legacy object compatibility. Do not deploy the current route as a secure general-purpose attachment API.

### Cash-payment OTP trigger coverage

The proposed `0003_cash_payment_otp_guard.sql` trigger protects updates to `payments.status` for technician-originated cash payments. It does not cover updates that change only `payment_status`, nor direct insert paths that create a payment already in a terminal status. Current admin route updates both `status` and `payment_status` together and performs an application-level OTP check, but the trigger alone is not a complete invariant for every possible D1 write path. Before rollout, enumerate all payment write paths and decide whether the invariant must cover both status columns and inserts; test approved/paid/completed transitions, rejected-to-approved transitions, expired OTP, reused OTP, and non-technician cash/card/UPI payments. Do not apply this trigger to production yet.

### Validation status

This is a source-level review only. No R2 objects, D1 rows/schema, Worker deployment, bindings, secrets, DNS, or WhatsApp sessions were changed.


### Correction from full Flutter service inspection

The technician upload helper was subsequently inspected directly. It does generate Firebase-UID-prefixed keys, so the existing technician download prefix check is compatible with the current helper's key format. The remaining high-priority issue is that POST does not enforce that prefix or verify assignment/report ownership; this enables cross-namespace overwrite attempts. The earlier statement that client-generated key format was not established is superseded by this confirmed helper implementation. The helper is the only inspected Cloudflare upload caller found in the Customer/Technician/Admin service layer; it is not proof that no other web or legacy client creates objects.


## Detailed technician file authorization review (2026-12-22)

The full Worker route and Flutter service helper establish a more precise authorization gap:

1. `TechnicianService.uploadServiceFile` constructs `{Firebase UID}/{complaint ID}/{kind}_{timestamp}.{jpg|png}`.
2. Worker `POST /v1/files` checks only role, generic key safety, content type and 10 MB size. It does not require the UID prefix, parse the complaint ID, or check `complaints.technician_id = a.profile.id`. The `uploadedBy` custom metadata records the profile ID but is not an authorization control.
3. Worker `GET /v1/files` does require the Firebase UID prefix for technicians. Current technician-generated keys satisfy that format.
4. Worker `PATCH /v1/technician/reports/:id` checks report ownership, but accepts arbitrary values for `before_photo_url`, `after_photo_url`, and `customer_signature`; it does not verify that the referenced key belongs to the report's complaint and current technician. This permits a technician to attach another key they know to a report they own. Customer read access is then granted when the key is referenced by their report, so reference validation is important.

Recommended fix (not deployed): for technician upload, require exactly the canonical three-segment key shape, require first segment = verified Firebase `claims.sub`, resolve second segment to a complaint assigned to `a.profile.id`, allow-list `kind`, and reject unexpected extension/content-type combinations. For report PATCH, resolve the report's complaint and require every evidence key to match the caller's UID and that complaint ID; reject arbitrary external URLs and legacy keys except through an explicit admin-only migration path. Admin uploads should be separately scoped and audited. Add negative tests for cross-technician upload, unassigned complaint ID, cross-report evidence reference, customer cross-tenant read, and admin workflow.

No Worker source or production data was changed in this audit update.


## Service-completion OTP and workflow authorization review (2026-12-22)

A further source review found an additional control gap in `POST /v1/technician/reports/:id/verify-otp`:

- The route correctly scopes the report lookup to `technician_id = a.profile.id`.
- It compares the submitted value with the stored `customer_otp`, then sets `customer_otp_verified=1`.
- Unlike cash-payment OTP, this service-completion OTP path has no expiry timestamp, attempt counter/lockout, one-time consume condition, or constant-time hash comparison. The code shown also stores the service OTP in plaintext and includes it in an in-app notification.
- Repeated attempts can therefore be made indefinitely while the report exists, and the OTP remains available in the database/report record. This should be treated as a security and workflow-integrity issue before the route is exposed as production-ready.

Recommended remediation: store a keyed hash, add created/expiry/attempts/used fields (or a dedicated challenge table), enforce a short expiry and bounded attempts, consume atomically, and keep the customer-facing notification as the only delivery channel. Preserve legacy reports with a controlled transition path; do not invalidate in-progress service visits during rollout. Add tests for correct/wrong/expired/reused OTP, lockout, concurrent verification, cross-technician report ID, and replay.

Other route-level checks in this pass:
- Technician job status PATCH scopes updates by both complaint ID and technician profile ID.
- Technician report GET/POST and PATCH scope reports/jobs to the authenticated technician.
- Technician payment OTP request scopes payment to `recorded_by` technician.
- Customer complaint, visit, payment, report, and AMC renewal endpoints reviewed in this pass include customer ownership predicates in their principal record lookups.
- These are source-level findings only; they are not a complete penetration test or a deployed runtime verification.

No code, Worker deployment, D1 schema/data, R2 objects, secrets, DNS, or WhatsApp session state was changed.


## OTP lifecycle and test-harness follow-up (2026-12-22)

A follow-up review of the complete Worker authentication helpers and repository test setup confirms:

- `normalizeReport()` strips `customer_otp` from API report objects. This is a useful response-hardening measure, but it does not protect the OTP at rest or prevent replay/brute-force in the verification endpoint.
- The service OTP is generated using `crypto.getRandomValues`, then stored in `service_reports.customer_otp` as a plaintext value and copied into the customer's authenticated in-app notification.
- When a technician POSTs the report endpoint for an already-existing report, the code updates diagnosis/visit metadata but does not issue a fresh OTP. The existing code can therefore remain valid for the lifetime of that report unless another workflow changes it.
- The existing repository has a Flutter unit-test target, but no dedicated Cloudflare Worker/API test runner or test script in the root package manifest. The existing Flutter test only covers phone normalization and email-identifier detection; it does not exercise Worker routes, D1 state transitions, R2 access control, or OTP lifecycle.

Implementation sequencing recommendation:
1. Add a Worker test harness (e.g. Miniflare/Wrangler-compatible test environment) with isolated D1 and R2 bindings; do not run integration tests against production D1.
2. Add service OTP challenge schema and migration with expiry, attempts, consumed timestamp, and keyed hash. Define compatibility for existing in-progress reports before rollout.
3. Change issue/verify paths together; verification must use an atomic conditional update so parallel requests cannot both consume the same challenge.
4. Add regression tests for replay, expiry, lockout, concurrent requests, report ownership, and ensuring API report responses never expose OTP/hash fields.
5. Run tests and CI against a staging D1/R2 environment, then prepare a separate reviewed deployment. Do not apply this migration to production as part of an audit-only change.

This follow-up is documentation-only. No Worker code, migration, CI workflow, Cloudflare resource, production data, DNS, secret, or WhatsApp session was modified.


## Payment and service-completion input validation review (2026-12-22)

A further review of the technician completion and admin payment routes identified two workflow-integrity gaps:

- `POST /v1/technician/jobs/:id/complete` converts `labour_amount` and `other_amount` using `Number(value) || 0`, but does not reject negative amounts or enforce a documented monetary upper bound. The technician report PATCH route also accepts these amount fields without numeric/range validation. This can create invalid service-report financial values even though payment submission itself validates a positive amount.
- `PATCH /v1/admin/payments/:id` allow-lists terminal labels (Approved, Rejected, Paid, Completed), but does not enforce a documented transition matrix from the current state. For example, a previously rejected item can be moved to a paid-like state by an admin request. Technician cash payments still require a verified OTP before paid-like transitions, and the D1 guard is intended to reinforce that condition; however, general status transition and audit-history rules remain underspecified.

Recommended remediation:
1. Validate monetary inputs as finite, non-negative values with an explicit currency precision and business-approved maximum; reject malformed strings rather than silently coercing them to zero.
2. Define a payment state machine (including permitted admin override path), record actor, prior state, new state, timestamp and reason in an immutable status-history table.
3. Add tests for negative, non-numeric, oversized and decimal values; all permitted/forbidden payment transitions; cash OTP gate bypass attempts; and idempotent repeated admin updates.
4. Confirm parity with existing payment/report behavior before enforcing stricter validation, so legitimate historic records and workflows are not broken.

Documentation-only finding. No Worker code, D1 schema/data, R2 objects, secrets, deployment, DNS, or WhatsApp session state was changed.


## Live D1 payment-state and service-report baseline (2026-12-22)

Read-only production D1 inspection was performed against the existing API database. No rows were changed.

### Observed payment states
The current 28 payment rows group into four observed combinations:
- Technician Cash: `confirmed` 15; `pending otp` 10.
- Technician UPI: `confirmed` 2; `pending verification` 1.

No other payment state or source/mode combination appeared in this grouped result. This is a snapshot, not a guarantee that other legacy states cannot exist in future imports. The current admin route's accepted labels (Approved, Rejected, Paid, Completed) therefore do not directly match the existing normalized persisted states (confirmed, pending otp, pending verification); a transition fix must first define canonical normalization and preserve existing UI/API compatibility.

### Service-report baseline
- Production `service_reports` currently has zero rows.
- Its `labour_amount` and `other_amount` columns are `REAL NOT NULL`; there is no existing report data to use as a historical compatibility sample.
- The route still silently coerces invalid/negative technician amount inputs rather than rejecting them. Before setting a maximum, confirm the business-approved per-report ceiling and whether fractional rupees are valid.

### Implementation constraints
1. Preserve current payment UI status labels while mapping them to a canonical internal state model; do not assume Approved/Paid/Completed are equivalent without reviewing all UI callers and reports.
2. Keep customer-verified technician Cash confirmation as a mandatory invariant.
3. Define allowed transitions against the observed `pending otp`, `pending verification`, and `confirmed` states, plus explicit legacy/admin override handling.
4. Add status-history storage and tests only after deciding how historical rows are backfilled and how failed/repeated transitions are presented to the web and Flutter clients.

This was a read-only baseline check. No schema, payment rows, service reports, Worker code, secrets, deployment, DNS, or WhatsApp sessions were changed.


## Payment workflow contract review (read-only source audit, 2026-12-22)

The web payment components and migrations were inspected to resolve the persisted status semantics before defining a Cloudflare transition contract:

- Technician payment entry creates UPI rows with `status='pending'`, `payment_status='Pending Verification'`, `mode='UPI'`, `source='technician'`; it creates Cash rows with `status='pending'`, `payment_status='Pending OTP'`, `mode='Cash'`, `source='technician'`, then invokes the `cash-payment-otp` Edge Function.
- Customer UPI payment entry creates `status='pending'`, `payment_status='Pending Verification'`, `mode='UPI'`, `source='customer'` rows linked to a challan.
- Admin Payment Ledger confirms by writing `status='confirmed'` and `payment_status='Confirmed'`, or rejects by writing `status='rejected'` and `payment_status='Rejected'`. It intentionally withholds direct confirmation for technician Cash rows and displays “Customer OTP required”.
- Existing migration constraints define canonical `status` values as `pending | confirmed | rejected`, `mode` as `Cash | UPI`, and `source` as `customer | technician | admin`. A later migration adds a trigger to move a closed complaint back to resolved when its payment is rejected.
- A legacy TechnicianModule UPI flow inserts a pending technician UPI payment but omits `payment_status`; it also closes the complaint immediately after UTR submission. That is a separate caller contract and must be preserved or deliberately normalized during migration.
- The customer-facing payment history displays `payment_status || status`, while the admin ledger totals use `status`. These are not interchangeable fields. The deployed D1 baseline currently contains technician Cash `confirmed` (15) and `pending otp` (10), technician UPI `confirmed` (2) and `pending verification` (1); these labels do not directly match the web Postgres enum-like status contract.

### Required Cloudflare payment state contract before cutover

1. Keep a canonical machine state separate from display text: `pending`, `confirmed`, `rejected`; derive display labels from mode/source/OTP/verification metadata rather than using display strings as state.
2. Map historical D1 values explicitly (including case/spacing variants) and retain the original value in an audit/legacy field until reconciliation is signed off. Do not bulk-rewrite production rows as part of this audit.
3. Define allowed transitions: pending UPI -> confirmed or rejected by Admin; pending technician Cash -> confirmed only after a valid, unexpired, one-time customer OTP; rejected and confirmed are terminal absent a separately audited Admin correction workflow.
4. Preserve source-specific ownership and complaint/challan links. Customer UPI rows must remain customer-owned; technician submissions must be tied to the submitting technician and an assigned complaint; Admin corrections must be attributable.
5. Do not deploy the current `0003_cash_payment_otp_guard.sql` as-is. Its trigger checks only that `used_at` is non-null and <= `expires_at`; it does not require verification time to be in the future/current, does not bind the OTP challenge to the transition actor, and the migration needs review against the actual Worker OTP write path. The web Postgres trigger is not proof that the D1 Worker has equivalent enforcement.
6. Add isolated tests for every source/mode/status transition, missing and invalid amount, repeated confirmation/rejection, OTP expired/replayed/attempt-limited/concurrent verification, and complaint rollback behavior. Run only against isolated test D1, never production.

This section is a source-contract audit, not an implementation or production change. No Worker code, D1 rows/schema, Supabase data, secrets, DNS, or WhatsApp sessions were modified.


## Cloudflare Worker payment/OTP implementation review (read-only, 2026-12-22)

The current migration-branch Worker source was inspected beyond route presence:

- Customer payment POST currently accepts a mode string without enforcing the web contract's exact `UPI` mode, writes `source='customer_app'` and `status='Pending'`; the web Postgres policy expects `mode='UPI'`, `source='customer'`, and `status='pending'`. This is a concrete schema/contract mismatch that needs an explicit compatibility mapping before portal cutover.
- Technician payment POST writes canonical `status='pending'`, `payment_status='Pending OTP'` or `'Pending Verification'`, and `source='technician'`. It validates assignment and recorded_by ownership and sends in-app notifications to customer/admin profiles.
- Cash OTP request creates/replaces an HMAC-SHA256 challenge with a five-minute expiry and sends the code in a customer in-app notification. It does **not** send the OTP through WhatsApp in this route. The web component's prior UX says the OTP is sent to the customer's registered WhatsApp number. Therefore the current Cloudflare Worker does not yet meet the WhatsApp OTP delivery contract.
- Customer OTP verification checks ownership, expiry, used state and a five-attempt limit, compares HMAC values, atomically consumes the challenge with a conditional update, then confirms the pending payment and notifies admins. However challenge consumption and payment confirmation are separate D1 statements rather than one transaction/batch; failure between them can leave a consumed OTP with a still-pending payment. This needs a transactional implementation and concurrency tests.
- The OTP request path relies on `PAYMENT_OTP_SECRET` (minimum 32 characters); deployment secret presence/value and challenge table migration status must be verified in the target environment before enabling cash collection.
- Worker customer payment inserts currently use `customer_app` source and title-case `Pending`, while technician and admin paths use different casing and labels. All API reads, admin ledger filters/totals and reporting must use a single normalized state contract.

### New blockers / acceptance tests

1. Normalize customer payment request payload, source and status to the agreed contract; reject unsupported modes and require UTR for UPI.
2. Preserve web challan linkage and balance rules, or provide a verified equivalent before switching CustomerPayment.
3. Deliver cash OTP using the approved customer channel (WhatsApp if that remains the required contract), with in-app fallback only if explicitly designed and disclosed; never expose provider secrets client-side.
4. Make OTP consume + payment confirm atomic using a D1 transaction/batch strategy with a conditional state transition; prove concurrent requests cannot double-confirm or strand consumed challenges.
5. Verify production-equivalent secret and schema bindings without revealing secret values; do not write to production during tests.

No code, D1 data/schema, Worker deployment, secrets, DNS, or WhatsApp session was modified by this review.


## Service-completion OTP security review (2026-12-22)

The Cloudflare Worker service-report OTP path is not ready for production parity:

- Technician service start currently stores the six-digit `customer_otp` directly in `service_reports` and includes the plaintext code in an in-app notification. The technician verification endpoint reads and compares that plaintext value.
- The verification path has no expiry timestamp, attempt counter/lockout, one-time-use condition, or atomic consume operation. Repeated guesses and replay remain possible while the report exists.
- Starting service again for an existing report updates visit/diagnosis metadata but does not rotate the OTP; the earlier code remains valid until the report is otherwise changed.
- The API response normalizer removes `customer_otp`, but that does not protect the database value or the notification content.
- Read-only production D1 inspection confirms `service_reports` currently has the plaintext `customer_otp` column and no dedicated hash, expiry, attempts, or consumed-at fields. The production table currently has zero rows, reducing legacy-row migration complexity but not removing the security requirement.

### Required remediation before production enablement

1. Add a migration for a keyed OTP hash, expiry, attempt counter and consumed timestamp; retain a controlled compatibility path for any legacy plaintext rows.
2. Require a dedicated server-side secret and fail closed if it is absent; never expose the secret or OTP hash to clients.
3. Issue/rotate a fresh OTP for each service-start challenge and deliver it through the approved customer channel. Define an explicit fallback if WhatsApp delivery is unavailable.
4. Verify with a conditional, atomic one-time consume that checks technician/report ownership, expiry and attempt limit; make concurrent verification attempts mutually exclusive.
5. Add isolated Worker/D1 tests for valid, wrong, expired, locked, replayed and concurrent OTP attempts, plus cross-technician access and response/notification leakage checks.

Do not deploy this service-OTP path or cut over the service-report workflow until the migration, secret, delivery channel and isolated tests are in place. This review made no production data/schema, Worker, secret, DNS or WhatsApp-session changes.

## Latest React portal and Cloudflare configuration recheck (2026-12-24)

### Direct Supabase coupling confirmed in the current React source

A targeted source inspection of the current `main` branch confirms that the web portal has not yet moved to the Cloudflare API:

- `src/lib/supabase.js` still constructs the Supabase browser client and owns tab-scoped session persistence.
- `src/lib/auth.js` still uses Supabase password login, phone OTP signup/verification, and session methods.
- `src/lib/profile.js` still reads and updates `profiles` through PostgREST.
- `src/lib/realtime.js` still subscribes to Supabase Postgres Changes.
- `src/lib/attachments.js` still uploads to Supabase Storage and creates signed URLs.
- `src/lib/notifications.js` still reads and updates notifications through PostgREST and subscribes to Realtime.
- Direct Supabase calls remain in `RoleDashboard.jsx`, `AdminModule.jsx`, `BankAmcModule.jsx`, `ComplaintModule.jsx`, `CustomerComplaintModule.jsx`, `TechnicianModule.jsx`, `ServiceReportModule.jsx`, `TechnicianPayment.jsx`, and `CustomerPayment.jsx`.
- Specific remaining web contracts include generic Admin CRUD, site/branch and Bank AMC visit management, challan/payment settings, service report PDF generation, complaint attachment metadata, and the `cash-payment-otp` Edge Function.

The Flutter Cloudflare branch does not resolve these React dependencies. It has a separate Firebase Phone OTP client and Cloudflare API adapter; the React portal still imports the Supabase browser client directly.

### Web Firebase identity is not ready to switch

The Flutter Firebase options explicitly reject web initialization. The repository contains an Android Firebase app registration for `com.uniquemarket.instantservices`, but no Firebase web app configuration was confirmed. Do not copy the Android app ID into a web client or switch the web login screen to Firebase without registering a proper web app and validating the authorized domains, phone-auth reCAPTCHA flow, existing phone-to-profile mapping, and role resolution.

### Current live Cloudflare blockers

- The live `unique-market-api` Worker secret list is empty. Its D1 `DB` and private R2 `FILES` bindings are present.
- The deployed Worker contains `POST /_internal/legacy-storage-copy`, but that route fails closed unless `MIGRATION_SECRET` is configured. No such secret is currently present on the API Worker. The GitHub workflow also expects a matching `CLOUDFLARE_MIGRATION_SECRET` Actions secret.
- The legacy copy route fetches the 19 source PDFs directly from the Supabase public Storage object endpoint, then checks each byte length before writing to R2. Previous source reads returned HTTP 402. Adding the migration secret alone will not remove a Supabase Storage quota/payment block.
- The Meta WhatsApp Worker is separate from the API Worker. Its four required secrets are configured, and its deployed source uses the inbound webhook's `phone_number_id`, validates Meta HMAC signatures, deduplicates inbound message IDs, persists WhatsApp leads, and sends Graph API replies/office alerts. A real inbound/outbound test and delivery callback are still required before calling it live-verified.

### Safe next implementation sequence

1. Register a dedicated Firebase web app in the existing Firebase project and supply its public web config through the approved deployment environment; retain Supabase login until OTP and role-mapping tests pass.
2. Add a browser Cloudflare API client using Firebase ID tokens, then migrate profile and notification reads behind explicit endpoints.
3. Replace each direct Supabase feature in isolation; start with customer complaints and private attachments, then technician reports/payments, Admin CRUD, and Bank AMC.
4. Add explicit Worker endpoints for missing contracts before changing their React callers. Do not build a generic unrestricted PostgREST proxy for the browser.
5. Establish a quota-safe export path for the 19 PDFs, verify all 19 object checksums in R2, and only then change report links.
6. Keep Supabase as rollback until all browser roles and critical workflows pass real-device/browser acceptance tests.

This is a read-only source/configuration recheck plus documentation update. No user records, Supabase schema/data, Cloudflare D1/R2 objects, Worker secrets/bindings, production deployments, DNS, or VPS session files were changed.

### Supabase API 402 retry pressure (read-only logs, 2026-12-24)

The Supabase project metadata currently reports `ACTIVE_HEALTHY`, but the last-24-hour edge-log aggregation shows **8,476 HTTP 402 responses** for `POST /rest/v1/rpc/acquire_whatsapp_bot_lease` between 2026-12-22 18:42 UTC and 2026-12-23 18:42 UTC. The requests identify a Node client and service-role API-key role; the logs do not expose the response body/reason, so the precise billing/quota cause is not proven by this query.

This confirms that at least one still-running Node integration continues calling the legacy Supabase lease RPC despite the D1 lease implementation existing in source control. The exact process/container cannot be conclusively identified from these log fields alone. Do not assume the VPS migration is live, and do not repeatedly retry Supabase endpoints. Because VPS access is explicitly out of scope, this retry source cannot be stopped or reconfigured from this migration workflow. Keep the existing WhatsApp session untouched; the remaining safe resolution requires a controlled deployment of the D1-backed bot code to its runtime, which is not being performed without the user's VPS boundary changing.

The PDF migration remains independently blocked: production D1 still reports 19 manifest entries / 107,648 bytes, copied count 0, and the migration record contains the first source-object HTTP 402 failure. The API Worker has no `MIGRATION_SECRET` binding. These blockers are separate from the Meta Cloud API webhook, whose secrets are configured.

This was a read-only log/D1/configuration check and documentation update. No Supabase data/schema, Cloudflare resources, Worker deployment, DNS, secrets, or VPS files were changed.


## Repository credential exposure follow-up (2026-12-24)

The repository is public. A credential-like NVIDIA API key was present in the tracked `.env.example` on the Meta Worker source branch. The current branch head now replaces it with `YOUR_NVIDIA_API_KEY` (commit `ac59577dac8a7ee6b68d814f31f4d9ccdc43caf0`). This edit does not remove the value from Git history. Treat the old value as compromised and revoke/rotate it in the NVIDIA provider console; no provider-side rotation or history rewrite was performed. The key value is intentionally not reproduced here.

The latest Cloudflare migration Flutter validation workflow passed at commit `c2d2fc11266af2d4590188c0fbb8f3e0d6d45a5b`; the subsequent `.env.example`-only cleanup did not trigger that workflow. The unrelated auto-heal monitor run did not expose any workflow jobs in the GitHub Actions API response, so its failure is not diagnosed by this audit.

The migration remains not cutover-ready: React web identity still lacks a registered Firebase web app and a verified Admin phone identity; browser modules still use Supabase directly; 19 legacy PDFs remain uncopied because source reads return HTTP 402; Meta WhatsApp has historical webhook activity but no current end-to-end test; VPS runtime remains intentionally untouched. No production DNS, Supabase shutdown, or user data deletion is authorized by this status note.


## Verified partial implementation follow-up (2026-12-24)

Two isolated web-parity changes are now proposed and validated on separate draft pull requests:

- PR #41 (`cloudflare/web-attachment-api`) adds complaint-scoped D1/R2 attachment list/upload/download endpoints. Access is checked against customer ownership, technician assignment, or Admin role. Upload object keys are generated server-side, MIME types are allow-listed, the body is streamed with a 10 MB cap, and a failed metadata insert removes the just-uploaded R2 object. GitHub Actions passed Worker syntax, schema-contract tests, Flutter analysis and tests at head `4823d4c9c7e8b9783bdfb4cc85b85a24f153208f`. React callers are not switched yet because they still use Supabase Auth.
- PR #42 (`cloudflare/public-reviews-api`) adds a public read-only D1 endpoint and moves the public landing page's review loader off the Supabase RPC. It preserves the existing publish flag, 4+ rating threshold, non-empty name/comment, 500-character comment cap and latest-12 limit. GitHub Actions passed at head `25142c9f42b91fe015eb4e0ffe64aa56975c8bf9`; the Vercel preview for the custom-domain project returned HTTP 200 and its deployment state is READY. The API endpoint itself is not active in production until the Worker change is deployed.

Both pull requests remain draft and neither has been deployed to production. The API Worker has not been updated by these PRs, and the React authenticated portal still depends on Supabase. This is incremental parity work, not a completed migration or cutover.


### Public-review data parity note

A read-only production D1 count after the PR #42 implementation found one `service_feedback` row, one positive rating, and zero rows explicitly marked `publish_to_website=1` with a non-empty comment. The new endpoint therefore returns an empty list today, matching the existing RPC's publication gate; it must not expose the unapproved feedback row. Publishing a review remains an explicit Admin action, not part of migration.


### Credential cleanup scope update

The credential-like NVIDIA value has now been replaced with a placeholder on the active Cloudflare migration branches (`cloudflare/baileys-d1-lease`, `cloudflare/migration-phase-1`, `cloudflare/meta-worker-source-sync`, `cloudflare/web-migration-audit`, and `cloudflare-d1-staging`), as well as the related attachment/review branches and default `main`. The value remains in earlier Git commits, so branch-file cleanup does not revoke it or erase historical exposure. Rotate/revoke it with the NVIDIA provider; do not reuse the old value.
