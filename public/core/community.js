// Community features (mixed into Engine): volunteer Discord link, programs & events (free or
// paid), Money-Hunt drills, sponsors & winners, brand/sponsor submissions and promotions.
//
// Money-Hunt drill isolation: a drill is an incident with `drill` set. engine.js / protect.js
// check isDrill() so a drill never texts family, never calls or texts police, never dials 112,
// and never re-alerts operators. Volunteer views never carry the drill marker, so it looks real.
import { haversineKm, isValidLatLng } from './geo.js?v=my2sz0gl';

export const COMMUNITY = Object.freeze({
  DRILL_MAX_MIN: 30,
  DRILL_ARRIVE_M: 150,          // admin confirms arrivals; the volunteer must also be this close
  DRILL_TIE_SEC: 120,           // arrivals within 2 minutes of the first share the prize
  REAL_SOS_CANCELS_KM: 10,
  AUDIENCES: ['WOMEN', 'VOLUNTEERS', 'BOTH'],
  PROMO_KINDS: ['OFFER', 'AD', 'AFFILIATE'],
  PLACEMENTS: ['OFFERS', 'BANNER'],
  BLOCKED_CATEGORIES: ['ALCOHOL', 'TOBACCO', 'BETTING', 'DATING', 'WEAPONS', 'INSTANT_LOANS', 'FAIRNESS', 'ADULT'],
  CATEGORIES: ['FOOD', 'FASHION', 'HEALTH', 'EDUCATION', 'TRAVEL', 'ELECTRONICS', 'SAFETY_PRODUCTS', 'SERVICES', 'FINANCE', 'OTHER'],
});
const str = (v, n) => String(v ?? '').trim().slice(0, n);
const first = (n) => String(n || '').trim().split(/\s+/)[0] || 'Volunteer';
const url = (v) => { const s = str(v, 400); if (!s) return ''; try { const u = new URL(s); return ['https:', 'http:'].includes(u.protocol) ? u.href : ''; } catch { return ''; } };
const email = (v) => { const s = str(v, 120).toLowerCase(); return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s) ? s : ''; };
const phone = (v) => { const s = String(v ?? '').replace(/[^\d+]/g, '').slice(0, 15); return s.replace(/\D/g, '').length >= 8 ? s : ''; };
const roleAudience = (role) => (role === 'user' ? 'WOMEN' : role === 'volunteer' ? 'VOLUNTEERS' : null);
const seesAudience = (aud, role) => aud === 'BOTH' || aud === roleAudience(role) || ['admin', 'operator'].includes(role);

export const communityMethods = {
  isDrill(inc) { return !!inc?.drill; },
  community() {
    const c = (this.db.community ||= { discordUrl: 'https://discord.gg/ZNVagp3QGf' });
    if (!('telegramUrl' in c)) c.telegramUrl = 'https://t.me/+TeP2cIxhK7pkYzI1'; // volunteer Telegram channel (Dec 2026)
    return c;
  },

  // ---------------- Discord & Telegram ----------------
  setCommunitySettings(actor, { discordUrl, telegramUrl } = {}) {
    const a = this.requireRole(actor, 'admin');
    if (telegramUrl !== undefined) {
      const u = url(telegramUrl);
      if (telegramUrl && !/^https:\/\/t\.me\//.test(u)) this.fail(400, 'INVALID_URL', 'Use a t.me Telegram invite link');
      this.community().telegramUrl = u || null;
    }
    if (discordUrl !== undefined) {
      const u = url(discordUrl);
      if (discordUrl && !/^https:\/\/(discord\.gg|discord\.com)\//.test(u)) this.fail(400, 'INVALID_URL', 'Use a discord.gg or discord.com invite link');
      this.community().discordUrl = u || null;
    }
    this.audit(a.id, 'COMMUNITY_SETTINGS', 'settings', 'community');
    return { ...this.community() };
  },
  volunteerCommunity(actor) {
    const u = this.requireRole(actor, 'volunteer');
    const v = this.vol(u.id);
    const ok = v && v.verificationStatus === 'VERIFIED' && !v.suspendedReason;
    // Telegram (announcements) is suggested to every volunteer from registration; Discord (chat) only once verified.
    return { discordUrl: ok ? this.community().discordUrl || null : null, telegramUrl: v && !v.suspendedReason ? this.community().telegramUrl || null : null, verified: !!ok };
  },

  // ---------------- Programs & events ----------------
  program(id) { const p = (this.db.programs ||= []).find((x) => x.id === id); if (!p) this.fail(404, 'NOT_FOUND', 'Program not found'); return p; },
  saveProgram(actor, id, b = {}) {
    const a = this.requireRole(actor, 'admin');
    const title = str(b.title, 100);
    if (title.length < 3) this.fail(400, 'INVALID_TITLE', 'Give the program a title');
    if (!COMMUNITY.AUDIENCES.includes(b.audience)) this.fail(400, 'INVALID_AUDIENCE', 'Choose women, volunteers or both');
    const mode = b.mode === 'VIRTUAL' ? 'VIRTUAL' : 'IN_PERSON';
    const startsAt = Date.parse(b.startsAt);
    if (!Number.isFinite(startsAt)) this.fail(400, 'INVALID_TIME', 'Set the date and time');
    const venue = mode === 'IN_PERSON' ? { label: str(b.venue?.label ?? b.venueLabel, 120), lat: Number(b.venue?.lat ?? b.lat) || null, lng: Number(b.venue?.lng ?? b.lng) || null } : null;
    if (mode === 'IN_PERSON' && !venue.label) this.fail(400, 'INVALID_VENUE', 'Enter the venue');
    const link = mode === 'VIRTUAL' ? url(b.link) : '';
    if (mode === 'VIRTUAL' && !link) this.fail(400, 'INVALID_LINK', 'Enter the meeting link');
    const reward = Number(b.rewardAmount) > 0 ? { amount: Math.round(Number(b.rewardAmount)), task: str(b.rewardTask, 300), formUrl: url(b.formUrl) } : null;
    const fields = { title, description: str(b.description, 1500), mode, venue, link, startsAt: new Date(startsAt).toISOString(), durationMin: Math.min(600, Math.max(15, Number(b.durationMin) || 60)),
      audience: b.audience, capacity: Math.max(0, Math.round(Number(b.capacity) || 0)), rsvp: b.rsvp !== false, reward, awardsSkill: ['SAFE_WAIT', 'BUDDY'].includes(b.awardsSkill) ? b.awardsSkill : null };
    this.db.programs ||= [];
    let p;
    if (id) { p = this.program(id); Object.assign(p, fields, { updatedAt: this.iso() }); }
    else { p = { id: this.deps.uuid(), ...fields, status: 'PUBLISHED', createdAt: this.iso(), updatedAt: this.iso(), createdBy: a.id, rsvps: [], remindedDay: false, remindedHour: false }; this.db.programs.push(p); }
    this.audit(a.id, id ? 'PROGRAM_UPDATED' : 'PROGRAM_CREATED', 'program', p.id, null, { audience: p.audience, paid: !!reward });
    return { program: this.programView(actor, p) };
  },
  cancelProgram(actor, id, { reason = '' } = {}) {
    const a = this.requireRole(actor, 'admin');
    const p = this.program(id);
    p.status = 'CANCELLED';
    for (const r of p.rsvps.filter((x) => x.status === 'GOING')) this.notify(null, r.userId, 'PROGRAM_CANCELLED', { programId: p.id, title: p.title });
    this.audit(a.id, 'PROGRAM_CANCELLED', 'program', p.id, str(reason, 200) || null);
    return { program: this.programView(actor, p) };
  },
  programView(actor, p) {
    const u = this.user(actor?.id);
    const staff = ['admin', 'operator'].includes(u?.role);
    const mine = u ? p.rsvps.find((r) => r.userId === u.id && r.status !== 'CANCELLED') : null;
    const going = p.rsvps.filter((r) => r.status === 'GOING' || r.status === 'ATTENDED' || r.status === 'SUBMITTED' || r.status === 'APPROVED' || r.status === 'PAID').length;
    const linkOpen = this.now() >= Date.parse(p.startsAt) - 30 * 60000;
    return {
      id: p.id, title: p.title, description: p.description, mode: p.mode, venue: p.venue, startsAt: p.startsAt, durationMin: p.durationMin, audience: p.audience, capacity: p.capacity, rsvp: p.rsvp,
      reward: p.reward ? { amount: p.reward.amount, task: p.reward.task, formUrl: mine || staff ? p.reward.formUrl : '' } : null, awardsSkill: p.awardsSkill, status: p.status, going,
      full: p.capacity > 0 && going >= p.capacity, myRsvp: mine ? { status: mine.status, note: mine.note || '', payRef: mine.payRef || null, paidAt: mine.paidAt || null, reason: mine.reason || null } : null,
      link: p.mode === 'VIRTUAL' && (staff || (mine && linkOpen)) ? p.link : null, linkOpensAt: p.mode === 'VIRTUAL' ? new Date(Date.parse(p.startsAt) - 30 * 60000).toISOString() : null,
      ...(staff ? { rsvps: p.rsvps.map((r) => ({ ...r, name: this.user(r.userId)?.displayName, role: this.user(r.userId)?.role })) } : {}),
    };
  },
  listPrograms(actor, { past = false } = {}) {
    const u = this.user(actor?.id);
    if (!u) this.fail(401, 'UNAUTHENTICATED');
    const now = this.now();
    const list = (this.db.programs || []).filter((p) => seesAudience(p.audience, u.role) && (past || ['admin', 'operator'].includes(u.role) || (p.status === 'PUBLISHED' && Date.parse(p.startsAt) + p.durationMin * 60000 > now - (p.reward ? 30 * 864e5 : 0))));
    return { items: list.sort((a, b) => a.startsAt.localeCompare(b.startsAt)).map((p) => this.programView(actor, p)) };
  },
  publicPrograms() {
    const now = this.now();
    return { items: (this.db.programs || []).filter((p) => p.status === 'PUBLISHED' && Date.parse(p.startsAt) > now).sort((a, b) => a.startsAt.localeCompare(b.startsAt)).slice(0, 6)
      .map((p) => ({ title: p.title, mode: p.mode, venue: p.venue?.label || null, startsAt: p.startsAt, audience: p.audience, reward: p.reward ? p.reward.amount : null })) };
  },
  rsvpProgram(actor, id, { going = true } = {}) {
    const u = this.user(actor?.id);
    const p = this.program(id);
    if (!u || !seesAudience(p.audience, u.role) || ['admin', 'operator', 'police'].includes(u.role)) this.fail(403, 'FORBIDDEN', 'This program is not for your account type');
    if (u.role === 'volunteer') { const v = this.vol(u.id); if (!v || v.verificationStatus !== 'VERIFIED') this.fail(403, 'NOT_VERIFIED', 'Programs open once your volunteer verification is approved'); }
    if (p.status !== 'PUBLISHED') this.fail(409, 'CLOSED', 'This program is not open');
    let r = p.rsvps.find((x) => x.userId === u.id);
    if (going) {
      if (r && r.status !== 'CANCELLED') return { program: this.programView(actor, p) };
      const n = p.rsvps.filter((x) => x.status !== 'CANCELLED').length;
      if (p.capacity > 0 && n >= p.capacity) this.fail(409, 'FULL', 'This program is full');
      if (r) { r.status = 'GOING'; r.at = this.iso(); } else p.rsvps.push({ userId: u.id, status: 'GOING', at: this.iso() });
    } else if (r) {
      if (['APPROVED', 'PAID'].includes(r.status)) this.fail(409, 'LOCKED', 'Already approved');
      r.status = 'CANCELLED';
    }
    this.audit(u.id, going ? 'PROGRAM_RSVP' : 'PROGRAM_RSVP_CANCELLED', 'program', p.id);
    return { program: this.programView(actor, p) };
  },
  submitProgramTask(actor, id, { note } = {}) {
    const u = this.user(actor?.id);
    const p = this.program(id);
    if (!p.reward) this.fail(409, 'NOT_PAID', 'This program has no task to submit');
    const r = p.rsvps.find((x) => x.userId === u?.id && x.status !== 'CANCELLED');
    if (!r) this.fail(409, 'NOT_JOINED', 'Join the program first');
    if (['APPROVED', 'PAID'].includes(r.status)) this.fail(409, 'LOCKED', 'Already approved');
    r.status = 'SUBMITTED'; r.note = str(note, 1000); r.submittedAt = this.iso(); r.reason = null;
    this.audit(u.id, 'PROGRAM_TASK_SUBMITTED', 'program', p.id);
    return { program: this.programView(actor, p) };
  },
  reviewProgramParticipant(actor, id, userId, { action, reason = '', payRef = '' } = {}) {
    const a = this.requireRole(actor, 'admin');
    const p = this.program(id);
    const r = p.rsvps.find((x) => x.userId === userId);
    if (!r) this.fail(404, 'NOT_FOUND');
    if (action === 'ATTENDED') {
      r.status = 'ATTENDED'; r.attendedAt = this.iso();
      if (p.awardsSkill) { const v = this.vol(userId); if (v) { v.skills = [...new Set([...(v.skills || []), p.awardsSkill])]; this.notify(null, userId, 'SKILL_AWARDED', { skill: p.awardsSkill }); } }
    } else if (action === 'APPROVE') { if (!p.reward) this.fail(409, 'NOT_PAID'); r.status = 'APPROVED'; r.approvedAt = this.iso(); }
    else if (action === 'REJECT') { if (str(reason, 200).length < 3) this.fail(400, 'REASON_REQUIRED', 'Give a reason'); r.status = 'REJECTED'; r.reason = str(reason, 200); }
    else if (action === 'PAID') {
      if (r.status !== 'APPROVED') this.fail(409, 'NOT_APPROVED', 'Approve the submission first');
      if (str(payRef, 60).length < 3) this.fail(400, 'REF_REQUIRED', 'Enter the UPI / bank reference');
      r.status = 'PAID'; r.payRef = str(payRef, 60); r.paidAt = this.iso();
    } else this.fail(400, 'INVALID_ACTION');
    this.notify(null, userId, 'PROGRAM_UPDATE', { programId: p.id, title: p.title, status: r.status });
    this.audit(a.id, 'PROGRAM_PARTICIPANT_' + action, 'program', p.id, null, { userId, amount: action === 'PAID' ? p.reward?.amount : undefined });
    return { program: this.programView(actor, p) };
  },
  myEarnings(actor) {
    const u = this.user(actor?.id);
    if (!u) this.fail(401, 'UNAUTHENTICATED');
    const items = [];
    for (const p of this.db.programs || []) { const r = p.rsvps.find((x) => x.userId === u.id); if (p.reward && r && ['SUBMITTED', 'APPROVED', 'PAID', 'REJECTED'].includes(r.status)) items.push({ kind: 'PROGRAM', title: p.title, amount: p.reward.amount, status: r.status, at: r.paidAt || r.approvedAt || r.submittedAt, ref: r.payRef || null }); }
    for (const h of this.db.moneyHunts || []) for (const w of h.winners || []) if (w.volunteerId === u.id) items.push({ kind: 'MONEY_HUNT', title: `Money-Hunt${h.sponsorName ? ' · ' + h.sponsorName : ''}`, amount: w.amount, status: w.payStatus, at: h.endedAt, huntId: h.id, consent: w.consent });
    const paid = items.filter((i) => ['PAID', 'RECEIVED'].includes(i.status)).reduce((s, i) => s + (i.amount || 0), 0);
    return { items: items.sort((a, b) => String(b.at).localeCompare(String(a.at))), totalPaid: paid };
  },

  // ---------------- Money-Hunt drills ----------------
  hunt(id) { const h = (this.db.moneyHunts ||= []).find((x) => x.id === id); if (!h) this.fail(404, 'NOT_FOUND', 'Money-Hunt not found'); return h; },
  startMoneyHunt(actor, { location, prize, sponsorId = null, note = '' } = {}) {
    const a = this.requireRole(actor, 'admin');
    if (!location || !isValidLatLng(Number(location.lat), Number(location.lng))) this.fail(400, 'INVALID_LOCATION', 'Your current location is needed');
    const amount = Math.round(Number(prize));
    if (!(amount > 0)) this.fail(400, 'INVALID_PRIZE', 'Enter the prize amount');
    const sp = sponsorId ? (this.db.sponsors || []).find((s) => s.id === sponsorId) : null;
    if (sponsorId && !sp) this.fail(404, 'NO_SPONSOR', 'Sponsor not found');
    if ((this.db.moneyHunts || []).some((h) => h.status === 'ACTIVE')) this.fail(409, 'ACTIVE_HUNT', 'Another Money-Hunt is running — end it first');
    // A drill uses the normal SOS search so volunteers respond exactly as they would for real.
    const inc = {
      id: this.deps.uuid(), requesterId: a.id, status: 'CREATED', searchStage: null, stageStartedAt: null, stageDeadline: null, severity: 'NORMAL', trigger: 'button', silent: false,
      escalationStatus: 'NONE', idempotencyKey: 'drill-' + this.deps.uuid(), countryCode: a.countryCode || this.cfg.countryCode, battery: null, note: null, shareTokens: [], duress: false, flags: [],
      deviceSmsSent: true, sosPresses: 1, opAckAt: this.iso(), opAckBy: a.id, ackReminderAt: this.iso(), policeConnect: null, contactsSmsAt: null, smsSentTo: [], createdAt: this.iso(), updatedAt: this.iso(),
      closedAt: null, safeConfirmedAt: null, closureReason: null, drill: { huntId: null },
    };
    this.db.incidents.push(inc);
    this.db.transitions.push({ id: this.deps.uuid(), incidentId: inc.id, from: null, to: 'CREATED', actorId: a.id, at: inc.createdAt, reason: 'Money-Hunt drill', source: 'api' });
    const h = { id: this.deps.uuid(), incidentId: inc.id, status: 'ACTIVE', prize: amount, sponsorId: sp?.id || null, sponsorName: sp?.name || null, note: str(note, 200),
      location: { lat: +Number(location.lat).toFixed(6), lng: +Number(location.lng).toFixed(6) }, startedAt: this.iso(), endedAt: null, endReason: null, arrivals: [], winners: [], createdBy: a.id };
    inc.drill.huntId = h.id;
    this.db.moneyHunts.push(h);
    this.recordLocation(inc, a.id, { lat: h.location.lat, lng: h.location.lng, accuracyM: Number(location.accuracyM) || 10, source: 'gps', observedAt: this.iso() });
    this.audit(a.id, 'MONEY_HUNT_STARTED', 'money_hunt', h.id, null, { incidentId: inc.id, prize: amount, sponsor: sp?.name || null });
    this.startStage(inc, 0, a.id, 'Location received');
    return { hunt: this.huntView(actor, h) };
  },
  confirmHuntArrival(actor, id, { volunteerId } = {}) {
    const a = this.requireRole(actor, 'admin');
    const h = this.hunt(id);
    if (h.status !== 'ACTIVE') this.fail(409, 'ENDED', 'This Money-Hunt has ended');
    const asg = this.db.assignments.find((x) => x.incidentId === h.incidentId && x.volunteerId === volunteerId);
    if (!asg) this.fail(404, 'NOT_RESPONDING', 'This volunteer did not accept the alert');
    if (h.arrivals.some((x) => x.volunteerId === volunteerId)) this.fail(409, 'ALREADY', 'Already confirmed');
    const v = this.vol(volunteerId);
    const d = v?.lastLocation ? haversineKm(v.lastLocation, h.location) * 1000 : Infinity;
    if (d > COMMUNITY.DRILL_ARRIVE_M) this.fail(409, 'NOT_HERE', `Their phone is ${Number.isFinite(d) ? Math.round(d) + ' m' : 'not sharing location'} away — they must be within ${COMMUNITY.DRILL_ARRIVE_M} m`);
    // Arrival time: when their phone said "arrived", if it did; else now.
    const at = asg.arrivedAt && Date.parse(asg.arrivedAt) <= this.now() ? asg.arrivedAt : this.iso();
    h.arrivals.push({ volunteerId, at, confirmedAt: this.iso(), confirmedBy: a.id, distanceM: Math.round(d), alertDistanceKm: this.db.notifications.find((n) => n.incidentId === h.incidentId && n.recipientId === volunteerId && n.kind === 'ALERT')?.meta?.distanceKm ?? null });
    this.notify(null, volunteerId, 'DRILL_REVEAL', { huntId: h.id, prize: h.prize, sponsor: h.sponsorName });
    this.audit(a.id, 'MONEY_HUNT_ARRIVAL', 'money_hunt', h.id, null, { volunteerId, distanceM: Math.round(d) });
    return { hunt: this.huntView(actor, h) };
  },
  endMoneyHunt(actor, id, { reason = 'Ended by admin' } = {}) {
    const a = actor ? this.requireRole(actor, 'admin') : null;
    const h = this.hunt(id);
    if (h.status !== 'ACTIVE') return { hunt: this.huntView(actor, h) };
    this.finishHunt(h, a ? a.id : 'system', reason, 'ENDED');
    return { hunt: this.huntView(actor, h) };
  },
  finishHunt(h, actorId, reason, status = 'ENDED') {
    h.status = status; h.endedAt = this.iso(); h.endReason = reason;
    if (status === 'ENDED' && h.arrivals.length) {
      const sorted = [...h.arrivals].sort((x, y) => x.at.localeCompare(y.at));
      const t0 = Date.parse(sorted[0].at);
      const win = sorted.filter((x) => Date.parse(x.at) - t0 <= COMMUNITY.DRILL_TIE_SEC * 1000);
      const share = Math.floor(h.prize / win.length);
      h.winners = win.map((x) => ({ volunteerId: x.volunteerId, amount: share, arrivedAt: x.at, payStatus: 'PENDING', paidAt: null, payRef: null, receivedAt: null,
        consent: { decided: false, showFullName: false, showPhoto: false, socialHandle: '', allowPost: false, district: this.vol(x.volunteerId)?.area || '' } }));
      for (const w of h.winners) this.notify(null, w.volunteerId, 'HUNT_WON', { huntId: h.id, amount: w.amount, sponsor: h.sponsorName, shared: h.winners.length > 1 });
    }
    const inc = this.db.incidents.find((i) => i.id === h.incidentId);
    const alerted = new Set(this.db.notifications.filter((n) => n.incidentId === h.incidentId && n.kind === 'ALERT').map((n) => n.recipientId));
    if (inc && this.isOpen(inc)) {
      // Drills close from any state (a real SOS can only close through her "I'm safe").
      const why = status === 'CANCELLED' ? 'DRILL_CANCELLED' : 'DRILL_ENDED';
      for (const as of this.activeAssignments(inc.id)) { as.status = 'COMPLETED'; as.completedAt = this.iso(); }
      const from = inc.status;
      inc.status = 'CLOSED'; inc.closedAt = this.iso(); inc.closureReason = why; inc.stageDeadline = null; inc.updatedAt = this.iso();
      this.db.transitions.push({ id: this.deps.uuid(), incidentId: inc.id, from, to: 'CLOSED', actorId: actorId || 'system', at: inc.closedAt, reason: why, source: 'drill' });
      this.emit('incident.closed', inc.id);
    }
    const told = new Set(h.arrivals.map((x) => x.volunteerId));
    for (const vid of alerted) if (!told.has(vid)) this.notify(null, vid, 'DRILL_OVER', { huntId: h.id, cancelled: status === 'CANCELLED' });
    this.audit(actorId, 'MONEY_HUNT_' + status, 'money_hunt', h.id, reason, { winners: h.winners.length });
  },
  // A real SOS near an active drill ends the drill at once, before the real search starts,
  // so the drill's volunteers are free to be alerted for the real one.
  cancelDrillsNear(loc) {
    for (const h of (this.db.moneyHunts || []).filter((x) => x.status === 'ACTIVE')) {
      if (!loc || haversineKm(loc, h.location) <= COMMUNITY.REAL_SOS_CANCELS_KM) this.finishHunt(h, 'system', 'A real SOS started nearby', 'CANCELLED');
    }
  },
  setWinnerConsent(actor, huntId, b = {}) {
    const u = this.requireRole(actor, 'volunteer');
    const h = this.hunt(huntId);
    const w = h.winners.find((x) => x.volunteerId === u.id);
    if (!w) this.fail(404, 'NOT_A_WINNER');
    w.consent = { decided: true, showFullName: !!b.showFullName, showPhoto: false, socialHandle: b.allowPost ? str(b.socialHandle, 60).replace(/[^\w.@-]/g, '') : '', allowPost: !!b.allowPost, district: str(b.district, 40) || w.consent.district };
    this.audit(u.id, 'HUNT_CONSENT', 'money_hunt', h.id, null, { fullName: w.consent.showFullName, post: w.consent.allowPost });
    return { ok: true, consent: w.consent };
  },
  setWinnerPay(actor, huntId, volunteerId, { status, payRef = '' } = {}) {
    const u = this.user(actor?.id);
    const h = this.hunt(huntId);
    const w = h.winners.find((x) => x.volunteerId === volunteerId);
    if (!w) this.fail(404, 'NOT_A_WINNER');
    if (status === 'PAID') {
      this.requireRole(actor, 'admin');
      if (str(payRef, 60).length < 3) this.fail(400, 'REF_REQUIRED', 'Enter the sponsor\'s UPI / bank reference');
      w.payStatus = 'PAID'; w.payRef = str(payRef, 60); w.paidAt = this.iso();
      this.notify(null, volunteerId, 'HUNT_PAID', { huntId: h.id, amount: w.amount });
    } else if (status === 'RECEIVED') {
      if (u?.id !== volunteerId) this.fail(403, 'FORBIDDEN');
      if (w.payStatus !== 'PAID') this.fail(409, 'NOT_PAID', 'The sponsor has not marked it paid yet');
      w.payStatus = 'RECEIVED'; w.receivedAt = this.iso();
    } else this.fail(400, 'INVALID_STATUS');
    this.audit(u.id, 'HUNT_PAY_' + status, 'money_hunt', h.id, null, { volunteerId, amount: w.amount });
    return { hunt: u.role === 'admin' ? this.huntView(actor, h) : null, ok: true };
  },
  winnerPublicName(w) {
    const user = this.user(w.volunteerId);
    const name = w.consent?.showFullName ? user?.displayName : first(user?.displayName);
    return { name: name || 'Volunteer', district: w.consent?.district || null, socialHandle: w.consent?.allowPost ? w.consent.socialHandle || null : null };
  },
  huntView(actor, h) {
    const u = this.user(actor?.id);
    const inc = this.db.incidents.find((i) => i.id === h.incidentId);
    const asgs = this.db.assignments.filter((a) => a.incidentId === h.incidentId);
    return { ...h, incidentOpen: inc ? this.isOpen(inc) : false,
      responders: asgs.map((a) => { const v = this.vol(a.volunteerId); const d = v?.lastLocation ? Math.round(haversineKm(v.lastLocation, h.location) * 1000) : null; return { volunteerId: a.volunteerId, name: this.user(a.volunteerId)?.displayName, status: a.status, acceptedAt: a.acceptedAt, arrivedAt: a.arrivedAt || null, distanceM: d, confirmed: h.arrivals.some((x) => x.volunteerId === a.volunteerId) }; }),
      alerted: this.db.notifications.filter((n) => n.incidentId === h.incidentId && n.kind === 'ALERT').length,
      winners: h.winners.map((w) => ({ ...w, name: this.user(w.volunteerId)?.displayName, phone: u?.role === 'admin' ? this.user(w.volunteerId)?.phone || null : undefined, public: this.winnerPublicName(w) })) };
  },
  listMoneyHunts(actor) {
    this.requireRole(actor, 'admin');
    return { items: [...(this.db.moneyHunts || [])].reverse().slice(0, 50).map((h) => this.huntView(actor, h)) };
  },
  // Public: sponsors and winners board (consent rules applied), program explainer numbers.
  publicMoneyHunt() {
    const hunts = (this.db.moneyHunts || []).filter((h) => h.status === 'ENDED');
    const winners = [];
    for (const h of [...hunts].reverse()) for (const w of h.winners) if (w.consent?.decided) winners.push({ ...this.winnerPublicName(w), amount: w.amount, sponsor: h.sponsorName, date: h.endedAt, paid: ['PAID', 'RECEIVED'].includes(w.payStatus) });
    return {
      sponsors: (this.db.sponsors || []).filter((s) => s.status === 'ACTIVE').map((s) => ({ id: s.id, name: s.name, website: s.website, hasLogo: !!s.logoKey, pledged: s.pledged || null })),
      winners: winners.slice(0, 30), drills: hunts.length, totalPaid: hunts.flatMap((h) => h.winners).filter((w) => ['PAID', 'RECEIVED'].includes(w.payStatus)).reduce((s, w) => s + w.amount, 0),
    };
  },
  volunteerMoneyHunt(actor) {
    const u = this.requireRole(actor, 'volunteer');
    const pub = this.publicMoneyHunt();
    const mine = [];
    for (const h of this.db.moneyHunts || []) {
      const arrived = h.arrivals.find((x) => x.volunteerId === u.id);
      const w = h.winners.find((x) => x.volunteerId === u.id);
      if (arrived || w) mine.push({ huntId: h.id, at: h.endedAt || h.startedAt, sponsor: h.sponsorName, status: h.status, won: !!w, amount: w?.amount || 0, payStatus: w?.payStatus || null, consent: w?.consent || null });
    }
    return { ...pub, mine: mine.reverse() };
  },
  socialKit(actor, huntId, volunteerId) {
    this.requireRole(actor, 'admin');
    const h = this.hunt(huntId);
    const w = h.winners.find((x) => x.volunteerId === volunteerId);
    if (!w) this.fail(404, 'NOT_A_WINNER');
    if (!w.consent?.decided || !w.consent.allowPost) this.fail(409, 'NO_CONSENT', 'The winner has not agreed to a social media post');
    const p = this.winnerPublicName(w);
    const sp = (this.db.sponsors || []).find((s) => s.id === h.sponsorId);
    const caption = `Thank you, ${p.name}${p.district ? ' from ' + p.district : ''}${p.socialHandle ? ' (' + (p.socialHandle.startsWith('@') ? '' : '@') + p.socialHandle + ')' : ''}, for answering the call in our Beti Bachao Money-Hunt drill. ${sp ? `Your ₹${w.amount} reward is from ${sp.name}${sp.socialHandle ? ' ' + sp.socialHandle : ''} — thank you for backing women's safety.` : `Your reward: ₹${w.amount}.`} Every second counts when a woman needs help. Join as a verified volunteer: betibachao24x7.com #BetiBachao #WomenSafety #Volunteers #MoneyHunt`;
    return { name: p.name, district: p.district, amount: w.amount, sponsor: sp?.name || null, caption };
  },

  // ---------------- Submissions (sponsors & brands, from the website form) ----------------
  submitPartner(b = {}, { ipHash = null } = {}) {
    if (b.website2) this.fail(400, 'INVALID', 'Invalid submission'); // honeypot
    const kind = b.kind === 'SPONSOR' ? 'SPONSOR' : b.kind === 'BRAND' ? 'BRAND' : null;
    if (!kind) this.fail(400, 'INVALID_KIND');
    const contact = { company: str(b.company, 100), person: str(b.contactName, 80), email: email(b.email), phone: phone(b.phone), website: url(b.website), gst: str(b.gst, 20).toUpperCase() };
    if (contact.company.length < 2) this.fail(400, 'COMPANY_REQUIRED', 'Enter your company or organisation name');
    if (contact.person.length < 2) this.fail(400, 'CONTACT_REQUIRED', 'Enter a contact person');
    if (!contact.email) this.fail(400, 'EMAIL_REQUIRED', 'Enter a valid email');
    if (!contact.phone) this.fail(400, 'PHONE_REQUIRED', 'Enter a valid phone number');
    if (b.acceptRules !== true) this.fail(400, 'RULES_REQUIRED', 'Accept the terms to continue');
    let data;
    if (kind === 'SPONSOR') {
      data = { pledge: Math.max(0, Math.round(Number(b.pledge) || 0)), socialHandle: str(b.socialHandle, 60), message: str(b.message, 600) };
    } else {
      const category = str(b.category, 30).toUpperCase();
      if (COMMUNITY.BLOCKED_CATEGORIES.includes(category)) this.fail(400, 'BLOCKED_CATEGORY', 'We do not accept promotions in this category');
      if (!COMMUNITY.CATEGORIES.includes(category)) this.fail(400, 'INVALID_CATEGORY', 'Choose a category');
      const kind2 = COMMUNITY.PROMO_KINDS.includes(b.promoKind) ? b.promoKind : 'AD';
      const title = str(b.title, 80);
      if (title.length < 3) this.fail(400, 'TITLE_REQUIRED', 'Enter the campaign title');
      const start = Date.parse(b.startsAt), end = Date.parse(b.endsAt);
      if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) this.fail(400, 'INVALID_DATES', 'Enter valid start and end dates');
      data = { promoKind: kind2, category, title, text: str(b.text, 600), link: url(b.link), videoUrl: url(b.videoUrl), coupon: str(b.coupon, 40), audience: COMMUNITY.AUDIENCES.includes(b.audience) ? b.audience : 'BOTH',
        placement: COMMUNITY.PLACEMENTS.includes(b.placement) ? b.placement : 'OFFERS', startsAt: new Date(start).toISOString(), endsAt: new Date(end).toISOString(), budget: Math.max(0, Math.round(Number(b.budget) || 0)), imageKeys: (b.imageKeys || []).slice(0, 4) };
      if (data.videoUrl && !/^https:\/\/(www\.)?(youtube\.com|youtu\.be|vimeo\.com)\//.test(data.videoUrl)) this.fail(400, 'INVALID_VIDEO', 'Video must be a YouTube or Vimeo link');
      if (!data.link) this.fail(400, 'LINK_REQUIRED', 'Enter the link people should open');
    }
    this.db.submissions ||= [];
    if (ipHash && this.db.submissions.filter((s) => s.ipHash === ipHash && this.now() - Date.parse(s.createdAt) < 3600e3).length >= 5) this.fail(429, 'TOO_MANY', 'Too many submissions — try again later');
    const s = { id: this.deps.uuid(), ref: (kind === 'SPONSOR' ? 'SP-' : 'BR-') + this.deps.uuid().slice(0, 6).toUpperCase(), kind, contact, data, logoKey: b.logoKey || null, status: 'PENDING', createdAt: this.iso(), reviewedAt: null, reviewedBy: null, reason: null, ipHash, resultId: null };
    this.db.submissions.push(s);
    this.audit('public', 'PARTNER_SUBMITTED', 'submission', s.id, null, { kind, ref: s.ref });
    this.staffNotify('PARTNER_SUBMITTED', { submissionId: s.id, kind, company: contact.company });
    return { ref: s.ref, status: s.status };
  },
  partnerStatus(ref, mail) {
    const s = (this.db.submissions || []).find((x) => x.ref === str(ref, 20).toUpperCase() && x.contact.email === email(mail));
    if (!s) this.fail(404, 'NOT_FOUND', 'No submission with this reference and email');
    const p = s.resultId && s.kind === 'BRAND' ? (this.db.promotions || []).find((x) => x.id === s.resultId) : null;
    return { ref: s.ref, kind: s.kind, status: s.status, reason: s.reason, promotion: p ? { status: this.promoLive(p) ? 'LIVE' : p.status, billing: p.billing.status, views: p.views, clicks: p.clicks, startsAt: p.startsAt, endsAt: p.endsAt } : null };
  },
  listSubmissions(actor) {
    this.requireRole(actor, 'admin');
    return { items: [...(this.db.submissions || [])].reverse().slice(0, 200) };
  },
  reviewSubmission(actor, id, { action, reason = '' } = {}) {
    const a = this.requireRole(actor, 'admin');
    const s = (this.db.submissions || []).find((x) => x.id === id);
    if (!s) this.fail(404, 'NOT_FOUND');
    if (s.status !== 'PENDING' && s.status !== 'CHANGES') this.fail(409, 'REVIEWED', 'Already reviewed');
    s.reviewedAt = this.iso(); s.reviewedBy = a.id;
    if (action === 'APPROVE') {
      s.status = 'APPROVED';
      if (s.kind === 'SPONSOR') {
        this.db.sponsors ||= [];
        const sp = { id: this.deps.uuid(), name: s.contact.company, website: s.contact.website, socialHandle: s.data.socialHandle, logoKey: s.logoKey, pledged: s.data.pledge, contact: s.contact, status: 'ACTIVE', createdAt: this.iso(), submissionRef: s.ref };
        this.db.sponsors.push(sp); s.resultId = sp.id;
      } else {
        const d = s.data;
        const p = this.createPromotionRecord(a, { kind: d.promoKind, brand: { name: s.contact.company, website: s.contact.website, logoKey: s.logoKey, contact: s.contact }, title: d.title, text: d.text, link: d.link, videoUrl: d.videoUrl, coupon: d.coupon,
          imageKeys: d.imageKeys, audience: d.audience, placement: d.placement, startsAt: d.startsAt, endsAt: d.endsAt, category: d.category, submissionRef: s.ref, budget: d.budget });
        s.resultId = p.id;
      }
    } else if (action === 'REJECT' || action === 'CHANGES') {
      if (str(reason, 300).length < 3) this.fail(400, 'REASON_REQUIRED', 'Give a reason the company will see');
      s.status = action === 'REJECT' ? 'REJECTED' : 'CHANGES'; s.reason = str(reason, 300);
    } else this.fail(400, 'INVALID_ACTION');
    this.audit(a.id, 'PARTNER_' + s.status, 'submission', s.id, s.reason, { ref: s.ref });
    return { submission: s };
  },
  sponsorsAdmin(actor) { this.requireRole(actor, 'admin'); return { items: this.db.sponsors || [] }; },
  saveSponsor(actor, id, b = {}) {
    const a = this.requireRole(actor, 'admin');
    this.db.sponsors ||= [];
    let sp = id ? this.db.sponsors.find((x) => x.id === id) : null;
    if (id && !sp) this.fail(404, 'NOT_FOUND');
    const name = str(b.name, 100);
    if (name.length < 2) this.fail(400, 'NAME_REQUIRED');
    const fields = { name, website: url(b.website), socialHandle: str(b.socialHandle, 60), pledged: Math.max(0, Math.round(Number(b.pledged) || 0)), status: b.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
      contact: { person: str(b.contactName, 80), email: email(b.email), phone: phone(b.phone) } };
    if (b.logoKey) fields.logoKey = b.logoKey;
    if (sp) Object.assign(sp, fields); else { sp = { id: this.deps.uuid(), ...fields, createdAt: this.iso() }; this.db.sponsors.push(sp); }
    this.audit(a.id, id ? 'SPONSOR_UPDATED' : 'SPONSOR_CREATED', 'sponsor', sp.id);
    return { sponsor: sp };
  },

  // ---------------- Promotions: offers, ads, affiliate ----------------
  createPromotionRecord(a, d) {
    this.db.promotions ||= [];
    const p = { id: this.deps.uuid(), kind: COMMUNITY.PROMO_KINDS.includes(d.kind) ? d.kind : 'OFFER', brand: d.brand, title: str(d.title, 80), text: str(d.text, 600), link: url(d.link), videoUrl: url(d.videoUrl), coupon: str(d.coupon, 40),
      imageKeys: (d.imageKeys || []).slice(0, 4), audience: COMMUNITY.AUDIENCES.includes(d.audience) ? d.audience : 'BOTH', placement: COMMUNITY.PLACEMENTS.includes(d.placement) ? d.placement : 'OFFERS',
      startsAt: d.startsAt, endsAt: d.endsAt, category: d.category || 'OTHER', status: 'APPROVED', billing: { status: d.billing || 'QUOTED', invoice: '', amount: d.budget || 0 }, override: false,
      views: 0, clicks: 0, daily: {}, hiddenBy: [], createdAt: this.iso(), createdBy: a.id, submissionRef: d.submissionRef || null };
    this.db.promotions.push(p);
    return p;
  },
  savePromotion(actor, id, b = {}) {
    const a = this.requireRole(actor, 'admin');
    const cat = str(b.category || 'OTHER', 30).toUpperCase();
    if (COMMUNITY.BLOCKED_CATEGORIES.includes(cat)) this.fail(400, 'BLOCKED_CATEGORY', 'This category is not allowed');
    const start = Date.parse(b.startsAt), end = Date.parse(b.endsAt);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) this.fail(400, 'INVALID_DATES', 'Enter valid start and end dates');
    if (str(b.title, 80).length < 3) this.fail(400, 'TITLE_REQUIRED', 'Enter a title');
    if (b.kind === 'AFFILIATE' && !url(b.link)) this.fail(400, 'LINK_REQUIRED', 'Affiliate promotions need a link');
    let p;
    if (id) {
      p = (this.db.promotions || []).find((x) => x.id === id);
      if (!p) this.fail(404, 'NOT_FOUND');
      Object.assign(p, { kind: COMMUNITY.PROMO_KINDS.includes(b.kind) ? b.kind : p.kind, title: str(b.title, 80), text: str(b.text, 600), link: url(b.link), videoUrl: url(b.videoUrl), coupon: str(b.coupon, 40),
        audience: COMMUNITY.AUDIENCES.includes(b.audience) ? b.audience : p.audience, placement: COMMUNITY.PLACEMENTS.includes(b.placement) ? b.placement : p.placement, startsAt: new Date(start).toISOString(), endsAt: new Date(end).toISOString(), category: cat });
      if (b.brandName) p.brand = { ...(p.brand || {}), name: str(b.brandName, 100) };
      if (b.imageKeys?.length) p.imageKeys = b.imageKeys.slice(0, 4);
    } else {
      p = this.createPromotionRecord(a, { kind: b.kind, brand: { name: str(b.brandName, 100) || 'Beti Bachao', website: url(b.brandWebsite), contact: { person: str(b.contactName, 80), email: email(b.email), phone: phone(b.phone) } }, title: b.title, text: b.text, link: b.link, videoUrl: b.videoUrl, coupon: b.coupon,
        imageKeys: b.imageKeys, audience: b.audience, placement: b.placement, startsAt: new Date(start).toISOString(), endsAt: new Date(end).toISOString(), category: cat, billing: b.billing === 'PAID' ? 'PAID' : 'QUOTED' });
    }
    this.audit(a.id, id ? 'PROMOTION_UPDATED' : 'PROMOTION_CREATED', 'promotion', p.id, null, { kind: p.kind, audience: p.audience });
    return { promotion: this.promoAdminView(p) };
  },
  promotionAction(actor, id, { action, invoice = '', amount } = {}) {
    const a = this.requireRole(actor, 'admin');
    const p = (this.db.promotions || []).find((x) => x.id === id);
    if (!p) this.fail(404, 'NOT_FOUND');
    if (action === 'PAUSE') p.status = 'PAUSED';
    else if (action === 'RESUME' || action === 'APPROVE') p.status = 'APPROVED';
    else if (action === 'END') p.status = 'ENDED';
    else if (action === 'INVOICED') { p.billing.status = 'INVOICED'; p.billing.invoice = str(invoice, 40); if (amount != null) p.billing.amount = Math.round(Number(amount) || 0); }
    else if (action === 'PAID') { p.billing.status = 'PAID'; if (invoice) p.billing.invoice = str(invoice, 40); if (amount != null) p.billing.amount = Math.round(Number(amount) || 0); }
    else if (action === 'OVERRIDE') p.override = !p.override;
    else this.fail(400, 'INVALID_ACTION');
    this.audit(a.id, 'PROMOTION_' + action, 'promotion', p.id);
    return { promotion: this.promoAdminView(p) };
  },
  promoLive(p, now = this.now()) {
    return p.status === 'APPROVED' && (p.billing.status === 'PAID' || p.override) && Date.parse(p.startsAt) <= now && Date.parse(p.endsAt) > now;
  },
  promoAdminView(p) { return { ...p, live: this.promoLive(p), daily: undefined, dailyStats: Object.entries(p.daily || {}).slice(-30) }; },
  listPromotionsAdmin(actor) { this.requireRole(actor, 'admin'); return { items: [...(this.db.promotions || [])].reverse().map((p) => this.promoAdminView(p)) }; },
  promotionsFor(actor, { placement = 'OFFERS' } = {}) {
    const u = this.user(actor?.id);
    if (!u || !['user', 'volunteer'].includes(u.role)) return { items: [] };
    const aud = roleAudience(u.role);
    const items = (this.db.promotions || []).filter((p) => this.promoLive(p) && (p.audience === 'BOTH' || p.audience === aud) && p.placement === placement && !p.hiddenBy.includes(u.id));
    return { items: items.slice(0, placement === 'BANNER' ? 1 : 30).map((p) => ({ id: p.id, kind: p.kind, brand: p.brand?.name || '', title: p.title, text: p.text, link: p.link, videoUrl: p.videoUrl, coupon: p.coupon, endsAt: p.endsAt, images: p.imageKeys.length, sponsored: true, affiliate: p.kind === 'AFFILIATE' })) };
  },
  promotionEvent(actor, id, { event } = {}) {
    const u = this.user(actor?.id);
    const p = (this.db.promotions || []).find((x) => x.id === id);
    if (!p || !u) return { ok: false };
    if (event === 'HIDE') { if (!p.hiddenBy.includes(u.id)) p.hiddenBy.push(u.id); return { ok: true }; }
    if (!this.promoLive(p)) return { ok: false };
    const day = this.iso().slice(0, 10);
    p.daily[day] ||= { v: 0, c: 0, women: 0, volunteers: 0 };
    if (event === 'VIEW') { p.views++; p.daily[day].v++; }
    else if (event === 'CLICK') { p.clicks++; p.daily[day].c++; }
    else return { ok: false };
    if (u.role === 'user') p.daily[day].women++; else p.daily[day].volunteers++;
    const keys = Object.keys(p.daily); if (keys.length > 120) delete p.daily[keys[0]];
    return { ok: true };
  },
  promoImageKey(id, i) {
    const p = (this.db.promotions || []).find((x) => x.id === id);
    if (!p || !(this.promoLive(p) || p.status === 'APPROVED' || p.status === 'PAUSED')) this.fail(404, 'NOT_FOUND');
    const k = i === 'logo' ? p.brand?.logoKey : p.imageKeys[Number(i)];
    if (!k) this.fail(404, 'NOT_FOUND');
    return k;
  },

  communityTick(now = this.now()) {
    const changed = [];
    for (const h of this.db.moneyHunts || []) if (h.status === 'ACTIVE' && now - Date.parse(h.startedAt) > COMMUNITY.DRILL_MAX_MIN * 60000) { this.finishHunt(h, 'system', `Ended automatically after ${COMMUNITY.DRILL_MAX_MIN} minutes`); changed.push(h.id); }
    for (const p of this.db.programs || []) {
      if (p.status !== 'PUBLISHED') continue;
      const t = Date.parse(p.startsAt) - now;
      const going = p.rsvps.filter((r) => r.status === 'GOING');
      if (!p.remindedDay && t > 0 && t <= 24 * 3600e3 && t > 2 * 3600e3) { p.remindedDay = true; for (const r of going) this.notify(null, r.userId, 'PROGRAM_REMINDER', { programId: p.id, title: p.title, when: 'tomorrow' }); changed.push(p.id); }
      if (!p.remindedHour && t > 0 && t <= 3600e3) { p.remindedHour = true; p.remindedDay = true; for (const r of going) this.notify(null, r.userId, 'PROGRAM_REMINDER', { programId: p.id, title: p.title, when: 'in 1 hour' }); changed.push(p.id); }
    }
    return changed;
  },
};
