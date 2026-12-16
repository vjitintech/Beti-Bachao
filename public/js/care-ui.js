// Care screens: Safe Spots (verified 24x7 pharmacies), Safe Wait, Report with a Buddy.
// Rules live on the server (public/core/care.js); these screens only show and collect.
export async function readPhoto(input, max = 1000) {
  const f = input?.files?.[0];
  if (!f) return null;
  if (!/^image\//.test(f.type)) throw new Error('Choose a photo');
  const url = URL.createObjectURL(f);
  try {
    const im = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Could not read the photo')); i.src = url; });
    const k = Math.min(1, max / Math.max(im.width, im.height));
    const cv = document.createElement('canvas'); cv.width = Math.round(im.width * k); cv.height = Math.round(im.height * k);
    cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height);
    return { data: cv.toDataURL('image/jpeg', 0.82).split(',')[1] };
  } finally { URL.revokeObjectURL(url); }
}

export const BUDDY_TYPES = {
  POLICE: { label: 'Police complaint (FIR / Zero FIR)', steps: [
    'You can go to ANY police station. If the incident happened elsewhere, ask for a Zero FIR — the station must register it and send it on.',
    'You may ask for a woman police officer, and to give your statement in your own language.',
    'Carry any ID you have, photos, messages or names of witnesses — but you can complain even without them.',
    'You are entitled to a free copy of the FIR. Read it before you sign.',
    'If a station refuses, you can write to the Superintendent of Police or complain on your state police website.'] },
  ONE_STOP_CENTRE: { label: 'One Stop Centre (Sakhi) / 181', steps: [
    'Every district has a One Stop Centre (Sakhi) for women facing violence: medical help, police help, legal advice, counselling and a short stay.',
    'Call the Women Helpline 181 to find the nearest centre or get help on the phone, 24x7.',
    'You do not need to file a police complaint first.'] },
  CYBER: { label: 'Cyber crime (online harassment, fraud)', steps: [
    'Report online at cybercrime.gov.in, or call 1930 straight away for money fraud.',
    'Keep screenshots, links, usernames, phone numbers and transaction IDs. Do not delete the chats.',
    'You can report anonymously for some offences against women and children.'] },
  HOSPITAL: { label: 'Hospital visit', steps: [
    'Government and private hospitals must give first aid and treatment to survivors of sexual violence free of cost.',
    'If you can, do not bathe or change clothes before the examination — it helps keep evidence. Your health comes first.',
    'You can ask for a woman doctor and to have someone you trust with you.'] },
  UNDERSTAND: { label: 'Just help me understand my options', steps: [
    'A trained buddy explains what each path involves — police, One Stop Centre, cyber cell, legal aid — so you can decide.',
    'Talking to a buddy does not file anything and does not commit you to anything.'] },
};

export const BUDDY_SKILL_LABELS = { POLICE: 'Zero FIR / police complaint', CYBER: 'Cyber crime portal / 1930', HOSPITAL: 'Hospital (free treatment for survivors)', ONE_STOP_CENTRE: 'One Stop Centre / 181' };
// Questions the admin asks on the video call before confirming each badge (with what a good answer covers).
export const BADGE_QUESTIONS = {
  PHARMACY: [['Is the pharmacy really open 24 hours, 7 days? Who is the owner or manager?', 'Name of owner; night staff present'], ['Has the owner agreed a woman may wait inside until help arrives?', 'Clear yes from the owner']],
  SAFE_WAIT: [['She asks you to drop her home on your bike. What do you do?', 'Never — stay with her until her own ride / family comes'], ['Where do you wait with her?', 'Only a public, lit place or the Safe Spot'], ['When do you tell her to hold SOS or call 112?', 'Any threat, someone following, ride not arriving and she feels unsafe']],
  POLICE: [['What is a Zero FIR?', 'Any station must register it, wherever the incident happened'], ['What if the station refuses?', 'Write to the SP / state police website; she gets a free FIR copy']],
  CYBER: [['Where is online harassment reported?', 'cybercrime.gov.in'], ['What number for money fraud?', '1930, straight away']],
  HOSPITAL: [['Can a hospital charge a survivor of sexual violence?', 'No — treatment is free, government or private'], ['What should she know before the examination?', 'She may ask for a woman doctor; avoid bathing if possible — her health first']],
  ONE_STOP_CENTRE: [['What does a One Stop Centre (Sakhi) offer?', 'Medical, police, legal help, counselling, short stay'], ['Which number finds it?', '181 Women Helpline']],
};

export function initCare(c) {
  const { st, esc, toast, modal, showErr, go, render, geo, shell, telHref, pretty, googleMap } = c;
  const fmtTime = (iso) => (iso ? new Date(iso).toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '—');
  const api = () => st.api;
  const role = () => st.me?.role;
  const photos = new Map();
  let lastPing = 0;
  const dir = (p) => `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}`;
  const mins = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  const quiet = (e) => { if (!e?.quiet) showErr(e); };
  const ask = async (title, body, label = 'Confirm') => { const r = await modal({ title, body, actions: [{ id: 'go', label, kind: 'primary' }, { id: 'no', label: 'Cancel' }] }); return r.id === 'go' ? (r.data || {}) : null; };
  // A fix from the last minute is used at once; otherwise ask the phone for one.
  let lastFix = null;
  const here = async () => {
    const l = [geo.last, lastFix].filter(Boolean).map((x) => ({ ...x, t: x.at || Date.parse(x.observedAt) })).sort((a, b) => b.t - a.t)[0];
    if (l && Date.now() - l.t < 60000) return { lat: l.lat, lng: l.lng, accuracyM: l.accuracyM };
    try { const p = await geo.once(10000); lastFix = { ...p, at: Date.now() }; return { lat: p.lat, lng: p.lng, accuracyM: p.accuracyM }; } catch { throw new Error('Turn on location — it is needed here.'); }
  };
  const img = (path, alt, cls = 'care-photo') => `<img class="${cls}" alt="${esc(alt)}" data-care-src="${esc(path)}" ${photos.get(path) ? `src="${photos.get(path)}"` : ''}>`;
  const msgs = (list, me) => `<ol class="care-msgs">${(list || []).map((m) => `<li class="${m.from === me ? 'mine' : m.from === 'system' ? 'sys' : ''}"><span class="small">${esc(fmtTime(m.at))}</span> ${esc(m.text)}</li>`).join('') || '<li class="sys small">No messages yet.</li>'}</ol>`;
  const msgForm = (kind, id) => `<form class="row care-msg-form" data-form="care-msg" data-kind="${kind}" data-id="${esc(id)}"><input name="text" maxlength="300" placeholder="Type a message" required aria-label="Message"><button class="btn btn-secondary">Send</button></form>`;

  // ---------------- Safe Spots ----------------
  const spotCard = (s, { verify = false } = {}) => `<div class="card care-spot">
      <div class="row space"><strong>💊 ${esc(s.name)}</strong>${s.distanceKm != null ? `<span class="badge">${esc(s.distanceKm)} km</span>` : ''}</div>
      ${s.address ? `<div class="small">${esc(s.address)}</div>` : ''}
      <div class="small">Open 24×7 · ${s.status === 'VERIFIED' ? `✅ verified ${esc(fmtTime(s.lastCheckedAt))}` : esc(pretty(s.status))}</div>
      <div class="row wrap">
        <a class="btn btn-primary btn-sm" href="${dir(s)}" target="_blank" rel="noopener">🧭 Directions</a>
        ${s.phone ? `<a class="btn btn-secondary btn-sm" href="${telHref(s.phone)}">📞 Call</a>` : ''}
        ${role() === 'user' || role() === 'volunteer' ? `<button class="btn btn-ghost btn-sm" data-act="spot-flag" data-id="${esc(s.id)}">Report a problem</button>` : ''}
      </div>
    </div>`;
  async function viewSpots() {
    let p = null; try { p = await here(); } catch {}
    let items = [];
    try { items = (await api().req('GET', `/care/spots${p ? `?lat=${p.lat}&lng=${p.lng}` : ''}`)).items; } catch (e) { showErr(e); }
    const vol = role() === 'volunteer';
    return shell(`
      <a href="#/care" class="small">← ${vol ? 'Volunteer care' : 'Safety'}</a>
      <h1>💊 Safe Spots</h1>
      <p class="lead">Pharmacies open 24 hours, 7 days, approved by the Beti Bachao team. The owner has agreed you can wait inside until help comes.</p>
      ${p ? '' : '<div class="alert alert-warn">Turn on location to see the nearest ones.</div>'}
      ${items.length ? items.map((s) => spotCard(s, { verify: vol })).join('') : `<p class="card">${vol ? 'No approved pharmacies near you yet. Propose one below — the admin team approves it.' : 'No approved Safe Spot near you yet. Our team is adding them. Meanwhile, go to a busy, lit place and use Safe Wait.'}</p>`}
      ${vol ? `<form class="card form" data-form="spot-new"><h2>Propose a 24×7 pharmacy</h2>
        <p class="small">Stand at the pharmacy. Ask the owner or manager if a woman in trouble may wait inside until help arrives.</p>
        <label>Pharmacy name<input name="name" required maxlength="80"></label>
        <label>Address<input name="address" maxlength="160"></label>
        <label>Phone<input name="phone" inputmode="tel" maxlength="20"></label>
        <label class="check"><input type="checkbox" name="is24x7" required> It is open 24 hours, 7 days</label>
        <label>Owner / manager who agreed<input name="ownerName" required maxlength="60"></label>
        <label>Photo of the shop front<input name="photo" type="file" accept="image/*" capture="environment" required></label>
        <button class="btn btn-primary">Propose this Safe Spot</button></form>` : ''}`);
  }

  // ---------------- Safe Wait (her) ----------------
  async function viewWaitHer() {
    const w = (await api().req('GET', '/care/wait')).wait;
    const active = w && w.status === 'ACTIVE';
    if (active && Date.now() - lastPing > 30000) { lastPing = Date.now(); here().then((p) => api().req('POST', `/care/wait/${w.id}/location`, p)).catch(() => {}); }
    if (!active) {
      let p = null, spots = [];
      try { p = await here(); spots = (await api().req('GET', `/care/spots?lat=${p.lat}&lng=${p.lng}`)).items.slice(0, 3); } catch {}
      return shell(`
        <a href="#/care" class="small">← Safety</a>
        <h1>🫂 Safe Wait</h1>
        <p class="lead">Waiting alone for a cab, bus or family? A verified volunteer stays with you — on a call or in person — until your ride comes.</p>
        ${w && w.outcome ? `<p class="card">Your last Safe Wait ended: ${esc(w.outcome === 'SAFE' ? 'you were safe 💚' : w.outcome === 'SOS' ? 'an SOS was started' : 'ended')}.</p>` : ''}
        ${spots.length ? `<h2>Nearest Safe Spots</h2>${spots.map((s) => spotCard(s)).join('')}` : '<p class="small">No verified 24×7 pharmacy near you yet — wait in a busy, lit place.</p>'}
        <form class="card form" data-form="wait-start">
          <label>How long do you expect to wait?<select name="minutes"><option value="15">15 minutes</option><option value="30" selected>30 minutes</option><option value="45">45 minutes</option><option value="60">1 hour</option></select></label>
          <label>I'd like a volunteer<select name="mode"><option value="CALL">to stay on a call with me</option><option value="IN_PERSON">to come and wait with me</option><option value="NONE">no volunteer, just the timer</option></select></label>
          <label class="check"><input type="checkbox" name="womenOnly" checked> Women volunteers only</label>
          <label>Waiting for (optional)<input name="waitingFor" maxlength="60" placeholder="e.g. Ola cab, bus to Nandyal, my brother"></label>
          <p class="small">When the time is up we ask "Are you safe?". If you don't answer in 2 minutes, a full SOS starts with your location.</p>
          <button class="btn btn-primary btn-lg btn-block">Start Safe Wait</button>
        </form>`);
    }
    const left = w.secondsLeft;
    return shell(`
      <h1>🫂 Safe Wait</h1>
      ${w.checkAt ? `<div class="alert alert-danger" role="alert"><strong>Are you safe?</strong> Answer now or an SOS starts.<div class="row"><button class="btn btn-primary" data-act="wait-safe" data-id="${esc(w.id)}">Yes, I'm safe</button><button class="btn btn-secondary" data-act="wait-extend" data-id="${esc(w.id)}">Still waiting +15 min</button></div></div>` : ''}
      <section class="card care-timer"><div class="care-big" data-live="ack-countdown" data-deadline="${esc(w.dueAt)}">${esc(mins(left))}</div><div class="small">left · ${esc(w.waitingFor || 'waiting for your ride')}</div></section>
      ${w.mode === 'NONE' ? '' : w.companion ? `<section class="card"><h2>💜 ${esc(w.companion.name)} is with you</h2>
          <p class="small">Verified volunteer${w.companion.rating ? ` · ${esc(w.companion.rating)}★` : ''}${w.companion.distanceKm != null ? ` · ${esc(w.companion.distanceKm)} km away` : ''}</p>
          ${msgs(w.messages, 'her')}${msgForm('wait', w.id)}</section>`
        : `<section class="card"><h2>Finding a volunteer…</h2><p class="small">${w.alertedCount ? `${w.alertedCount} trained volunteer(s) nearby have been asked.` : 'No trained volunteer is free near you right now — operators have been told.'} Stay in a lit, busy place.</p>${msgs(w.messages, 'her')}</section>`}
      ${w.spot ? `<h2>Nearest Safe Spot</h2>${spotCard(w.spot)}` : ''}
      <div class="row wrap"><button class="btn btn-primary btn-lg" data-act="wait-safe" data-id="${esc(w.id)}">✅ My ride is here — I'm safe</button><button class="btn btn-secondary" data-act="wait-extend" data-id="${esc(w.id)}">+15 min</button></div>
      <p class="small">In danger? Go back to the home screen and hold SOS, or call 112.</p>
      <a class="btn btn-danger btn-block" href="#/home">🚨 SOS</a>`);
  }

  // ---------------- volunteer: care requests ----------------
  async function viewWaitVol(id) {
    const w = (await api().req('GET', `/care/wait/${id}`)).wait;
    if (w.role === 'alerted') return shell(`<a href="#/care" class="small">← Care requests</a><h1>🫂 Safe Wait request</h1>
      <div class="card"><p><strong>${esc(w.herName)}</strong> is waiting alone ${w.distanceKm != null ? `about ${esc(w.distanceKm)} km from you` : 'near you'} and wants a volunteer ${w.mode === 'IN_PERSON' ? 'to wait with her' : 'on a call'}.</p>
      ${w.taken ? '<p>Another volunteer is already with her. Thank you.</p>' : w.status === 'ACTIVE' ? `<button class="btn btn-primary btn-lg" data-act="wait-accept" data-id="${esc(w.id)}">I'll stay with her</button>` : '<p>This Safe Wait has ended.</p>'}</div>
      <p class="small">Meet only at the Safe Spot or a public place. Never take her anywhere. If she is in danger, call 112 and tell her to hold SOS.</p>`);
    if (w.role === 'companion') return shell(`<a href="#/care" class="small">← Care requests</a><h1>🫂 You're with ${esc(w.herName)}</h1>
      <section class="card care-timer"><div class="care-big" data-live="ack-countdown" data-deadline="${esc(w.dueAt)}">${esc(mins(w.secondsLeft))}</div><div class="small">left · ${esc(w.waitingFor || 'waiting for her ride')}</div></section>
      ${w.location ? googleMap(w.location, 'Her location', 'wait-' + w.id) + `<a class="btn btn-primary" href="${dir(w.location)}" target="_blank" rel="noopener">🧭 Directions to her</a>` : ''}
      ${w.spot ? `<p class="small">Nearest Safe Spot: <b>${esc(w.spot.name)}</b> (${esc(w.spot.distanceKm)} km from her)</p>` : ''}
      ${msgs(w.messages, 'volunteer')}${msgForm('wait', w.id)}
      <button class="btn btn-ghost" data-act="wait-leave" data-id="${esc(w.id)}">I have to leave</button>`);
    return shell(`<a href="#/care" class="small">← Care requests</a><h1>Safe Wait</h1><p class="card">${w.outcome === 'SAFE' ? '💚 She reached safely. Thank you.' : w.outcome === 'SOS' ? '🚨 It became an SOS — check your SOS alerts.' : 'This Safe Wait has ended.'}</p>`);
  }
  async function viewCareVol() {
    let waits = [], buddies = [];
    try { waits = (await api().req('GET', '/care/wait-requests')).items; } catch {}
    try { buddies = (await api().req('GET', '/care/buddy')).items; } catch {}
    let prof = null; try { prof = await api().volunteerProfile(); } catch {}
    const skills = prof?.skills || [];
    return shell(`<h1>💜 Care requests</h1>
      <p class="small">Badges: ${skills.length ? skills.map((s) => `<span class="badge badge-ok">${s === 'BUDDY' ? 'Reporting buddy' : 'Safe Wait'}</span>`).join(' ') : 'none yet — join a training program to get the Safe Wait or Buddy badge.'}</p>
      <h2>Safe Wait</h2>${waits.length ? waits.map((w) => `<a class="card care-req" href="#/care/wait/${esc(w.id)}"><strong>🫂 ${esc(w.herName)}</strong> · ${w.role === 'companion' ? 'you are with her' : w.taken ? 'covered' : w.status === 'ACTIVE' ? `${w.mode === 'IN_PERSON' ? 'in person' : 'on a call'} · ${esc(w.distanceKm)} km` : 'ended'}</a>`).join('') : '<p class="small">No Safe Wait requests.</p>'}
      <h2>Report with a Buddy</h2>${buddies.length ? buddies.map((r) => `<a class="card care-req" href="#/care/buddy/${esc(r.id)}"><strong>🤝 ${esc(r.herName)}</strong> · ${esc(BUDDY_TYPES[r.type]?.label || r.type)} · ${r.mode === 'IN_PERSON' ? 'in person' : 'by phone'} · ${esc(fmtTime(r.slotAt))}${r.role === 'buddy' ? ' · <b>you are her buddy</b>' : ''}</a>`).join('') : '<p class="small">No buddy requests.</p>'}
      <a class="btn btn-secondary" href="#/care/spots">💊 Safe Spots — propose 24×7 pharmacies</a>
      <details class="card" ${prof?.badgeApplication?.status === 'PENDING' ? 'open' : ''}><summary>Apply for more badges</summary>${badgeForm(prof)}</details>`);
  }

  // ---------------- Report with a Buddy ----------------
  async function viewBuddyHer() {
    let items = [];
    try { items = (await api().req('GET', '/care/buddy')).items; } catch (e) { showErr(e); }
    const t = st.buddyType || 'POLICE';
    const local = new Date(Date.now() + 3600e3 - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    return shell(`<a href="#/care" class="small">← Safety</a>
      <h1>🤝 Report with a Buddy</h1>
      <p class="lead">A trained volunteer helps you understand the process and fill in forms, or goes with you. A buddy never takes your statement, gives legal advice or speaks for you.</p>
      ${items.map((r) => `<a class="card care-req" href="#/care/buddy/${esc(r.id)}"><strong>${esc(BUDDY_TYPES[r.type]?.label || r.type)}</strong><div class="small">${esc(pretty(r.status))} · ${esc(fmtTime(r.slotAt))}${r.buddy ? ` · buddy ${esc(r.buddy.name)}` : ''}</div></a>`).join('')}
      <form class="card form" data-form="buddy-new">
        <label>Where do you want to report?<select name="type" data-change="buddy-type">${Object.entries(BUDDY_TYPES).map(([k, v]) => `<option value="${k}" ${k === t ? 'selected' : ''}>${esc(v.label)}</option>`).join('')}</select></label>
        <details class="card" open><summary>What to know first</summary><ul class="small">${BUDDY_TYPES[t].steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ul></details>
        <label>How?<select name="mode"><option value="PHONE">By phone</option><option value="IN_PERSON">In person (meet at the office or a public place)</option></select></label>
        <label>Language<select name="language">${['Telugu', 'Hindi', 'English', 'Tamil', 'Kannada', 'Urdu', 'Marathi', 'Bengali'].map((l) => `<option>${l}</option>`).join('')}</select></label>
        <label>When?<input type="datetime-local" name="slotAt" value="${local}" required></label>
        <label class="check"><input type="checkbox" name="womenOnly" checked> Women volunteers only</label>
        <label>Where to meet (in person)<input name="meetPlace" maxlength="120" placeholder="e.g. outside I Town Police Station"></label>
        <label>Anything the buddy should know (optional — you don't have to describe what happened)<textarea name="note" rows="2" maxlength="300"></textarea></label>
        <button class="btn btn-primary btn-block">Ask for a buddy</button>
      </form>`);
  }
  async function viewBuddy(id) {
    const r = (await api().req('GET', `/care/buddy/${id}`)).request;
    const T = BUDDY_TYPES[r.type] || { label: r.type, steps: [] };
    const head = `<a href="#/care${role() === 'user' ? '/buddy' : ''}" class="small">← Back</a><h1>🤝 ${esc(T.label)}</h1><p class="small">${esc(pretty(r.status))} · ${r.mode === 'IN_PERSON' ? 'in person' : 'by phone'} · ${esc(r.language)} · ${esc(fmtTime(r.slotAt))}</p>`;
    const steps = `<details class="card"><summary>What to know</summary><ul class="small">${T.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ul></details>`;
    if (r.role === 'her') return shell(`${head}
      ${r.status === 'REQUESTED' ? `<p class="card">${r.alertedCount ? `${r.alertedCount} trained buddy(s) asked. You'll be told when one accepts.` : 'No trained buddy is free near you yet — our operators will follow up.'}</p>` : ''}
      ${r.buddy ? `<section class="card"><h2>Your buddy: ${esc(r.buddy.name)}</h2>${r.buddy.rating ? `<p class="small">${esc(r.buddy.rating)}★</p>` : ''}${r.status === 'MATCHED' ? `${msgs(r.messages, 'her')}${msgForm('buddy', r.id)}<button class="btn btn-primary" data-act="buddy-done" data-id="${esc(r.id)}">Mark as done</button>` : ''}</section>` : ''}
      ${r.status === 'DONE' && !r.rating ? `<form class="card form" data-form="buddy-rate" data-id="${esc(r.id)}"><h2>How was your buddy?</h2><label>Stars<select name="stars"><option>5</option><option>4</option><option>3</option><option>2</option><option>1</option></select></label><label class="check"><input type="checkbox" name="feltUnsafe"> I felt unsafe with this buddy (confidential — the trust team reviews it)</label><label>Comment<input name="comment" maxlength="300"></label><button class="btn btn-primary">Send</button></form>` : ''}
      ${steps}
      ${['REQUESTED', 'MATCHED'].includes(r.status) ? `<button class="btn btn-ghost" data-act="buddy-cancel" data-id="${esc(r.id)}">Cancel request</button>` : ''}`);
    if (r.role === 'alerted') return shell(`${head}<div class="card"><p><strong>${esc(r.herName)}</strong> would like a buddy${r.distanceKm != null ? ` (about ${esc(r.distanceKm)} km away)` : ''}.</p>
      ${r.taken ? '<p>Another buddy took it. Thank you.</p>' : r.status === 'REQUESTED' ? `<button class="btn btn-primary btn-lg" data-act="buddy-accept" data-id="${esc(r.id)}">I'll be her buddy</button>` : ''}</div>${steps}
      <p class="small">Meet only at the office itself or a public place — never at a home. Never take her statement or speak for her.</p>`);
    return shell(`${head}
      <section class="card"><h2>${esc(r.herName)}</h2>${r.meetPlace ? `<p>Meet at: <b>${esc(r.meetPlace)}</b></p>` : ''}${r.note ? `<p class="small">“${esc(r.note)}”</p>` : ''}
      ${r.status === 'MATCHED' ? `${msgs(r.messages, 'buddy')}${msgForm('buddy', r.id)}<div class="row"><button class="btn btn-primary" data-act="buddy-done" data-id="${esc(r.id)}">Mark as done</button><button class="btn btn-ghost" data-act="buddy-cancel" data-id="${esc(r.id)}">I can't make it</button></div>` : ''}</section>${steps}`);
  }

  // ---------------- badge application (registration and later) ----------------
  function badgeForm(prof) {
    const app = prof?.badgeApplication;
    const has = (k) => (prof?.skills || []).includes(k);
    // Always one element here, so re-rendering never shifts the tick boxes below it.
    const status = `<div class="badge-status">${app?.status === 'PENDING' ? '<p class="alert alert-info">Your application is waiting — the admin confirms it on your video call.</p>'
      : app?.status === 'REVIEWED' ? `<p class="small">Last reviewed ${esc(fmtTime(app.reviewedAt))}.</p>` : ''}</div>`;
    const types = app?.buddyTypes || prof?.buddyTypes || [];
    return `<form class="card form" data-form="badge-apply">
      <h2>🏅 How else can you help?</h2>
      <p class="small">Optional. Tick what applies — the admin checks it with a few questions on your video verification call, and only confirmed items become badges.</p>
      ${status}
      <label>Gender (women can ask for women volunteers)<select name="gender"><option value="">Choose…</option>${['female', 'male', 'other'].map((g) => `<option value="${g}" ${prof?.gender === g ? 'selected' : ''}>${g[0].toUpperCase() + g.slice(1)}</option>`).join('')}</select></label>
      <fieldset><legend>💊 Pharmacy</legend>
        <label class="check"><input type="checkbox" name="worksPharmacy" ${app?.worksAtPharmacy ? 'checked' : ''}> I work at a pharmacy that is open 24 hours, 7 days</label>
        <label>Pharmacy name<input name="phName" maxlength="80"></label>
        <label>Address<input name="phAddress" maxlength="160"></label>
        <label>Pharmacy phone<input name="phPhone" maxlength="20" inputmode="tel"></label>
        <button type="button" class="btn btn-secondary btn-sm" data-act="badge-here">📍 I am at the pharmacy now</button>
        <label>…or paste a Google Maps link / "lat, lng"<input name="phMap"></label>
        <input type="hidden" name="phLat"><input type="hidden" name="phLng">
        <p class="small" id="badge-loc">Location not set.</p>
        <p class="small">If confirmed, your pharmacy becomes a Safe Spot where women can wait safely.</p>
      </fieldset>
      <fieldset><legend>🫂 Safe Wait</legend>
        <label class="check"><input type="checkbox" name="safeWait" ${app?.safeWait || has('SAFE_WAIT') ? 'checked' : ''}> I can stay with a woman waiting alone (on chat or in person) until her ride comes</label></fieldset>
      <fieldset><legend>🤝 Report with a Buddy — I know how to help a woman with:</legend>
        ${Object.entries(BUDDY_SKILL_LABELS).map(([k, l]) => `<label class="check"><input type="checkbox" name="bt_${k}" ${types.includes(k) ? 'checked' : ''}> ${esc(l)}</label>`).join('')}</fieldset>
      <button class="btn btn-primary">${app ? 'Update my application' : 'Send'}</button>
    </form>`;
  }

  // ---------------- hub ----------------
  async function viewHub() {
    if (role() === 'volunteer') return viewCareVol();
    let w = null; try { w = (await api().req('GET', '/care/wait')).wait; } catch {}
    return shell(`<h1>Safety when you're out</h1>
      ${w?.status === 'ACTIVE' ? '<a class="alert alert-info alert-link" href="#/care/wait">🫂 Your Safe Wait is running — tap to open</a>' : ''}
      <section class="tool-grid">
        <a class="tool" href="#/care/spots">💊<span>Safe Spots (24×7 pharmacies)</span></a>
        <a class="tool" href="#/care/wait">🫂<span>Safe Wait</span></a>
        <a class="tool" href="#/care/buddy">🤝<span>Report with a Buddy</span></a>
      </section>`);
  }

  // ---------------- actions ----------------
  const reload = () => render();
  const parseLL = (v) => { const t = decodeURIComponent(String(v || '')); const d = t.match(/!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/) || t.match(/(-?\d{1,2}\.\d{3,})\s*,\s*(-?\d{1,3}\.\d{3,})/); return d ? { lat: Number(d[1]), lng: Number(d[2]) } : null; };
  const actions = {
    async 'badge-here'(el) { const f = el.closest('form'); try { const p = await here(); f.phLat.value = p.lat; f.phLng.value = p.lng; document.getElementById('badge-loc').textContent = `📍 Set to where you are now (±${Math.round(p.accuracyM || 0)} m).`; } catch (e) { quiet(e); } },
    async 'spot-flag'(el) {
      try {
        const d = await ask('Report a problem', `<label>What happened?<select name="reason"><option value="CLOSED">It was closed</option><option value="REFUSED_HELP">They refused to help</option><option value="NOT_24X7">Not open 24×7</option><option value="WRONG_LOCATION">Wrong location</option><option value="OTHER">Other</option></select></label>`, 'Report');
        if (!d) return;
        await api().req('POST', `/care/spots/${el.dataset.id}/flag`, { reason: d.reason });
        toast('Thank you — we will recheck it', 'ok'); reload();
      } catch (e) { quiet(e); }
    },
    async 'wait-safe'(el) {
      try { const d = await ask('Your ride is here?', '<label>Vehicle number (optional)<input name="vehicle" maxlength="20" autocapitalize="characters"></label>', "Yes, I'm safe"); if (!d) return; await api().req('POST', `/care/wait/${el.dataset.id}/end`, { safe: true, vehicle: d.vehicle }); toast('Safe travels 💚', 'ok'); reload(); } catch (e) { quiet(e); }
    },
    async 'wait-extend'(el) { try { await api().req('POST', `/care/wait/${el.dataset.id}/extend`, { minutes: 15 }); toast('15 more minutes', 'ok'); reload(); } catch (e) { quiet(e); } },
    async 'wait-accept'(el) { try { await api().req('POST', `/care/wait/${el.dataset.id}/accept`, {}); toast('Thank you — open the chat and call her', 'ok'); reload(); } catch (e) { quiet(e); } },
    async 'wait-leave'(el) { try { const d = await ask('Leave this Safe Wait?', '<p>She will be told, and another volunteer will be asked.</p><label>Reason<input name="reason" maxlength="120"></label>', 'Leave'); if (!d) return; await api().req('POST', `/care/wait/${el.dataset.id}/leave`, d); go('#/care'); } catch (e) { quiet(e); } },
    async 'buddy-accept'(el) { try { await api().req('POST', `/care/buddy/${el.dataset.id}/accept`, {}); toast('Thank you — message her to plan', 'ok'); reload(); } catch (e) { quiet(e); } },
    async 'buddy-done'(el) { try { await api().req('POST', `/care/buddy/${el.dataset.id}/update`, { action: 'DONE' }); reload(); } catch (e) { quiet(e); } },
    async 'buddy-cancel'(el) { try { if (!(await ask('Cancel?', '<p>Are you sure?</p>', 'Yes, cancel'))) return; await api().req('POST', `/care/buddy/${el.dataset.id}/update`, { action: 'CANCEL' }); reload(); } catch (e) { quiet(e); } },
  };
  const busy = (f, on) => { const b = f.querySelector('button:not([type=button])'); if (b) { b.disabled = on; } };
  const forms = {
    async 'spot-new'(f) {
      busy(f, true);
      try {
        const photo = await readPhoto(f.photo); const p = await here();
        await api().req('POST', '/care/spots', { name: f.name.value, address: f.address.value, phone: f.phone.value, is24x7: f.is24x7.checked, ownerName: f.ownerName.value, photo, location: p, myLocation: p });
        toast('Proposed — it goes live once the admin team approves it', 'ok', 5000); reload();
      } catch (e) { quiet(e); } finally { busy(f, false); }
    },
    async 'wait-start'(f) {
      busy(f, true);
      try { const p = await here(); await api().req('POST', '/care/wait', { location: p, minutes: Number(f.minutes.value), mode: f.mode.value, womenOnly: f.womenOnly.checked, waitingFor: f.waitingFor.value }); lastPing = Date.now(); toast('Safe Wait started', 'ok'); reload(); }
      catch (e) { quiet(e); } finally { busy(f, false); }
    },
    async 'care-msg'(f) {
      try { await api().req('POST', `/care/${f.dataset.kind === 'wait' ? 'wait' : 'buddy'}/${f.dataset.id}/message`, { text: f.text.value }); f.reset(); reload(); } catch (e) { quiet(e); }
    },
    async 'buddy-new'(f) {
      busy(f, true);
      try {
        let p = null; if (f.mode.value === 'IN_PERSON') p = await here();
        const r = await api().req('POST', '/care/buddy', { type: f.type.value, mode: f.mode.value, language: f.language.value, slotAt: new Date(f.slotAt.value).toISOString(), womenOnly: f.womenOnly.checked, meetPlace: f.meetPlace.value, note: f.note.value, location: p });
        toast('Request sent to trained buddies', 'ok'); go(`#/care/buddy/${r.request.id}`);
      } catch (e) { quiet(e); } finally { busy(f, false); }
    },
    async 'buddy-rate'(f) { try { await api().req('POST', `/care/buddy/${f.dataset.id}/update`, { action: 'RATE', stars: Number(f.stars.value), feltUnsafe: f.feltUnsafe.checked, comment: f.comment.value }); toast('Thank you', 'ok'); reload(); } catch (e) { quiet(e); } },
    async 'badge-apply'(f) {
      busy(f, true);
      try {
        const buddyTypes = Object.keys(BUDDY_SKILL_LABELS).filter((k) => f['bt_' + k].checked);
        const body = { safeWait: f.safeWait.checked, buddyTypes };
        if (f.gender.value) body.gender = f.gender.value;
        if (f.worksPharmacy.checked) {
          let ll = f.phLat.value ? { lat: Number(f.phLat.value), lng: Number(f.phLng.value) } : parseLL(f.phMap.value);
          if (!ll) throw new Error('Set the pharmacy location: tap "I am at the pharmacy now" or paste a map link');
          body.pharmacy = { name: f.phName.value, address: f.phAddress.value, phone: f.phPhone.value, is24x7: true, ...ll };
        }
        await api().req('POST', '/volunteer/badges', body);
        f.worksPharmacy.checked = !!body.pharmacy;
        toast(body.safeWait || buddyTypes.length || body.pharmacy ? 'Sent — the admin will confirm it on your video call' : 'Saved', 'ok', 5000); reload();
      } catch (e) { quiet(e); } finally { busy(f, false); }
    },
    async 'vol-gender'(f) { try { await api().req('PATCH', '/volunteer/gender', { gender: f.gender.value }); toast('Saved', 'ok'); reload(); } catch (e) { quiet(e); } },
  };
  const changes = { 'buddy-type'(el) { st.buddyType = el.value; render(); } };

  async function afterRender() {
    for (const im of document.querySelectorAll('img[data-care-src]:not([src])')) {
      const path = im.dataset.careSrc;
      try { if (!photos.has(path)) photos.set(path, URL.createObjectURL(await api().blob(path))); im.src = photos.get(path); } catch { im.remove(); }
    }
  }
  async function route(parts) {
    const [, a, id] = parts;
    if (a === 'spots') return viewSpots();
    if (a === 'wait') return role() === 'user' ? viewWaitHer() : viewWaitVol(id);
    if (a === 'buddy') return id ? viewBuddy(id) : role() === 'user' ? viewBuddyHer() : viewCareVol();
    return viewHub();
  }
  return { route, actions, forms, changes, afterRender, badgeForm };
}
