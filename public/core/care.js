// Care features (mixed into Engine): Safe Spots (verified 24x7 pharmacies), Safe Wait
// (a volunteer stays with her until her ride arrives) and Report with a Buddy.
// Everything here is additive: SOS dispatch, trips and Khoj are untouched; a Safe Wait that
// is not answered starts an ordinary SOS through createIncident().
import { haversineKm, isValidLatLng } from './geo.js?v=my1v4z1j';

export const CARE = Object.freeze({
  SPOT_RADIUS_M: 100, CARE_RETENTION_DAYS: 90, SOS_RETENTION_DAYS: 730,          // a volunteer must be this close to propose or verify a pharmacy
  SPOT_RECHECK_DAYS: 90,
  SPOT_FLAGS_TO_HIDE: 2,
  WAIT_RADIUS_KM: 3,
  WAIT_WOMEN_FIRST_SEC: 90,    // only women volunteers are alerted for this long (if any are near)
  WAIT_ANSWER_SEC: 120,        // "Are you safe?" unanswered this long → SOS
  WAIT_NO_VOLUNTEER_SEC: 300,  // nobody accepted → operators see the request
  BUDDY_RADIUS_KM: 25,
  SKILLS: ['SAFE_WAIT', 'BUDDY'],
  BUDDY_TYPES: ['POLICE', 'ONE_STOP_CENTRE', 'CYBER', 'HOSPITAL', 'UNDERSTAND'],
  BUDDY_SKILLS: ['POLICE', 'CYBER', 'HOSPITAL', 'ONE_STOP_CENTRE'], // what a buddy can be confirmed for
});
const str = (v, n) => String(v ?? '').trim().slice(0, n);
const first = (n) => String(n || '').trim().split(/\s+/)[0] || 'She';
const pos = (l) => (l && isValidLatLng(Number(l.lat), Number(l.lng)) ? { lat: +Number(l.lat).toFixed(6), lng: +Number(l.lng).toFixed(6), accuracyM: Math.round(Number(l.accuracyM) || 0) || null } : null);

export const careMethods = {
  careVolunteer(actor) {
    const u = this.requireRole(actor, 'volunteer');
    const v = this.vol(u.id);
    if (!v || v.verificationStatus !== 'VERIFIED' || v.suspendedReason) this.fail(403, 'NOT_VERIFIED', 'Only verified volunteers can do this');
    return { u, v };
  },
  staffNotify(kind, meta) { for (const u of this.db.users.filter((x) => ['operator', 'admin'].includes(x.role) && x.status === 'ACTIVE')) this.notify(null, u.id, kind, meta); },

  // ---------------- volunteer profile additions ----------------
  setVolunteerGender(actor, { gender } = {}) {
    const u = this.requireRole(actor, 'volunteer');
    const v = this.vol(u.id);
    if (!['female', 'male', 'other'].includes(gender)) this.fail(400, 'INVALID_GENDER', 'Choose female, male or other');
    v.gender = gender;
    this.audit(u.id, 'VOLUNTEER_GENDER_SET', 'volunteer', u.id);
    return { gender };
  },
  setVolunteerSkills(actor, volunteerId, { skills = [], gender } = {}) {
    const a = this.requireRole(actor, 'admin');
    const v = this.vol(volunteerId);
    if (!v) this.fail(404, 'NOT_FOUND');
    v.skills = [...new Set((Array.isArray(skills) ? skills : []).filter((s) => CARE.SKILLS.includes(s)))];
    v.badgesRemovedAt = null;
    if (gender !== undefined) { if (!['female', 'male', 'other', null].includes(gender)) this.fail(400, 'INVALID_GENDER'); v.gender = gender; }
    this.audit(a.id, 'VOLUNTEER_SKILLS_SET', 'volunteer', volunteerId, null, { skills: v.skills });
    return { skills: v.skills, gender: v.gender || null };
  },
  careSkillsList(actor) {
    this.requireRole(actor, 'admin');
    const waits = this.db.waits || [], buds = this.db.buddyRequests || [];
    return { items: this.db.volunteers.filter((v) => v.verificationStatus === 'VERIFIED' || v.badgeApplication?.status === 'PENDING').map((v) => {
      const myBud = buds.filter((r) => r.buddyId === v.userId);
      const rated = myBud.filter((r) => r.rating);
      const spot = v.badgeApplication?.pharmacySpotId ? (this.db.safeSpots || []).find((x) => x.id === v.badgeApplication.pharmacySpotId) : null;
      return { id: v.userId, name: this.user(v.userId)?.displayName, phone: this.user(v.userId)?.phone || null, verificationStatus: v.verificationStatus, gender: v.gender || null, skills: v.skills || [], buddyTypes: v.buddyTypes || null, area: v.area || null,
        application: v.badgeApplication ? { ...v.badgeApplication, pharmacy: spot ? { id: spot.id, name: spot.name, address: spot.address, phone: spot.phone, lat: spot.lat, lng: spot.lng, status: spot.status } : null } : null,
        record: { safeWaits: waits.filter((w) => w.companionId === v.userId && w.status !== 'ACTIVE').length, leftEarly: (this.db.audit || []).filter((x) => x.action === 'SAFE_WAIT_LEFT' && x.actorId === v.userId).length,
          buddyDone: myBud.filter((r) => r.status === 'DONE').length, buddyRating: rated.length ? +(rated.reduce((t, r) => t + r.rating.stars, 0) / rated.length).toFixed(1) : null, feltUnsafe: rated.filter((r) => r.rating.feltUnsafe).length, badgesRemovedAt: v.badgesRemovedAt || null } };
    }) };
  },

  // ---------------- badge applications (ticked at registration, confirmed on the video call) ----------------
  applyBadges(actor, b = {}) {
    const u = this.requireRole(actor, 'volunteer');
    const v = this.vol(u.id);
    if (!v) this.fail(404, 'NOT_FOUND');
    if (b.gender !== undefined) { if (!['female', 'male', 'other'].includes(b.gender)) this.fail(400, 'INVALID_GENDER', 'Choose your gender'); v.gender = b.gender; }
    const types = [...new Set((Array.isArray(b.buddyTypes) ? b.buddyTypes : []).filter((t) => CARE.BUDDY_SKILLS.includes(t)))];
    const safeWait = !!b.safeWait;
    let pharmacySpotId = v.badgeApplication?.pharmacySpotId || null;
    if (b.pharmacy) {
      const name = str(b.pharmacy.name, 80);
      const p = pos(b.pharmacy);
      if (name.length < 2) this.fail(400, 'INVALID_NAME', 'Enter the pharmacy name');
      if (!p) this.fail(400, 'INVALID_LOCATION', 'Set the pharmacy location (tap "I am at the pharmacy now" or paste a map link)');
      if (b.pharmacy.is24x7 !== true) this.fail(400, 'NOT_24X7', 'Only pharmacies open 24 hours, 7 days can be Safe Spots');
      this.db.safeSpots ||= [];
      let s = pharmacySpotId ? this.db.safeSpots.find((x) => x.id === pharmacySpotId) : null;
      const fields = { name, address: str(b.pharmacy.address, 160), phone: str(b.pharmacy.phone, 20), ...p, is24x7: true, worksHere: u.id };
      if (s) Object.assign(s, fields);
      else {
        s = { id: this.deps.uuid(), kind: 'PHARMACY_24X7', ...fields, ownerConsent: null, photoKey: b.photoKey || null, status: 'PROPOSED', proposedBy: u.id, createdAt: this.iso(), verifiedAt: null, adminApprovedBy: null, verifications: [], flags: [], lastCheckedAt: this.iso() };
        this.db.safeSpots.push(s);
      }
      pharmacySpotId = s.id;
    }
    if (!safeWait && !types.length && !pharmacySpotId) { this.audit(u.id, 'VOLUNTEER_GENDER_SET', 'volunteer', u.id); return { application: v.badgeApplication || null, gender: v.gender || null }; }
    v.badgeApplication = { status: 'PENDING', at: this.iso(), safeWait, buddyTypes: types, pharmacySpotId, worksAtPharmacy: !!pharmacySpotId };
    this.audit(u.id, 'BADGES_APPLIED', 'volunteer', u.id, null, { safeWait, buddyTypes: types, pharmacy: !!pharmacySpotId });
    if (v.verificationStatus === 'VERIFIED') this.staffNotify('BADGE_APPLICATION', { volunteerId: u.id, name: u.displayName });
    return { application: v.badgeApplication, gender: v.gender || null };
  },
  confirmBadges(actor, volunteerId, b = {}) {
    const a = this.requireRole(actor, 'admin');
    const v = this.vol(volunteerId);
    if (!v) this.fail(404, 'NOT_FOUND');
    if (b.gender !== undefined && b.gender !== null) { if (!['female', 'male', 'other'].includes(b.gender)) this.fail(400, 'INVALID_GENDER'); v.gender = b.gender; }
    const types = [...new Set((Array.isArray(b.buddyTypes) ? b.buddyTypes : []).filter((t) => CARE.BUDDY_SKILLS.includes(t)))];
    const skills = new Set(v.skills || []);
    if (b.safeWait) skills.add('SAFE_WAIT'); else skills.delete('SAFE_WAIT');
    if (types.length) skills.add('BUDDY'); else skills.delete('BUDDY');
    v.skills = [...skills]; v.buddyTypes = types; v.badgesRemovedAt = null;
    const app = v.badgeApplication;
    if (app?.pharmacySpotId) {
      const s = (this.db.safeSpots || []).find((x) => x.id === app.pharmacySpotId);
      if (s) {
        if (b.pharmacy) { s.adminApprovedBy = a.id; s.lastCheckedAt = this.iso(); if (b.ownerName) s.ownerConsent = { name: str(b.ownerName, 60), at: this.iso(), by: a.id }; if (s.status === 'HIDDEN') s.status = 'PROPOSED'; }
        else s.status = 'HIDDEN';
        this.spotRefresh(s);
      }
    }
    if (app) Object.assign(app, { status: 'REVIEWED', reviewedAt: this.iso(), reviewedBy: a.id, confirmed: { safeWait: !!b.safeWait, buddyTypes: types, pharmacy: !!b.pharmacy }, note: str(b.note, 300) });
    this.audit(a.id, 'BADGES_CONFIRMED', 'volunteer', volunteerId, str(b.note, 300) || null, { skills: v.skills, buddyTypes: types, pharmacy: !!b.pharmacy });
    if (v.skills.length) this.notify(null, volunteerId, 'SKILL_AWARDED', { skill: v.skills.join(',') });
    return { skills: v.skills, buddyTypes: v.buddyTypes, gender: v.gender || null };
  },
  // A woman felt unsafe with this volunteer: Safe Wait and Buddy badges are removed at once and the admin is told.
  careFeltUnsafe(volunteerId, source) {
    const v = this.vol(volunteerId);
    if (!v || !(v.skills || []).length) return;
    v.skills = []; v.buddyTypes = []; v.badgesRemovedAt = this.iso();
    this.audit('system', 'BADGES_REMOVED', 'volunteer', volunteerId, `A woman felt unsafe (${source})`);
    this.staffNotify('BADGES_REMOVED', { volunteerId, name: this.user(volunteerId)?.displayName, source });
  },

  // ---------------- Safe Spots ----------------
  spot(id) { const s = (this.db.safeSpots ||= []).find((x) => x.id === id); if (!s) this.fail(404, 'NOT_FOUND', 'Safe Spot not found'); return s; },
  // The admin's approval is the verification: an approved 24x7 pharmacy is shown to women.
  spotRefresh(s) {
    if (s.status === 'HIDDEN') return;
    if (s.flags.filter((f) => !f.cleared).length >= CARE.SPOT_FLAGS_TO_HIDE) { s.status = 'NEEDS_RECHECK'; return; }
    if (s.is24x7 && s.adminApprovedBy) { if (s.status !== 'VERIFIED') { s.status = 'VERIFIED'; s.verifiedAt = this.iso(); } }
    else if (s.status === 'VERIFIED') s.status = 'PROPOSED';
  },
  addSafeSpot(actor, b = {}) {
    const me = this.user(actor?.id);
    const isAdmin = me?.role === 'admin';
    let v = null;
    if (!isAdmin) v = this.careVolunteer(actor).v;
    const p = pos(b.location || b);
    if (!p) this.fail(400, 'INVALID_LOCATION', 'Set the pharmacy location');
    if (!isAdmin) {
      const here = pos(b.myLocation);
      if (!here || haversineKm(here, p) * 1000 > CARE.SPOT_RADIUS_M) this.fail(400, 'TOO_FAR', `Stand at the pharmacy (within ${CARE.SPOT_RADIUS_M} m) to propose it`);
      if (!b.photoKey) this.fail(400, 'PHOTO_REQUIRED', 'Take a photo of the shop front');
    }
    if (b.is24x7 !== true) this.fail(400, 'NOT_24X7', 'Only pharmacies open 24 hours, 7 days can be Safe Spots');
    const name = str(b.name, 80);
    if (name.length < 2) this.fail(400, 'INVALID_NAME', 'Enter the pharmacy name');
    this.db.safeSpots ||= [];
    if (this.db.safeSpots.some((s) => s.status !== 'HIDDEN' && haversineKm(s, p) < 0.03 && s.name.toLowerCase() === name.toLowerCase())) this.fail(409, 'DUPLICATE', 'This pharmacy is already listed — verify it instead');
    const consent = str(b.ownerName, 60);
    const s = { id: this.deps.uuid(), kind: 'PHARMACY_24X7', name, address: str(b.address, 160), phone: str(b.phone, 20), ...p, is24x7: true,
      ownerConsent: consent ? { name: consent, at: this.iso(), by: actor.id } : null, photoKey: b.photoKey || null, status: 'PROPOSED',
      proposedBy: actor.id, createdAt: this.iso(), verifiedAt: null, adminApprovedBy: null, verifications: [], flags: [], lastCheckedAt: this.iso() };
    if (v) s.verifications.push({ by: actor.id, at: this.iso(), photoKey: b.photoKey, lat: p.lat, lng: p.lng });
    if (isAdmin) { s.adminApprovedBy = actor.id; s.lastCheckedAt = this.iso(); }
    this.db.safeSpots.push(s);
    this.spotRefresh(s);
    this.audit(actor.id, 'SAFE_SPOT_PROPOSED', 'safe_spot', s.id, null, { byAdmin: isAdmin });
    return { spot: this.spotView(s, 'staff') };
  },
  importSafeSpots(actor, { rows = [] } = {}) {
    this.requireRole(actor, 'admin');
    let added = 0; const errors = [];
    for (const [i, r] of rows.slice(0, 2000).entries()) {
      try { this.addSafeSpot(actor, { ...r, is24x7: String(r.is24x7 ?? 'yes').toLowerCase().startsWith('y') || r.is24x7 === true, location: { lat: r.lat, lng: r.lng }, ownerName: r.ownerName || r.owner }); added++; }
      catch (e) { errors.push({ row: i + 2, error: e.message }); }
    }
    return { added, errors: errors.slice(0, 50) };
  },
  verifySafeSpot(actor, id, b = {}) {
    const { v } = this.careVolunteer(actor);
    const s = this.spot(id);
    if (s.status === 'HIDDEN') this.fail(409, 'HIDDEN', 'This spot was removed');
    const here = pos(b.myLocation);
    if (!here || haversineKm(here, s) * 1000 > CARE.SPOT_RADIUS_M) this.fail(400, 'TOO_FAR', `Stand at the pharmacy (within ${CARE.SPOT_RADIUS_M} m) to verify it`);
    if (!b.photoKey) this.fail(400, 'PHOTO_REQUIRED', 'Take a fresh photo of the shop front');
    if (b.open24x7 !== true) this.fail(400, 'NOT_24X7', 'Confirm the pharmacy is open 24x7');
    const recent = s.verifications.find((x) => x.by === v.userId && this.now() - Date.parse(x.at) < CARE.SPOT_RECHECK_DAYS * 864e5);
    if (recent) this.fail(409, 'ALREADY_VERIFIED', 'You already verified this spot');
    if (b.ownerName) s.ownerConsent = { name: str(b.ownerName, 60), at: this.iso(), by: actor.id };
    s.verifications.push({ by: actor.id, at: this.iso(), photoKey: b.photoKey, lat: here.lat, lng: here.lng });
    s.lastCheckedAt = this.iso();
    if (s.status === 'NEEDS_RECHECK') { for (const f of s.flags) f.cleared = true; s.status = 'PROPOSED'; s.verifications = s.verifications.filter((x) => this.now() - Date.parse(x.at) < 864e5 * CARE.SPOT_RECHECK_DAYS); }
    this.spotRefresh(s);
    this.audit(actor.id, 'SAFE_SPOT_VERIFIED', 'safe_spot', s.id, null, { status: s.status });
    return { spot: this.spotView(s, 'volunteer') };
  },
  adminSafeSpot(actor, id, { action, reason = '' } = {}) {
    const a = this.requireRole(actor, 'admin');
    const s = this.spot(id);
    if (action === 'APPROVE') { s.adminApprovedBy = a.id; s.lastCheckedAt = this.iso(); if (s.status === 'NEEDS_RECHECK') { for (const f of s.flags) f.cleared = true; s.status = 'PROPOSED'; } }
    else if (action === 'UNAPPROVE') { s.adminApprovedBy = null; }
    else if (action === 'HIDE') s.status = 'HIDDEN';
    else if (action === 'RESTORE') { s.status = 'PROPOSED'; }
    else this.fail(400, 'INVALID_ACTION');
    this.spotRefresh(s);
    this.audit(a.id, 'SAFE_SPOT_' + action, 'safe_spot', s.id, str(reason, 200) || null);
    return { spot: this.spotView(s, 'staff') };
  },
  flagSafeSpot(actor, id, { reason } = {}) {
    const u = this.user(actor?.id);
    if (!u || !['user', 'volunteer'].includes(u.role)) this.fail(403, 'FORBIDDEN');
    const s = this.spot(id);
    const r = ['CLOSED', 'REFUSED_HELP', 'NOT_24X7', 'WRONG_LOCATION', 'OTHER'].includes(reason) ? reason : 'OTHER';
    if (s.flags.some((f) => f.by === u.id && !f.cleared)) this.fail(409, 'ALREADY_FLAGGED', 'You already reported this spot. Thank you.');
    s.flags.push({ by: u.id, at: this.iso(), reason: r, cleared: false });
    this.spotRefresh(s);
    this.audit(u.id, 'SAFE_SPOT_FLAGGED', 'safe_spot', s.id, r);
    if (s.status === 'NEEDS_RECHECK') this.staffNotify('SPOT_RECHECK', { spotId: s.id, name: s.name });
    return { ok: true };
  },
  spotView(s, who = 'public', from = null) {
    const base = { id: s.id, name: s.name, address: s.address, phone: s.phone, lat: s.lat, lng: s.lng, status: s.status, verifiedAt: s.verifiedAt, lastCheckedAt: s.lastCheckedAt, hasPhoto: !!(s.photoKey || s.verifications.at(-1)?.photoKey),
      distanceKm: from ? +haversineKm(from, s).toFixed(2) : undefined };
    if (who === 'public') return base;
    return { ...base, verifications: s.verifications.length, verifiedByMe: who === 'volunteer' ? undefined : undefined, ownerConsent: !!s.ownerConsent, flags: s.flags.filter((f) => !f.cleared).length, adminApproved: !!s.adminApprovedBy,
      ...(who === 'staff' ? { ownerName: s.ownerConsent?.name || null, flagReasons: s.flags.filter((f) => !f.cleared).map((f) => f.reason), proposedBy: this.user(s.proposedBy)?.displayName || null } : {}) };
  },
  nearSafeSpots(actor, { lat, lng, km = 25, limit = 20 } = {}) {
    const u = this.user(actor?.id);
    if (!u) this.fail(401, 'UNAUTHENTICATED');
    const from = pos({ lat, lng });
    const staff = ['admin', 'operator'].includes(u.role);
    const vol = u.role === 'volunteer';
    const list = (this.db.safeSpots || []).filter((s) => (staff ? true : vol ? s.status !== 'HIDDEN' : s.status === 'VERIFIED'));
    const withD = from ? list.map((s) => [s, haversineKm(from, s)]).filter(([, d]) => staff || d <= Math.min(Number(km) || 25, 100)).sort((a, b) => a[1] - b[1]) : list.map((s) => [s, null]);
    return { items: withD.slice(0, staff ? 500 : Math.min(Number(limit) || 20, 50)).map(([s]) => {
      const view = this.spotView(s, staff ? 'staff' : vol ? 'volunteer' : 'public', from);
      if (vol) view.verifiedByMe = s.verifications.some((x) => x.by === u.id);
      return view;
    }) };
  },
  spotPhotoKey(actor, id) {
    const u = this.user(actor?.id);
    if (!u) this.fail(401, 'UNAUTHENTICATED');
    const s = this.spot(id);
    if (u.role === 'user' && s.status !== 'VERIFIED') this.fail(403, 'FORBIDDEN');
    const k = s.verifications.at(-1)?.photoKey || s.photoKey;
    if (!k) this.fail(404, 'NO_PHOTO');
    return k;
  },
  nearestVerifiedSpot(p) {
    if (!p) return null;
    let best = null;
    for (const s of this.db.safeSpots || []) if (s.status === 'VERIFIED') { const d = haversineKm(p, s); if (d <= 15 && (!best || d < best.d)) best = { s, d }; }
    return best ? { ...this.spotView(best.s, 'public', p) } : null;
  },

  // ---------------- Safe Wait ----------------
  wait(id) { const w = (this.db.waits ||= []).find((x) => x.id === id); if (!w) this.fail(404, 'NOT_FOUND', 'Safe Wait not found'); return w; },
  waitVolunteers(w, { womenOnly }) {
    const now = this.now();
    return this.db.volunteers.filter((v) => {
      if (v.userId === w.userId || !(v.skills || []).includes('SAFE_WAIT')) return false;
      const u = this.user(v.userId);
      if (!u || u.status !== 'ACTIVE' || v.suspendedReason || v.verificationStatus !== 'VERIFIED') return false;
      if (womenOnly && v.gender !== 'female') return false;
      if (!v.lastLocation || !v.lastLocationAt || now - Date.parse(v.lastLocationAt) > 30 * 60000) return false;
      if ((this.db.waits || []).some((x) => x.status === 'ACTIVE' && x.companionId === v.userId)) return false;
      return haversineKm(w.last || w.start, v.lastLocation) <= CARE.WAIT_RADIUS_KM;
    });
  },
  waitAlert(w, womenOnly) {
    let n = 0;
    for (const v of this.waitVolunteers(w, { womenOnly })) {
      if (this.db.notifications.some((x) => x.kind === 'WAIT_REQUEST' && x.recipientId === v.userId && x.meta?.waitId === w.id)) continue;
      this.notify(null, v.userId, 'WAIT_REQUEST', { waitId: w.id, distanceKm: +haversineKm(w.last || w.start, v.lastLocation).toFixed(1), mode: w.mode });
      w.alerted.push(v.userId); n++;
    }
    return n;
  },
  startSafeWait(actor, b = {}) {
    const u = this.requireRole(actor, 'user');
    const p = pos(b.location);
    if (!p) this.fail(400, 'INVALID_LOCATION', 'Your location is needed for Safe Wait');
    const mins = Number(b.minutes);
    if (![15, 30, 45, 60].includes(mins)) this.fail(400, 'INVALID_TIME', 'Choose 15, 30, 45 or 60 minutes');
    const mode = ['CALL', 'IN_PERSON', 'NONE'].includes(b.mode) ? b.mode : 'CALL';
    this.db.waits ||= [];
    for (const old of this.db.waits.filter((x) => x.userId === u.id && x.status === 'ACTIVE')) { old.status = 'REPLACED'; old.endedAt = this.iso(); }
    const w = { id: this.deps.uuid(), userId: u.id, status: 'ACTIVE', mode, womenOnly: b.womenOnly !== false, waitingFor: str(b.waitingFor, 60), start: p, last: { ...p, at: this.iso() },
      startedAt: this.iso(), dueAt: this.iso(this.now() + mins * 60000), minutes: mins, spot: this.nearestVerifiedSpot(p), alerted: [], companionId: null, acceptedAt: null,
      checkAt: null, incidentId: null, endedAt: null, outcome: null, vehicle: '', messages: [], staffToldAt: null, widenedAt: null };
    this.db.waits.push(w);
    if (mode !== 'NONE') {
      const n = this.waitAlert(w, w.womenOnly || true); // women volunteers first, always
      if (!n && !w.womenOnly) { this.waitAlert(w, false); w.widenedAt = this.iso(); }
    }
    this.audit(u.id, 'SAFE_WAIT_STARTED', 'wait', w.id, null, { mode, minutes: mins, alerted: w.alerted.length });
    return { wait: this.waitView(actor, w) };
  },
  waitLocation(actor, id, loc) {
    const w = this.wait(id);
    if (w.userId !== actor?.id) this.fail(403, 'FORBIDDEN');
    if (w.status !== 'ACTIVE') return { ok: false };
    const p = pos(loc);
    if (p) w.last = { ...p, at: this.iso() };
    return { ok: true };
  },
  acceptSafeWait(actor, id) {
    const { u } = this.careVolunteer(actor);
    const w = this.wait(id);
    if (!w.alerted.includes(u.id)) this.fail(403, 'NOT_ALERTED', 'You were not asked for this Safe Wait');
    if (w.status !== 'ACTIVE') this.fail(409, 'ENDED', 'This Safe Wait has ended. Thank you.');
    if (w.companionId && w.companionId !== u.id) this.fail(409, 'TAKEN', 'Another volunteer is already with her. Thank you.');
    if ((this.db.waits || []).some((x) => x.status === 'ACTIVE' && x.companionId === u.id && x.id !== w.id)) this.fail(409, 'BUSY', 'Finish your other Safe Wait first');
    w.companionId = u.id; w.acceptedAt = this.iso();
    this.notify(null, w.userId, 'WAIT_COMPANION', { waitId: w.id, name: first(u.displayName) });
    for (const vid of w.alerted.filter((x) => x !== u.id)) this.notify(null, vid, 'WAIT_TAKEN', { waitId: w.id });
    this.audit(u.id, 'SAFE_WAIT_ACCEPTED', 'wait', w.id);
    return { wait: this.waitView(actor, w) };
  },
  leaveSafeWait(actor, id, { reason = '' } = {}) {
    const { u } = this.careVolunteer(actor);
    const w = this.wait(id);
    if (w.companionId !== u.id) this.fail(403, 'FORBIDDEN');
    w.companionId = null; w.acceptedAt = null;
    w.messages.push({ at: this.iso(), from: 'system', text: 'Your volunteer had to leave. We are finding another one.' });
    this.notify(null, w.userId, 'WAIT_COMPANION_LEFT', { waitId: w.id });
    this.audit(u.id, 'SAFE_WAIT_LEFT', 'wait', w.id, str(reason, 120) || null);
    w.alerted = w.alerted.filter((x) => x !== u.id);
    if (w.status === 'ACTIVE') this.waitAlert(w, false);
    return { ok: true };
  },
  endSafeWait(actor, id, { safe = true, vehicle = '' } = {}) {
    const w = this.wait(id);
    const u = this.user(actor?.id);
    const mine = w.userId === u?.id;
    if (!mine && !['operator', 'admin'].includes(u?.role)) this.fail(403, 'FORBIDDEN');
    if (w.status !== 'ACTIVE') return { wait: this.waitView(actor, w) };
    w.vehicle = str(vehicle, 20).toUpperCase();
    this.finishWait(w, safe ? 'SAFE' : 'ENDED', mine ? 'She ended the wait' : 'Ended by an operator');
    return { wait: this.waitView(actor, w) };
  },
  extendSafeWait(actor, id, { minutes = 15 } = {}) {
    const w = this.wait(id);
    if (w.userId !== actor?.id) this.fail(403, 'FORBIDDEN');
    if (w.status !== 'ACTIVE') this.fail(409, 'ENDED');
    const m = Math.min(60, Math.max(5, Math.round(Number(minutes) || 15)));
    w.dueAt = this.iso(Math.max(Date.parse(w.dueAt), this.now()) + m * 60000); w.checkAt = null;
    return { wait: this.waitView(actor, w) };
  },
  finishWait(w, outcome, reason) {
    w.status = outcome === 'SOS' ? 'SOS' : 'ENDED'; w.outcome = outcome; w.endedAt = this.iso();
    for (const vid of w.alerted) if (vid !== w.companionId) this.notify(null, vid, 'WAIT_ENDED', { waitId: w.id });
    if (w.companionId) this.notify(null, w.companionId, 'WAIT_ENDED', { waitId: w.id, outcome });
    this.audit(w.userId, 'SAFE_WAIT_' + outcome, 'wait', w.id, reason);
  },
  waitMessage(actor, id, { text } = {}) {
    const w = this.wait(id);
    const u = this.user(actor?.id);
    if (w.userId !== u?.id && w.companionId !== u?.id) this.fail(403, 'FORBIDDEN');
    if (w.status !== 'ACTIVE') this.fail(409, 'ENDED');
    const t = str(text, 300);
    if (!t) this.fail(400, 'EMPTY');
    w.messages.push({ at: this.iso(), from: w.userId === u.id ? 'her' : 'volunteer', text: t });
    if (w.messages.length > 100) w.messages.shift();
    this.notify(null, w.userId === u.id ? w.companionId : w.userId, 'WAIT_MESSAGE', { waitId: w.id });
    return { ok: true };
  },
  waitView(actor, w) {
    const u = this.user(actor?.id);
    const due = Date.parse(w.dueAt);
    const base = { id: w.id, status: w.status, mode: w.mode, minutes: w.minutes, startedAt: w.startedAt, dueAt: w.dueAt, secondsLeft: Math.max(0, Math.round((due - this.now()) / 1000)),
      spot: w.spot, checkAt: w.checkAt, outcome: w.outcome, endedAt: w.endedAt, waitingFor: w.waitingFor, messages: w.messages.slice(-30), incidentId: w.incidentId };
    if (w.userId === u?.id) {
      const c = w.companionId ? this.user(w.companionId) : null;
      const cv = w.companionId ? this.vol(w.companionId) : null;
      return { ...base, role: 'her', alertedCount: w.alerted.length, companion: c ? { name: first(c.displayName), rating: this.volunteerStats(w.companionId)?.avgRating ?? null, distanceKm: cv?.lastLocation && w.last ? +haversineKm(cv.lastLocation, w.last).toFixed(2) : null, acceptedAt: w.acceptedAt } : null };
    }
    if (u?.role === 'volunteer') {
      if (!w.alerted.includes(u.id) && w.companionId !== u.id) this.fail(403, 'FORBIDDEN');
      const her = this.user(w.userId);
      const v = this.vol(u.id);
      const mine = w.companionId === u.id && w.status === 'ACTIVE';
      return { ...base, role: mine ? 'companion' : 'alerted', taken: !!w.companionId && !mine, herName: first(her?.displayName), distanceKm: v?.lastLocation ? +haversineKm(v.lastLocation, w.last || w.start).toFixed(1) : null,
        location: mine ? w.last : null, messages: mine ? base.messages : [] };
    }
    if (['operator', 'admin'].includes(u?.role)) return { ...base, role: 'staff', herName: this.user(w.userId)?.displayName, herPhone: this.user(w.userId)?.phone || null, companion: w.companionId ? this.user(w.companionId)?.displayName : null, alertedCount: w.alerted.length, location: w.last };
    this.fail(403, 'FORBIDDEN');
  },
  mySafeWait(actor) {
    const u = this.requireRole(actor, 'user');
    const w = [...(this.db.waits || [])].reverse().find((x) => x.userId === u.id);
    return { wait: w && (w.status === 'ACTIVE' || this.now() - Date.parse(w.endedAt || w.startedAt) < 3600e3) ? this.waitView(actor, w) : null };
  },
  waitRequestsFor(actor) {
    const { u } = this.careVolunteer(actor);
    return { items: (this.db.waits || []).filter((w) => (w.alerted.includes(u.id) || w.companionId === u.id) && (w.status === 'ACTIVE' || this.now() - Date.parse(w.endedAt) < 1800e3)).slice(-10).reverse().map((w) => this.waitView(actor, w)) };
  },

  // Storage limitation (DPDP Act s.8(7), GDPR Art. 5(1)(e)): what the privacy policy promises is enforced here,
  // at most once an hour. Exact locations, chats and notes are removed; counts for impact reports stay.
  retentionTick(now = this.now()) {
    if (this.db.retentionAt && now - Date.parse(this.db.retentionAt) < 3600e3) return 0;
    this.db.retentionAt = this.iso(now);
    const day = 86400e3; let n = 0;
    const old = (iso, days) => iso && now - Date.parse(iso) > days * day;
    for (const w of this.db.waits || []) if (w.status !== 'ACTIVE' && !w.purgedAt && old(w.endedAt, CARE.CARE_RETENTION_DAYS)) { Object.assign(w, { messages: [], start: null, last: null, vehicle: '', waitingFor: '', purgedAt: this.iso(now) }); n++; }
    for (const r of this.db.buddyRequests || []) if (['DONE', 'CANCELLED', 'EXPIRED'].includes(r.status) && !r.purgedAt && old(r.doneAt || r.createdAt, CARE.CARE_RETENTION_DAYS)) { Object.assign(r, { messages: [], note: '', meetPlace: '', area: null, purgedAt: this.iso(now) }); n++; }
    for (const t of this.db.trips || []) if (t.status !== 'ACTIVE' && !t.purgedAt && old(t.endedAt, CARE.CARE_RETENTION_DAYS)) { Object.assign(t, { points: [], last: null, purgedAt: this.iso(now) }); n++; }
    const closed = new Set();
    for (const inc of this.db.incidents || []) if (inc.closedAt && !inc.purgedAt && old(inc.closedAt, CARE.SOS_RETENTION_DAYS)) { inc.note = null; inc.purgedAt = this.iso(now); closed.add(inc.id); n++; }
    if (closed.size) this.db.locations = this.db.locations.filter((l) => !closed.has(l.incidentId));
    if (n) this.audit('system', 'RETENTION_APPLIED', 'records', String(n), `care/trips ${CARE.CARE_RETENTION_DAYS} d, SOS ${CARE.SOS_RETENTION_DAYS} d`);
    return n;
  },

  careTick(now = this.now()) {
    const changed = [];
    for (const w of this.db.waits || []) {
      if (w.status !== 'ACTIVE') continue;
      const age = now - Date.parse(w.startedAt);
      if (w.mode !== 'NONE' && !w.companionId && !w.widenedAt && age > CARE.WAIT_WOMEN_FIRST_SEC * 1000 && !w.womenOnly) { w.widenedAt = this.iso(); this.waitAlert(w, false); changed.push(w.id); }
      if (w.mode !== 'NONE' && !w.companionId && !w.staffToldAt && age > CARE.WAIT_NO_VOLUNTEER_SEC * 1000) {
        w.staffToldAt = this.iso();
        this.staffNotify('WAIT_UNANSWERED', { waitId: w.id });
        changed.push(w.id);
      }
      if (now > Date.parse(w.dueAt) && !w.checkAt) {
        w.checkAt = this.iso();
        this.notify(null, w.userId, 'WAIT_CHECK', { waitId: w.id, seconds: CARE.WAIT_ANSWER_SEC });
        if (w.companionId) this.notify(null, w.companionId, 'WAIT_CHECK_VOL', { waitId: w.id });
        changed.push(w.id);
      } else if (w.checkAt && now - Date.parse(w.checkAt) > CARE.WAIT_ANSWER_SEC * 1000) {
        // No answer: an ordinary SOS starts for her, with her last position.
        const r = this.createIncident({ id: w.userId }, { idempotencyKey: 'wait-' + w.id, location: w.last ? { lat: w.last.lat, lng: w.last.lng, accuracyM: w.last.accuracyM || 50, source: 'gps', observedAt: w.last.at } : null, trigger: 'safe_wait', note: 'Safe Wait timer ended with no answer' });
        w.incidentId = r.incident.id;
        this.finishWait(w, 'SOS', 'No answer when the Safe Wait timer ended');
        changed.push(w.id);
      }
    }
    return changed;
  },

  // ---------------- Report with a Buddy ----------------
  buddy(id) { const r = (this.db.buddyRequests ||= []).find((x) => x.id === id); if (!r) this.fail(404, 'NOT_FOUND', 'Request not found'); return r; },
  requestBuddy(actor, b = {}) {
    const u = this.requireRole(actor, 'user');
    if (!CARE.BUDDY_TYPES.includes(b.type)) this.fail(400, 'INVALID_TYPE', 'Choose where you want to report');
    const mode = b.mode === 'IN_PERSON' ? 'IN_PERSON' : 'PHONE';
    const at = Date.parse(b.slotAt);
    if (!Number.isFinite(at) || at < this.now() - 3600e3 || at > this.now() + 30 * 864e5) this.fail(400, 'INVALID_SLOT', 'Choose a time within the next 30 days');
    const p = pos(b.location);
    if (mode === 'IN_PERSON' && !p) this.fail(400, 'INVALID_LOCATION', 'Your area is needed to find a buddy near you');
    this.db.buddyRequests ||= [];
    if (this.db.buddyRequests.filter((r) => r.userId === u.id && ['REQUESTED', 'MATCHED'].includes(r.status)).length >= 3) this.fail(429, 'TOO_MANY', 'You already have 3 open requests');
    const r = { id: this.deps.uuid(), userId: u.id, type: b.type, mode, language: str(b.language, 30) || 'English', womenOnly: b.womenOnly !== false, slotAt: new Date(at).toISOString(),
      note: str(b.note, 300), meetPlace: str(b.meetPlace, 120), area: p ? { lat: +p.lat.toFixed(3), lng: +p.lng.toFixed(3) } : null, status: 'REQUESTED', alerted: [], buddyId: null, matchedAt: null,
      createdAt: this.iso(), doneAt: null, rating: null, messages: [], staffToldAt: null };
    this.db.buddyRequests.push(r);
    this.buddyAlert(r);
    this.audit(u.id, 'BUDDY_REQUESTED', 'buddy', r.id, null, { type: r.type, mode, alerted: r.alerted.length });
    return { request: this.buddyView(actor, r) };
  },
  buddyAlert(r) {
    const now = this.now();
    let n = 0;
    for (const v of this.db.volunteers) {
      if (v.userId === r.userId || !(v.skills || []).includes('BUDDY') || r.alerted.includes(v.userId)) continue;
      const u = this.user(v.userId);
      if (!u || u.status !== 'ACTIVE' || v.suspendedReason || v.verificationStatus !== 'VERIFIED') continue;
      if (r.womenOnly && v.gender !== 'female') continue;
      if (r.type !== 'UNDERSTAND' && Array.isArray(v.buddyTypes) && v.buddyTypes.length && !v.buddyTypes.includes(r.type)) continue;
      if (r.mode === 'IN_PERSON') { if (!v.lastLocation || !v.lastLocationAt || now - Date.parse(v.lastLocationAt) > 7 * 864e5 || haversineKm(r.area, v.lastLocation) > CARE.BUDDY_RADIUS_KM) continue; }
      this.notify(null, v.userId, 'BUDDY_REQUEST', { requestId: r.id, type: r.type, mode: r.mode });
      r.alerted.push(v.userId); n++;
    }
    if (!n && !r.staffToldAt) { r.staffToldAt = this.iso(); this.staffNotify('BUDDY_UNMATCHED', { requestId: r.id }); }
    return n;
  },
  acceptBuddy(actor, id) {
    const { u } = this.careVolunteer(actor);
    const r = this.buddy(id);
    if (!r.alerted.includes(u.id)) this.fail(403, 'NOT_ALERTED');
    if (r.status !== 'REQUESTED') this.fail(409, r.buddyId === u.id ? 'ALREADY' : 'TAKEN', 'Another buddy already took this request. Thank you.');
    r.status = 'MATCHED'; r.buddyId = u.id; r.matchedAt = this.iso();
    this.notify(null, r.userId, 'BUDDY_MATCHED', { requestId: r.id, name: first(u.displayName) });
    for (const vid of r.alerted.filter((x) => x !== u.id)) this.notify(null, vid, 'BUDDY_TAKEN', { requestId: r.id });
    this.audit(u.id, 'BUDDY_ACCEPTED', 'buddy', r.id);
    return { request: this.buddyView(actor, r) };
  },
  updateBuddy(actor, id, { action, stars, feltUnsafe = false, comment = '' } = {}) {
    const u = this.user(actor?.id);
    const r = this.buddy(id);
    const her = r.userId === u?.id, bud = r.buddyId === u?.id;
    if (!her && !bud) this.fail(403, 'FORBIDDEN');
    if (action === 'CANCEL') {
      if (!['REQUESTED', 'MATCHED'].includes(r.status)) this.fail(409, 'CLOSED');
      if (bud) { r.status = 'REQUESTED'; r.buddyId = null; r.matchedAt = null; r.alerted = r.alerted.filter((x) => x !== u.id); this.notify(null, r.userId, 'BUDDY_LEFT', { requestId: r.id }); this.buddyAlert(r); }
      else { r.status = 'CANCELLED'; r.doneAt = this.iso(); if (r.buddyId) this.notify(null, r.buddyId, 'BUDDY_CANCELLED', { requestId: r.id }); }
    } else if (action === 'DONE') {
      if (r.status !== 'MATCHED') this.fail(409, 'NOT_MATCHED');
      r.status = 'DONE'; r.doneAt = this.iso();
      this.notify(null, her ? r.buddyId : r.userId, 'BUDDY_DONE', { requestId: r.id });
    } else if (action === 'RATE') {
      if (!her || r.status !== 'DONE' || r.rating) this.fail(409, 'CANNOT_RATE');
      const s = Math.round(Number(stars));
      if (!(s >= 1 && s <= 5)) this.fail(400, 'INVALID_STARS');
      r.rating = { stars: s, feltUnsafe: !!feltUnsafe, comment: str(comment, 300), at: this.iso() };
      if (feltUnsafe) { this.staffNotify('BUDDY_FELT_UNSAFE', { requestId: r.id }); this.careFeltUnsafe(r.buddyId, 'Report with a Buddy'); }
    } else this.fail(400, 'INVALID_ACTION');
    this.audit(u.id, 'BUDDY_' + action, 'buddy', r.id);
    return { request: this.buddyView(actor, r) };
  },
  buddyMessage(actor, id, { text } = {}) {
    const r = this.buddy(id);
    const u = this.user(actor?.id);
    if (r.userId !== u?.id && r.buddyId !== u?.id) this.fail(403, 'FORBIDDEN');
    if (r.status !== 'MATCHED') this.fail(409, 'NOT_MATCHED', 'Messages open once a buddy accepts');
    const t = str(text, 400);
    if (!t) this.fail(400, 'EMPTY');
    r.messages.push({ at: this.iso(), from: r.userId === u.id ? 'her' : 'buddy', text: t });
    if (r.messages.length > 200) r.messages.shift();
    this.notify(null, r.userId === u.id ? r.buddyId : r.userId, 'BUDDY_MESSAGE', { requestId: r.id });
    return { ok: true };
  },
  buddyView(actor, r) {
    const u = this.user(actor?.id);
    const base = { id: r.id, type: r.type, mode: r.mode, language: r.language, womenOnly: r.womenOnly, slotAt: r.slotAt, status: r.status, createdAt: r.createdAt, matchedAt: r.matchedAt, doneAt: r.doneAt };
    if (r.userId === u?.id) { const b = r.buddyId ? this.user(r.buddyId) : null; return { ...base, role: 'her', note: r.note, meetPlace: r.meetPlace, alertedCount: r.alerted.length, buddy: b ? { name: first(b.displayName), rating: this.volunteerStats(r.buddyId)?.avgRating ?? null } : null, rating: r.rating, messages: r.messages.slice(-50) }; }
    if (u?.role === 'volunteer') {
      if (!r.alerted.includes(u.id) && r.buddyId !== u.id) this.fail(403, 'FORBIDDEN');
      const mine = r.buddyId === u.id;
      const v = this.vol(u.id);
      return { ...base, role: mine ? 'buddy' : 'alerted', taken: !!r.buddyId && !mine, herName: first(this.user(r.userId)?.displayName), distanceKm: r.area && v?.lastLocation ? Math.round(haversineKm(r.area, v.lastLocation)) : null,
        note: mine ? r.note : '', meetPlace: mine ? r.meetPlace : '', messages: mine ? r.messages.slice(-50) : [] };
    }
    if (['operator', 'admin'].includes(u?.role)) return { ...base, role: 'staff', herName: this.user(r.userId)?.displayName, buddy: r.buddyId ? this.user(r.buddyId)?.displayName : null, rating: r.rating, alertedCount: r.alerted.length };
    this.fail(403, 'FORBIDDEN');
  },
  buddyList(actor) {
    const u = this.user(actor?.id);
    if (!u) this.fail(401, 'UNAUTHENTICATED');
    const all = this.db.buddyRequests || [];
    let list;
    if (u.role === 'user') list = all.filter((r) => r.userId === u.id);
    else if (u.role === 'volunteer') { this.careVolunteer(actor); list = all.filter((r) => (r.alerted.includes(u.id) && r.status === 'REQUESTED') || r.buddyId === u.id); }
    else if (['operator', 'admin'].includes(u.role)) list = all;
    else this.fail(403, 'FORBIDDEN');
    return { items: list.slice(-30).reverse().map((r) => this.buddyView(actor, r)) };
  },

  careAdminOverview(actor) {
    this.requireRole(actor, 'operator', 'admin');
    return {
      waits: (this.db.waits || []).filter((w) => w.status === 'ACTIVE' || this.now() - Date.parse(w.endedAt || w.startedAt) < 864e5).slice(-30).reverse().map((w) => this.waitView(actor, w)),
      buddies: (this.db.buddyRequests || []).filter((r) => ['REQUESTED', 'MATCHED'].includes(r.status)).slice(-30).reverse().map((r) => this.buddyView(actor, r)),
    };
  },
};
