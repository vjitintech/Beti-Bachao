// Retraining after the verification call (admin) or after an SOS (operator), the fit-for-duty
// declaration (no alcohol, drugs or drowsy medicine) with an 8-hour duty period, and the new
// training modules with a grace period for volunteers verified before they were added.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boot, world, client, totp, HER, TRAINING } from './helpers.js';
import { TRAINING_MODULES, FIT_FOR_DUTY_HOURS, NEW_TRAINING_GRACE_DAYS } from '../public/core/engine.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const near = { ...HER, lat: HER.lat + 0.01, accuracyM: 10 };
const idOf = async (c) => (await c.call('GET', '/me')).body.user.id;

test('fit for duty: required to go on duty, lasts 8 hours, never ends in the middle of an SOS', async () => {
  const S = await boot(null);
  try {
    const W = await world(S.base);
    const db = () => S.app.store.db;
    await W.asha.call('PATCH', '/volunteer/availability', { available: false });
    const no = await W.asha.call('PATCH', '/volunteer/availability', { available: true, location: near });
    assert.equal(no.status, 400); assert.equal(no.body.error.code, 'FIT_DECLARATION_REQUIRED');
    const ok = await W.asha.call('PATCH', '/volunteer/availability', { available: true, fitForDuty: true, location: near });
    assert.equal(ok.status, 200); assert.equal(ok.body.available, true);
    assert.ok(Math.abs(Date.parse(ok.body.fitUntil) - Date.now() - FIT_FOR_DUTY_HOURS * 3600e3) < 60e3);
    assert.ok(db().audit.some((e) => e.action === 'FIT_FOR_DUTY_DECLARED'));
    // A location update alone never needs a new declaration
    assert.equal((await W.asha.call('PATCH', '/volunteer/availability', { location: near })).status, 200);

    // Ravi is on an SOS when his 8 hours run out: he stays on it; Asha (free) goes off duty.
    const ravi = await idOf(W.ravi);
    const sos = await W.user.call('POST', '/incidents', { idempotencyKey: 'duty-1', location: { ...HER, accuracyM: 10, source: 'gps' } });
    await wait(300);
    assert.equal((await W.ravi.call('POST', `/incidents/${sos.body.incident.id}/accept`)).status, 200);
    db().demo.clockOffsetMs = (FIT_FOR_DUTY_HOURS * 3600 + 60) * 1000; await wait(1500);
    const asha = (await W.asha.call('GET', '/volunteer/profile')).body;
    assert.equal(asha.available, false);
    assert.ok(db().notifications.some((n) => n.kind === 'DUTY_RECHECK' && n.recipientId === asha.userId));
    assert.equal(db().volunteers.find((v) => v.userId === ravi).available, true, 'not taken off duty during an SOS');
    db().demo.clockOffsetMs = 0;
  } finally { S.app.server.close(); }
});

test('retrain after the verification call: training reset, new request and call needed', async () => {
  const S = await boot(null);
  try {
    const W = await world(S.base);
    const kiran = W.pending; const id = await idOf(kiran);
    for (const m of TRAINING) await kiran.call('POST', '/volunteer/training', { moduleId: m });
    await kiran.call('POST', '/volunteer/verification', { contactPhone: '+91 90000 00000', area: 'Kurnool' });
    await W.admin.call('POST', `/admin/volunteers/${id}/schedule-call`, { scheduledAt: new Date(Date.now() + 3600e3).toISOString() });
    assert.equal((await W.admin.call('POST', `/admin/volunteers/${id}/review`, { decision: 'RETRAIN' })).body.error.code, 'REASON_REQUIRED');
    const r = await W.admin.call('POST', `/admin/volunteers/${id}/review`, { decision: 'RETRAIN', reason: 'Unsure about de-escalation on the call' });
    assert.equal(r.status, 200); assert.equal(r.body.verificationStatus, 'RETRAIN');
    let p = (await kiran.call('GET', '/volunteer/profile')).body;
    assert.equal(p.trainingCompleted.length, 0); assert.equal(p.retrainReason, 'Unsure about de-escalation on the call');
    assert.equal(p.verification.status, 'RETRAIN');
    const note = S.app.store.db.notifications.find((n) => n.recipientId === id && n.kind === 'VERIFICATION_RESULT' && n.meta?.decision === 'RETRAIN');
    assert.ok(note); assert.equal(note.meta.reason, 'Unsure about de-escalation on the call');
    // Can't request a new call until every module is done again
    assert.equal((await kiran.call('POST', '/volunteer/verification', { contactPhone: '+91 90000 00000', area: 'Kurnool' })).body.error.code, 'TRAINING_INCOMPLETE');
    // Approval is impossible without a new pending request
    assert.equal((await kiran.call('PATCH', '/volunteer/availability', { available: true, fitForDuty: true, location: near })).status, 403);
    for (const m of TRAINING) await kiran.call('POST', '/volunteer/training', { moduleId: m });
    p = (await kiran.call('GET', '/volunteer/profile')).body;
    assert.equal(p.retrainAt, null); assert.equal(p.retrainReason, null);
    assert.equal((await kiran.call('POST', '/volunteer/verification', { contactPhone: '+91 90000 00000', area: 'Kurnool' })).status, 200);
    assert.equal((await kiran.call('GET', '/volunteer/profile')).body.verificationStatus, 'PENDING');
    const ap = await W.admin.call('POST', `/admin/volunteers/${id}/review`, { decision: 'APPROVE', checklist: { aadhaarFrontSeen: true, aadhaarBackSeen: true, faceMatches: true } });
    assert.equal(ap.body.verificationStatus, 'VERIFIED');
  } finally { S.app.server.close(); }
});

test('operator can send an approved volunteer for retraining; volunteers and women cannot', async () => {
  const S = await boot(null);
  try {
    const W = await world(S.base);
    const db = () => S.app.store.db;
    const meena = await idOf(W.asha); // Asha: 3 km, alerted in the first ring
    // A volunteer or a woman cannot send anyone for retraining
    assert.equal((await W.asha.call('POST', `/admin/volunteers/${meena}/review`, { decision: 'RETRAIN', reason: 'trying it' })).status, 403);
    assert.equal((await W.user.call('POST', `/admin/volunteers/${meena}/review`, { decision: 'RETRAIN', reason: 'trying it' })).status, 403);
    await W.admin.call('POST', '/admin/staff', { displayName: 'Op', email: 'op3@test.betibachao.app', role: 'operator', password: 'temporary-pass-1234' });
    const op = client(S.base);
    const secret = (await op.call('POST', '/auth/login', { email: 'op3@test.betibachao.app', password: 'temporary-pass-1234' })).body.mfaEnroll.secret;
    assert.equal((await op.call('POST', '/auth/login', { email: 'op3@test.betibachao.app', password: 'temporary-pass-1234', mfaCode: totp(secret) })).status, 200);

    const sos = await W.user.call('POST', '/incidents', { idempotencyKey: 'retrain-op', location: { ...HER, accuracyM: 10, source: 'gps' } });
    await wait(300);
    await W.asha.call('POST', `/incidents/${sos.body.incident.id}/accept`);
    const r = await op.call('POST', `/admin/volunteers/${meena}/review`, { decision: 'RETRAIN', reason: 'Seemed drowsy on the SOS call' });
    assert.equal(r.status, 200); assert.equal(r.body.verificationStatus, 'VERIFIED', 'identity check is kept');
    const v = db().volunteers.find((x) => x.userId === meena);
    assert.equal(v.available, false); assert.equal(v.trainingCompleted.length, 0);
    const asg = db().assignments.find((a) => a.volunteerId === meena && a.incidentId === sos.body.incident.id);
    assert.equal(asg.status, 'CANCELLED'); assert.equal(asg.cancellationReason, 'volunteer sent for retraining');
    assert.ok((await W.asha.call('GET', '/volunteer/profile')).body.eligibility.reasons.includes('training incomplete'));
    // After all the training again she can go on duty and receive alerts (no new call needed)
    for (const m of TRAINING) await W.asha.call('POST', '/volunteer/training', { moduleId: m });
    assert.equal((await W.asha.call('PATCH', '/volunteer/availability', { available: true, fitForDuty: true, location: near })).status, 200);
    assert.equal((await W.asha.call('GET', '/volunteer/profile')).body.eligibility.eligible, true);
    // Anyone can report a responder who seemed under the influence
    assert.equal((await W.user.call('POST', '/abuse-reports', { incidentId: sos.body.incident.id, category: 'UNDER_INFLUENCE', details: 'Smelled of alcohol' })).status, 200);
  } finally { S.app.server.close(); }
});

test('new training modules: grace period for volunteers verified before they were added', async () => {
  const S = await boot(null);
  try {
    const W = await world(S.base);
    const e = S.app.engine;
    const asha = await idOf(W.asha);
    const v = S.app.store.db.volunteers.find((x) => x.userId === asha);
    const OLD = TRAINING_MODULES.filter((m) => !m.since).map((m) => m.id);
    const since = Date.parse(TRAINING_MODULES.find((m) => m.since).since);
    // Verified before the new modules existed, and only did the old five
    v.trainingCompleted = [...OLD];
    v.verificationExpiresAt = new Date(since - 864e5 + 365 * 864e5).toISOString();
    assert.deepEqual(e.trainingMissing(v, since + 864e5), [], 'inside the grace period');
    assert.ok(e.trainingDueAt(v, since + 864e5));
    assert.equal(e.trainingMissing(v, since + (NEW_TRAINING_GRACE_DAYS + 1) * 864e5).length, 5, 'required after the grace period');
    // Volunteers verified after the modules were added (or sent for retraining) need all of them
    v.verificationExpiresAt = new Date(since + 864e5 + 365 * 864e5).toISOString();
    assert.equal(e.trainingMissing(v, since + 2 * 864e5).length, 5);
  } finally { S.app.server.close(); }
});

test('operators verify volunteers: list, book the call, approve, reject, suspend and reinstate', async () => {
  const S = await boot(null);
  try {
    const W = await world(S.base);
    await W.admin.call('POST', '/admin/staff', { displayName: 'Op', email: 'op4@test.betibachao.app', role: 'operator', password: 'temporary-pass-1234' });
    const op = client(S.base);
    const secret = (await op.call('POST', '/auth/login', { email: 'op4@test.betibachao.app', password: 'temporary-pass-1234' })).body.mfaEnroll.secret;
    assert.equal((await op.call('POST', '/auth/login', { email: 'op4@test.betibachao.app', password: 'temporary-pass-1234', mfaCode: totp(secret) })).status, 200);
    const kiran = W.pending; const id = await idOf(kiran);
    for (const m of TRAINING) await kiran.call('POST', '/volunteer/training', { moduleId: m });
    await kiran.call('POST', '/volunteer/verification', { contactPhone: '+91 90000 00000', area: 'Kurnool' });
    const list = await op.call('GET', '/admin/volunteers');
    assert.equal(list.status, 200); assert.ok(list.body.items.some((v) => v.userId === id && v.verificationStatus === 'PENDING'));
    assert.equal((await op.call('POST', `/admin/volunteers/${id}/schedule-call`, { scheduledAt: new Date(Date.now() + 3600e3).toISOString() })).status, 200);
    // The Aadhaar checklist is still required, whoever approves
    assert.equal((await op.call('POST', `/admin/volunteers/${id}/review`, { decision: 'APPROVE', checklist: {} })).body.error.code, 'CHECKLIST_REQUIRED');
    const ap = await op.call('POST', `/admin/volunteers/${id}/review`, { decision: 'APPROVE', checklist: { aadhaarFrontSeen: true, aadhaarBackSeen: true, faceMatches: true, last4: '4321' } });
    assert.equal(ap.status, 200); assert.equal(ap.body.verificationStatus, 'VERIFIED');
    const su = await op.call('POST', `/admin/volunteers/${id}/review`, { decision: 'SUSPEND', reason: 'Two no-shows this week' });
    assert.equal(su.status, 200); assert.equal(su.body.suspended, true);
    assert.equal((await op.call('POST', `/admin/volunteers/${id}/review`, { decision: 'REINSTATE', reason: 'Spoke to them, all fine' })).body.suspended, false);
    const opId = S.app.store.db.users.find((u) => u.email === 'op4@test.betibachao.app').id;
    assert.ok(S.app.store.db.audit.some((e) => e.action === 'VOLUNTEER_REVIEW' && e.actorId === opId && e.meta?.decision === 'SUSPEND'), 'operator decisions are audited under their own name');
    // Reject a fresh applicant
    const n = client(S.base); await n.register('Nisha', 'nisha@test.betibachao.app', 'volunteer'); const nid = await idOf(n);
    for (const m of TRAINING) await n.call('POST', '/volunteer/training', { moduleId: m });
    await n.call('POST', '/volunteer/verification', { contactPhone: '+91 90000 11111', area: 'Kurnool' });
    assert.equal((await op.call('POST', `/admin/volunteers/${nid}/review`, { decision: 'REJECT', reason: 'Did not join the call twice' })).body.verificationStatus, 'REJECTED');
    // Still not allowed: volunteers and women
    assert.equal((await W.asha.call('GET', '/admin/volunteers')).status, 403);
    assert.equal((await W.user.call('POST', `/admin/volunteers/${nid}/review`, { decision: 'APPROVE', checklist: { aadhaarFrontSeen: true, aadhaarBackSeen: true, faceMatches: true } })).status, 403);
  } finally { S.app.server.close(); }
});
