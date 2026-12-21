import { type ClientSchema, a, defineData } from '@aws-amplify/backend';

// Schedules and the audit trail. Secrets are NEVER stored here — only
// placeholders like {{secrets.supplier_api_key}}.
const schema = a.schema({
  Schedule: a.model({
    payee: a.string().required(),
    host: a.string().required(),
    amountCents: a.integer().required(),
    periods: a.integer().required(),
    remaining: a.integer().required(),
    paidCents: a.integer().required(),
    secretPlaceholder: a.string().required(),
    status: a.enum(['active', 'completed', 'paused']),
  }).authorization((allow) => [allow.owner()]),
  AuditEntry: a.model({
    seq: a.integer().required(),
    type: a.string().required(),
    detailJson: a.string().required(),
    prevHash: a.string().required(),
    hash: a.string().required(),
  }).authorization((allow) => [allow.owner()]),
});

export type Schema = ClientSchema<typeof schema>;
export const data = defineData({
  schema,
  authorizationModes: { defaultAuthorizationMode: 'userPool' },
});
