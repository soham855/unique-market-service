import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const worker = readFileSync(new URL('../worker.js', import.meta.url), 'utf8')
const bot = readFileSync(new URL('../../whatsapp-bot/server.mjs', import.meta.url), 'utf8')
const compose = readFileSync(new URL('../../docker-compose.whatsapp.yml', import.meta.url), 'utf8')
const envExample = readFileSync(new URL('../../.env.whatsapp.example', import.meta.url), 'utf8')

test('Baileys REST adapter is token-authenticated and uses allow-listed D1 tables', () => {
  assert.match(worker, /action==="rest"/)
  assert.match(worker, /X-WhatsApp-Service-Token/)
  assert.match(worker, /const allowed=new Set\(\[/)
  assert.match(worker, /PRAGMA table_info/)
  assert.match(worker, /PATCH requires fields and filters/)
  assert.match(worker, /create_quote_lead/)
  assert.match(worker, /insertBody\.id=uuid/)
  assert.match(worker, /Unsupported filter operator/)
  assert.match(bot, /action: 'rest'/)
  assert.match(bot, /CLOUDFLARE_API_URL \+ '\/_internal\/whatsapp'/)
})

test('Baileys uses Cloudflare for data access and keeps Supabase only as explicit fallback', () => {
  assert.match(bot, /WHATSAPP_SERVICE_TOKEN\.length >= 32/)
  assert.match(bot, /Cloudflare D1 REST/)
  assert.match(bot, /cloudflareBotRequest\('find_or_create_customer'/)
  assert.match(bot, /cloudflareBotRequest\('create_complaint'/)
  assert.match(bot, /cloudflareBotRequest\('create_quote_lead'/)
  assert.match(bot, /SUPABASE_SERVICE_ROLE_KEY/)
  assert.match(envExample, /WHATSAPP_SERVICE_TOKEN=/)
})

test('WhatsApp auth secrets remain on the persistent local volume', () => {
  assert.match(compose, /unique-market-wa-auth:\/app\/whatsapp-bot\/auth_info/)
  assert.match(bot, /async function restoreAuthFromSupabase\(\) \{\s*\/\/ Deliberately disabled/)
  assert.match(bot, /async function syncAuthToSupabase\(\) \{\s*\/\/ Deliberately disabled/)
  assert.doesNotMatch(bot, /\.then\(\(\) => syncAuthToSupabase\(\)\)/)
  assert.match(compose, /WHATSAPP_SERVICE_TOKEN/)
})

test('D1 migration includes all WhatsApp sales automation tables and safeguards', () => {
  const migration = readFileSync(new URL('../migrations/0008_whatsapp_sales_automation.sql', import.meta.url), 'utf8')
  for (const table of ['whatsapp_sales_leads', 'sales_followups', 'sales_offers', 'sales_offer_deliveries']) {
    assert.match(migration, new RegExp('CREATE TABLE IF NOT EXISTS ' + table))
    assert.match(worker, new RegExp('"' + table + '"'))
  }
  assert.match(migration, /owner_approved=1 AND consent_verified=1/)
  assert.match(migration, /status <> 'active' OR owner_approved=1/)
  assert.match(migration, /PRIMARY KEY \(offer_id,phone\)/)
})
