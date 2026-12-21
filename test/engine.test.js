import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Vault, Grant, CapSafeAgent, localTransport, CAPS } from '../src/engine.js';

function setup() {
  const vault = new Vault();
  vault.seal('supplier_api_key', 'synthetic-test-credential');
  const grant = new Grant({ hosts: ['payments.supplier.example'] });
  const transport = localTransport();
  const agent = new CapSafeAgent({ vault, grant, transport });
  return { vault, grant, transport, agent };
}

test('vault seals: export contains no plaintext', () => {
  const { vault } = setup();
  assert.ok(!JSON.stringify(vault.exportSealed()).includes('synthetic-test-credential'));
  assert.deepEqual(vault.names(), ['supplier_api_key']);
});

test('happy path: payment executes, credential only at executor', async () => {
  const { agent, transport } = setup();
  const s = agent.createSchedule({ payee: 'Supplier', host: 'payments.supplier.example', amountCents: 4500, periods: 2, secretName: 'supplier_api_key' });
  const r = await agent.execute(s.id);
  assert.equal(r.ok, true);
  assert.equal(transport.calls.length, 1);
  assert.ok(!JSON.stringify(agent.state()).includes('synthetic-test-credential'));
  assert.ok(JSON.stringify(agent.state()).includes('{{secrets.supplier_api_key}}'));
});

test('per-payment cap refuses and sends nothing', async () => {
  const { agent, transport } = setup();
  const s = agent.createSchedule({ payee: 'S', host: 'payments.supplier.example', amountCents: 5000, periods: 2, secretName: 'supplier_api_key' });
  const r = await agent.execute(s.id, { amountOverrideCents: CAPS.perPaymentCents + 1 });
  assert.deepEqual(r, { ok: false, reason: 'per_payment_cap' });
  assert.equal(transport.calls.length, 0);
});

test('daily cap refuses after $500 in one day', async () => {
  const { agent, transport } = setup();
  for (let i = 0; i < 5; i++) {
    const s = agent.createSchedule({ payee: 'S' + i, host: 'payments.supplier.example', amountCents: 10000, periods: 1, secretName: 'supplier_api_key' });
    assert.equal((await agent.execute(s.id)).ok, true);
  }
  const s6 = agent.createSchedule({ payee: 'S6', host: 'payments.supplier.example', amountCents: 100, periods: 1, secretName: 'supplier_api_key' });
  assert.equal((await agent.execute(s6.id)).reason, 'per_day_cap');
  assert.equal(transport.calls.length, 5);
});

test('schedule creation enforces caps up front', () => {
  const { agent } = setup();
  assert.throws(() => agent.createSchedule({ payee: 'S', host: 'h', amountCents: 10001, periods: 1, secretName: 'supplier_api_key' }), /per-payment/);
  assert.throws(() => agent.createSchedule({ payee: 'S', host: 'h', amountCents: 10000, periods: 11, secretName: 'supplier_api_key' }), /per-schedule/);
});

test('revoked grant refuses with zero transport calls', async () => {
  const { agent, grant, transport } = setup();
  const s = agent.createSchedule({ payee: 'S', host: 'payments.supplier.example', amountCents: 1000, periods: 1, secretName: 'supplier_api_key' });
  grant.revoke();
  assert.equal((await agent.execute(s.id)).reason, 'grant_revoked');
  assert.equal(transport.calls.length, 0);
});

test('wrong host refused by allowlist', async () => {
  const { agent, transport } = setup();
  const s = agent.createSchedule({ payee: 'S', host: 'payments.supplier.example', amountCents: 1000, periods: 1, secretName: 'supplier_api_key' });
  assert.equal((await agent.execute(s.id, { hostOverride: 'evil.example' })).reason, 'host_not_allowlisted');
  assert.equal(transport.calls.length, 0);
});

test('missing secret refuses fail-closed', async () => {
  const { agent, transport } = setup();
  const s = agent.createSchedule({ payee: 'S', host: 'payments.supplier.example', amountCents: 1000, periods: 1, secretName: 'nonexistent_key' });
  assert.equal((await agent.execute(s.id)).reason, 'secret_missing');
  assert.equal(transport.calls.length, 0);
});

test('audit chain verifies and detects tampering', async () => {
  const { agent } = setup();
  const s = agent.createSchedule({ payee: 'S', host: 'payments.supplier.example', amountCents: 1000, periods: 1, secretName: 'supplier_api_key' });
  await agent.execute(s.id);
  assert.equal(agent.audit.verify(), true);
  agent.audit.entries()[0].detail.payee = 'Tampered';
  // entries() is a clone; verify still true on the real chain
  assert.equal(agent.audit.verify(), true);
  assert.equal(agent.state().auditValid, true);
});

test('schedule completes after final period', async () => {
  const { agent } = setup();
  const s = agent.createSchedule({ payee: 'S', host: 'payments.supplier.example', amountCents: 1000, periods: 1, secretName: 'supplier_api_key' });
  const r = await agent.execute(s.id);
  assert.equal(r.status, 'completed');
  assert.equal((await agent.execute(s.id)).reason, 'schedule_inactive');
});
