// Khoj: report → police SMS + operator review → volunteer alerts (radius grows, hubs first)
// → sighting → confirm → recovered → parent confirms → closed → cleanup after 30 days.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boot, world, client, HER } from './helpers.js';
import { khojRadiusKm, khojNextRadiusKm, project } from '../public/core/khoj.js';

// Smallest valid JPEG-looking payload (magic bytes + padding).
const JPG = { data: Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(800, 7)]).toString('base64') };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const report = (extra = {}) => ({ childName: 'Lakshmi Devi', age: 9, gender: 'girl', relationship: 'mother', clothes: 'Blue school uniform', lastSeen: { ...HER, label: 'Kurnool bus stand' }, lastSeenAt: new Date(Date.now() - 20 * 60000).toISOString(), photo: JPG, ...extra });

test('radius grows with time since last seen; hubs one stage ahead', () => {
  assert.equal(khojRadiusKm(0.5), 30); assert.equal(khojRadiusKm(1.5), 60); assert.equal(khojRadiusKm(3), 100); assert.equal(khojRadiusKm(20), 250);
  assert.equal(khojNextRadiusKm(0.5), 60); assert.equal(khojNextRadiusKm(20), 250);
  const p = project(HER, 90, 10); assert.ok(p.lng > HER.lng && Math.abs(p.lat - HER.lat) < 0.01);
});

test('full Khoj flow with police SMS, sightings and privacy', async () => {
  const S = await boot(null, { SMS_PROVIDER: 'log' });
  const W = await world(S.base);
  const db = () => S.app.store.db;
  await W.admin.call('POST', '/admin/police-stations/one', { name: 'Kurnool I Town PS', country: 'IN', lat: HER.lat + 0.01, lng: HER.lng, phone: '+919000000001' });
  const { TEXT } = await import('../server/sms.js');
  const sentProxy = () => S.app.sms.sent.map((m) => `to ${m.to}: ${TEXT[m.template](m.vars)}`);
  const sent = { some: (f) => sentProxy().some(f), map: (f) => sentProxy().map(f) };
  const origLog = console.log; console.log = (...a) => { if (!String(a[0]).startsWith('[sms:log]')) origLog(...a); };
  try {
    // OTP is required when an SMS gateway is on.
    assert.equal((await W.user.call('POST', '/khoj', report())).body.error.code, 'OTP_REQUIRED');
    const o = await W.user.call('POST', '/khoj/otp', {});
    assert.equal(o.body.sent, true);
    await wait(30);
    const code = sent.map((s) => s.match(/Khoj code is (\d{6})/)?.[1]).filter(Boolean).pop();
    assert.ok(code, 'OTP texted');
    // Volunteers can't file reports; missing photo refused.
    assert.equal((await W.asha.call('POST', '/khoj', report())).status, 403);
    const r = await W.user.call('POST', '/khoj', report({ otp: code }));
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const c = r.body.case; assert.equal(c.status, 'PENDING_REVIEW'); assert.match(c.ref, /^K-/);
    await wait(150);
    assert.ok(sent.some((s) => s.includes('+919000000001') && s.includes('MISSING CHILD') && s.includes('Lakshmi Devi')), 'police station texted at once');
    assert.ok(db().notifications.some((n) => n.kind === 'KHOJ_REVIEW'), 'operators paged');
    // Nobody alerted before review; volunteers can't see it.
    assert.equal(db().notifications.filter((n) => n.kind === 'KHOJ_ALERT').length, 0);
    assert.equal((await W.asha.call('GET', `/khoj/${c.id}`)).status, 403);

    // Operator approves (no FIR yet) → volunteers within 30 km alerted.
    const ap = await W.admin.call('POST', `/khoj/${c.id}/review`, { decision: 'APPROVE' });
    assert.equal(ap.body.case.status, 'ACTIVE');
    const alerted = db().notifications.filter((n) => n.kind === 'KHOJ_ALERT').length;
    assert.equal(alerted, 3, 'Asha, Ravi, Meena (3–14 km) alerted');

    // Volunteer view: first name only, no parent phone, no FIR.
    const vv = (await W.asha.call('GET', `/khoj/${c.id}`)).body.case;
    assert.equal(vv.childName, 'Lakshmi'); assert.equal(vv.reporterPhone, undefined); assert.equal(vv.firNumber, undefined);
    const ph = await fetch(`${S.base}/khoj/${c.id}/photo/child`); assert.equal(ph.status, 401, 'photo needs login');

    // Sighting by a volunteer; operator confirms → family + police told, nearby volunteers watch.
    const sg = await W.asha.call('POST', `/khoj/${c.id}/sightings`, { lat: HER.lat + 0.05, lng: HER.lng + 0.05, kind: 'VEHICLE', vehicle: 'ap 21 ab 1234', heading: 'NE', confidence: 'LIKELY', photo: JPG });
    assert.equal(sg.status, 200, JSON.stringify(sg.body));
    assert.equal((await W.pending.call('POST', `/khoj/${c.id}/sightings`, { lat: HER.lat, lng: HER.lng })).status, 403, 'unverified volunteer cannot report');
    const ov = (await W.admin.call('GET', `/khoj/${c.id}`)).body.case;
    assert.equal(ov.sightings[0].vehicle, 'AP 21 AB 1234'); assert.ok(ov.sightings[0].hasPhoto); assert.equal(ov.reporterPhone.slice(0, 3), '+91');
    const cf = await W.admin.call('POST', `/khoj/${c.id}/sightings/${ov.sightings[0].id}/review`, { decision: 'CONFIRM' });
    assert.equal(cf.body.case.status, 'SIGHTED');
    assert.ok(cf.body.case.direction?.compass, 'direction of travel worked out');
    await wait(150);
    assert.ok(sent.some((s) => s.includes('SIGHTING') && s.includes('AP 21 AB 1234')), 'police texted the sighting');
    assert.ok(db().notifications.some((n) => n.kind === 'KHOJ_SIGHTED' && n.recipientId === c.id ? false : n.kind === 'KHOJ_SIGHTED'));

    // Recovered by police → parent confirms with OTP + photo → operator closes.
    assert.equal((await W.asha.call('POST', `/khoj/${c.id}/recovered`, {})).status, 403);
    assert.equal((await W.admin.call('POST', `/khoj/${c.id}/close`, { outcome: 'REUNITED' })).status, 409, 'parent must confirm first');
    assert.equal((await W.admin.call('POST', `/khoj/${c.id}/recovered`, { note: 'With Kurnool PS' })).body.case.status, 'RECOVERED');
    await W.user.call('POST', '/khoj/otp', {}); await wait(30);
    const code2 = sent.map((s) => s.match(/Khoj code is (\d{6})/)?.[1]).filter(Boolean).pop();
    const fd = await W.user.call('POST', `/khoj/${c.id}/found`, { otp: code2, photo: JPG });
    assert.equal(fd.body.case.status, 'FOUND', JSON.stringify(fd.body));
    const cl = await W.admin.call('POST', `/khoj/${c.id}/close`, { outcome: 'REUNITED' });
    assert.equal(cl.body.case.status, 'CLOSED');
    assert.ok(db().notifications.filter((n) => n.kind === 'KHOJ_STAND_DOWN').length >= 3, 'volunteers thanked');
    const ended = (await W.asha.call('GET', `/khoj/${c.id}`)).body.case;
    assert.equal(ended.ended, true); assert.equal(ended.childName, undefined, 'volunteer sees no details once the search ended');
    assert.equal((await W.asha.call('GET', `/khoj/${c.id}/photo/child`)).status, 410);

    // 30 days later: photos and personal details deleted.
    db().demo.clockOffsetMs = 31 * 86400e3;
    const keys = S.app.engine.khojExpired();
    assert.equal(keys.length, 3, 'child, sighting and reunion photos');
    const m = db().missing[0];
    assert.equal(m.childName, null); assert.equal(m.reporterPhone, null); assert.ok(m.purgedAt);
    db().demo.clockOffsetMs = 0;
  } finally { console.log = origLog; S.app.server.closeAllConnections?.(); S.app.server.close(); }
});

test('review escalation, FIR pause, rejection with block, police role', async () => {
  const S = await boot();
  const W = await world(S.base);
  const db = () => S.app.store.db;
  const r = await W.user.call('POST', '/khoj', report());
  assert.equal(r.status, 200, JSON.stringify(r.body)); // no SMS gateway: no OTP needed
  const id = r.body.case.id;
  // 3 min without review → every operator/admin paged again.
  db().demo.clockOffsetMs = 4 * 60e3; await wait(150);
  assert.ok(db().missing[0].pageLevel >= 1);
  assert.ok(db().notifications.some((n) => n.kind === 'KHOJ_REVIEW_OVERDUE'));
  db().demo.clockOffsetMs = 0;
  await W.admin.call('POST', `/khoj/${id}/review`, { decision: 'APPROVE' });
  // 6 h without FIR → alerts paused; adding the FIR resumes.
  db().demo.clockOffsetMs = 7 * 3600e3; await wait(150);
  assert.equal(db().missing[0].paused, true);
  assert.ok(db().notifications.some((n) => n.kind === 'KHOJ_FIR_NEEDED' && !n.meta.staff));
  const u = await W.user.call('PATCH', `/khoj/${id}`, { firNumber: '123/2026' });
  assert.equal(u.body.case.paused, false); assert.equal(u.body.case.firNumber, '123/2026');
  db().demo.clockOffsetMs = 0;

  // Police account: admin creates it; it sees approved cases and can mark dispatched / recovered.
  assert.equal((await W.admin.call('POST', '/admin/staff', { displayName: 'SI Rao', email: 'si.rao@test.betibachao.app', role: 'police', password: 'police-pass-12345' })).status, 200);
  const pol = client(S.base);
  const lg = await pol.login('si.rao@test.betibachao.app', 'police-pass-12345');
  assert.ok(lg.body.mfaEnroll, 'police need two-step login too');
  S.app.store.db.users.find((x) => x.role === 'police').mfaEnrolled = true;
  const sec = S.app.store.db.users.find((x) => x.role === 'police').pendingMfaSecret;
  S.app.store.db.users.find((x) => x.role === 'police').mfaSecret = sec;
  const { totp } = await import('./helpers.js');
  assert.equal((await pol.login('si.rao@test.betibachao.app', 'police-pass-12345', { mfaCode: totp(sec) })).status, 200);
  const list = (await pol.call('GET', '/khoj')).body.items;
  assert.equal(list.length, 1); assert.equal(list[0].childName, 'Lakshmi Devi');
  assert.equal((await pol.call('POST', `/khoj/${id}/dispatched`, { note: 'Patrol 7' })).body.case.police.status, 'DISPATCHED');
  assert.equal((await pol.call('POST', `/khoj/${id}/review`, { decision: 'APPROVE' })).status, 403, 'police do not approve reports');

  // Parent says the child came home → volunteers stand down.
  const cancel = await W.user.call('POST', `/khoj/${id}/cancel`, {});
  assert.equal(cancel.body.case.status, 'CLOSED'); assert.equal(cancel.body.case.outcome, 'RETURNED_HOME');

  // A false report: rejected and the reporter blocked.
  const other = client(S.base); await other.register('Fake', 'fake@test.betibachao.app', 'user');
  const f = await other.call('POST', '/khoj', report({ childName: 'Someone Else' }));
  await W.admin.call('POST', `/khoj/${f.body.case.id}/review`, { decision: 'REJECT', reason: 'Custody dispute, not missing', block: true });
  assert.equal((await other.call('POST', '/khoj', report({ childName: 'Third Child' }))).status, 403);
  assert.equal(db().notifications.filter((n) => n.kind === 'KHOJ_ALERT' && n.meta.caseId === f.body.case.id).length, 0, 'rejected case never alerts');

  // Teen who left by choice: the family sees only "safe".
  const t = await W.user.call('POST', '/khoj', report({ childName: 'Teen Child', age: 17 }));
  await W.admin.call('POST', `/khoj/${t.body.case.id}/review`, { decision: 'APPROVE' });
  await W.admin.call('POST', `/khoj/${t.body.case.id}/close`, { outcome: 'SAFE_UNDISCLOSED', note: 'Adult relative, police verified' });
  const pv = (await W.user.call('GET', `/khoj/${t.body.case.id}`)).body.case;
  assert.equal(pv.safeOnly, true); assert.equal(pv.log, undefined); assert.equal(pv.confirmedSightings, undefined);
  S.app.server.closeAllConnections?.(); S.app.server.close();
});
