// Local server. On AWS Amplify, hosting serves public/ and the executor
// runs as a Lambda function (see amplify/). Locally, one Node process
// serves both so the full product runs with zero cloud account.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Vault, Grant, CapSafeAgent, localTransport } from './engine.js';

const root = fileURLToPath(new URL('../public/', import.meta.url));
const vault = new Vault(process.env.CAPSAFE_VAULT_KEY_HEX || undefined);
// Demo secret is synthetic and labelled as such everywhere it appears.
vault.seal('supplier_api_key', 'synthetic-demo-credential-not-real');
const grant = new Grant({ hosts: ['payments.supplier.example'] });
const agent = new CapSafeAgent({ vault, grant, transport: localTransport() });
agent.createSchedule({ payee: 'Mabopane Panel Supplies', host: 'payments.supplier.example', amountCents: 4500, periods: 4, secretName: 'supplier_api_key' });

const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const json = (res, code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
const readBody = (req) => new Promise((resolve) => { let d = ''; req.on('data', c => d += c); req.on('end', () => { try { resolve(JSON.parse(d || '{}')); } catch { resolve({}); } }); });

export const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname === '/api/state') return json(res, 200, agent.state());
    if (url.pathname === '/api/schedules' && req.method === 'POST') {
      const b = await readBody(req);
      const s = agent.createSchedule({ payee: String(b.payee || ''), host: 'payments.supplier.example', amountCents: Math.round(Number(b.amount) * 100), periods: Number(b.periods), secretName: 'supplier_api_key' });
      return json(res, 201, s);
    }
    if (url.pathname === '/api/execute' && req.method === 'POST') {
      const b = await readBody(req);
      const r = await agent.execute(Number(b.scheduleId), { amountOverrideCents: b.amount ? Math.round(Number(b.amount) * 100) : null, hostOverride: b.host || null });
      return json(res, r.ok ? 201 : 422, r);
    }
    if (url.pathname === '/api/revoke' && req.method === 'POST') { grant.revoke(); agent.audit.append('grant_revoked', {}); return json(res, 200, { revoked: true }); }
    const path = normalize(join(root, url.pathname === '/' ? 'index.html' : url.pathname));
    if (!path.startsWith(root)) return json(res, 403, { error: 'forbidden' });
    const file = await readFile(path);
    res.writeHead(200, { 'content-type': types[extname(path)] || 'application/octet-stream' });
    res.end(file);
  } catch (e) { json(res, 400, { error: e.message }); }
});

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 4173);
  server.listen(port, () => console.log(`CapSafe Agent local: http://localhost:${port}`));
}
