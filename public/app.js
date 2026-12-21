const $ = (s) => document.querySelector(s);
let state = null;

async function load(animate = false) {
  state = await (await fetch('/api/state')).json();
  $('#secretName').textContent = state.secretNames[0] || 'none';
  $('#auditCount').textContent = state.audit.length;
  $('#auditValid').textContent = state.auditValid ? 'verified' : 'BROKEN';
  $('#schedules').innerHTML = state.schedules.map(s => `
    <div class="sched"><div><b>${s.payee}</b><span>$${(s.amountCents/100).toFixed(2)} × ${s.remaining} left · paid $${(s.paidCents/100).toFixed(2)} · ${s.status}</span></div>
    <button data-exec="${s.id}" ${s.status !== 'active' ? 'disabled' : ''}>Run agent</button></div>`).join('');
  $('#audit').innerHTML = [...state.audit].reverse().map(e => `
    <div class="audit-row ${e.type.includes('refused') ? 'refused' : e.type.includes('executed') ? 'executed' : ''}">
    <b>#${e.seq} ${e.type}</b> · ${new Date(e.at).toLocaleTimeString()}<br>${JSON.stringify(e.detail)}<br>hash ${e.hash.slice(0, 12)}…</div>`).join('');
  document.querySelectorAll('[data-exec]').forEach(b => b.onclick = () => act({ scheduleId: Number(b.dataset.exec) }));
  if (animate && window.gsap) gsap.from('.sched,.audit-row', { y: 14, opacity: 0, stagger: 0.05, duration: 0.45, ease: 'power3.out' });
}
async function act(body) {
  const r = await fetch('/api/execute', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const data = await r.json();
  const el = $('#result');
  el.textContent = data.ok ? `Paid. Receipt ${data.receiptId}, ${data.remaining} periods left.` : `Refused: ${data.reason}. Nothing was sent.`;
  el.className = data.ok ? 'ok' : 'refused';
  if (window.gsap) gsap.fromTo(el, { scale: 0.96 }, { scale: 1, duration: 0.3, ease: 'back.out(2)' });
  await load(true);
}
$('#createForm').onsubmit = async (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  const r = await fetch('/api/schedules', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ payee: f.get('payee'), amount: Number(f.get('amount')), periods: Number(f.get('periods')) }) });
  const data = await r.json();
  $('#result').textContent = r.ok ? `Schedule created for ${data.payee}.` : `Refused: ${data.error}`;
  $('#result').className = r.ok ? 'ok' : 'refused';
  e.target.reset(); await load(true);
};
$('#attackBtn').onclick = () => state.schedules[0] && act({ scheduleId: state.schedules[0].id, amount: 150 });
$('#revokeBtn').onclick = async () => {
  await fetch('/api/revoke', { method: 'POST' });
  $('#result').textContent = 'Grant revoked. Run the agent again — it must refuse.';
  $('#result').className = 'refused'; await load(true);
};
if (window.gsap) {
  gsap.from('.hero > *', { y: 24, opacity: 0, stagger: 0.08, duration: 0.7, ease: 'power3.out' });
  document.querySelectorAll('[data-count]').forEach(el => {
    const target = Number(el.dataset.count), obj = { v: 0 };
    gsap.to(obj, { v: target, duration: 1.2, ease: 'power2.out', onUpdate: () => el.textContent = '$' + Math.round(obj.v).toLocaleString() });
  });
}
load(true);
