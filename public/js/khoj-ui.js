// Khoj screens: report a missing child (parent), alerts and sightings (volunteer),
// review and coordination (operator), police view. Server rules: public/core/khoj.js.
export function initKhoj(c) {
  const { st, esc, toast, modal, showErr, go, render, geo, shell, telHref, pretty, fmtTime, googleMap } = c;
  const api = () => st.api;
  const role = () => st.me?.role;
  const photos = new Map(); // photo path → object URL (loaded with the login token, never public)
  const when = (iso) => (iso ? new Date(iso).toLocaleString([], { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
  const ago = (iso) => { const m = Math.round((Date.now() - Date.parse(iso)) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };
  const STATUS = {
    PENDING_REVIEW: ['Waiting for review', 'warn', 'An operator is checking the report. The police station has been told.'],
    ACTIVE: ['Searching', 'info', 'Verified volunteers have the alert. The search area grows with time.'],
    SIGHTED: ['Sighting confirmed', 'danger', 'A sighting was confirmed and the police have the location.'],
    RECOVERED: ['With police / Childline', 'ok', 'The child is safe with the police or Childline. The handover to the family follows.'],
    FOUND: ['Family confirmed', 'ok', 'The family confirmed the child is back.'],
    CLOSED: ['Closed', 'muted', ''], REJECTED: ['Not approved', 'muted', ''], ENDED: ['Search ended', 'muted', ''],
  };
  const OUTCOME = { REUNITED: 'Reunited with the family', WITH_POLICE_OR_CHILDLINE: 'Handed to police / Childline', RETURNED_HOME: 'Child returned home', SAFE_UNDISCLOSED: 'Safe (details with police)', NOT_FOUND: 'Closed without being found', REJECTED: 'Report not approved' };
  const chip = (s) => { const [l, k] = STATUS[s] || [pretty(s), 'muted']; return `<span class="khoj-chip khoj-${k}">${esc(l)}</span>`; };
  const kid = (x) => `${x.age}-year-old ${x.gender === 'girl' ? 'girl' : x.gender === 'boy' ? 'boy' : 'child'}`;
  const img = (path, alt, cls = 'khoj-photo') => `<img class="${cls}" alt="${esc(alt)}" data-khoj-src="${esc(path)}" ${photos.get(path) ? `src="${photos.get(path)}"` : ''}>`;
  const helplines = () => `<div class="khoj-help row"><a class="btn btn-danger" href="${telHref('112')}">📞 112 Police</a><a class="btn btn-secondary" href="${telHref('1098')}">📞 1098 Childline</a></div>`;
  const neverApproach = `<div class="alert alert-danger khoj-rule" role="note"><strong>Never approach, follow or stop anyone.</strong> Watch from a safe distance, note the place, vehicle and direction, and report. If the child is in danger right now, call 112.</div>`;
  const SC_NOTE = 'The Supreme Court (May 2026) ordered every police station to register an FIR immediately when a child or person is reported missing — no 24-hour wait and no preliminary inquiry.';

  // Photo from a file input, made smaller (max 900 px, JPEG) before upload.
  async function readPhoto(input) {
    const f = input?.files?.[0];
    if (!f) return null;
    if (!/^image\//.test(f.type)) throw new Error('Choose a photo');
    const url = URL.createObjectURL(f);
    try {
      const im = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Could not read the photo')); i.src = url; });
      const k = Math.min(1, 900 / Math.max(im.width, im.height));
      const cv = document.createElement('canvas'); cv.width = Math.round(im.width * k); cv.height = Math.round(im.height * k);
      cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height);
      return { data: cv.toDataURL('image/jpeg', 0.82).split(',')[1] };
    } finally { URL.revokeObjectURL(url); }
  }
  const parseLatLng = (s) => {
    const txt = decodeURIComponent(String(s || ''));
    const d = txt.match(/!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/);
    if (d) return { lat: Number(d[1]), lng: Number(d[2]) };
    const m = txt.match(/(-?\d{1,2}\.\d{3,})\s*,\s*(-?\d{1,3}\.\d{3,})/);
    return m ? { lat: Number(m[1]), lng: Number(m[2]) } : null;
  };
  const localNow = () => { const d = new Date(Date.now() - new Date().getTimezoneOffset() * 60000); return d.toISOString().slice(0, 16); };

  // ---------------- list ----------------
  async function viewList() {
    const r = role();
    let items = [];
    try { items = (await api().khojList(['operator', 'admin', 'police'].includes(r) && location.hash.includes('all=1'))).items; } catch (e) { showErr(e); }
    const card = (x) => `<a class="card khoj-card" href="#/khoj/${esc(x.id)}">
        ${x.hasPhoto && !x.ended ? img(`${x.id}/photo/child`, 'Photo', 'khoj-thumb') : '<div class="khoj-thumb khoj-thumb-empty" aria-hidden="true">🔎</div>'}
        <div><div>${chip(x.status)} <span class="small">${esc(x.ref)}</span></div>
        <strong>${x.ended ? 'Search ended' : `${esc(x.childName || 'Child')}, ${esc(kid(x))}`}</strong>
        ${x.ended ? `<div class="small">${x.found ? '💚 The child is safe. Thank you.' : 'You can stand down.'}</div>` : `<div class="small">Last seen ${esc(x.lastSeen?.label || 'on the map')} · ${esc(ago(x.lastSeenAt))}${x.paused ? ' · ⏸️ paused (no FIR)' : ''}</div>`}
        ${x.sightingsCount ? `<div class="small">📍 ${x.sightingsCount} sighting(s)</div>` : ''}</div></a>`;
    if (r === 'user') return shell(`
      <h1>🔎 Khoj — find a missing child</h1>
      <p class="lead">Every mother's child deserves to come home. Report here and verified volunteers near that place start looking, with the police.</p>
      ${helplines()}
      <p class="small">Call 112 and 1098 first. Then file the report here — it takes about two minutes.</p>
      <a class="btn btn-primary btn-lg btn-block" href="#/khoj/new">Report a missing child</a>
      <details class="card"><summary>How Khoj works</summary><ol class="small">
        <li>You report with a recent photo and where the child was last seen. Your phone is verified with a code.</li>
        <li>The police station nearest that place gets the details at once. An operator calls you back and approves the alert within minutes.</li>
        <li>Verified volunteers nearby get the photo — first those at railway stations, bus stands and highways. The search area grows the longer the child is missing.</li>
        <li>Volunteers never approach anyone. They report sightings; an operator checks each one and sends confirmed ones to the police.</li>
        <li>When your child is back, confirm with a photo. Photos and details are deleted 30 days after the case closes.</li></ol>
        <p class="small">${esc(SC_NOTE)}</p></details>
      ${items.length ? `<h2>Your reports</h2>${items.map(card).join('')}` : ''}`);
    if (r === 'volunteer') {
      let prof = null; try { prof = await api().volunteerProfile(); } catch {}
      const hubs = [['', 'Not at a transit point'], ['RAILWAY', 'Railway station'], ['BUS', 'Bus stand'], ['METRO', 'Metro station'], ['TOLL', 'Toll plaza'], ['HIGHWAY', 'Highway / dhaba'], ['AIRPORT', 'Airport']];
      return shell(`
        <h1>🔎 Khoj — missing children near you</h1>
        ${neverApproach}
        ${items.length ? items.map(card).join('') : '<p class="card">No missing-child alerts for you right now. Thank you for being ready.</p>'}
        <section class="card"><h2>Your Khoj settings</h2>
          <label>Where do you usually spend time? Volunteers at transit points get alerts first.
          <select data-change="khoj-hub">${hubs.map(([v, l]) => `<option value="${v}" ${(prof?.hub || '') === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
          <label class="check"><input type="checkbox" data-change="khoj-optout" ${prof?.khojOptOut ? 'checked' : ''}> Pause missing-child alerts for me</label>
        </section>`);
    }
    const pending = items.filter((x) => x.status === 'PENDING_REVIEW').length;
    return shell(`
      <h1>🔎 Khoj ${r === 'police' ? '— police view' : '— missing children'}</h1>
      ${pending && r !== 'police' ? `<div class="alert alert-danger" role="alert"><strong>${pending} report(s) waiting for review.</strong> Call the parent back, then approve or reject.</div>` : ''}
      ${r === 'police' ? '<p class="small">Missing-child cases near your area. Mark when police are on the way and when the child is recovered.</p>' : ''}
      ${items.length ? items.map(card).join('') : '<p class="card">No open cases.</p>'}
      <p><a href="#/khoj?all=1">Show closed cases</a></p>`);
  }

  // ---------------- report form (parent) ----------------
  function viewNew() {
    const otp = st.cfg?.features?.khojOtp;
    return shell(`
      <h1>Report a missing child</h1>
      ${helplines()}
      <form class="card form" data-form="khoj-report">
        <label>Child's full name<input name="childName" required minlength="2" maxlength="60" autocomplete="off"></label>
        <div class="row"><label>Age<input name="age" type="number" min="0" max="25" required inputmode="numeric"></label>
        <label>Child is a<select name="gender"><option value="girl">Girl</option><option value="boy">Boy</option><option value="other">Other / prefer not to say</option></select></label></div>
        <label>You are the child's<select name="relationship" required><option value="mother">Mother</option><option value="father">Father</option><option value="guardian">Guardian</option><option value="grandparent">Grandparent</option><option value="relative">Relative</option><option value="teacher">Teacher / school</option><option value="other">Other</option></select></label>
        <label>Recent photo (face clearly visible)<input name="photo" type="file" accept="image/*" required></label>
        <label>Clothes when last seen<input name="clothes" maxlength="200" placeholder="e.g. blue school uniform, red bag"></label>
        <label>How to recognise (height, marks, how they speak)<textarea name="description" maxlength="400" rows="2"></textarea></label>
        <label>Languages the child speaks<input name="languages" maxlength="80" placeholder="e.g. Telugu, Hindi"></label>
        <fieldset><legend>Where was the child last seen?</legend>
          <label>Place name<input name="place" maxlength="120" required placeholder="e.g. Kurnool old bus stand, gate 2"></label>
          <button type="button" class="btn btn-secondary" data-act="khoj-here">📍 Use where I am now</button>
          <label>…or paste a Google Maps link / coordinates<input name="mapLink" placeholder="15.8281, 78.0373" data-change="khoj-maplink"></label>
          <input type="hidden" name="lat"><input type="hidden" name="lng">
          <p class="small" id="khoj-loc-note">Location not set yet.</p>
        </fieldset>
        <label>When was the child last seen?<input name="lastSeenAt" type="datetime-local" required value="${localNow()}" max="${localNow()}"></label>
        <label>Vehicle seen, if any (number, colour, type)<input name="vehicle" maxlength="80"></label>
        <fieldset><legend>Police</legend>
          <label>FIR / complaint number (if you have it)<input name="firNumber" maxlength="40"></label>
          <label>Police station<input name="policeStation" maxlength="80"></label>
          <p class="small">No FIR yet? Volunteers can still start, but go to the police now. ${esc(SC_NOTE)} Without an FIR number, volunteer alerts pause after 6 hours.</p>
        </fieldset>
        ${otp ? `<fieldset><legend>Verify your phone</legend><button type="button" class="btn btn-secondary" data-act="khoj-otp">Send code to my phone</button><label>Code<input name="otp" inputmode="numeric" maxlength="6" required autocomplete="one-time-code"></label></fieldset>` : ''}
        <label class="check"><input type="checkbox" name="truth" required> This report is true. I understand a false report is an offence and my account will be blocked.</label>
        <button class="btn btn-primary btn-lg btn-block">Send report</button>
      </form>`);
  }

  // ---------------- one case ----------------
  async function viewCase(id) {
    const x = (await api().khojGet(id)).case;
    const r = x.role;
    const status = STATUS[x.status] || ['', '', ''];
    if (x.safeOnly) return shell(`<h1>${esc(x.childName)}</h1><div class="card"><p>💚 <strong>Your child is safe.</strong></p><p>The police can tell you more. Case ${esc(x.ref)} is closed.</p></div>${helplines()}`);
    if (x.ended) return shell(`<h1>Khoj ${esc(x.ref)}</h1><div class="card"><p>${x.found ? '💚 <strong>The child is safe.</strong> Thank you for looking.' : 'This search has ended.'}</p><p>You can stand down. Photos are no longer shown.</p></div>`);
    const head = `
      <a href="#/khoj" class="small">← Khoj</a>
      <h1>${esc(x.childName)} ${chip(x.status)}</h1>
      <p class="small">${esc(x.ref)} · ${esc(kid(x))}${x.paused ? ' · <b>⏸️ alerts paused until an FIR number is added</b>' : ''}</p>
      ${status[2] && x.status !== 'CLOSED' ? `<p>${esc(status[2])}</p>` : ''}
      ${x.status === 'CLOSED' && x.outcome ? `<p class="card">${esc(OUTCOME[x.outcome] || pretty(x.outcome))} · ${esc(when(x.closedAt))}</p>` : ''}
      <div class="khoj-top">${x.hasPhoto ? img(`${x.id}/photo/child`, `Photo of ${x.childName}`) : ''}
        <dl class="khoj-facts">
          <dt>Last seen</dt><dd>${esc(x.lastSeen?.label || '—')}<br><span class="small">${esc(when(x.lastSeenAt))} (${esc(ago(x.lastSeenAt))})</span></dd>
          ${x.clothes ? `<dt>Clothes</dt><dd>${esc(x.clothes)}</dd>` : ''}
          ${x.description ? `<dt>Recognise by</dt><dd>${esc(x.description)}</dd>` : ''}
          ${x.languages ? `<dt>Speaks</dt><dd>${esc(x.languages)}</dd>` : ''}
          ${x.vehicle ? `<dt>Vehicle</dt><dd>${esc(x.vehicle)}</dd>` : ''}
          ${x.radiusKm ? `<dt>Search area</dt><dd>${esc(x.radiusKm)} km around the last-seen place</dd>` : ''}
          ${x.direction ? `<dt>Moving</dt><dd>${esc(x.direction.compass)}, about ${esc(x.direction.kmh)} km/h</dd>` : ''}
        </dl></div>
      ${x.lastSeen?.lat != null ? googleMap(x.lastSeen, 'Last seen', 'khoj-' + x.id) : ''}
      ${(x.confirmedSightings || []).length ? `<h2>Confirmed sightings</h2><ul class="khoj-list">${x.confirmedSightings.map((s) => `<li>${esc(when(s.at))} — ${s.kind === 'VEHICLE' ? `vehicle ${esc(s.vehicle || '')}` : 'child seen'}${s.heading ? `, heading ${esc(s.heading)}` : ''} · <a href="https://maps.google.com/?q=${s.lat},${s.lng}" target="_blank" rel="noopener">map</a></li>`).join('')}</ul>` : ''}`;
    const searching = ['ACTIVE', 'SIGHTED'].includes(x.status);
    const open = !['CLOSED', 'REJECTED'].includes(x.status);

    if (r === 'volunteer') return shell(`${head}${neverApproach}
      ${searching ? sightingForm(x) : ''}
      ${(x.mySightings || []).length ? `<h2>Your reports</h2><ul class="khoj-list">${x.mySightings.map((s) => `<li>${esc(when(s.at))} — ${esc(pretty(s.status))}</li>`).join('')}</ul>` : ''}
      <p class="small">Please don't share this photo outside the app. Your viewing is logged.</p>`);

    if (r === 'parent') return shell(`${head}
      ${helplines()}
      ${!x.firNumber && open ? `<form class="card form" data-form="khoj-fir" data-id="${esc(x.id)}"><h2>Add the FIR number</h2><p class="small">${esc(SC_NOTE)}</p><label>FIR / complaint number<input name="firNumber" required maxlength="40"></label><label>Police station<input name="policeStation" maxlength="80" value="${esc(x.policeStationName || '')}"></label><button class="btn btn-primary">Save</button></form>` : x.firNumber ? `<p class="card">FIR: <b>${esc(x.firNumber)}</b>${x.policeStationName ? ` · ${esc(x.policeStationName)}` : ''}</p>` : ''}
      <p class="small">${x.volunteersAlerted || 0} volunteer(s) alerted · ${x.sightingsCount || 0} sighting(s) reported${x.police?.station ? ` · ${esc(x.police.station.name)} informed` : ''}</p>
      ${['ACTIVE', 'SIGHTED', 'RECOVERED'].includes(x.status) ? foundForm(x) : ''}
      ${open && x.status !== 'FOUND' ? `<button class="btn btn-ghost" data-act="khoj-home" data-id="${esc(x.id)}">My child is home — stop the search</button>` : ''}
      ${timeline(x.log)}`);

    // operator / admin / police
    const staff = r === 'staff';
    const sightings = (x.sightings || []).slice().reverse();
    return shell(`${head}
      <section class="card"><h2>Family</h2>
        <p>${esc(x.reporterName || '—')} (${esc(pretty(x.relationship || ''))}) ${x.reporterPhone ? `· <a href="${telHref(x.reporterPhone)}">📞 ${esc(x.reporterPhone)}</a>` : ''} ${x.phoneVerified ? '✅ phone verified' : '⚠️ phone not verified by code — call back'}</p>
        <p>FIR: ${x.firNumber ? `<b>${esc(x.firNumber)}</b>` : '<b>not yet</b>'}${x.policeStationName ? ` · ${esc(x.policeStationName)}` : ''} ${x.policeConfirmed ? '· police involved ✅' : ''}</p>
        <p>Police station told: ${x.police?.station ? `${esc(x.police.station.name)} (${esc(x.police.station.distanceKm)} km) — ${esc(pretty(x.police.status))}` : 'no station loaded within 50 km — call 112'}${x.police?.dispatchedAt ? ` · 🚓 on the way since ${esc(when(x.police.dispatchedAt))}` : ''}</p>
        <p class="small">${x.volunteersAlerted || 0} volunteers alerted</p>
      </section>
      ${staff && x.status === 'PENDING_REVIEW' ? `<section class="card khoj-review"><h2>Review — call the parent first</h2><p class="small">Check: the caller's relationship, when and where the child was last seen, whether police were told, and any sign of a custody dispute or a person trying to track someone down.</p>
        <div class="row"><button class="btn btn-primary" data-act="khoj-approve" data-id="${esc(x.id)}">Approve and alert volunteers</button><button class="btn btn-ghost" data-act="khoj-reject" data-id="${esc(x.id)}">Reject</button></div></section>` : ''}
      ${open && x.status !== 'PENDING_REVIEW' ? `<section class="card"><h2>Actions</h2><div class="row wrap">
        ${!x.policeConfirmed ? `<button class="btn btn-secondary" data-act="khoj-police-ok" data-id="${esc(x.id)}">Police involvement confirmed</button>` : ''}
        ${!x.firNumber ? `<button class="btn btn-secondary" data-act="khoj-add-fir" data-id="${esc(x.id)}">Add FIR number</button>` : ''}
        ${x.police?.status !== 'DISPATCHED' ? `<button class="btn btn-secondary" data-act="khoj-dispatched" data-id="${esc(x.id)}">🚓 Police on the way</button>` : ''}
        ${searching ? `<button class="btn btn-primary" data-act="khoj-recovered" data-id="${esc(x.id)}">Child recovered</button>` : ''}
        ${staff ? `<button class="btn btn-ghost" data-act="khoj-close" data-id="${esc(x.id)}" data-found="${x.status === 'FOUND' ? 1 : 0}">Close case</button>` : ''}
      </div>${x.hasFoundPhoto ? `<h3>Reunion photo from the family</h3>${img(`${x.id}/photo/found`, 'Reunion photo')}` : ''}</section>` : ''}
      ${searching && !staff ? sightingForm(x) : ''}
      <h2>Sightings (${sightings.length})</h2>
      ${sightings.length ? sightings.map((s) => `<div class="card khoj-sighting ${s.status === 'NEW' ? 'khoj-new' : ''}">
        <div>${s.status === 'NEW' ? '<b>🆕 New — check it</b>' : esc(pretty(s.status))} · ${esc(when(s.at))} · ${esc(s.byName || '')} (${esc(s.role)})</div>
        <div>${s.kind === 'VEHICLE' ? `🚗 Vehicle <b>${esc(s.vehicle || '?')}</b>` : '🧒 Child seen'}${s.heading ? `, heading ${esc(s.heading)}` : ''} · ${esc(pretty(s.confidence))} · ${esc(s.kmFromLastSeen)} km from last seen</div>
        ${s.note ? `<div class="small">“${esc(s.note)}”</div>` : ''}
        ${s.match ? `<div class="small">🤖 Photo similarity hint: <b>${esc(s.match.score)}/100</b> — ${esc(s.match.reason)} (advisory only)</div>` : ''}
        ${s.hasPhoto ? `<div class="khoj-compare">${x.hasPhoto ? img(`${x.id}/photo/child`, 'Family photo', 'khoj-thumb') : ''}${img(`${x.id}/sightings/${s.id}/photo`, 'Sighting photo', 'khoj-thumb')}</div>` : ''}
        <a class="small" href="https://maps.google.com/?q=${s.lat},${s.lng}" target="_blank" rel="noopener">📍 Open location</a>
        ${staff && s.status === 'NEW' && searching ? `<div class="row"><button class="btn btn-primary btn-sm" data-act="khoj-sighting-ok" data-id="${esc(x.id)}" data-sid="${esc(s.id)}">Confirm — tell police</button><button class="btn btn-ghost btn-sm" data-act="khoj-sighting-no" data-id="${esc(x.id)}" data-sid="${esc(s.id)}">Dismiss</button></div>` : ''}
      </div>`).join('') : '<p class="small">None yet.</p>'}
      ${timeline(x.log)}`);
  }
  const timeline = (log) => (log?.length ? `<details class="card" data-keep="khoj-log"><summary>Timeline (${log.length})</summary><ol class="khoj-log">${log.slice().reverse().map((l) => `<li><span class="small">${esc(when(l.at))}</span> ${esc(l.text)}</li>`).join('')}</ol></details>` : '');
  const sightingForm = (x) => `<form class="card form" data-form="khoj-sighting" data-id="${esc(x.id)}">
      <h2>👀 I've seen this child</h2>
      <p class="small">Your current location is sent with the report. Stay at a safe distance.</p>
      <label>What did you see?<select name="kind"><option value="CHILD">The child</option><option value="VEHICLE">A vehicle with the child</option></select></label>
      <label>How sure are you?<select name="confidence"><option value="LIKELY">Quite sure</option><option value="SURE">Very sure</option><option value="UNSURE">Not sure</option></select></label>
      <label>Vehicle number (if any)<input name="vehicle" maxlength="40" autocapitalize="characters"></label>
      <label>Direction they went<select name="heading"><option value="">Not moving / don't know</option>${['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'].map((h) => `<option>${h}</option>`).join('')}</select></label>
      <label>Photo, only if you can take it safely<input name="photo" type="file" accept="image/*" capture="environment"></label>
      <label>Notes (who with, what they wore, where exactly)<textarea name="note" maxlength="300" rows="2"></textarea></label>
      <button class="btn btn-primary btn-lg btn-block">Send sighting</button>
    </form>`;
  const foundForm = (x) => `<form class="card form" data-form="khoj-found" data-id="${esc(x.id)}">
      <h2>💚 Is your child back with you?</h2>
      <p class="small">Add a photo of the reunion or the handover by police / Childline. This closes the search for every volunteer.</p>
      <label>Photo<input name="photo" type="file" accept="image/*" required></label>
      ${st.cfg?.features?.khojOtp ? `<button type="button" class="btn btn-secondary" data-act="khoj-otp">Send code to my phone</button><label>Code<input name="otp" inputmode="numeric" maxlength="6" required></label>` : ''}
      <button class="btn btn-primary">Confirm my child is back</button>
    </form>`;

  // ---------------- actions ----------------
  const reload = () => render();
  const act = (fn, okMsg) => async (el) => { try { await fn(el); if (okMsg) toast(okMsg, 'ok'); reload(); } catch (e) { if (!e?.quiet) showErr(e); } };
  const ask = async (title, body, label = 'Confirm') => { const r = await modal({ title, body, actions: [{ id: 'go', label, kind: 'primary' }, { id: 'no', label: 'Cancel' }] }); return r.id === 'go' ? r.data : null; };
  const actions = {
    async 'khoj-otp'() { try { const r = await api().khojOtp(); toast(r.sent ? `Code sent to ${r.to}` : 'No code needed', 'ok'); } catch (e) { showErr(e); } },
    async 'khoj-here'(el) {
      const f = el.closest('form');
      try { const p = await geo.once(10000); f.lat.value = p.lat; f.lng.value = p.lng; document.getElementById('khoj-loc-note').textContent = `📍 Set to where you are now (±${Math.round(p.accuracyM || 0)} m).`; }
      catch { toast('Could not get your location. Paste a map link instead.', 'error'); }
    },
    'khoj-approve': act(async (el) => { if (!(await ask('Approve and alert volunteers?', '<p>Only approve after calling the parent back.</p>', 'Approve'))) throw Object.assign(new Error('Cancelled'), { quiet: true }); await api().khojAction(el.dataset.id, 'review', { decision: 'APPROVE' }); }, 'Approved — volunteers alerted'),
    'khoj-reject': act(async (el) => { const d = await ask('Reject this report', '<label>Reason (shown in the log)<input name="reason" required minlength="5" maxlength="300"></label><label class="check"><input type="checkbox" name="block"> False or malicious — block this reporter</label>', 'Reject'); if (!d) throw Object.assign(new Error('Cancelled'), { quiet: true }); await api().khojAction(el.dataset.id, 'review', { decision: 'REJECT', reason: d.reason, block: d.block }); }, 'Rejected'),
    'khoj-police-ok': act(async (el) => { const d = await ask('Police involvement confirmed', '<label>How? (e.g. "GD entry 45, SI Rao, Kurnool I Town")<input name="note" required minlength="3" maxlength="200"></label>'); if (!d) throw Object.assign(new Error('Cancelled'), { quiet: true }); await api().khojAction(el.dataset.id, 'police-confirmed', { note: d.note }); }, 'Saved'),
    'khoj-add-fir': act(async (el) => { const d = await ask('Add FIR number', '<label>FIR / complaint number<input name="firNumber" required maxlength="40"></label><label>Police station<input name="policeStation" maxlength="80"></label>', 'Save'); if (!d) throw Object.assign(new Error('Cancelled'), { quiet: true }); await api().khojUpdate(el.dataset.id, d); }, 'FIR saved'),
    'khoj-dispatched': act(async (el) => { const d = await ask('Police on the way', '<label>Note (unit, officer)<input name="note" maxlength="200"></label>'); if (!d) throw Object.assign(new Error('Cancelled'), { quiet: true }); await api().khojAction(el.dataset.id, 'dispatched', d); }, 'Saved'),
    'khoj-recovered': act(async (el) => { const d = await ask('Child recovered?', '<p>Use this when the child is safe with police or Childline. The family will be asked to confirm the reunion.</p><label>Note<input name="note" maxlength="200"></label>'); if (!d) throw Object.assign(new Error('Cancelled'), { quiet: true }); await api().khojAction(el.dataset.id, 'recovered', d); }, 'Marked recovered — volunteers stood down'),
    'khoj-close': act(async (el) => {
      const opts = [...(el.dataset.found === '1' ? [['REUNITED', 'Reunited with the family (parent confirmed)']] : []), ['WITH_POLICE_OR_CHILDLINE', 'Handed to police / Childline'], ['RETURNED_HOME', 'Child returned home'], ['SAFE_UNDISCLOSED', 'Safe — left by choice, family told only "safe"'], ['NOT_FOUND', 'Close without finding (police continue)']];
      const d = await ask('Close this case', `<label>Outcome<select name="outcome">${opts.map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join('')}</select></label><label>Note<input name="note" maxlength="200"></label>`, 'Close case');
      if (!d) throw Object.assign(new Error('Cancelled'), { quiet: true });
      await api().khojAction(el.dataset.id, 'close', d);
    }, 'Case closed'),
    'khoj-sighting-ok': act(async (el) => { await api().khojReviewSighting(el.dataset.id, el.dataset.sid, { decision: 'CONFIRM' }); }, 'Confirmed — police and family told'),
    'khoj-sighting-no': act(async (el) => { await api().khojReviewSighting(el.dataset.id, el.dataset.sid, { decision: 'DISMISS' }); }, 'Dismissed'),
    'khoj-home': act(async (el) => { if (!(await ask('Is your child home?', '<p>The search stops and every volunteer is told to stand down.</p>', 'Yes, stop the search'))) throw Object.assign(new Error('Cancelled'), { quiet: true }); await api().khojAction(el.dataset.id, 'cancel', { reason: 'RETURNED_HOME' }); }, 'Search stopped. We are so glad.'),
  };
  for (const k of Object.keys(actions)) { const f = actions[k]; actions[k] = async (el) => { try { await f(el); } catch (e) { if (!e?.quiet) showErr(e); } }; }
  // act() already reports errors; "Cancelled" must stay quiet.
  const quietShow = showErr;

  const busy = (f, on) => { const b = f.querySelector('button:not([type=button])'); if (b) { b.disabled = on; b.dataset.label ||= b.textContent; b.textContent = on ? 'Sending…' : b.dataset.label; } };
  const forms = {
    async 'khoj-report'(f) {
      busy(f, true);
      try {
        if (!f.lat.value) { const p = parseLatLng(f.mapLink.value); if (p) { f.lat.value = p.lat; f.lng.value = p.lng; } }
        if (!f.lat.value) throw new Error('Set where the child was last seen: tap "Use where I am now" or paste a map link.');
        const photo = await readPhoto(f.photo);
        if (!photo) throw new Error('Add a photo of the child');
        const b = { childName: f.childName.value, age: Number(f.age.value), gender: f.gender.value, relationship: f.relationship.value, clothes: f.clothes.value, description: f.description.value, languages: f.languages.value,
          lastSeen: { lat: Number(f.lat.value), lng: Number(f.lng.value), label: f.place.value }, lastSeenAt: new Date(f.lastSeenAt.value).toISOString(), vehicle: f.vehicle.value, firNumber: f.firNumber.value, policeStation: f.policeStation.value, otp: f.otp?.value, photo };
        const r = await api().khojReport(b);
        toast('Report sent. The police station has been told. An operator will call you.', 'ok', 6000);
        go(`#/khoj/${r.case.id}`);
      } catch (e) { quietShow(e); } finally { busy(f, false); }
    },
    async 'khoj-sighting'(f) {
      busy(f, true);
      try {
        let p; try { p = await geo.once(10000); } catch { throw new Error('Turn on location: it is needed for a sighting.'); }
        const photo = await readPhoto(f.photo);
        await api().khojSighting(f.dataset.id, { lat: p.lat, lng: p.lng, accuracyM: p.accuracyM, kind: f.kind.value, confidence: f.confidence.value, vehicle: f.vehicle.value, heading: f.heading.value || null, note: f.note.value, photo });
        toast('Sighting sent. An operator is checking it now. Stay safe — do not approach.', 'ok', 6000);
        f.reset(); reload();
      } catch (e) { quietShow(e); } finally { busy(f, false); }
    },
    async 'khoj-found'(f) {
      busy(f, true);
      try { const photo = await readPhoto(f.photo); await api().khojAction(f.dataset.id, 'found', { photo, otp: f.otp?.value }); toast('Thank you. Every volunteer will be told your child is safe.', 'ok', 6000); reload(); }
      catch (e) { quietShow(e); } finally { busy(f, false); }
    },
    async 'khoj-fir'(f) { try { await api().khojUpdate(f.dataset.id, { firNumber: f.firNumber.value, policeStation: f.policeStation.value }); toast('FIR saved', 'ok'); reload(); } catch (e) { quietShow(e); } },
  };
  const changes = {
    async 'khoj-hub'(el) { try { await api().khojPrefs({ hub: el.value || null }); toast('Saved', 'ok'); } catch (e) { showErr(e); } },
    async 'khoj-optout'(el) { try { await api().khojPrefs({ optOut: el.checked }); toast(el.checked ? 'Missing-child alerts paused' : 'Missing-child alerts on', 'ok'); } catch (e) { showErr(e); } },
    'khoj-maplink'(el) { const f = el.closest('form'); const p = parseLatLng(el.value); if (p) { f.lat.value = p.lat; f.lng.value = p.lng; document.getElementById('khoj-loc-note').textContent = `📍 Set from the link (${p.lat.toFixed(4)}, ${p.lng.toFixed(4)}).`; } },
  };

  // Load photos with the login token after each render (img src can't send it in the app).
  async function afterRender() {
    for (const im of document.querySelectorAll('img[data-khoj-src]:not([src])')) {
      const path = im.dataset.khojSrc;
      try { if (!photos.has(path)) photos.set(path, URL.createObjectURL(await api().khojPhoto(path))); im.src = photos.get(path); }
      catch { im.replaceWith(Object.assign(document.createElement('span'), { className: 'small', textContent: 'Photo not available' })); }
    }
  }
  async function counts() {
    try { const items = (await api().khojList()).items; return { open: items.filter((x) => !x.ended && !['CLOSED', 'REJECTED'].includes(x.status)).length, pending: items.filter((x) => x.status === 'PENDING_REVIEW').length, newSightings: 0 }; } catch { return { open: 0, pending: 0 }; }
  }
  return { views: { list: viewList, new: viewNew, case: viewCase }, actions, forms, changes, afterRender, counts };
}
