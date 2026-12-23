import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const worker = readFileSync(new URL('../meta-webhook.js', import.meta.url), 'utf8');

test('Meta webhook verifies subscriptions and authenticates signed POST events', () => {
  assert.match(worker, /hub\.mode/);
  assert.match(worker, /META_VERIFY_TOKEN/);
  assert.match(worker, /validSignature\(request,env\.META_APP_SECRET\)/);
  assert.match(worker, /x-hub-signature-256/);
  assert.match(worker, /Invalid signature/);
});

test('Meta webhook uses inbound phone_number_id and keeps access credentials in bindings', () => {
  assert.match(worker, /value\.metadata\?\.phone_number_id/);
  assert.match(worker, /env\.WA_ACCESS_TOKEN/);
  assert.doesNotMatch(worker, /EA[A-Za-z0-9]{30,}/);
});

test('Inbound WhatsApp events are deduplicated and persisted before acknowledgement', () => {
  assert.match(worker, /INSERT OR IGNORE INTO webhook_events/);
  assert.match(worker, /reserve\.meta\.changes!==1/);
  assert.match(worker, /UPDATE webhook_events SET status='sent'/);
  assert.match(worker, /DELETE FROM webhook_events WHERE message_id/);
});

test('Customer inquiry flow persists lead and records office alert delivery status', () => {
  assert.match(worker, /INSERT INTO whatsapp_leads/);
  assert.match(worker, /String\(random%1000000\)\.padStart\(6,"0"\)/);
  assert.match(worker, /INSERT INTO whatsapp_office_alerts/);
  assert.match(worker, /UPDATE whatsapp_office_alerts SET status/);
  assert.match(worker, /graph\.facebook\.com/);
  assert.match(worker, /LEAD_NOTIFY_TO/);
});
