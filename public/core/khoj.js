// Khoj — find a missing child with verified volunteers and the police. Mixed into Engine.
//
// Flow (see docs/KHOJ.md):
//   parent reports (OTP)  → PENDING_REVIEW: nearest police station told at once, operators paged
//   operator approves      → ACTIVE: verified volunteers alerted; radius grows with time since last seen,
//                             volunteers at railway stations / bus stands / toll roads alerted one stage ahead
//   no FIR after 6 h       → alerts paused until an FIR number is added or an operator confirms police are involved
//   volunteer sighting     → operator confirms (AI similarity is only a hint) → SIGHTED: police told,
//                             volunteers around the sighting and ahead on its direction alerted
//   police / operator      → RECOVERED (child with police / Childline / family)
//   parent confirms (OTP + photo) → FOUND → operator closes → CLOSED; volunteers thanked
//   30 days after closing  → photos and personal details deleted; anonymous numbers kept
// Volunteers never see the parent's phone, the FIR or the full name, and are told never to approach.
import { haversineKm, isValidLatLng, bearingDeg } from './geo.js?v=mxh6luyj';

export const KHOJ = Object.freeze({
  REVIEW_PAGE_SEC: 180,          // operator hasn't reviewed → backup page to every operator and admin
  FIR_GRACE_HOURS: 6,            // approved without an FIR number → alerts pause until police involvement is confirmed
  STALE_HOURS: 2,                // no news → reminder to operators, "still searching" to the parent
  RETENTION_DAYS: 30,            // photos and personal details kept this long after closing
  VOL_LOCATION_MAX_H: 24,        // volunteers' last known position may be this old for a Khoj alert
  SIGHTING_WATCH_KM: 10,         // confirmed sighting → volunteers this close are alerted
  // Radius from the last-seen point by hours since the child was last seen.
  RADIUS: [[1, 30], [2, 60], [4, 100], [8, 150], [Infinity, 250]],
  HUBS: ['RAILWAY', 'BUS', 'TOLL', 'HIGHWAY', 'METRO', 'AIRPORT'],
});
const OPEN = new Set(['PENDING_REVIEW', 'ACTIVE', 'SIGHTED', 'RECOVERED', 'FOUND']);
const SEARCHING = new Set(['ACTIVE', 'SIGHTED']);
const OUTCOMES = ['REUNITED', 'WITH_POLICE_OR_CHILDLINE', 'RETURNED_HOME', 'SAFE_UNDISCLOSED', 'NOT_FOUND'];
const str = (v, n) => String(v ?? '').trim().slice(0, n);
const firstName = (n) => String(n || '').trim().split(/\s+/)[0] || 'Child';
const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];

export function khojRadiusKm(hours) { for (const [h, km] of KHOJ.RADIUS) if (hours < h) return km; return KHOJ.RADIUS[KHOJ.RADIUS.length - 1][1]; }
export function khojNextRadiusKm(hours) { const i = KHOJ.RADIUS.findIndex(([h]) => hours < h); return KHOJ.RADIUS[Math.min(i + 1, KHOJ.RADIUS.length - 1)][1]; }
// Point `km` away from `p` along compass bearing `deg`.
export function project(p, deg, km) {
  const R = 6371, d = km / R, b = (deg * Math.PI) / 180, la = (p.lat * Math.PI) / 180, lo = (p.lng * Math.PI) / 180;
  const la2 = Math.asin(Math.sin(la) * Math.cos(d) + Math.cos(la) * Math.sin(d) * Math.cos(b));
  const lo2 = lo + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(la), Math.cos(d) - Math.sin(la) * Math.sin(la2));
  return { lat: (la2 * 180) / Math.PI, lng: ((((lo2 * 180) / Math.PI) + 540) % 360) - 180 };
}

export const khojMethods = {
  khojCase(id) { const c = (this.db.missing ||= []).find((x) => x.id === id); if (!c) this.fail(404, 'NOT_FOUND', 'Case not found'); return c; },
  khojLog(c, actorId, text, meta = null) {
    c.log.push({ at: this.iso(), by: actorId || 'system', text, ...(meta ? { meta } : {}) });
    c.updatedAt = this.iso();
    this.audit(actorId, 'KHOJ_' + text.split(':')[0].toUpperCase().replace(/[^A-Z]+/g, '_').replace(/_+$/, ''), 'missing_case', c.id, null, meta);
  },
  khojNotify(c, recipientId, kind, meta = {}) { return this.notify(null, recipientId, kind, { caseId: c.id, ...meta }); },
  staffIds(...roles) { return this.db.users.filter((u) => roles.includes(u.role) && u.status === 'ACTIVE').map((u) => u.id); },
  khojHours(c, now = this.now()) { return Math.max(0, (now - Date.parse(c.lastSeenAt)) / 3600e3); },

  // ---------------- parent ----------------
  reportMissing(actor, b = {}) {
    const u = this.requireRole(actor, 'user');
    if (u.khojBlocked) this.fail(403, 'BLOCKED', 'Your account cannot file Khoj reports. Call 112 or 1098.');
    if ((this.db.missing ||= []).some((c) => c.reporterId === u.id && OPEN.has(c.status) && this.now() - Date.parse(c.createdAt) < 3600e3 && c.childName.toLowerCase() === str(b.childName, 60).toLowerCase())) this.fail(409, 'DUPLICATE', 'You already reported this child. Open the case to update it.');
    if (this.db.missing.filter((c) => c.reporterId === u.id && this.now() - Date.parse(c.createdAt) < 86400e3).length >= 3) this.fail(429, 'TOO_MANY', 'Too many reports today. Call 112 or 1098.');
    const childName = str(b.childName, 60);
    if (childName.length < 2) this.fail(400, 'INVALID_NAME', "Enter the child's name");
    const age = Number(b.age);
    if (!Number.isFinite(age) || age < 0 || age > 25) this.fail(400, 'INVALID_AGE', 'Enter an age between 0 and 25');
    const gender = ['girl', 'boy', 'other'].includes(b.gender) ? b.gender : 'other';
    const rel = ['mother', 'father', 'guardian', 'grandparent', 'relative', 'teacher', 'other'].includes(b.relationship) ? b.relationship : null;
    if (!rel) this.fail(400, 'INVALID_RELATIONSHIP', 'Choose your relationship to the child');
    const ls = b.lastSeen || {};
    if (!isValidLatLng(Number(ls.lat), Number(ls.lng))) this.fail(400, 'INVALID_LOCATION', 'Mark where the child was last seen');
    const lastSeenAt = Date.parse(b.lastSeenAt);
    if (!Number.isFinite(lastSeenAt) || lastSeenAt > this.now() + 300e3 || lastSeenAt < this.now() - 30 * 86400e3) this.fail(400, 'INVALID_TIME', 'Enter when the child was last seen (within 30 days)');
    if (!b.photoKey) this.fail(400, 'PHOTO_REQUIRED', 'Add a recent photo of the child');
    const c = {
      id: this.deps.uuid(), ref: null, status: 'PENDING_REVIEW', reporterId: u.id, reporterName: u.displayName, reporterPhone: u.phone || null, relationship: rel,
      childName, age: Math.round(age), gender, clothes: str(b.clothes, 200), description: str(b.description, 400), languages: str(b.languages, 80),
      vehicle: str(b.vehicle, 80), lastSeen: { lat: +Number(ls.lat).toFixed(6), lng: +Number(ls.lng).toFixed(6), label: str(ls.label, 120) }, lastSeenAt: new Date(lastSeenAt).toISOString(),
      firNumber: str(b.firNumber, 40) || null, policeStationName: str(b.policeStation, 80) || null, phoneVerified: !!b.phoneVerified,
      photoKey: b.photoKey, createdAt: this.iso(), updatedAt: this.iso(), reviewedAt: null, reviewedBy: null, pageLevel: 0,
      approvedAt: null, paused: false, policeConfirmed: !!b.firNumber, firReminderAt: null, staleAt: null, lastActivityAt: this.iso(),
      police: { station: null, smsAt: null, status: 'PENDING', dispatchedAt: null }, alerted: [], sightings: [], recoveredAt: null, foundAt: null, foundPhotoKey: null,
      closedAt: null, outcome: null, purgedAt: null, log: [],
    };
    c.ref = 'K-' + c.id.slice(0, 6).toUpperCase();
    const st = this.nearestStations(c.lastSeen, 1)[0];
    if (st && st.distanceKm <= 50) c.police.station = { id: st.id, name: st.name, phone: st.phone, phone2: st.phone2 || null, distanceKm: st.distanceKm };
    this.db.missing.push(c);
    this.khojLog(c, u.id, 'Reported: missing child report filed', { relationship: rel, fir: !!c.firNumber });
    for (const id of this.staffIds('operator', 'admin')) this.khojNotify(c, id, 'KHOJ_REVIEW', { ref: c.ref, age: c.age });
    return { case: this.khojView(actor, c) };
  },

  updateMissing(actor, id, b = {}) {
    const u = this.user(actor?.id);
    const c = this.khojCase(id);
    const staff = ['operator', 'admin', 'police'].includes(u?.role);
    if (!staff && c.reporterId !== actor?.id) this.fail(403, 'FORBIDDEN');
    if (!OPEN.has(c.status)) this.fail(409, 'CLOSED', 'This case is closed');
    const changed = [];
    if (b.firNumber != null && str(b.firNumber, 40)) { c.firNumber = str(b.firNumber, 40); c.policeConfirmed = true; changed.push('FIR number'); if (c.paused) { c.paused = false; changed.push('alerts resumed'); } }
    if (b.policeStation != null) { c.policeStationName = str(b.policeStation, 80) || null; changed.push('police station'); }
    for (const k of ['clothes', 'description', 'vehicle']) if (b[k] != null && !staff) { c[k] = str(b[k], k === 'description' ? 400 : 200); changed.push(k); }
    if (b.photoKey && !staff) { c.oldPhotoKeys = [...(c.oldPhotoKeys || []), c.photoKey]; c.photoKey = b.photoKey; changed.push('photo'); }
    if (!changed.length) this.fail(400, 'NOTHING_TO_UPDATE');
    c.lastActivityAt = this.iso();
    this.khojLog(c, actor.id, `Updated: ${changed.join(', ')}`);
    return { case: this.khojView(actor, c) };
  },

  cancelMissing(actor, id, { reason = 'RETURNED_HOME' } = {}) {
    const c = this.khojCase(id);
    if (c.reporterId !== actor?.id) this.fail(403, 'FORBIDDEN');
    if (!OPEN.has(c.status)) this.fail(409, 'CLOSED', 'This case is already closed');
    this.khojClose(c, actor.id, reason === 'RETURNED_HOME' ? 'RETURNED_HOME' : 'REUNITED', 'Parent says the child is home');
    return { case: this.khojView(actor, c) };
  },

  // Parent confirms the child is back (needs a reunion photo; the server checks the OTP).
  confirmFound(actor, id, { photoKey } = {}) {
    const c = this.khojCase(id);
    if (c.reporterId !== actor?.id) this.fail(403, 'FORBIDDEN');
    if (!['ACTIVE', 'SIGHTED', 'RECOVERED'].includes(c.status)) this.fail(409, 'INVALID_STATE', 'Nothing to confirm');
    if (!photoKey) this.fail(400, 'PHOTO_REQUIRED', 'Add a photo of the reunion or handover');
    c.status = 'FOUND'; c.foundAt = this.iso(); c.foundPhotoKey = photoKey;
    this.khojLog(c, actor.id, 'Found: parent confirmed the child is back with the family');
    for (const oid of this.staffIds('operator', 'admin')) this.khojNotify(c, oid, 'KHOJ_FOUND_CONFIRM', { ref: c.ref });
    return { case: this.khojView(actor, c) };
  },

  // ---------------- operators ----------------
  reviewMissing(actor, id, { decision, reason = '', block = false } = {}) {
    const a = this.requireRole(actor, 'operator', 'admin');
    const c = this.khojCase(id);
    if (c.status !== 'PENDING_REVIEW') this.fail(409, 'ALREADY_REVIEWED', 'This report was already reviewed');
    c.reviewedAt = this.iso(); c.reviewedBy = a.id;
    if (decision === 'APPROVE') {
      c.status = 'ACTIVE'; c.approvedAt = this.iso(); c.lastActivityAt = this.iso();
      this.khojLog(c, a.id, `Approved: alerts sent to volunteers${c.firNumber ? '' : ' (FIR pending)'}`);
      this.khojAlert(c);
      for (const pid of this.staffIds('police')) this.khojNotify(c, pid, 'KHOJ_POLICE', { ref: c.ref, age: c.age });
      this.khojNotify(c, c.reporterId, 'KHOJ_ACTIVE', { ref: c.ref, volunteers: c.alerted.length });
    } else if (decision === 'REJECT') {
      if (str(reason, 300).length < 5) this.fail(400, 'REASON_REQUIRED', 'Give a reason (5+ characters)');
      c.status = 'REJECTED'; c.closedAt = this.iso(); c.outcome = 'REJECTED';
      this.khojLog(c, a.id, 'Rejected: ' + str(reason, 300), { block: !!block });
      if (block) { const r = this.user(c.reporterId); if (r) { r.khojBlocked = true; this.audit(a.id, 'KHOJ_REPORTER_BLOCKED', 'user', r.id, str(reason, 300)); } }
      this.khojNotify(c, c.reporterId, 'KHOJ_REJECTED', { ref: c.ref });
    } else this.fail(400, 'INVALID_DECISION');
    return { case: this.khojView(actor, c) };
  },

  confirmPoliceInvolved(actor, id, { note = '' } = {}) {
    const a = this.requireRole(actor, 'operator', 'admin', 'police');
    const c = this.khojCase(id);
    if (str(note, 200).length < 3) this.fail(400, 'NOTE_REQUIRED', 'Say how police involvement was confirmed (e.g. "GD entry, SI Rao")');
    c.policeConfirmed = true; const was = c.paused; c.paused = false; c.lastActivityAt = this.iso();
    this.khojLog(c, a.id, `Police involvement confirmed: ${str(note, 200)}${was ? ' — alerts resumed' : ''}`);
    if (was) this.khojAlert(c);
    return { case: this.khojView(actor, c) };
  },

  reviewSighting(actor, id, sid, { decision, note = '' } = {}) {
    const a = this.requireRole(actor, 'operator', 'admin');
    const c = this.khojCase(id);
    const s = c.sightings.find((x) => x.id === sid);
    if (!s) this.fail(404, 'NOT_FOUND', 'Sighting not found');
    if (s.status !== 'NEW') this.fail(409, 'ALREADY_REVIEWED');
    s.reviewedAt = this.iso(); s.reviewedBy = a.id; s.note2 = str(note, 200);
    if (decision === 'DISMISS') { s.status = 'DISMISSED'; this.khojLog(c, a.id, 'Sighting dismissed', { sighting: sid }); return { case: this.khojView(actor, c) }; }
    if (decision !== 'CONFIRM') this.fail(400, 'INVALID_DECISION');
    if (!SEARCHING.has(c.status)) this.fail(409, 'INVALID_STATE', 'The case is not searching any more');
    s.status = 'CONFIRMED'; c.status = 'SIGHTED'; c.lastActivityAt = this.iso();
    c.police.sightingSms = (c.police.sightingSms || []).concat({ sightingId: sid, at: null });
    this.khojLog(c, a.id, 'Sighting confirmed: police and family informed', { sighting: sid });
    this.khojNotify(c, c.reporterId, 'KHOJ_SIGHTED', { ref: c.ref });
    for (const pid of this.staffIds('police')) this.khojNotify(c, pid, 'KHOJ_SIGHTING', { ref: c.ref });
    this.khojAlert(c, { around: s, withAhead: true });
    return { case: this.khojView(actor, c) };
  },

  markRecovered(actor, id, { note = '' } = {}) {
    const a = this.requireRole(actor, 'operator', 'admin', 'police');
    const c = this.khojCase(id);
    if (!SEARCHING.has(c.status)) this.fail(409, 'INVALID_STATE', 'Only a case that is being searched can be marked recovered');
    c.status = 'RECOVERED'; c.recoveredAt = this.iso(); c.lastActivityAt = this.iso();
    this.khojLog(c, a.id, `Recovered: child is with police / Childline${note ? ' — ' + str(note, 200) : ''}`);
    this.khojNotify(c, c.reporterId, 'KHOJ_RECOVERED', { ref: c.ref });
    for (const vid of c.alerted) this.khojNotify(c, vid, 'KHOJ_STAND_DOWN', { ref: c.ref, found: true });
    return { case: this.khojView(actor, c) };
  },

  policeDispatched(actor, id, { note = '' } = {}) {
    const a = this.requireRole(actor, 'police', 'operator', 'admin');
    const c = this.khojCase(id);
    if (!OPEN.has(c.status)) this.fail(409, 'CLOSED');
    c.police.status = 'DISPATCHED'; c.police.dispatchedAt = this.iso(); c.policeConfirmed = true; c.paused = false; c.lastActivityAt = this.iso();
    this.khojLog(c, a.id, `Police on the way${note ? ': ' + str(note, 200) : ''}`);
    return { case: this.khojView(actor, c) };
  },

  closeMissing(actor, id, { outcome, note = '' } = {}) {
    const a = this.requireRole(actor, 'operator', 'admin');
    const c = this.khojCase(id);
    if (!OPEN.has(c.status)) this.fail(409, 'CLOSED', 'Already closed');
    if (!OUTCOMES.includes(outcome)) this.fail(400, 'INVALID_OUTCOME');
    if (outcome === 'REUNITED' && c.status !== 'FOUND') this.fail(409, 'NEEDS_PARENT', 'The parent must confirm the reunion (with photo) first');
    this.khojClose(c, a.id, outcome, note);
    return { case: this.khojView(actor, c) };
  },

  khojClose(c, actorId, outcome, note = '') {
    c.status = 'CLOSED'; c.outcome = outcome; c.closedAt = this.iso();
    this.khojLog(c, actorId, `Closed: ${outcome.replace(/_/g, ' ').toLowerCase()}${note ? ' — ' + str(note, 200) : ''}`);
    const found = ['REUNITED', 'WITH_POLICE_OR_CHILDLINE', 'RETURNED_HOME', 'SAFE_UNDISCLOSED'].includes(outcome);
    for (const vid of c.alerted) this.khojNotify(c, vid, 'KHOJ_STAND_DOWN', { ref: c.ref, found });
    if (actorId !== c.reporterId) this.khojNotify(c, c.reporterId, 'KHOJ_CLOSED', { ref: c.ref, outcome });
  },

  // ---------------- volunteers ----------------
  khojEligible(v, now = this.now()) {
    const u = this.user(v.userId);
    if (!u || u.status !== 'ACTIVE' || v.suspendedReason || v.verificationStatus !== 'VERIFIED') return false;
    if (v.verificationExpiresAt && Date.parse(v.verificationExpiresAt) < now) return false;
    if (v.khojOptOut) return false;
    return !!(v.lastLocation && v.lastLocationAt && now - Date.parse(v.lastLocationAt) < KHOJ.VOL_LOCATION_MAX_H * 3600e3);
  },
  // Alert every eligible volunteer inside the current radius (hub volunteers one stage ahead),
  // or — for a confirmed sighting — around the sighting and ahead along its direction.
  khojAlert(c, { around = null, withAhead = false } = {}) {
    if (!SEARCHING.has(c.status) || c.paused) return 0;
    const now = this.now();
    const hours = this.khojHours(c, now);
    const zones = [];
    if (around) {
      zones.push({ p: around, km: KHOJ.SIGHTING_WATCH_KM, why: 'SIGHTING' });
      const dir = this.khojDirection(c);
      if (withAhead && dir) for (const k of [15, 35, 60]) zones.push({ p: project(around, dir.deg, Math.min(k, Math.max(10, dir.kmh || 30))), km: KHOJ.SIGHTING_WATCH_KM, why: 'AHEAD' });
    } else zones.push({ p: c.lastSeen, km: khojRadiusKm(hours), hubKm: khojNextRadiusKm(hours), why: 'RADIUS' });
    let n = 0;
    for (const v of this.db.volunteers) {
      if (v.userId === c.reporterId || !this.khojEligible(v, now)) continue;
      const hit = zones.find((z) => { const d = haversineKm(z.p, v.lastLocation); return d <= z.km || (z.hubKm && v.hub && KHOJ.HUBS.includes(v.hub) && d <= z.hubKm); });
      if (!hit) continue;
      const kind = around ? 'KHOJ_WATCH' : 'KHOJ_ALERT';
      if (this.db.notifications.some((x) => x.meta?.caseId === c.id && x.recipientId === v.userId && x.kind === kind && (kind === 'KHOJ_ALERT' || x.meta?.sightingAt === around?.at))) continue;
      const d = haversineKm(c.lastSeen, v.lastLocation);
      this.khojNotify(c, v.userId, kind, { ref: c.ref, age: c.age, gender: c.gender, distanceKm: +d.toFixed(1), hub: v.hub || null, why: hit.why, sightingAt: around?.at || null });
      if (!c.alerted.includes(v.userId)) c.alerted.push(v.userId);
      n++;
    }
    if (n) { c.lastAlertAt = this.iso(); c.alertRadiusKm = around ? c.alertRadiusKm : zones[0].km; }
    return n;
  },

  setKhojPrefs(actor, { hub = null, optOut } = {}) {
    this.requireRole(actor, 'volunteer');
    const v = this.vol(actor.id);
    if (hub !== undefined) v.hub = hub && KHOJ.HUBS.includes(hub) ? hub : null;
    if (optOut !== undefined) v.khojOptOut = !!optOut;
    return { hub: v.hub || null, optOut: !!v.khojOptOut };
  },

  addSighting(actor, id, b = {}) {
    const u = this.requireRole(actor, 'volunteer', 'police', 'operator', 'admin');
    const c = this.khojCase(id);
    if (!SEARCHING.has(c.status)) this.fail(409, 'NOT_SEARCHING', 'This child is no longer being searched for. Thank you.');
    if (u.role === 'volunteer') {
      const v = this.vol(u.id);
      if (!v || v.verificationStatus !== 'VERIFIED' || v.suspendedReason) this.fail(403, 'NOT_VERIFIED', 'Only verified volunteers can report sightings');
      if (!c.alerted.includes(u.id)) this.fail(403, 'NOT_ALERTED', 'You were not alerted for this case');
      if (c.sightings.filter((s) => s.by === u.id && this.now() - Date.parse(s.at) < 3600e3).length >= 6) this.fail(429, 'TOO_MANY', 'Too many sightings in an hour. Call 112 if the child is in danger.');
    }
    if (!isValidLatLng(Number(b.lat), Number(b.lng))) this.fail(400, 'INVALID_LOCATION', 'Your location is needed for a sighting');
    const kind = ['CHILD', 'VEHICLE'].includes(b.kind) ? b.kind : 'CHILD';
    const s = { id: this.deps.uuid(), at: this.iso(), by: u.id, byName: u.displayName, role: u.role, kind, lat: +Number(b.lat).toFixed(6), lng: +Number(b.lng).toFixed(6), accuracyM: Number(b.accuracyM) || null,
      note: str(b.note, 300), vehicle: str(b.vehicle, 40).toUpperCase(), heading: ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'].includes(b.heading) ? b.heading : null,
      confidence: ['SURE', 'LIKELY', 'UNSURE'].includes(b.confidence) ? b.confidence : 'UNSURE', photoKey: b.photoKey || null, match: null, status: 'NEW' };
    c.sightings.push(s); c.lastActivityAt = this.iso();
    this.khojLog(c, u.id, `Sighting reported: ${kind === 'VEHICLE' ? 'vehicle' : 'child'} seen (${s.confidence.toLowerCase()})`, { sighting: s.id, km: +haversineKm(c.lastSeen, s).toFixed(1) });
    for (const oid of this.staffIds('operator', 'admin')) this.khojNotify(c, oid, 'KHOJ_SIGHTING_NEW', { ref: c.ref, kind });
    return { sighting: { id: s.id, status: s.status } };
  },
  setSightingMatch(caseId, sid, match) {
    const c = (this.db.missing || []).find((x) => x.id === caseId); const s = c?.sightings.find((x) => x.id === sid);
    if (s) s.match = match;
  },

  // Direction of travel from the last seen point through confirmed sightings.
  khojDirection(c) {
    const pts = [{ lat: c.lastSeen.lat, lng: c.lastSeen.lng, at: c.lastSeenAt }, ...c.sightings.filter((s) => s.status === 'CONFIRMED').sort((a, b) => a.at.localeCompare(b.at))];
    if (pts.length < 2) return null;
    const a = pts[pts.length - 2], b = pts[pts.length - 1];
    const km = haversineKm(a, b);
    if (km < 0.3) return null;
    const hrs = Math.max(0.05, (Date.parse(b.at) - Date.parse(a.at)) / 3600e3);
    const deg = bearingDeg(a, b);
    return { deg: Math.round(deg), compass: COMPASS[Math.round(deg / 45) % 8], kmh: Math.round(Math.min(120, km / hrs)), fromKm: +km.toFixed(1) };
  },

  // ---------------- timers ----------------
  khojTick(now = this.now()) {
    const changed = [];
    for (const c of this.db.missing || []) {
      if (c.status === 'PENDING_REVIEW') {
        const age = (now - Date.parse(c.createdAt)) / 1000;
        if (age > KHOJ.REVIEW_PAGE_SEC * (c.pageLevel + 1) && c.pageLevel < 3) {
          c.pageLevel += 1;
          for (const id of this.staffIds('operator', 'admin')) this.khojNotify(c, id, 'KHOJ_REVIEW_OVERDUE', { ref: c.ref, minutes: Math.round(age / 60) });
          this.khojLog(c, 'system', `Escalated: not reviewed after ${Math.round(age / 60)} min — every operator and admin paged again`);
          changed.push(c.id);
        }
        continue;
      }
      if (!SEARCHING.has(c.status)) continue;
      // FIR rule: no FIR number and no confirmed police involvement → pause volunteer alerts.
      if (!c.policeConfirmed && !c.paused && now - Date.parse(c.approvedAt) > KHOJ.FIR_GRACE_HOURS * 3600e3) {
        c.paused = true; c.firReminderAt = this.iso();
        this.khojLog(c, 'system', `Paused: no FIR number ${KHOJ.FIR_GRACE_HOURS} h after approval — add the FIR or confirm police involvement to resume`);
        this.khojNotify(c, c.reporterId, 'KHOJ_FIR_NEEDED', { ref: c.ref });
        for (const id of this.staffIds('operator', 'admin')) this.khojNotify(c, id, 'KHOJ_FIR_NEEDED', { ref: c.ref, staff: true });
        changed.push(c.id); continue;
      }
      if (c.paused) continue;
      // The radius grows with time since last seen.
      if (this.khojAlert(c)) changed.push(c.id);
      // No news for a while → remind operators, reassure the parent.
      const quiet = now - Date.parse(c.lastActivityAt);
      if (quiet > KHOJ.STALE_HOURS * 3600e3 && (!c.staleAt || now - Date.parse(c.staleAt) > KHOJ.STALE_HOURS * 3600e3)) {
        c.staleAt = this.iso();
        for (const id of this.staffIds('operator', 'admin')) this.khojNotify(c, id, 'KHOJ_STALE', { ref: c.ref, hours: Math.round(quiet / 3600e3) });
        this.khojNotify(c, c.reporterId, 'KHOJ_STILL_SEARCHING', { ref: c.ref, volunteers: c.alerted.length, radiusKm: khojRadiusKm(this.khojHours(c, now)) });
        changed.push(c.id);
      }
    }
    return changed;
  },

  // 30 days after closing: photos and personal details go; anonymous numbers stay. Returns media keys to delete.
  khojExpired(now = this.now()) {
    const keys = [];
    for (const c of this.db.missing || []) {
      if (OPEN.has(c.status) || c.purgedAt || !c.closedAt || now - Date.parse(c.closedAt) < KHOJ.RETENTION_DAYS * 86400e3) continue;
      keys.push(c.photoKey, c.foundPhotoKey, ...(c.oldPhotoKeys || []), ...c.sightings.map((s) => s.photoKey));
      Object.assign(c, { childName: null, reporterName: null, reporterPhone: null, clothes: '', description: '', languages: '', vehicle: '', firNumber: null, policeStationName: null, photoKey: null, foundPhotoKey: null, oldPhotoKeys: [], purgedAt: this.iso() });
      c.lastSeen = { lat: +c.lastSeen.lat.toFixed(2), lng: +c.lastSeen.lng.toFixed(2), label: '' };
      c.sightings = c.sightings.map((s) => ({ id: s.id, at: s.at, status: s.status, kind: s.kind }));
      c.log = c.log.map((l) => ({ at: l.at, by: 'redacted', text: l.text.split(':')[0] }));
      this.audit('system', 'KHOJ_PURGED', 'missing_case', c.id, `${KHOJ.RETENTION_DAYS} days after closing`);
    }
    return keys.filter(Boolean);
  },

  // ---------------- views ----------------
  khojCanSee(actor, c) {
    const u = this.user(actor?.id);
    if (!u || u.status !== 'ACTIVE') return null;
    if (['operator', 'admin'].includes(u.role)) return 'staff';
    if (u.role === 'police') return c.status === 'REJECTED' ? null : 'police';
    if (c.reporterId === u.id) return 'parent';
    if (u.role === 'volunteer' && c.alerted.includes(u.id)) return 'volunteer';
    return null;
  },
  khojView(actor, c) {
    const who = this.khojCanSee(actor, c);
    if (!who) this.fail(403, 'FORBIDDEN');
    const hours = this.khojHours(c);
    const common = { id: c.id, ref: c.ref, status: c.status, age: c.age, gender: c.gender, clothes: c.clothes, description: c.description, languages: c.languages, vehicle: c.vehicle,
      lastSeen: c.lastSeen, lastSeenAt: c.lastSeenAt, hasPhoto: !!c.photoKey, createdAt: c.createdAt, paused: c.paused, outcome: c.outcome, closedAt: c.closedAt,
      radiusKm: SEARCHING.has(c.status) ? khojRadiusKm(hours) : null, direction: this.khojDirection(c), purged: !!c.purgedAt };
    const confirmed = c.sightings.filter((s) => s.status === 'CONFIRMED').map((s) => ({ id: s.id, at: s.at, lat: s.lat, lng: s.lng, kind: s.kind, vehicle: s.vehicle, heading: s.heading }));
    if (who === 'volunteer') {
      const mine = c.sightings.filter((s) => s.by === actor.id).map((s) => ({ id: s.id, at: s.at, status: s.status }));
      // A closed case shows only that it ended — never the outcome details of a child who left by choice.
      if (!SEARCHING.has(c.status)) return { id: c.id, ref: c.ref, status: c.status === 'CLOSED' || c.status === 'FOUND' || c.status === 'RECOVERED' ? 'ENDED' : c.status, ended: true, found: ['RECOVERED', 'FOUND'].includes(c.status) || ['REUNITED', 'WITH_POLICE_OR_CHILDLINE', 'RETURNED_HOME', 'SAFE_UNDISCLOSED'].includes(c.outcome), mySightings: mine };
      return { ...common, childName: firstName(c.childName), confirmedSightings: confirmed, mySightings: mine, role: 'volunteer' };
    }
    const base = { ...common, childName: c.childName, relationship: c.relationship, firNumber: c.firNumber, policeStationName: c.policeStationName, policeConfirmed: c.policeConfirmed,
      police: { status: c.police.status, station: c.police.station ? { name: c.police.station.name, distanceKm: c.police.station.distanceKm } : null, smsAt: c.police.smsAt, dispatchedAt: c.police.dispatchedAt },
      volunteersAlerted: c.alerted.length, sightingsCount: c.sightings.length, confirmedSightings: confirmed, recoveredAt: c.recoveredAt, foundAt: c.foundAt, approvedAt: c.approvedAt, role: who };
    if (who === 'parent') {
      // Safe but chose not to share where: the family is told only "safe".
      if (c.outcome === 'SAFE_UNDISCLOSED') return { id: c.id, ref: c.ref, status: c.status, outcome: c.outcome, childName: c.childName, closedAt: c.closedAt, role: 'parent', safeOnly: true };
      return { ...base, log: c.log.filter((l) => !/^(Sighting dismissed|Rejected)/.test(l.text)).map((l) => ({ at: l.at, text: l.text })) };
    }
    return { ...base, reporterName: c.reporterName, reporterPhone: c.reporterPhone, phoneVerified: c.phoneVerified, reviewedAt: c.reviewedAt, pageLevel: c.pageLevel, hasFoundPhoto: !!c.foundPhotoKey,
      sightings: c.sightings.map((s) => ({ ...s, photoKey: undefined, hasPhoto: !!s.photoKey, kmFromLastSeen: s.lat != null ? +haversineKm(c.lastSeen, s).toFixed(1) : null })),
      log: c.log, alertedCount: c.alerted.length };
  },
  khojList(actor, { all = false } = {}) {
    const u = this.user(actor?.id);
    if (!u) this.fail(401, 'UNAUTHENTICATED');
    const list = (this.db.missing || []).filter((c) => this.khojCanSee(actor, c) && (all || OPEN.has(c.status) || (c.closedAt && this.now() - Date.parse(c.closedAt) < 7 * 86400e3)));
    const order = { PENDING_REVIEW: 0, SIGHTED: 1, ACTIVE: 2, FOUND: 3, RECOVERED: 4, CLOSED: 5, REJECTED: 6 };
    return { items: list.sort((a, b) => (order[a.status] - order[b.status]) || b.createdAt.localeCompare(a.createdAt)).map((c) => this.khojView(actor, c)) };
  },
  khojPhotoKey(actor, id, which = 'child', sid = null) {
    const c = this.khojCase(id);
    const who = this.khojCanSee(actor, c);
    if (!who) this.fail(403, 'FORBIDDEN');
    if (who === 'volunteer' && !SEARCHING.has(c.status)) this.fail(410, 'ENDED', 'This search has ended');
    let k = null;
    if (which === 'child') k = c.photoKey;
    else if (which === 'found' && who !== 'volunteer') k = c.foundPhotoKey;
    else if (which === 'sighting' && ['staff', 'police'].includes(who)) k = c.sightings.find((s) => s.id === sid)?.photoKey;
    if (!k) this.fail(404, 'NO_PHOTO', 'No photo');
    if (who === 'volunteer') this.audit(actor.id, 'KHOJ_PHOTO_VIEWED', 'missing_case', c.id);
    return k;
  },
  khojStats() {
    const all = this.db.missing || [];
    const closed = all.filter((c) => c.status === 'CLOSED');
    const found = closed.filter((c) => ['REUNITED', 'WITH_POLICE_OR_CHILDLINE', 'RETURNED_HOME', 'SAFE_UNDISCLOSED'].includes(c.outcome));
    const hrs = found.map((c) => (Date.parse(c.recoveredAt || c.foundAt || c.closedAt) - Date.parse(c.createdAt)) / 3600e3).sort((a, b) => a - b);
    return { open: all.filter((c) => OPEN.has(c.status)).length, found: found.length, closed: closed.length, medianHoursToFind: hrs.length ? Math.round(hrs[hrs.length >> 1] * 10) / 10 : null };
  },
};
