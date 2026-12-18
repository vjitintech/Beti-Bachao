// Security regression tests from the December 2026 pre-audit VAPT.
import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, world, client, HER, totp } from './helpers.js';

const post = (S, path, body, headers = {}) => fetch(S.base + path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-BB-CSRF': '1', ...headers }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) }));
const withTimeout = (p, ms = 3000) => Promise.race([p, new Promise((r) => setTimeout(() => r({ status: 'TIMEOUT' }), ms))]);

async function staff(S, W, role, email) {
  await W.admin.call('POST', '/admin/staff', { displayName: role, email, role, password: 'temporary-pass-1234' });
  const c = client(S.base);
  const secret = (await c.login(email, 'temporary-pass-1234')).body.mfaEnroll.secret;
  const r = await c.login(email, 'temporary-pass-1234', { mfaCode: totp(secret) });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const cp = await c.call('POST', '/auth/change-password', { currentPassword: 'temporary-pass-1234', newPassword: 'staff-password-9999' }); assert.equal(cp.status, 200, JSON.stringify(cp.body));
  return { c, secret };
}

test('VAPT: police accounts cannot open SOS incidents (least privilege)', async () => {
  const S = await boot();
  try {
    const W = await world(S.base);
    const { c: police } = await staff(S, W, 'police', 'police@test.betibachao.app');
    const sos = await W.user.call('POST', '/incidents', { idempotencyKey: 'sec-1', location: { ...HER, accuracyM: 10, source: 'gps' } });
    const id = sos.body.incident.id;
    assert.equal((await police.call('GET', `/incidents/${id}`)).status, 403);
    assert.equal((await police.call('GET', `/incidents/${id}/timeline`)).status, 403);
    assert.ok(S.app.store.db.audit.some((e) => e.action === 'INCIDENT_ACCESS_DENIED'));
    // operators and admins still see it
    assert.equal((await W.admin.call('GET', `/incidents/${id}`)).status, 200);
  } finally { S.app.server.close(); }
});

test('VAPT: wrong authenticator codes lock the account from any IP, and a used code cannot be replayed', async () => {
  const S = await boot(null, { TRUST_PROXY: 'true' });
  try {
    const W = await world(S.base);
    const { secret } = await staff(S, W, 'operator', 'op@test.betibachao.app');
    const good = { email: 'op@test.betibachao.app', password: 'staff-password-9999' };
    // Replay: the code accepted at enrolment/login cannot be used again
    await new Promise((r) => setTimeout(r, 30500));
    const code = totp(secret);
    assert.equal((await post(S, '/auth/login', { ...good, mfaCode: code }, { 'X-Forwarded-For': '10.9.0.1' })).status, 200);
    const replay = await post(S, '/auth/login', { ...good, mfaCode: code }, { 'X-Forwarded-For': '10.9.0.2' });
    assert.equal(replay.status, 401);
    assert.equal(replay.body.error.code, 'INVALID_MFA');
    // Brute force from many IPs: five wrong codes lock the account
    const st = [];
    for (let i = 0; i < 7; i++) st.push((await post(S, '/auth/login', { ...good, mfaCode: String(100000 + i) }, { 'X-Forwarded-For': '10.8.0.' + i })).status);
    assert.deepEqual(st.slice(0, 5), [401, 401, 401, 401, 401]);
    assert.equal(st[5], 429);
    assert.equal(st[6], 429);
  } finally { S.app.server.close(); }
});

test('VAPT: malformed and null-byte paths and cookies get a clean error, not a hung request', async () => {
  const S = await boot();
  try {
    for (const p of ['/%E0%A4%A', '/%00', '/index.html%00.js', '/..%2f..%2fpackage.json']) {
      const r = await withTimeout(fetch(S.origin + p).then((x) => ({ status: x.status })));
      assert.equal(r.status, 400, p);
    }
    for (const p of ['/.git/config', '/data/db.json', '/core/../../server/server.js']) {
      const r = await withTimeout(fetch(S.origin + p).then((x) => ({ status: x.status })));
      assert.equal(r.status, 404, p);
    }
    const bad = await withTimeout(fetch(S.base + '/me', { headers: { Cookie: 'bb_session=%E0%A4%A' } }).then((x) => ({ status: x.status })));
    assert.equal(bad.status, 401);
    const ev = await withTimeout(fetch(S.base + '/events', { headers: { Cookie: 'bb_session=%E0%A4%A' } }).then((x) => ({ status: x.status })));
    assert.equal(ev.status, 401);
  } finally { S.app.server.close(); }
});

test('VAPT: logout ends the session; security headers and cookie flags are set', async () => {
  const S = await boot();
  try {
    const W = await world(S.base);
    assert.equal((await W.ravi.call('GET', '/me')).status, 200);
    await W.ravi.call('POST', '/auth/logout', {});
    assert.equal((await W.ravi.call('GET', '/me')).status, 401);
    const r = await fetch(S.origin + '/');
    for (const h of ['content-security-policy', 'x-content-type-options', 'x-frame-options', 'referrer-policy']) assert.ok(r.headers.get(h), h);
    assert.doesNotMatch(r.headers.get('content-security-policy'), /script-src[^;]*unsafe-inline/);
    const lr = await post(S, '/auth/login', { email: 'aamani@test.betibachao.app', password: 'test-password-123' });
    assert.equal(lr.status, 200);
    const c = await fetch(S.base + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-BB-CSRF': '1' }, body: JSON.stringify({ email: 'aamani@test.betibachao.app', password: 'test-password-123' }) });
    assert.match(c.headers.get('set-cookie'), /HttpOnly; SameSite=Strict/);
    // no CSRF header → refused; foreign origins get no CORS grant
    assert.equal((await W.user.call('PUT', '/me/contacts', { contacts: [] }, { csrf: false })).status, 403);
    assert.equal((await fetch(S.base + '/me', { headers: { Origin: 'https://evil.example' } })).headers.get('access-control-allow-origin'), null);
  } finally { S.app.server.close(); }
});
