// CapSafe Agent core engine.
// A payment agent that acts with a credential it never sees in raw form,
// inside hard caps it cannot exceed. Fail-closed: any missing grant, cap
// breach, wrong host, or missing secret refuses the action and sends nothing.
import { createCipheriv, createDecipheriv, randomBytes, createHash, timingSafeEqual } from 'node:crypto';

export const CAPS = Object.freeze({
  perPaymentCents: 100_00,   // $100.00 per payment
  perDayCents: 500_00,       // $500.00 per UTC day
  perScheduleCents: 1000_00, // $1,000.00 per schedule lifetime
});

const sha256 = (s) => createHash('sha256').update(s).digest('hex');

// --- Sealed vault: secrets are stored AES-256-GCM sealed. The agent layer
// only ever handles placeholders like {{secrets.supplier_api_key}}.
export class Vault {
  #key; #store = new Map();
  constructor(keyHex) {
    this.#key = keyHex ? Buffer.from(keyHex, 'hex') : randomBytes(32);
    if (this.#key.length !== 32) throw new Error('vault key must be 32 bytes');
  }
  seal(name, value) {
    if (!/^[a-z0-9_]+$/.test(name)) throw new Error('invalid secret name');
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.#key, iv);
    const ct = Buffer.concat([cipher.update(String(value), 'utf8'), cipher.final()]);
    this.#store.set(name, { iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), ct: ct.toString('base64') });
    return `{{secrets.${name}}}`;
  }
  has(name) { return this.#store.has(name); }
  names() { return [...this.#store.keys()]; }
  // Resolution happens only inside the executor boundary, never returned
  // to the agent/UI layer.
  resolveInsideExecutor(name) {
    const rec = this.#store.get(name);
    if (!rec) return null;
    const decipher = createDecipheriv('aes-256-gcm', this.#key, Buffer.from(rec.iv, 'base64'));
    decipher.setAuthTag(Buffer.from(rec.tag, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(rec.ct, 'base64')), decipher.final()]).toString('utf8');
  }
  exportSealed() { return Object.fromEntries(this.#store); } // ciphertext only
}

// --- Hash-chained audit log. Entries carry placeholders, never values.
export class AuditLog {
  #entries = [];
  append(type, detail) {
    const prev = this.#entries.length ? this.#entries[this.#entries.length - 1].hash : 'GENESIS';
    const entry = { seq: this.#entries.length, at: new Date().toISOString(), type, detail, prev };
    entry.hash = sha256(JSON.stringify([entry.seq, entry.at, entry.type, entry.detail, prev]));
    this.#entries.push(entry);
    return entry;
  }
  entries() { return structuredClone(this.#entries); }
  verify() {
    let prev = 'GENESIS';
    for (const e of this.#entries) {
      if (e.prev !== prev) return false;
      const expected = sha256(JSON.stringify([e.seq, e.at, e.type, e.detail, e.prev]));
      const a = Buffer.from(expected), b = Buffer.from(e.hash);
      if (a.length !== b.length || !timingSafeEqual(a, b)) return false;
      prev = e.hash;
    }
    return true;
  }
}

// --- Delegation grant: one function, allowlisted hosts, validity window.
export class Grant {
  constructor({ hosts, validDays = 30, now = Date.now() }) {
    this.fn = 'pay';
    this.hosts = new Set(hosts);
    this.issuedAt = now;
    this.expiresAt = now + validDays * 86400_000;
    this.revoked = false;
  }
  revoke() { this.revoked = true; }
  check(host, now = Date.now()) {
    if (this.revoked) return 'grant_revoked';
    if (now > this.expiresAt) return 'grant_expired';
    if (!this.hosts.has(host)) return 'host_not_allowlisted';
    return null;
  }
}

// --- The agent.
export class CapSafeAgent {
  constructor({ vault, grant, transport, caps = CAPS }) {
    this.vault = vault; this.grant = grant; this.transport = transport; this.caps = caps;
    this.audit = new AuditLog();
    this.schedules = new Map(); this.nextId = 1;
    this.spentByDay = new Map();
  }
  createSchedule({ payee, host, amountCents, periods, secretName }) {
    if (!payee || !host) throw new Error('payee and host required');
    if (!Number.isInteger(amountCents) || amountCents <= 0) throw new Error('amount must be positive integer cents');
    if (!Number.isInteger(periods) || periods <= 0 || periods > 365) throw new Error('periods 1..365');
    if (amountCents > this.caps.perPaymentCents) throw new Error('amount exceeds per-payment cap');
    if (amountCents * periods > this.caps.perScheduleCents) throw new Error('schedule total exceeds per-schedule cap');
    const id = this.nextId++;
    const s = { id, payee, host, amountCents, periods, remaining: periods, secretName, paidCents: 0, status: 'active' };
    this.schedules.set(id, s);
    this.audit.append('schedule_created', { id, payee, host, amountCents, periods, secret: `{{secrets.${secretName}}}` });
    return structuredClone(s);
  }
  #refuse(reason, detail) {
    this.audit.append('payment_refused', { reason, ...detail });
    return { ok: false, reason };
  }
  async execute(scheduleId, { now = Date.now(), amountOverrideCents = null, hostOverride = null } = {}) {
    const s = this.schedules.get(scheduleId);
    if (!s) return this.#refuse('schedule_not_found', { scheduleId });
    if (s.status !== 'active' || s.remaining <= 0) return this.#refuse('schedule_inactive', { scheduleId });
    const amount = amountOverrideCents ?? s.amountCents;
    const host = hostOverride ?? s.host;
    if (!Number.isInteger(amount) || amount <= 0) return this.#refuse('invalid_amount', { scheduleId, amount });
    if (amount > this.caps.perPaymentCents) return this.#refuse('per_payment_cap', { scheduleId, amount });
    if (s.paidCents + amount > this.caps.perScheduleCents) return this.#refuse('per_schedule_cap', { scheduleId, amount });
    const day = new Date(now).toISOString().slice(0, 10);
    if ((this.spentByDay.get(day) ?? 0) + amount > this.caps.perDayCents) return this.#refuse('per_day_cap', { scheduleId, amount, day });
    const grantError = this.grant.check(host, now);
    if (grantError) return this.#refuse(grantError, { scheduleId, host });
    if (!this.vault.has(s.secretName)) return this.#refuse('secret_missing', { scheduleId, secret: `{{secrets.${s.secretName}}}` });
    // Executor boundary: credential resolved here, used, never returned.
    const credential = this.vault.resolveInsideExecutor(s.secretName);
    const receipt = await this.transport.send({ host, payee: s.payee, amountCents: amount, credential });
    s.remaining -= 1; s.paidCents += amount;
    if (s.remaining === 0) s.status = 'completed';
    this.spentByDay.set(day, (this.spentByDay.get(day) ?? 0) + amount);
    this.audit.append('payment_executed', { scheduleId, payee: s.payee, host, amountCents: amount, secret: `{{secrets.${s.secretName}}}`, receiptId: receipt.id });
    return { ok: true, receiptId: receipt.id, remaining: s.remaining, status: s.status };
  }
  state() {
    return {
      caps: this.caps,
      schedules: [...this.schedules.values()].map(s => structuredClone(s)),
      spentByDay: Object.fromEntries(this.spentByDay),
      grant: { fn: this.grant.fn, hosts: [...this.grant.hosts], expiresAt: new Date(this.grant.expiresAt).toISOString(), revoked: this.grant.revoked },
      secretNames: this.vault.names().map(n => `{{secrets.${n}}}`),
      audit: this.audit.entries(),
      auditValid: this.audit.verify(),
    };
  }
}

// Local transport adapter (labelled): simulates the supplier payment API.
// On Amplify this is replaced by a Lambda executor calling the real,
// allowlisted supplier API with the secret resolved from Amplify secrets.
export function localTransport() {
  const calls = [];
  return {
    calls,
    async send({ host, payee, amountCents, credential }) {
      if (!credential) throw new Error('executor received no credential');
      calls.push({ host, payee, amountCents, credentialSeenByExecutor: true });
      return { id: 'local-' + sha256(host + payee + amountCents + calls.length).slice(0, 12) };
    },
  };
}
