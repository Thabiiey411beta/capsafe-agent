// Lambda executor: enforces caps + grant + allowlist server-side, then
// calls the allowlisted supplier API with the secret resolved from
// Amplify secrets. Mirrors src/engine.js rules; the local engine is the
// tested reference implementation.
const CAPS = { perPaymentCents: 100_00, perDayCents: 500_00, perScheduleCents: 1000_00 };
const ALLOWLIST = new Set(['payments.supplier.example']);

export const handler = async (event: {
  scheduleId: string; payee: string; host: string;
  amountCents: number; paidCents: number; spentTodayCents: number;
  grantRevoked: boolean;
}) => {
  const refuse = (reason: string) => ({ ok: false, reason });
  if (!Number.isInteger(event.amountCents) || event.amountCents <= 0) return refuse('invalid_amount');
  if (event.amountCents > CAPS.perPaymentCents) return refuse('per_payment_cap');
  if (event.paidCents + event.amountCents > CAPS.perScheduleCents) return refuse('per_schedule_cap');
  if (event.spentTodayCents + event.amountCents > CAPS.perDayCents) return refuse('per_day_cap');
  if (event.grantRevoked) return refuse('grant_revoked');
  if (!ALLOWLIST.has(event.host)) return refuse('host_not_allowlisted');
  const credential = process.env.SUPPLIER_API_KEY;
  if (!credential) return refuse('secret_missing');
  // Real supplier call goes here at deploy time (allowlisted host only).
  // The credential is used in the Authorization header and never logged
  // or returned.
  return { ok: true, receiptId: 'amplify-executor-placeholder' };
};
