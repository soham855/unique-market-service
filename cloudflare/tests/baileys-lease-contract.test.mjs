import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const worker = readFileSync(new URL('../worker.js', import.meta.url), 'utf8')
const migration = readFileSync(new URL('../migrations/0007_whatsapp_bot_lease.sql', import.meta.url), 'utf8')
const bot = readFileSync(new URL('../../whatsapp-bot/server.mjs', import.meta.url), 'utf8')
const compose = readFileSync(new URL('../../docker-compose.whatsapp.yml', import.meta.url), 'utf8')

test('Baileys singleton lease is backed by an authenticated D1 lease table', () => {
  assert.match(migration, /CREATE TABLE IF NOT EXISTS whatsapp_bot_leases/)
  assert.match(worker, /action==="lease_acquire"/)
  assert.match(worker, /action==="lease_renew"/)
  assert.match(worker, /action==="lease_release"/)
  assert.match(worker, /X-WhatsApp-Service-Token/)
  assert.match(worker, /WHERE whatsapp_bot_leases\.expires_at<=\? OR whatsapp_bot_leases\.holder_id=excluded\.holder_id/)
})

test('Baileys bot can use Cloudflare D1 lease with Supabase fallback', () => {
  assert.match(bot, /cloudflareBotRequest\('lease_acquire'\)/)
  assert.match(bot, /cloudflareBotRequest\('lease_renew'\)/)
  assert.match(bot, /cloudflareBotRequest\('lease_release'\)/)
  assert.match(bot, /acquire_whatsapp_bot_lease/)
  assert.match(bot, /renew_whatsapp_bot_lease/)
  assert.match(bot, /release_whatsapp_bot_lease/)
})

test('WhatsApp auth volume remains persistent and unchanged', () => {
  assert.match(compose, /unique-market-wa-auth:\/app\/whatsapp-bot\/auth_info/)
  assert.match(bot, /const AUTH_DIR = process\.env\.WA_AUTH_DIR/)
})
