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
  assert.match(bot, /cloudflareBotRequest\('create_quote_lead'/)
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
