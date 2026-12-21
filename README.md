# CapSafe Agent

An AI payment agent for small businesses that pays suppliers on schedule
with a credential it never sees — inside hard caps it cannot exceed.

Built for **AWS Amplify Your Ideas** (Commercial Potential, `#commercial-potential`).

## The problem

Small businesses want an agent to handle recurring supplier payments, but
handing an AI agent a raw API key and an open budget is reckless. One bad
prompt, one injected instruction, one bug — and the agent overspends or
leaks the credential.

## How CapSafe Agent solves it

- **Secret-safe by construction.** The supplier credential is sealed
  (AES-256-GCM locally; Amplify secrets in production). The agent layer
  only ever handles the placeholder `{{secrets.supplier_api_key}}`. The
  credential is resolved only inside the executor boundary, used, and
  never returned, logged, or shown in the UI.
- **Hard caps, fail-closed.** $100 per payment, $500 per day, $1,000 per
  schedule. Any breach refuses the action and sends nothing.
- **Scoped delegation.** One function (`pay`), an allowlist of hosts, a
  30-day validity window, instant revocation.
- **Hash-chained audit log.** Every allowed and refused action is
  appended with placeholders only. Tampering breaks the chain and is
  detectable with one verify call.

## Run locally (no AWS account needed)

```sh
npm test     # 10/10 tests
npm run demo # pays once, refuses two attacks, writes evidence/evidence.json
npm start    # dashboard at http://localhost:4173
```

Local mode uses a labelled simulated supplier transport. The demo
credential is synthetic.

## Deploy on AWS Amplify (free tier)

The `amplify/` directory contains a complete Amplify Gen 2 backend
definition: email auth (owner-only), data models for schedules and audit
entries (placeholders only, never secrets), and a Lambda executor that
enforces the same caps server-side and resolves the supplier secret from
Amplify secrets.

1. Install the AWS Agent Toolkit Amplify skill:
   `aws agent-toolkit add-skill --skill-name aws-amplify`
   (keep the install output — the hackathon requires proof of use).
2. Create/sign in to an AWS account and a builder.aws.com profile.
3. Connect this repo in the Amplify console (free tier), set the
   `SUPPLIER_API_KEY` secret, deploy. The public URL is the submission URL.
4. Keep the app live through judging (winners announced week of 22 Feb 2027).

## Cost to run

Amplify free tier: $0 for a hackathon-scale app (hosting, auth, data and
Lambda executor all inside free allowances). At small-business scale the
same architecture stays in low single-digit dollars per month.

## Layout

- `src/engine.js` — tested core: vault, grant, caps, audit chain, agent
- `src/server.js` — local server (dashboard + API)
- `public/` — dashboard (GSAP motion, animated caps, live audit feed)
- `amplify/` — Gen 2 backend definition, deploy-ready
- `test/` — 10 tests, including attack/refusal cases
- `evidence/evidence.json` — redacted demo run evidence
