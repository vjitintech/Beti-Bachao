// One account, two modes: a woman with a safety account also volunteers (or a volunteer turns on the
// safety features) with the same email, phone and login, and switches between Safety mode and Volunteer
// mode. Her own SOS works in both; volunteer alerts only reach her in Volunteer mode.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boot, world, client, HER, TRAINING } from './helpers.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const at = (dLat) => ({ ...HER, lat: HER.lat + dLat, accuracyM: 10 });
const sosAt = (key, loc) => ({ idempotencyKey: key, location: { ...loc, source: 'gps' } });
const me = async (c) => (await c.call('GET', '/me')).body.user;

async function makeDualVolunteer(S, W) {
  // Aamani (safety account) adds the volunteer role, trains, is verified and goes on duty
  const her = W.user;
  assert.equal((await her.call('POST', '/me/roles', { as: 'user' })).body.error.code, 'INVALID_ROLE');
  const add = await her.call('POST', '/me/roles', { as: 'volunteer' });
  assert.equal(add.status, 200); assert.equal(add.body.dual, true); assert.equal(add.body.mode, 'user');
  assert.equal((await her.call('POST', '/me/roles', { as: 'volunteer' })).body.error.code, 'ALREADY_BOTH');
  // In Safety mode she cannot use volunteer features
  assert.equal((await her.call('POST', '/volunteer/training', { moduleId: TRAINING[0] })).status, 403);
  const sw = await her.call('POST', '/me/mode', { mode: 'volunteer' });
  assert.equal(sw.status, 200); assert.equal(sw.body.mode, 'volunteer');
  assert.equal((await me(her)).role, 'volunteer'); assert.equal((await me(her)).dual, true);
  for (const m of TRAINING) assert.equal((await her.call('POST', '/volunteer/training', { moduleId: m })).status, 200);
  await her.call('POST', '/volunteer/verification', { contactPhone: '+91 90000 22222', area: 'Kurnool' });
  const id = (await me(her)).id;
  await W.admin.call('POST', `/admin/volunteers/${id}/schedule-call`, { scheduledAt: new Date(Date.now() + 3600e3).toISOString() });
  assert.equal((await W.admin.call('POST', `/admin/volunteers/${id}/review`, { decision: 'APPROVE', checklist: { aadhaarFrontSeen: true, aadhaarBackSeen: true, faceMatches: true } })).status, 200);
  assert.equal((await her.call('PATCH', '/volunteer/availability', { available: true, fitForDuty: true, location: at(0.002) })).status, 200);
  return { her, id };
}

test('same login, two modes: alerts only in Volunteer mode, no switching away mid-response', async () => {
  const S = await boot(null);
  try {
    const W = await world(S.base);
    const { her, id } = await makeDualVolunteer(S, W);
    // The same email still cannot make a second account
    const again = client(S.base);
    assert.equal((await again.register('Aamani', 'aamani@test.betibachao.app', 'volunteer')).status, 409);
    // Another woman nearby raises an SOS: Aamani (Volunteer mode, on duty) is alerted
    const other = client(S.base); await other.register('Lakshmi', 'lakshmi@test.betibachao.app', 'user');
    const inc = (await other.call('POST', '/incidents', sosAt('dual-1', at(0.003)))).body.incident;
    await wait(400);
    const alerted = S.app.store.db.notifications.some((n) => n.incidentId === inc.id && n.recipientId === id && n.kind === 'ALERT');
    assert.ok(alerted, 'alerted in Volunteer mode');
    assert.equal((await her.call('POST', `/incidents/${inc.id}/accept`)).status, 200);
    // Can't switch to Safety mode while responding
    assert.equal((await her.call('POST', '/me/mode', { mode: 'user' })).body.error.code, 'ACTIVE_RESPONSE');
    const asg = S.app.store.db.assignments.find((a) => a.incidentId === inc.id && a.volunteerId === id);
    assert.equal((await her.call('POST', `/assignments/${asg.id}/status`, { status: 'UNABLE', reason: 'Need to leave' })).status, 200, 'Unable to help');
    // Safety mode: off duty, no alerts
    assert.equal((await her.call('POST', '/me/mode', { mode: 'user' })).body.mode, 'user');
    const v = S.app.store.db.volunteers.find((x) => x.userId === id);
    assert.equal(v.available, false);
    assert.ok((await (async () => { await her.call('POST', '/me/mode', { mode: 'volunteer' }); const p = (await her.call('GET', '/volunteer/profile')).body; await her.call('POST', '/me/mode', { mode: 'user' }); return p; })()).eligibility.reasons.includes('unavailable'));
    assert.ok(S.app.engine.volunteerEligibility(v).reasons.includes('in safety mode'));
    assert.ok(S.app.store.db.notifications.some((n) => n.recipientId === id && n.kind === 'MODE_SWITCHED' && n.meta.mode === 'volunteer'));
    // Users without both roles cannot switch
    assert.equal((await other.call('POST', '/me/mode', { mode: 'volunteer' })).body.error.code, 'NOT_DUAL');
    assert.equal((await W.asha.call('POST', '/me/mode', { mode: 'user' })).body.error.code, 'NOT_DUAL');
  } finally { S.app.server.close(); }
});

test('her own SOS always works: in Volunteer mode it switches her to Safety mode and hands her response on', async () => {
  const S = await boot(null);
  try {
    const W = await world(S.base);
    const { her, id } = await makeDualVolunteer(S, W);
    const other = client(S.base); await other.register('Lakshmi', 'lakshmi2@test.betibachao.app', 'user');
    const inc = (await other.call('POST', '/incidents', sosAt('dual-2', at(0.003)))).body.incident;
    await wait(400);
    await her.call('POST', `/incidents/${inc.id}/accept`);
    // She is attacked while responding: SOS straight from Volunteer mode
    const mine = await her.call('POST', '/incidents', sosAt('dual-own', at(0.004)));
    assert.equal(mine.status, 201, JSON.stringify(mine.body)); assert.ok(mine.body.incident.id);
    assert.equal((await me(her)).role, 'user', 'switched to Safety mode');
    const v = S.app.store.db.volunteers.find((x) => x.userId === id);
    assert.equal(v.available, false);
    const asg = S.app.store.db.assignments.find((a) => a.incidentId === inc.id && a.volunteerId === id);
    assert.equal(asg.status, 'CANCELLED'); assert.equal(asg.cancellationReason, 'volunteer raised her own SOS');
    assert.ok(S.app.store.db.audit.some((e) => e.action === 'MODE_AUTO_SWITCH_SOS' && e.actorId === id));
    // No pop-up about the switch (could alert someone holding her phone)
    assert.ok(!S.app.store.db.notifications.some((n) => n.recipientId === id && n.kind === 'MODE_SWITCHED' && n.meta.mode === 'user'));
    // She is never alerted to her own SOS
    await wait(400);
    assert.ok(!S.app.store.db.notifications.some((n) => n.incidentId === mine.body.incident.id && n.recipientId === id && n.kind === 'ALERT'));
    // While her own SOS is open she can't go back to Volunteer mode
    assert.equal((await her.call('POST', '/me/mode', { mode: 'volunteer' })).body.error.code, 'SOS_ACTIVE');
  } finally { S.app.server.close(); }
});

test('a volunteer can turn on the safety features; suspension never removes her SOS', async () => {
  const S = await boot(null);
  try {
    const W = await world(S.base);
    const asha = W.asha; const id = (await me(asha)).id;
    assert.equal((await asha.call('POST', '/incidents', sosAt('vol-no-sos', at(0.01)))).status, 403, 'plain volunteer accounts have no SOS');
    assert.equal((await asha.call('POST', '/me/roles', { as: 'user' })).body.dual, true);
    assert.equal((await me(asha)).role, 'volunteer', 'stays in Volunteer mode');
    assert.equal((await asha.call('POST', '/me/mode', { mode: 'user' })).body.mode, 'user');
    assert.equal((await asha.call('GET', '/me/contacts')).status, 200);
    // Admin suspends her as a volunteer: she still has her SOS
    assert.equal((await W.admin.call('POST', `/admin/volunteers/${id}/review`, { decision: 'SUSPEND', reason: 'Missed two duties' })).status, 200);
    const sos = await asha.call('POST', '/incidents', sosAt('susp-sos', at(0.01)));
    assert.equal(sos.status, 201);
    // Admin user list marks dual accounts
    const list = await W.admin.call('GET', '/admin/users?q=asha');
    assert.ok(list.body.items.find((u) => u.id === id)?.dual);
  } finally { S.app.server.close(); }
});
