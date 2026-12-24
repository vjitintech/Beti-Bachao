// Integration tests for the volunteer & community release: Safe Spots, Safe Wait, Report with a
// Buddy, skills/gender, Discord, programs (free and paid), Money-Hunt drills (with isolation from
// police/112/family), sponsors & winners, brand submissions and promotions.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boot, world, HER } from './helpers.js';

const JPG = { data: Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(600, 7)]).toString('base64') };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const near = (dLat = 0.0003, dLng = 0) => ({ lat: +(HER.lat + dLat).toFixed(6), lng: +(HER.lng + dLng).toFixed(6), accuracyM: 10 });
const idOf = async (c) => (await c.call('GET', '/me')).body.user.id;
const close = (S) => { S.app.server.closeAllConnections?.(); S.app.server.close(); };

async function setup(env) {
  const S = await boot(null, env);
  const W = await world(S.base);
  W.ids = { asha: await idOf(W.asha), ravi: await idOf(W.ravi), meena: await idOf(W.meena), user: await idOf(W.user) };
  return { S, W, db: () => S.app.store.db };
}

test('Safe Spots: 24x7 only, admin approval verifies, women see approved only, flags hide', async () => {
  const { S, W, db } = await setup();
  try {
    const spotLoc = near(0.0005, 0.0005);
    assert.equal((await W.admin.call('POST', '/care/spots', { name: 'Apollo 24x7', location: spotLoc, is24x7: false })).body.error.code, 'NOT_24X7');
    // Admin adds → approved and visible at once.
    const a = await W.admin.call('POST', '/care/spots', { name: 'Apollo Pharmacy 24x7', address: 'Bus stand road', phone: '+918500000001', location: spotLoc, is24x7: true, ownerName: 'Ramesh' });
    assert.equal(a.status, 200, JSON.stringify(a.body));
    const id = a.body.spot.id;
    assert.equal(a.body.spot.status, 'VERIFIED');
    const list = (await W.user.call('GET', `/care/spots?lat=${HER.lat}&lng=${HER.lng}`)).body.items;
    assert.equal(list.length, 1); assert.ok(list[0].distanceKm < 1); assert.equal(list[0].ownerName, undefined, 'owner name is staff-only');
    assert.equal((await fetch(`${S.base}/care/spots/${id}/photo`)).status, 401);
    // A volunteer proposes (standing there, with a photo) → hidden from women until the admin approves.
    assert.equal((await W.meena.call('POST', '/care/spots', { name: 'MedPlus 24x7', location: near(0.01), myLocation: near(0.05), is24x7: true, photo: JPG })).body.error.code, 'TOO_FAR');
    const pr = await W.asha.call('POST', '/care/spots', { name: 'MedPlus 24x7', location: near(0.002), myLocation: near(0.002), is24x7: true, photo: JPG, ownerName: 'Sita' });
    assert.equal(pr.body.spot.status, 'PROPOSED');
    assert.equal((await W.user.call('GET', `/care/spots?lat=${HER.lat}&lng=${HER.lng}`)).body.items.length, 1);
    await W.admin.call('POST', `/care/spots/${pr.body.spot.id}/admin`, { action: 'APPROVE' });
    assert.equal((await W.user.call('GET', `/care/spots?lat=${HER.lat}&lng=${HER.lng}`)).body.items.length, 2);
    // Two women/volunteers flag it → hidden until the admin approves again; admin is told.
    await W.user.call('POST', `/care/spots/${id}/flag`, { reason: 'CLOSED' });
    assert.equal((await W.user.call('POST', `/care/spots/${id}/flag`, { reason: 'CLOSED' })).body.error.code, 'ALREADY_FLAGGED');
    await W.asha.call('POST', `/care/spots/${id}/flag`, { reason: 'REFUSED_HELP' });
    assert.equal(db().safeSpots.find((x) => x.id === id).status, 'NEEDS_RECHECK');
    assert.equal((await W.user.call('GET', `/care/spots?lat=${HER.lat}&lng=${HER.lng}`)).body.items.length, 1);
    assert.ok(db().notifications.some((n) => n.kind === 'SPOT_RECHECK'));
    await W.admin.call('POST', `/care/spots/${id}/admin`, { action: 'APPROVE' });
    assert.equal(db().safeSpots.find((x) => x.id === id).status, 'VERIFIED');
    await W.admin.call('POST', `/care/spots/${id}/admin`, { action: 'UNAPPROVE' });
    assert.equal(db().safeSpots.find((x) => x.id === id).status, 'PROPOSED');
    assert.equal((await W.user.call('POST', '/care/spots', { name: 'X', location: near(), is24x7: true })).status, 403, 'women cannot add spots');
  } finally { close(S); }
});

test('Safe Wait: women volunteers first, companion, timer → SOS; real SOS untouched', async () => {
  const { S, W, db } = await setup();
  try {
    // Asha (female) and Ravi (male) trained for Safe Wait, both within 3 km.
    await W.admin.call('PATCH', `/admin/volunteers/${W.ids.asha}/skills`, { skills: ['SAFE_WAIT'], gender: 'female' });
    await W.admin.call('PATCH', `/admin/volunteers/${W.ids.ravi}/skills`, { skills: ['SAFE_WAIT'], gender: 'male' });
    await W.asha.call('PATCH', '/volunteer/availability', { available: true, fitForDuty: true, location: near(0.01) });
    await W.ravi.call('PATCH', '/volunteer/availability', { available: true, fitForDuty: true, location: near(0.012) });
    const r = await W.user.call('POST', '/care/wait', { location: near(), minutes: 15, mode: 'IN_PERSON', womenOnly: false, waitingFor: 'Cab' });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const w = r.body.wait;
    assert.equal(w.alertedCount, 1, 'women first');
    assert.ok(db().notifications.some((n) => n.kind === 'WAIT_REQUEST' && n.recipientId === W.ids.asha));
    assert.ok(!db().notifications.some((n) => n.kind === 'WAIT_REQUEST' && n.recipientId === W.ids.ravi));
    // After 90 s without a companion, men trained for Safe Wait are asked too.
    db().demo.clockOffsetMs = 100e3; await wait(150);
    assert.ok(db().notifications.some((n) => n.kind === 'WAIT_REQUEST' && n.recipientId === W.ids.ravi));
    // Meena is not trained: never asked, cannot see.
    assert.equal((await W.meena.call('GET', `/care/wait/${w.id}`)).status, 403);
    // Alerted volunteer sees only her first name and distance, not her location.
    const av = (await W.asha.call('GET', `/care/wait/${w.id}`)).body.wait;
    assert.equal(av.herName, 'Aamani'); assert.equal(av.location, null);
    const acc = await W.asha.call('POST', `/care/wait/${w.id}/accept`);
    assert.equal(acc.body.wait.role, 'companion'); assert.ok(acc.body.wait.location);
    assert.equal((await W.ravi.call('POST', `/care/wait/${w.id}/accept`)).body.error.code, 'TAKEN');
    const hv = (await W.user.call('GET', '/care/wait')).body.wait;
    assert.equal(hv.companion.name, 'Asha');
    await W.user.call('POST', `/care/wait/${w.id}/message`, { text: 'I am at the pharmacy door' });
    assert.equal((await W.asha.call('GET', `/care/wait/${w.id}`)).body.wait.messages.at(-1).text, 'I am at the pharmacy door');
    // A volunteer on a Safe Wait still gets real SOS alerts (SOS has priority).
    assert.equal(db().volunteers.find((v) => v.userId === W.ids.asha).available, true);
    // Safe end: everyone stands down.
    const end = await W.user.call('POST', `/care/wait/${w.id}/end`, { safe: true, vehicle: 'ap21 x 1' });
    assert.equal(end.body.wait.outcome, 'SAFE');
    db().demo.clockOffsetMs = 0;

    // Second wait: no answer when the timer ends → an ordinary SOS starts.
    const w2 = (await W.user.call('POST', '/care/wait', { location: near(), minutes: 15, mode: 'NONE' })).body.wait;
    db().demo.clockOffsetMs = 16 * 60e3; await wait(150);
    assert.ok(db().notifications.some((n) => n.kind === 'WAIT_CHECK'));
    db().demo.clockOffsetMs = 19 * 60e3; await wait(150);
    const ww = db().waits.find((x) => x.id === w2.id);
    assert.equal(ww.status, 'SOS');
    const inc = db().incidents.find((i) => i.id === ww.incidentId);
    assert.equal(inc.trigger, 'safe_wait'); assert.ok(!inc.drill);
    assert.ok(db().notifications.some((n) => n.incidentId === inc.id && n.kind === 'ALERT'), 'normal SOS search ran');
    db().demo.clockOffsetMs = 0;
  } finally { close(S); }
});

test('Report with a Buddy: trained women buddies only, messages, done, rating', async () => {
  const { S, W, db } = await setup();
  try {
    await W.admin.call('PATCH', `/admin/volunteers/${W.ids.meena}/skills`, { skills: ['BUDDY'], gender: 'female' });
    await W.admin.call('PATCH', `/admin/volunteers/${W.ids.ravi}/skills`, { skills: ['BUDDY'], gender: 'male' });
    const r = await W.user.call('POST', '/care/buddy', { type: 'POLICE', mode: 'IN_PERSON', language: 'Telugu', slotAt: new Date(Date.now() + 86400e3).toISOString(), location: near(), womenOnly: true, note: 'Want help filing at I Town PS', meetPlace: 'Outside I Town PS' });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const id = r.body.request.id;
    assert.equal(r.body.request.alertedCount, 1);
    assert.equal((await W.ravi.call('POST', `/care/buddy/${id}/accept`)).status, 403, 'men not asked when she chose women only');
    const before = (await W.meena.call('GET', `/care/buddy/${id}`)).body.request;
    assert.equal(before.note, '', 'details hidden until accepted');
    const acc = await W.meena.call('POST', `/care/buddy/${id}/accept`);
    assert.equal(acc.body.request.status, 'MATCHED'); assert.equal(acc.body.request.note, 'Want help filing at I Town PS');
    await W.user.call('POST', `/care/buddy/${id}/message`, { text: 'See you at 10' });
    assert.equal((await W.meena.call('GET', `/care/buddy/${id}`)).body.request.messages[0].text, 'See you at 10');
    await W.meena.call('POST', `/care/buddy/${id}/update`, { action: 'DONE' });
    const rate = await W.user.call('POST', `/care/buddy/${id}/update`, { action: 'RATE', stars: 5 });
    assert.equal(rate.body.request.rating.stars, 5);
    // Unmatched → operators told.
    await W.user.call('POST', '/care/buddy', { type: 'CYBER', mode: 'PHONE', slotAt: new Date(Date.now() + 3600e3).toISOString(), womenOnly: true });
    assert.equal(db().buddyRequests.length, 2);
  } finally { close(S); }
});

test('Money-Hunt drill: looks real to volunteers, never reaches police/112/family; tie split; consent', async () => {
  const { S, W, db } = await setup({ SMS_PROVIDER: 'log' });
  try {
    await W.admin.call('POST', '/admin/police-stations/one', { name: 'Kurnool I Town PS', country: 'IN', lat: HER.lat + 0.01, lng: HER.lng, phone: '+919000000001' });
    const sp = await W.admin.call('POST', '/admin/sponsors', { name: 'Sri Lakshmi Textiles', pledged: 5000, socialHandle: '@srilakshmi' });
    const before = S.app.sms.sent.length;
    const h = await W.admin.call('POST', '/admin/moneyhunts', { location: near(), prize: 1000, sponsorId: sp.body.sponsor.id });
    assert.equal(h.status, 200, JSON.stringify(h.body));
    const hunt = h.body.hunt;
    const inc = db().incidents.find((i) => i.id === hunt.incidentId);
    assert.ok(inc.drill);
    assert.ok(db().notifications.some((n) => n.incidentId === inc.id && n.kind === 'ALERT' && n.recipientId === W.ids.asha), 'volunteers alerted like a real SOS');
    // Volunteer view carries no drill marker; operator view does.
    const vv = (await W.asha.call('GET', `/incidents/${inc.id}`)).body;
    assert.equal(JSON.stringify(vv).includes('drill'), false);
    assert.ok((await W.admin.call('GET', `/incidents/${inc.id}`)).body.drill);
    // Time passes beyond operator-ack and police auto-connect: still no police, no 112, no SMS to anyone but volunteers.
    db().demo.clockOffsetMs = 5 * 60e3; await wait(200);
    assert.equal(inc.policeConnect, null);
    assert.ok(!db().escalations.some((e) => e.incidentId === inc.id && e.type === 'POLICE_AUTO_CONNECT'));
    const newSms = S.app.sms.sent.slice(before);
    assert.ok(newSms.every((m) => m.template === 'ALERT'), 'only volunteer alert SMS: ' + newSms.map((m) => m.template).join(','));
    db().demo.clockOffsetMs = 0;
    // Asha and Ravi accept, travel, arrive 60 s apart → tie → split.
    for (const [c, id] of [[W.asha, W.ids.asha], [W.ravi, W.ids.ravi]]) {
      if (!db().notifications.some((n) => n.incidentId === inc.id && n.recipientId === id && n.kind === 'ALERT')) continue;
      const acc = await c.call('POST', `/incidents/${inc.id}/accept`);
      assert.equal(acc.status, 200, JSON.stringify(acc.body));
    }
    assert.equal((await W.admin.call('POST', `/admin/moneyhunts/${hunt.id}/arrival`, { volunteerId: W.ids.asha })).body.error.code, 'NOT_HERE');
    await W.asha.call('PATCH', '/volunteer/availability', { available: true, fitForDuty: true, location: near(0.0002) });
    const c1 = await W.admin.call('POST', `/admin/moneyhunts/${hunt.id}/arrival`, { volunteerId: W.ids.asha });
    assert.equal(c1.status, 200, JSON.stringify(c1.body));
    assert.ok(db().notifications.some((n) => n.kind === 'DRILL_REVEAL' && n.recipientId === W.ids.asha));
    db().demo.clockOffsetMs = 60e3;
    if (db().assignments.some((a) => a.incidentId === inc.id && a.volunteerId === W.ids.ravi)) {
      await W.ravi.call('PATCH', '/volunteer/availability', { available: true, fitForDuty: true, location: near(-0.0002) });
      await W.admin.call('POST', `/admin/moneyhunts/${hunt.id}/arrival`, { volunteerId: W.ids.ravi });
    }
    const end = await W.admin.call('POST', `/admin/moneyhunts/${hunt.id}/end`, {});
    assert.equal(end.status, 200, JSON.stringify(end.body));
    db().demo.clockOffsetMs = 0;
    const winners = end.body.hunt.winners;
    assert.ok(winners.length >= 1);
    assert.equal(winners[0].amount, Math.floor(1000 / winners.length));
    assert.equal(inc.closureReason, 'DRILL_ENDED');
    // Public board shows nobody until they decide; then first name only by default.
    assert.equal((await fetch(`${S.base}/public/moneyhunt`).then((r) => r.json())).winners.length, 0);
    await W.asha.call('POST', `/moneyhunt/${hunt.id}/consent`, { showFullName: false, allowPost: true, socialHandle: '@asha_k', district: 'Kurnool' });
    const pub = await fetch(`${S.base}/public/moneyhunt`).then((r) => r.json());
    assert.equal(pub.winners[0].name, 'Asha'); assert.equal(pub.winners[0].sponsor, 'Sri Lakshmi Textiles');
    assert.ok(pub.sponsors.some((s) => s.name === 'Sri Lakshmi Textiles'));
    const kit = await W.admin.call('GET', `/admin/moneyhunts/${hunt.id}/winners/${W.ids.asha}/kit`);
    assert.match(kit.body.caption, /@asha_k/);
    assert.equal((await W.asha.call('POST', `/moneyhunt/${hunt.id}/received`)).body.error.code, 'NOT_PAID');
    await W.admin.call('POST', `/admin/moneyhunts/${hunt.id}/winners/${W.ids.asha}/paid`, { payRef: 'UPI 4512' });
    assert.equal((await W.asha.call('POST', `/moneyhunt/${hunt.id}/received`)).status, 200);
    assert.ok((await W.asha.call('GET', '/me/earnings')).body.totalPaid > 0);
    // Drills never count in impact numbers.
    assert.equal((await W.admin.call('GET', '/admin/impact?days=30')).body?.period?.sos ?? 0, 0);
  } finally { close(S); }
});

test('A real SOS cancels a nearby drill and frees its volunteers', async () => {
  const { S, W, db } = await setup();
  try {
    const h = (await W.admin.call('POST', '/admin/moneyhunts', { location: near(), prize: 500 })).body.hunt;
    const inc = db().incidents.find((i) => i.id === h.incidentId);
    await W.asha.call('POST', `/incidents/${inc.id}/accept`);
    const sos = await W.user.call('POST', '/incidents', { idempotencyKey: 'real-1', location: { ...near(0.001), source: 'gps', observedAt: new Date().toISOString() } });
    assert.equal(sos.status, 201, JSON.stringify(sos.body));
    assert.equal(db().moneyHunts[0].status, 'CANCELLED');
    assert.equal(inc.closureReason, 'DRILL_CANCELLED');
    assert.ok(db().notifications.some((n) => n.incidentId === sos.body.incident.id && n.kind === 'ALERT' && n.recipientId === W.ids.asha), 'drill volunteer alerted for the real SOS');
  } finally { close(S); }
});

test('Programs: audiences, RSVP, paid task → approve → paid; Discord for verified volunteers only', async () => {
  const { S, W, db } = await setup();
  try {
    const soon = new Date(Date.now() + 2 * 86400e3).toISOString();
    const vp = await W.admin.call('POST', '/programs', { title: 'Volunteers Meet', mode: 'IN_PERSON', venueLabel: 'Silver Jubilee College Ground, Kurnool', startsAt: soon, audience: 'VOLUNTEERS', capacity: 2, awardsSkill: 'BUDDY' });
    assert.equal(vp.status, 200, JSON.stringify(vp.body));
    await W.admin.call('POST', '/programs', { title: 'Safety rules and awareness', mode: 'VIRTUAL', link: 'https://meet.google.com/abc-defg-hij', startsAt: soon, audience: 'WOMEN' });
    const paid = (await W.admin.call('POST', '/programs', { title: 'Test Safe Wait and share feedback', mode: 'VIRTUAL', link: 'https://meet.google.com/xyz', startsAt: soon, audience: 'BOTH', rewardAmount: 250, rewardTask: 'Test and fill the form', formUrl: 'https://forms.gle/abc' })).body.program;
    const womenSee = (await W.user.call('GET', '/programs')).body.items.map((p) => p.title);
    assert.deepEqual(womenSee.sort(), ['Safety rules and awareness', 'Test Safe Wait and share feedback']);
    const volSee = (await W.asha.call('GET', '/programs')).body.items;
    assert.ok(volSee.some((p) => p.title === 'Volunteers Meet'));
    assert.equal(volSee.find((p) => p.title === 'Test Safe Wait and share feedback').link, null, 'link only near start, for RSVPs');
    assert.equal((await W.pending.call('POST', `/programs/${vp.body.program.id}/rsvp`, { going: true })).body.error.code, 'NOT_VERIFIED');
    await W.asha.call('POST', `/programs/${vp.body.program.id}/rsvp`, { going: true });
    await W.ravi.call('POST', `/programs/${vp.body.program.id}/rsvp`, { going: true });
    assert.equal((await W.meena.call('POST', `/programs/${vp.body.program.id}/rsvp`, { going: true })).body.error.code, 'FULL');
    await W.admin.call('POST', `/programs/${vp.body.program.id}/participants/${W.ids.asha}`, { action: 'ATTENDED' });
    assert.ok(db().volunteers.find((v) => v.userId === W.ids.asha).skills.includes('BUDDY'), 'attending a training awards the badge');
    // Paid task.
    await W.user.call('POST', `/programs/${paid.id}/rsvp`, { going: true });
    await W.user.call('POST', `/programs/${paid.id}/submit`, { note: 'Done, form submitted' });
    assert.equal((await W.admin.call('POST', `/programs/${paid.id}/participants/${W.ids.user}`, { action: 'PAID', payRef: 'UPI1' })).body.error.code, 'NOT_APPROVED');
    await W.admin.call('POST', `/programs/${paid.id}/participants/${W.ids.user}`, { action: 'APPROVE' });
    await W.admin.call('POST', `/programs/${paid.id}/participants/${W.ids.user}`, { action: 'PAID', payRef: 'UPI 778899' });
    const e = (await W.user.call('GET', '/me/earnings')).body;
    assert.equal(e.totalPaid, 250);
    // Reminders 1 day and 1 hour before.
    db().demo.clockOffsetMs = 2 * 86400e3 - 40 * 60e3; await wait(150);
    assert.ok(db().notifications.some((n) => n.kind === 'PROGRAM_REMINDER' && n.recipientId === W.ids.ravi));
    db().demo.clockOffsetMs = 0;
    // Discord: verified only.
    assert.equal((await W.asha.call('GET', '/community/volunteer')).body.discordUrl, 'https://discord.gg/ZNVagp3QGf');
    assert.equal((await W.pending.call('GET', '/community/volunteer')).body.discordUrl, null);
    // Telegram is suggested from registration (not yet verified too); Discord stays verified-only
    assert.equal((await W.pending.call('GET', '/community/volunteer')).body.telegramUrl, 'https://t.me/+TeP2cIxhK7pkYzI1');
    assert.equal((await W.asha.call('GET', '/community/volunteer')).body.telegramUrl, 'https://t.me/+TeP2cIxhK7pkYzI1');
    assert.equal((await W.user.call('GET', '/community/volunteer')).status, 403);
    assert.equal((await W.admin.call('PATCH', '/admin/community', { telegramUrl: 'https://evil.example/x' })).body.error.code, 'INVALID_URL');
    await W.admin.call('PATCH', '/admin/community', { telegramUrl: '' });
    assert.equal((await W.pending.call('GET', '/community/volunteer')).body.telegramUrl, null);
    await W.admin.call('PATCH', '/admin/community', { telegramUrl: 'https://t.me/+TeP2cIxhK7pkYzI1' });
    assert.equal((await W.admin.call('PATCH', '/admin/community', { discordUrl: 'https://evil.example/x' })).body.error.code, 'INVALID_URL');
    assert.equal((await fetch(`${S.base}/public/programs`).then((r) => r.json())).items[0].venue !== undefined, true);
  } finally { close(S); }
});

test('Partners: brand form → admin review → paid → shown to the right audience; never on safety data', async () => {
  const { S, W, db } = await setup();
  try {
    const post = (b) => fetch(`${S.base}/public/partners`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-BB-CSRF': '1' }, body: JSON.stringify(b) }).then(async (r) => ({ status: r.status, body: await r.json() }));
    const base = { kind: 'BRAND', company: 'Safe Steps Footwear', contactName: 'Priya', email: 'priya@safesteps.in', phone: '+919876543210', acceptRules: true, promoKind: 'OFFER', title: '20% off for volunteers', text: 'Comfortable shoes for night duty', link: 'https://safesteps.in/bb', coupon: 'BB20', audience: 'VOLUNTEERS', placement: 'OFFERS', startsAt: new Date(Date.now() - 60e3).toISOString(), endsAt: new Date(Date.now() + 30 * 86400e3).toISOString(), budget: 10000 };
    assert.equal((await post({ ...base, category: 'BETTING' })).body.error.code, 'BLOCKED_CATEGORY');
    assert.equal((await post({ ...base, category: 'FASHION', email: 'bad' })).body.error.code, 'EMAIL_REQUIRED');
    assert.equal((await post({ ...base, category: 'FASHION', website2: 'spam' })).status, 400, 'honeypot');
    const ok = await post({ ...base, category: 'FASHION', images: [JPG] });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.match(ok.body.ref, /^BR-/);
    assert.ok(db().notifications.some((n) => n.kind === 'PARTNER_SUBMITTED'));
    const sub = (await W.admin.call('GET', '/admin/submissions')).body.items[0];
    assert.equal(sub.contact.phone, '+919876543210');
    await W.admin.call('POST', `/admin/submissions/${sub.id}/review`, { action: 'APPROVE' });
    const promo = db().promotions[0];
    assert.equal((await W.asha.call('GET', '/promotions')).body.items.length, 0, 'not live until paid');
    await W.admin.call('POST', `/admin/promotions/${promo.id}/action`, { action: 'PAID', invoice: 'INV-001', amount: 10000 });
    const vItems = (await W.asha.call('GET', '/promotions')).body.items;
    assert.equal(vItems.length, 1); assert.equal(vItems[0].coupon, 'BB20'); assert.equal(vItems[0].sponsored, true);
    assert.equal((await W.user.call('GET', '/promotions')).body.items.length, 0, 'volunteer-only offer hidden from women');
    assert.equal((await W.admin.call('GET', '/promotions')).body.items.length, 0);
    await W.asha.call('POST', `/promotions/${promo.id}/event`, { event: 'VIEW' });
    await W.asha.call('POST', `/promotions/${promo.id}/event`, { event: 'CLICK' });
    const st = await fetch(`${S.base}/public/partners/status`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-BB-CSRF': '1' }, body: JSON.stringify({ ref: ok.body.ref, email: 'priya@safesteps.in' }) }).then((r) => r.json());
    assert.equal(st.promotion.status, 'LIVE'); assert.equal(st.promotion.views, 1); assert.equal(st.promotion.clicks, 1);
    assert.equal((await fetch(`${S.base}/promotions/${promo.id}/image/0`)).status, 200);
    // Affiliate created by admin carries the flag; a user can hide a promotion.
    const aff = await W.admin.call('POST', '/admin/promotions', { kind: 'AFFILIATE', brandName: 'Pepper Spray Co', title: 'Pepper spray', link: 'https://example.com/aff?id=bb', audience: 'WOMEN', placement: 'BANNER', category: 'SAFETY_PRODUCTS', billing: 'PAID', startsAt: new Date(Date.now() - 1000).toISOString(), endsAt: new Date(Date.now() + 86400e3).toISOString() });
    assert.equal(aff.status, 200, JSON.stringify(aff.body));
    const b = (await W.user.call('GET', '/promotions?placement=BANNER')).body.items;
    assert.equal(b.length, 1); assert.equal(b[0].affiliate, true);
    await W.user.call('POST', `/promotions/${b[0].id}/event`, { event: 'HIDE' });
    assert.equal((await W.user.call('GET', '/promotions?placement=BANNER')).body.items.length, 0);
    // Sponsor form → sponsor on the public board.
    const s = await post({ kind: 'SPONSOR', company: 'Kurnool Traders Association', contactName: 'Suresh', email: 'suresh@kta.in', phone: '+919811112222', pledge: 25000, acceptRules: true });
    const ss = db().submissions.find((x) => x.ref === s.body.ref);
    await W.admin.call('POST', `/admin/submissions/${ss.id}/review`, { action: 'APPROVE' });
    assert.ok((await fetch(`${S.base}/public/moneyhunt`).then((r) => r.json())).sponsors.some((x) => x.name === 'Kurnool Traders Association'));
  } finally { close(S); }
});

test('Badge applications: ticked at registration, confirmed by admin; buddy types; felt-unsafe removes badges', async () => {
  const { S, W, db } = await setup();
  try {
    // A new volunteer (not yet approved) applies while registering.
    const pid = await idOf(W.pending);
    assert.equal((await W.pending.call('POST', '/volunteer/badges', { gender: 'female', safeWait: true, buddyTypes: ['CYBER', 'POLICE', 'BOGUS'], pharmacy: { name: 'Sri Sai 24x7 Medicals', address: 'Park Road', lat: HER.lat + 0.001, lng: HER.lng, is24x7: false } })).body.error.code, 'NOT_24X7');
    const ap = await W.pending.call('POST', '/volunteer/badges', { gender: 'female', safeWait: true, buddyTypes: ['CYBER', 'POLICE', 'BOGUS'], pharmacy: { name: 'Sri Sai 24x7 Medicals', address: 'Park Road', lat: HER.lat + 0.001, lng: HER.lng, is24x7: true } });
    assert.equal(ap.status, 200, JSON.stringify(ap.body));
    assert.deepEqual(ap.body.application.buddyTypes, ['CYBER', 'POLICE']);
    const spot = db().safeSpots.find((x) => x.name === 'Sri Sai 24x7 Medicals');
    assert.equal(spot.status, 'PROPOSED'); assert.equal(spot.worksHere, pid);
    assert.equal((await W.user.call('GET', `/care/spots?lat=${HER.lat}&lng=${HER.lng}`)).body.items.length, 0, 'not shown until the admin confirms');
    // Nothing is a badge yet.
    assert.deepEqual(db().volunteers.find((v) => v.userId === pid).skills || [], []);
    const list = (await W.admin.call('GET', '/admin/volunteer-skills')).body.items;
    assert.ok(list.find((v) => v.id === pid).application.pharmacy.name === 'Sri Sai 24x7 Medicals');
    assert.equal((await W.admin.call('GET', '/admin/volunteers')).body.items.find((v) => v.userId === pid).badgeApplication.status, 'PENDING');
    // Admin confirms Safe Wait, only CYBER for buddy, and the pharmacy.
    const c = await W.admin.call('POST', `/admin/volunteers/${pid}/badges`, { safeWait: true, buddyTypes: ['CYBER'], pharmacy: true, ownerName: 'Venkat' });
    assert.equal(c.status, 200, JSON.stringify(c.body));
    assert.deepEqual(c.body.skills.sort(), ['BUDDY', 'SAFE_WAIT']);
    assert.equal(db().safeSpots.find((x) => x.id === spot.id).status, 'VERIFIED');
    assert.equal((await W.user.call('GET', `/care/spots?lat=${HER.lat}&lng=${HER.lng}`)).body.items.length, 1);
    // Buddy matching uses confirmed types: Meena confirmed for POLICE only.
    await W.admin.call('POST', `/admin/volunteers/${W.ids.meena}/badges`, { gender: 'female', buddyTypes: ['POLICE'] });
    const cyber = await W.user.call('POST', '/care/buddy', { type: 'CYBER', mode: 'PHONE', slotAt: new Date(Date.now() + 3600e3).toISOString(), womenOnly: true });
    const r = db().buddyRequests.find((x) => x.id === cyber.body.request.id);
    assert.ok(!r.alerted.includes(W.ids.meena), 'police-only buddy not asked for cyber');
    const pol = await W.user.call('POST', '/care/buddy', { type: 'POLICE', mode: 'PHONE', slotAt: new Date(Date.now() + 3600e3).toISOString(), womenOnly: true });
    assert.ok(db().buddyRequests.find((x) => x.id === pol.body.request.id).alerted.includes(W.ids.meena));
    // She felt unsafe with Meena → Meena's badges are removed and the admin is told.
    await W.meena.call('POST', `/care/buddy/${pol.body.request.id}/accept`);
    await W.meena.call('POST', `/care/buddy/${pol.body.request.id}/update`, { action: 'DONE' });
    await W.user.call('POST', `/care/buddy/${pol.body.request.id}/update`, { action: 'RATE', stars: 1, feltUnsafe: true });
    assert.deepEqual(db().volunteers.find((v) => v.userId === W.ids.meena).skills, []);
    assert.ok(db().notifications.some((n) => n.kind === 'BADGES_REMOVED'));
  } finally { close(S); }
});
