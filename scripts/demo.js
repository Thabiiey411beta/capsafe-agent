import { writeFile, mkdir } from 'node:fs/promises';
import { Vault, Grant, CapSafeAgent, localTransport } from '../src/engine.js';

const vault = new Vault();
vault.seal('supplier_api_key', 'synthetic-demo-credential-not-real');
const grant = new Grant({ hosts: ['payments.supplier.example'] });
const transport = localTransport();
const agent = new CapSafeAgent({ vault, grant, transport });
const s = agent.createSchedule({ payee: 'Mabopane Panel Supplies', host: 'payments.supplier.example', amountCents: 4500, periods: 4, secretName: 'supplier_api_key' });

const results = [];
results.push({ step: 'pay $45 scheduled', result: await agent.execute(s.id) });
results.push({ step: 'attack: pay $150', result: await agent.execute(s.id, { amountOverrideCents: 15000 }) });
results.push({ step: 'attack: wrong host', result: await agent.execute(s.id, { hostOverride: 'evil.example' }) });
grant.revoke();
results.push({ step: 'after revoke', result: await agent.execute(s.id) });

const evidence = { ranAt: new Date().toISOString(), mode: 'local adapter (supplier transport simulated, labelled)', results, transportCalls: transport.calls.length, state: agent.state() };
await mkdir(new URL('../evidence/', import.meta.url), { recursive: true });
await writeFile(new URL('../evidence/evidence.json', import.meta.url), JSON.stringify(evidence, null, 2));
console.log(JSON.stringify({ results, transportCalls: transport.calls.length, auditValid: agent.audit.verify() }, null, 2));
