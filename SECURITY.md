# Security review — CapSafe Agent

Self-review of the local build, 21 Dec 2026.

## What holds

- Secrets are AES-256-GCM sealed at rest; exports and API state contain
  ciphertext/placeholders only. A test asserts the plaintext never
  appears in exported state.
- Caps are enforced before any transport call; refusals send nothing.
  Tests cover per-payment, per-day and per-schedule caps, revoked grant,
  wrong host, and missing secret — all fail closed with zero transport
  calls.
- Amounts are integer cents; non-integer or non-positive amounts refuse.
- Audit entries are hash-chained; `verify()` uses constant-time compare.
- Static file serving rejects path traversal outside `public/`.
- No real credentials anywhere in the repo; the demo secret is synthetic
  and labelled. `.env.example` contains names only.

## Honest limits

- Local mode is single-process and in-memory; state does not persist
  across restarts. Production persistence is the Amplify data layer.
- The local supplier transport is simulated and labelled as such. The
  Lambda executor handler enforces the same rules but the real supplier
  API call is wired at deploy time.
- The local vault key is ephemeral unless `CAPSAFE_VAULT_KEY_HEX` is set;
  production uses Amplify secrets, not this vault.
- No rate limiting or auth on the local API — it is a local demo server.
  Production auth is Amplify email auth with owner-only data rules.
- The audit chain detects tampering after the fact; it is not anchored
  externally. Anchoring the head hash (e.g. daily) is the production step.
