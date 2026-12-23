import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const worker = readFileSync(new URL('../worker.js', import.meta.url), 'utf8');
const challengeMigration = readFileSync(new URL('../migrations/0004_cash_payment_otp_challenges.sql', import.meta.url), 'utf8');
const guardMigration = readFileSync(new URL('../migrations/0005_cash_payment_otp_guard_v2.sql', import.meta.url), 'utf8');

const canonicalTable = 'cash_payment_otp_challenges';

test('Worker and migrations use the same production OTP challenge table', () => {
  assert.match(challengeMigration, new RegExp('CREATE TABLE IF NOT EXISTS\\s+' + canonicalTable));
  assert.match(guardMigration, new RegExp('FROM\\s+' + canonicalTable));
  assert.match(worker, new RegExp('INSERT INTO\\s+' + canonicalTable));
  assert.match(worker, new RegExp('UPDATE\\s+' + canonicalTable));
  assert.doesNotMatch(worker, /cash_payment_otp_challenges_v2/);
  assert.doesNotMatch(challengeMigration + guardMigration, /cash_payment_otp_challenges_v2/);
});

test('challenge schema and guard bind verification to amount and customer identity', () => {
  for (const column of ['otp_hash', 'expires_at', 'attempts', 'used_at', 'requested_by', 'amount', 'verified_by', 'verified_at', 'locked_at']) {
    assert.match(challengeMigration, new RegExp('\\b' + column + '\\b'));
  }
  for (const condition of ['used_at IS NOT NULL', 'used_at <= c.expires_at', 'verified_by IS NOT NULL', 'verified_at IS NOT NULL', 'c.amount = NEW.amount']) {
    assert.ok(guardMigration.includes(condition), 'Missing OTP guard condition: ' + condition);
  }
});

test('Admin payment route writes canonical machine states and protects terminal states', () => {
  const start = worker.indexOf('if(ap&&m==="PATCH"&&a.role==="admin")');
  assert.notEqual(start, -1, 'Admin payment PATCH route must exist');
  const end = worker.indexOf('if(p==="/v1/admin/reports/complaints"', start);
  assert.notEqual(end, -1, 'Admin payment PATCH route boundary must exist');
  const route = worker.slice(start, end);
  assert.match(route, /raw==="rejected"\?"rejected"/);
  assert.match(route, /"confirmed","approved","paid","completed"/);
  assert.match(route, /current!=="pending"/);
  assert.match(route, /SET amount=\?,status=\?,payment_status=\?/);
  assert.match(route, /pay\.mode==="Cash"&&pay\.source==="technician"&&target==="confirmed"/);
});

const bridge = readFileSync(new URL('../../whatsapp-bot/openwa-bridge.mjs', import.meta.url), 'utf8');

test('OpenWA bridge uses the authenticated Cloudflare API instead of Supabase REST', () => {
  assert.ok(worker.includes("if(p===\"/_internal/whatsapp\"&&m===\"POST\"){"));
  assert.match(worker, /WHATSAPP_SERVICE_TOKEN/);
  for (const action of ['mark_processed', 'get_conversation', 'save_conversation', 'clear_conversation', 'find_or_create_customer', 'create_complaint', 'list_pending_events', 'update_event']) {
    assert.ok(worker.includes('action==="' + action + '"'), 'Missing internal WhatsApp action: ' + action);
  }
  assert.match(bridge, /CLOUDFLARE_API_URL/);
  assert.match(bridge, /WHATSAPP_SERVICE_TOKEN/);
  assert.ok(bridge.includes("/_internal/whatsapp"));
  assert.doesNotMatch(bridge, /SUPABASE_URL|SUPABASE_SERVICE_ROLE_KEY|supabase\s*\(/i);
});

const whatsappMigration = readFileSync(new URL('../migrations/0006_whatsapp_bridge_state.sql', import.meta.url), 'utf8');

test('WhatsApp bridge state tables are provisioned idempotently', () => {
  assert.match(whatsappMigration, /CREATE TABLE IF NOT EXISTS whatsapp_conversation_sessions/);
  assert.match(whatsappMigration, /CREATE TABLE IF NOT EXISTS whatsapp_openwa_processed_events/);
  assert.match(whatsappMigration, /PRIMARY KEY NOT NULL/);
  assert.match(whatsappMigration, /idx_whatsapp_openwa_processed_events_created_at/);
});

const openwaCompose = readFileSync(new URL('../../docker-compose.openwa.yml', import.meta.url), 'utf8');

test('OpenWA Docker Compose no longer injects Supabase service-role credentials', () => {
  assert.match(openwaCompose, /CLOUDFLARE_API_URL/);
  assert.match(openwaCompose, /WHATSAPP_SERVICE_TOKEN/);
  assert.doesNotMatch(openwaCompose, /SUPABASE_URL|SUPABASE_SERVICE_ROLE_KEY/);
});


test('Firebase identity requires phone provider and one exact unique profile match', () => {
  assert.match(worker, /c\.firebase\?\.sign_in_provider!=="phone"/);
  assert.match(worker, /substr\(replace\(replace\(replace\(replace\(replace\(phone/);
  assert.match(worker, /matches\.results\.length!==1/);
  assert.doesNotMatch(worker, /LIKE \? LIMIT 1/);
});

test('Public reviews API preserves approved positive-review publishing rules', () => {
  const start = worker.indexOf('if(p==="/v1/public/reviews"&&m==="GET")');
  assert.notEqual(start, -1, 'Public reviews endpoint must exist');
  const end = worker.indexOf('if(p==="/_internal/legacy-storage-copy"', start);
  const route = worker.slice(start, end);
  for (const condition of ['sf.rating>=4', 'sf.publish_to_website=1', 'trim(COALESCE(sf.comment', 'trim(COALESCE(c.name', 'ORDER BY sf.created_at DESC LIMIT 12', 'substr(trim(sf.comment),1,500)']) {
    assert.ok(route.includes(condition), 'Missing public review rule: ' + condition);
  }
  assert.ok(route.includes('JOIN customers c ON c.id=sf.customer_id'));
});
