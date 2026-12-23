# Meta WhatsApp Cloud API Worker

This file is the source snapshot of the deployed `unique-market-meta-webhook` Cloudflare Worker, captured on 2026-12-24. It is kept in version control so future changes can be reviewed and deployed reproducibly.

## Cloudflare bindings

- `DB`: WhatsApp D1 database.
- `WA_ACCESS_TOKEN`: Meta WhatsApp Cloud API access token (secret).
- `META_APP_SECRET`: Meta app secret used to verify `X-Hub-Signature-256`.
- `META_VERIFY_TOKEN`: webhook subscription verification token.
- `LEAD_NOTIFY_TO`: office WhatsApp destination for new inquiry alerts.

The Worker obtains the WhatsApp `phone_number_id` from the signed inbound webhook metadata; do not hardcode a phone number ID or access token into source control.

## Routes

- `GET /`: Meta webhook subscription verification using `hub.mode`, `hub.verify_token`, and `hub.challenge`.
- `POST /`: validates the Meta HMAC signature, deduplicates inbound message IDs, processes the interactive customer inquiry flow, writes leads and delivery receipts to D1, and sends replies/office alerts through Graph API v25.0.

## Safety

- Keep all four secret values in Cloudflare Worker secrets only; never commit them.
- Keep the existing Baileys VPS session independent. This Worker does not require VPS access.
- Do not use a real customer number for synthetic webhook tests. Use a dedicated Meta test recipient before performing end-to-end tests.
- This snapshot does not prove live message delivery; delivery requires a real inbound test and a corresponding Meta status callback.
