// Community screens: programs & events (free or paid), Money-Hunt (volunteer + admin),
// offers & promotions, sponsors, partner submissions, Discord link, admin community tab.
import { readPhoto, BADGE_QUESTIONS, BUDDY_SKILL_LABELS } from './care-ui.js?v=my1v4z1j';

export function initCommunity(c) {
  const { st, esc, toast, modal, showErr, go, render, geo, shell, pretty } = c;
  const fmtTime = (iso) => (iso ? new Date(iso).toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '—');
  const api = () => st.api;
  const role = () => st.me?.role;
  const quiet = (e) => { if (!e?.quiet) showErr(e); };
  const ask = async (title, body, label = 'Confirm') => { const r = await modal({ title, body, actions: [{ id: 'go', label, kind: 'primary' }, { id: 'no', label: 'Cancel' }] }); return r.id === 'go' ? (r.data || {}) : null; };
  const rupees = (n) => '₹' + Number(n || 0).toLocaleString('en-IN');
  const AUD = { WOMEN: 'Women', VOLUNTEERS: 'Volunteers', BOTH: 'Women & volunteers' };
  const localInput = (iso) => new Date(Date.parse(iso) - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);

  // ---------------- Discord card (volunteer screen) ----------------
  async function discordCard() {
    try {
      const r = await api().req('GET', '/community/volunteer');
      if (!r.discordUrl && !r.telegramUrl) return '';
      return `<section class="card community-card"><h2>💬 Join the volunteer community</h2>
        <p class="small">${r.telegramUrl ? 'Join our <b>Telegram channel</b> for announcements, training reminders and Money-Hunt news. ' : ''}${r.discordUrl ? 'Meet other verified volunteers on <b>Discord</b>: training tips and meets. ' : 'Once you are verified, you can also join the volunteer Discord. '}Never share any woman's name, location, photo or incident there.</p>
        <div class="row">${r.telegramUrl ? `<a class="btn btn-primary" href="${esc(r.telegramUrl)}" target="_blank" rel="noopener">✈️ Join Telegram</a>` : ''}${r.discordUrl ? `<a class="btn btn-secondary" href="${esc(r.discordUrl)}" target="_blank" rel="noopener">Open Discord</a>` : ''}</div></section>`;
    } catch { return ''; }
  }
  const volunteerLinks = () => `<nav class="tool-grid community-links" aria-label="Community">
      <a class="tool" href="#/care">💜<span>Care requests</span></a>
      <a class="tool" href="#/programs">📅<span>Programs & paid tasks</span></a>
      <a class="tool" href="#/moneyhunt">🏆<span>Money-Hunt</span></a>
      <a class="tool" href="#/offers">🎁<span>Offers</span></a></nav>`;

  // ---------------- Programs ----------------
  const progCard = (p) => `<article class="card program">
      <div class="row space"><strong>${esc(p.title)}</strong>${p.reward ? `<span class="badge badge-ok">${rupees(p.reward.amount)} reward</span>` : ''}</div>
      <div class="small">${esc(fmtTime(p.startsAt))} · ${p.mode === 'VIRTUAL' ? 'Online' : esc(p.venue?.label || 'In person')} · ${esc(AUD[p.audience])}${p.capacity ? ` · ${p.going}/${p.capacity} going` : ''}${p.status === 'CANCELLED' ? ' · <b>cancelled</b>' : ''}</div>
      ${p.description ? `<p>${esc(p.description)}</p>` : ''}
      ${p.reward?.task ? `<p class="small"><b>Task:</b> ${esc(p.reward.task)}</p>` : ''}
      ${p.mode === 'IN_PERSON' && p.venue?.lat ? `<a class="small" href="https://www.google.com/maps/dir/?api=1&destination=${p.venue.lat},${p.venue.lng}" target="_blank" rel="noopener">🧭 Directions</a>` : ''}
      ${p.link ? `<p><a class="btn btn-primary btn-sm" href="${esc(p.link)}" target="_blank" rel="noopener">Join online</a></p>` : p.mode === 'VIRTUAL' && p.myRsvp ? `<p class="small">The joining link appears here 30 minutes before the start.</p>` : ''}
      ${p.status === 'PUBLISHED' && p.rsvp ? (p.myRsvp ? `<p class="small">You: <b>${esc(pretty(p.myRsvp.status))}</b>${p.myRsvp.payRef ? ` · paid, ref ${esc(p.myRsvp.payRef)}` : ''}${p.myRsvp.reason ? ` · ${esc(p.myRsvp.reason)}` : ''}</p>
        ${p.reward && ['GOING', 'ATTENDED', 'REJECTED', 'SUBMITTED'].includes(p.myRsvp.status) ? `<form class="form" data-form="prog-submit" data-id="${esc(p.id)}">${p.reward.formUrl ? `<a class="btn btn-secondary btn-sm" href="${esc(p.reward.formUrl)}" target="_blank" rel="noopener">Open the feedback form</a>` : ''}<label>What you did (or the form confirmation)<input name="note" maxlength="1000" value="${esc(p.myRsvp.note)}" required></label><button class="btn btn-primary btn-sm">${p.myRsvp.status === 'SUBMITTED' ? 'Update submission' : 'Submit task'}</button></form>` : ''}
        ${['GOING'].includes(p.myRsvp.status) ? `<button class="btn btn-ghost btn-sm" data-act="prog-rsvp" data-id="${esc(p.id)}" data-going="0">Cancel my place</button>` : ''}`
        : p.full ? '<p class="small">Full</p>' : `<button class="btn btn-primary btn-sm" data-act="prog-rsvp" data-id="${esc(p.id)}" data-going="1">${p.reward ? 'Join this task' : "I'll attend"}</button>`) : ''}
    </article>`;
  async function viewPrograms() {
    let items = [], earn = null;
    try { items = (await api().req('GET', '/programs')).items; } catch (e) { showErr(e); }
    try { earn = await api().req('GET', '/me/earnings'); } catch {}
    return shell(`<h1>📅 Programs & events</h1>
      <p class="lead">${role() === 'volunteer' ? 'Meets, trainings and paid tasks for verified volunteers.' : 'Safety awareness sessions and paid feedback tasks for women.'}</p>
      ${items.length ? items.map(progCard).join('') : '<p class="card">No programs right now. We will notify you when one is announced.</p>'}
      ${earn?.items?.length ? `<section class="card"><h2>Your earnings</h2><p><b>${rupees(earn.totalPaid)}</b> paid so far</p><ul class="small">${earn.items.map((i) => `<li>${esc(i.title)} — ${rupees(i.amount)} · ${esc(pretty(i.status))}</li>`).join('')}</ul>
        <p class="small">Earnings come from programs that bring Beti Bachao revenue (like app testing) and from Money-Hunt sponsors. They are not a salary.</p></section>` : ''}`);
  }

  // ---------------- Money-Hunt (volunteer) ----------------
  const RULES = [
    'A Money-Hunt is a surprise drill. The admin goes to a place and raises an SOS that looks exactly like a real one.',
    'Respond as you would to any SOS — safely, following the traffic rules. You will not know it is a drill until you arrive.',
    'When you arrive, the admin confirms you in person and the app tells you it was a drill.',
    'The first volunteer to arrive wins the prize. Volunteers who arrive within 2 minutes of the first share it equally.',
    'A real SOS nearby always cancels a drill at once.',
    'Sponsors pay winners directly (UPI or bank). Beti Bachao never holds the money.',
    'Your name is shown publicly only as you choose: first name and district by default.',
  ];
  async function viewMoneyHunt() {
    let r = null; try { r = await api().req('GET', '/moneyhunt'); } catch (e) { return shell(`<h1>🏆 Money-Hunt</h1><p class="card">${esc(e.message)}</p>`); }
    return shell(`<h1>🏆 Money-Hunt</h1>
      <p class="lead">Surprise drills that keep our response sharp — with real prizes from sponsors.</p>
      <section class="card"><h2>Rules</h2><ol class="small">${RULES.map((x) => `<li>${esc(x)}</li>`).join('')}</ol></section>
      ${r.mine.length ? `<h2>Your Money-Hunts</h2>${r.mine.map((m) => `<article class="card"><div class="row space"><strong>${esc(fmtTime(m.at))}${m.sponsor ? ' · ' + esc(m.sponsor) : ''}</strong>${m.won ? `<span class="badge badge-ok">Won ${rupees(m.amount)}</span>` : `<span class="badge">${esc(pretty(m.status))}</span>`}</div>
        ${m.won ? `<p class="small">Payment: <b>${esc(pretty(m.payStatus))}</b></p>
          ${m.payStatus === 'PAID' ? `<button class="btn btn-primary btn-sm" data-act="hunt-received" data-id="${esc(m.huntId)}">I received it</button>` : ''}
          <form class="form" data-form="hunt-consent" data-id="${esc(m.huntId)}"><h3>How should we thank you publicly?</h3>
            <label class="check"><input type="checkbox" name="showFullName" ${m.consent?.showFullName ? 'checked' : ''}> Show my full name (otherwise first name only)</label>
            <label>District<input name="district" maxlength="40" value="${esc(m.consent?.district || '')}"></label>
            <label class="check"><input type="checkbox" name="allowPost" ${m.consent?.allowPost ? 'checked' : ''}> Tag me in a thank-you social media post</label>
            <label>Your social handle (Instagram / X)<input name="socialHandle" maxlength="60" value="${esc(m.consent?.socialHandle || '')}" placeholder="@yourname"></label>
            <button class="btn btn-secondary btn-sm">${m.consent?.decided ? 'Update' : 'Save my choice'}</button></form>` : '<p class="small">Thank you for responding.</p>'}</article>`).join('')}` : ''}
      ${board(r)}`);
  }
  const board = (r) => `<section class="card"><h2>Sponsors</h2>${r.sponsors.length ? `<ul class="sponsor-list">${r.sponsors.map((s) => `<li>${s.hasLogo ? `<img src="${esc(api().base())}/public/sponsors/${esc(s.id)}/logo" alt="" width="40" height="40">` : '🤝'} ${s.website ? `<a href="${esc(s.website)}" target="_blank" rel="noopener">${esc(s.name)}</a>` : esc(s.name)}</li>`).join('')}</ul>` : '<p class="small">Be the first sponsor.</p>'}
      <h2>Winners</h2>${r.winners.length ? `<ul class="small">${r.winners.map((w) => `<li>🏆 <b>${esc(w.name)}</b>${w.district ? ', ' + esc(w.district) : ''} — ${rupees(w.amount)}${w.sponsor ? ' from ' + esc(w.sponsor) : ''} · ${esc(fmtTime(w.date))}${w.paid ? ' · paid ✓' : ''}</li>`).join('')}</ul>` : '<p class="small">No winners yet.</p>'}
      <p class="small">${r.drills} drill(s) held · ${rupees(r.totalPaid)} paid to volunteers by sponsors.</p></section>`;

  // ---------------- Offers & banner ----------------
  const promoCard = (p) => `<article class="card promo" data-promo="${esc(p.id)}">
      <div class="small promo-label">Sponsored${p.affiliate ? ' · Beti Bachao may earn a commission' : ''} · ${esc(p.brand)}</div>
      ${p.images ? `<img class="promo-img" src="${esc(api().base())}/promotions/${esc(p.id)}/image/0" alt="" loading="lazy">` : ''}
      <strong>${esc(p.title)}</strong>${p.text ? `<p>${esc(p.text)}</p>` : ''}
      ${p.coupon ? `<p>Code: <code class="coupon">${esc(p.coupon)}</code> <button class="btn btn-ghost btn-sm" data-act="promo-copy" data-code="${esc(p.coupon)}" data-id="${esc(p.id)}">Copy</button></p>` : ''}
      <div class="row wrap">${p.link ? `<a class="btn btn-primary btn-sm" href="${esc(p.link)}" target="_blank" rel="noopener sponsored" data-promo-click="${esc(p.id)}">Open</a>` : ''}${p.videoUrl ? `<a class="btn btn-secondary btn-sm" href="${esc(p.videoUrl)}" target="_blank" rel="noopener" data-promo-click="${esc(p.id)}">▶ Video</a>` : ''}
      <button class="btn btn-ghost btn-sm" data-act="promo-hide" data-id="${esc(p.id)}">Hide</button></div>
      <div class="small">Valid till ${esc(fmtTime(p.endsAt))}</div></article>`;
  async function viewOffers() {
    let items = [];
    try { items = (await api().req('GET', '/promotions?placement=OFFERS')).items; } catch (e) { showErr(e); }
    return shell(`<h1>🎁 Offers</h1><p class="small">Offers and coupons from brands that support Beti Bachao. Brands never see who you are — only total views and clicks.</p>
      ${items.length ? items.map(promoCard).join('') : '<p class="card">No offers right now.</p>'}`);
  }
  async function banner() {
    if (!['user', 'volunteer'].includes(role())) return '';
    try { const p = (await api().req('GET', '/promotions?placement=BANNER')).items[0]; return p ? `<div class="promo-banner">${promoCard(p)}</div>` : ''; } catch { return ''; }
  }

  // ---------------- landing (website, logged out) ----------------
  function landingSection() {
    if (!st.publicHunt) { fetch(`${api().base()}/public/moneyhunt`).then((r) => r.json()).then((j) => { st.publicHunt = j; if (!st.me) render(); }).catch(() => {}); }
    if (!st.publicPrograms) { fetch(`${api().base()}/public/programs`).then((r) => r.json()).then((j) => { st.publicPrograms = j; if (!st.me && j.items?.length) render(); }).catch(() => {}); }
    const r = st.publicHunt || { sponsors: [], winners: [], drills: 0, totalPaid: 0 };
    const progs = st.publicPrograms?.items || [];
    return `<section class="card landing-hunt"><h2>🏆 Money-Hunt — sponsor a volunteer</h2>
      <p>Volunteers keep Beti Bachao fast. In a Money-Hunt, our team raises a surprise drill SOS somewhere in the city; the volunteers who reach first win a prize paid <b>directly by a sponsor</b>. Every drill proves help arrives — and thanks the people who make it arrive.</p>
      <ul class="small"><li>Sponsors choose the prize and pay winners directly by UPI or bank — Beti Bachao never holds the money.</li><li>Winners and sponsors are thanked publicly here and on social media (winners only with their consent).</li><li>Drills never reach police or families, and a real SOS always cancels a drill.</li></ul>
      <p><a class="btn btn-primary" href="/partners#sponsor">Become a sponsor</a> <a class="btn btn-secondary" href="#/login?as=volunteer">Join as a volunteer</a></p>
      ${board(r)}</section>
      ${progs.length ? `<section class="card"><h2>📅 Upcoming programs</h2><ul>${progs.map((p) => `<li><b>${esc(p.title)}</b> — ${esc(fmtTime(p.startsAt))} · ${p.mode === 'VIRTUAL' ? 'online' : esc(p.venue || '')} · for ${esc(AUD[p.audience].toLowerCase())}${p.reward ? ` · ${rupees(p.reward)} reward` : ''}</li>`).join('')}</ul></section>` : ''}
      <section class="card"><h2>📣 Advertise with us</h2><p>Brands can reach women and volunteers with offers, coupons and promotions — reviewed by our team, never shown on emergency screens. <a href="/partners#advertise">Submit a promotion</a>.</p></section>`;
  }

  // ---------------- admin: community tab ----------------
  const SUBS = [['hunt', 'Money-Hunt'], ['programs', 'Programs'], ['spots', 'Safe Spots'], ['skills', 'Volunteer badges'], ['partners', 'Sponsors & brands'], ['promos', 'Promotions'], ['care', 'Live care'], ['settings', 'Discord']];
  async function adminTab() {
    const sub = st.communitySub || 'hunt';
    let body = '';
    try {
      if (sub === 'hunt') body = await adminHunt();
      else if (sub === 'programs') body = await adminPrograms();
      else if (sub === 'spots') body = await adminSpots();
      else if (sub === 'skills') body = await adminSkills();
      else if (sub === 'partners') body = await adminPartners();
      else if (sub === 'promos') body = await adminPromos();
      else if (sub === 'care') body = await adminCare();
      else body = await adminSettings();
    } catch (e) { body = `<p class="alert alert-danger">${esc(e.message)}</p>`; }
    return `<div class="subtabs" role="tablist">${SUBS.map(([k, l]) => `<button role="tab" class="tab ${k === sub ? 'active' : ''}" aria-selected="${k === sub}" data-act="com-sub" data-sub="${k}">${esc(l)}</button>`).join('')}</div>${body}`;
  }
  async function adminHunt() {
    const [{ items }, sp] = await Promise.all([api().req('GET', '/admin/moneyhunts'), api().req('GET', '/admin/sponsors')]);
    const active = items.find((h) => h.status === 'ACTIVE');
    const sponsors = sp.items.filter((s) => s.status === 'ACTIVE');
    return `${active ? `<section class="card hunt-live"><h2>🔴 Money-Hunt running</h2>
        <p>Prize ${rupees(active.prize)}${active.sponsorName ? ' · ' + esc(active.sponsorName) : ''} · started ${esc(fmtTime(active.startedAt))} · ${active.alerted} volunteer(s) alerted · ends by itself after 30 min</p>
        <p class="small">Volunteers see a real-looking SOS. Police, 112 and family are never contacted. When a volunteer reaches you, confirm them below.</p>
        <table class="table"><thead><tr><th>Volunteer</th><th>Status</th><th>Distance</th><th></th></tr></thead><tbody>${active.responders.map((r) => `<tr><td>${esc(r.name)}</td><td>${esc(pretty(r.status))}</td><td>${r.distanceM != null ? esc(r.distanceM) + ' m' : '—'}</td><td>${r.confirmed ? '✅ confirmed' : `<button class="btn btn-primary btn-sm" data-act="hunt-arrive" data-id="${esc(active.id)}" data-vid="${esc(r.volunteerId)}">Confirm arrival</button>`}</td></tr>`).join('') || '<tr><td colspan="4">Nobody has accepted yet.</td></tr>'}</tbody></table>
        <button class="btn btn-danger" data-act="hunt-end" data-id="${esc(active.id)}">End Money-Hunt and pick winners</button></section>`
      : `<form class="card form" data-form="hunt-start"><h2>Start a Money-Hunt drill</h2>
        <p class="small">Go to the place you chose first. Your phone's location becomes the SOS location. Volunteers will see a normal SOS; nothing goes to police, 112 or anyone's family. A real SOS within 10 km cancels it.</p>
        <label>Prize (₹)<input name="prize" type="number" min="1" required></label>
        <label>Sponsor<select name="sponsorId"><option value="">— none —</option>${sponsors.map((s) => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('')}</select></label>
        <label>Private note (only admins see it)<input name="note" maxlength="200"></label>
        <button class="btn btn-danger">Start Money-Hunt here</button></form>`}
      <h2>Past Money-Hunts</h2>${items.filter((h) => h.status !== 'ACTIVE').map((h) => `<details class="card"><summary>${esc(fmtTime(h.startedAt))} · ${esc(pretty(h.status))} · ${rupees(h.prize)}${h.sponsorName ? ' · ' + esc(h.sponsorName) : ''} · ${h.winners.length} winner(s)</summary>
        <p class="small">${esc(h.endReason || '')} · ${h.arrivals.length} arrival(s) of ${h.alerted} alerted</p>
        ${h.winners.map((w) => `<div class="row wrap"><b>${esc(w.name)}</b> ${rupees(w.amount)} · ${esc(pretty(w.payStatus))}${w.phone ? ` · ${esc(w.phone)}` : ''} · public: ${w.consent.decided ? esc(w.public.name) : 'not decided yet'}
          ${w.payStatus === 'PENDING' ? `<button class="btn btn-secondary btn-sm" data-act="hunt-paid" data-id="${esc(h.id)}" data-vid="${esc(w.volunteerId)}">Mark paid by sponsor</button>` : ''}
          ${w.consent.allowPost ? `<button class="btn btn-ghost btn-sm" data-act="hunt-kit" data-id="${esc(h.id)}" data-vid="${esc(w.volunteerId)}">Social media kit</button>` : ''}</div>`).join('') || '<p class="small">No winners.</p>'}</details>`).join('') || '<p class="small">None yet.</p>'}`;
  }
  async function adminPrograms() {
    const { items } = await api().req('GET', '/programs?past=1');
    const e = items.find((p) => p.id === st.editProgram) || null;
    const v = (k, d = '') => esc(e ? (e[k] ?? d) : d);
    return `<form class="card form grid-2" data-form="prog-save" data-id="${esc(e?.id || '')}"><h2 class="full">${e ? 'Edit program' : 'New program'}</h2>
        <label class="full">Title<input name="title" required maxlength="100" value="${v('title')}" placeholder="e.g. Volunteers Meet — Silver Jubilee College Ground, Kurnool"></label>
        <label class="full">Description<textarea name="description" rows="2" maxlength="1500">${v('description')}</textarea></label>
        <label>For<select name="audience">${Object.entries(AUD).map(([k, l]) => `<option value="${k}" ${e?.audience === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <label>Type<select name="mode"><option value="IN_PERSON" ${e?.mode === 'IN_PERSON' ? 'selected' : ''}>In person</option><option value="VIRTUAL" ${e?.mode === 'VIRTUAL' ? 'selected' : ''}>Virtual</option></select></label>
        <label>Starts<input type="datetime-local" name="startsAt" required value="${e ? localInput(e.startsAt) : ''}"></label>
        <label>Duration (min)<input type="number" name="durationMin" value="${v('durationMin', 60)}"></label>
        <label>Venue (in person)<input name="venueLabel" maxlength="120" value="${esc(e?.venue?.label || '')}"></label>
        <label>Venue map pin (lat, lng)<input name="pin" value="${e?.venue?.lat ? esc(e.venue.lat + ', ' + e.venue.lng) : ''}" placeholder="15.83, 78.04"></label>
        <label class="full">Meeting link (virtual)<input name="link" value="${esc(e?.link || '')}" placeholder="https://meet.google.com/…"></label>
        <label>Capacity (0 = no limit)<input type="number" name="capacity" value="${v('capacity', 0)}"></label>
        <label>Training gives badge<select name="awardsSkill"><option value="">—</option><option value="SAFE_WAIT" ${e?.awardsSkill === 'SAFE_WAIT' ? 'selected' : ''}>Safe Wait</option><option value="BUDDY" ${e?.awardsSkill === 'BUDDY' ? 'selected' : ''}>Reporting buddy</option></select></label>
        <h3 class="full">Paid task (optional)</h3>
        <label>Reward per person (₹)<input type="number" name="rewardAmount" min="0" value="${esc(e?.reward?.amount || '')}" placeholder="250"></label>
        <label>Feedback form link<input name="formUrl" value="${esc(e?.reward?.formUrl || '')}"></label>
        <label class="full">Task<input name="rewardTask" maxlength="300" value="${esc(e?.reward?.task || '')}" placeholder="Test the app and fill the feedback form"></label>
        <div class="full row"><button class="btn btn-primary">${e ? 'Save' : 'Publish program'}</button>${e ? '<button type="button" class="btn btn-ghost" data-act="prog-new">New instead</button>' : ''}</div></form>
      ${items.map((p) => `<details class="card"><summary><b>${esc(p.title)}</b> · ${esc(fmtTime(p.startsAt))} · ${esc(AUD[p.audience])} · ${esc(pretty(p.status))} · ${p.going} going${p.reward ? ' · ' + rupees(p.reward.amount) : ''}</summary>
        <div class="row"><button class="btn btn-secondary btn-sm" data-act="prog-edit" data-id="${esc(p.id)}">Edit</button>${p.status === 'PUBLISHED' ? `<button class="btn btn-ghost btn-sm" data-act="prog-cancel" data-id="${esc(p.id)}">Cancel program</button>` : ''}</div>
        <table class="table"><thead><tr><th>Name</th><th>Role</th><th>Status</th><th>Submission</th><th></th></tr></thead><tbody>${(p.rsvps || []).map((r) => `<tr><td>${esc(r.name)}</td><td>${esc(r.role)}</td><td>${esc(pretty(r.status))}${r.payRef ? ' · ' + esc(r.payRef) : ''}</td><td class="small">${esc(r.note || '')}</td><td class="row wrap">
          ${['GOING'].includes(r.status) ? `<button class="btn btn-ghost btn-sm" data-act="prog-part" data-id="${esc(p.id)}" data-uid="${esc(r.userId)}" data-a="ATTENDED">Attended</button>` : ''}
          ${p.reward && ['SUBMITTED', 'ATTENDED', 'GOING'].includes(r.status) ? `<button class="btn btn-primary btn-sm" data-act="prog-part" data-id="${esc(p.id)}" data-uid="${esc(r.userId)}" data-a="APPROVE">Approve</button><button class="btn btn-ghost btn-sm" data-act="prog-part" data-id="${esc(p.id)}" data-uid="${esc(r.userId)}" data-a="REJECT">Reject</button>` : ''}
          ${r.status === 'APPROVED' ? `<button class="btn btn-secondary btn-sm" data-act="prog-part" data-id="${esc(p.id)}" data-uid="${esc(r.userId)}" data-a="PAID">Mark paid</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="5">No sign-ups yet.</td></tr>'}</tbody></table></details>`).join('')}`;
  }
  async function adminSpots() {
    const { items } = await api().req('GET', '/care/spots');
    return `<form class="card form grid-2" data-form="spot-admin-add"><h2 class="full">Add a 24×7 pharmacy</h2>
        <label>Name<input name="name" required></label><label>Phone<input name="phone"></label>
        <label class="full">Address<input name="address"></label>
        <label>Map pin (lat, lng)<input name="pin" required placeholder="15.8281, 78.0373"></label><label>Owner who agreed<input name="ownerName"></label>
        <label class="check full"><input type="checkbox" name="is24x7" required> Open 24 hours, 7 days</label>
        <p class="small full">Your approval is the verification: a pharmacy you add here is shown to women at once. Pharmacies proposed by volunteers wait below for your approval.</p>
        <button class="btn btn-primary">Add</button></form>
      <form class="card form" data-form="spot-import"><h2>Import CSV</h2><p class="small">Columns: name,address,lat,lng,phone,ownerName,is24x7</p><textarea name="csv" rows="4" placeholder="name,address,lat,lng,phone,ownerName,is24x7"></textarea><button class="btn btn-secondary">Import</button></form>
      <table class="table"><thead><tr><th>Pharmacy</th><th>Status</th><th>Proposed by</th><th>Flags</th><th></th></tr></thead><tbody>${items.map((s) => `<tr><td><b>${esc(s.name)}</b><div class="small">${esc(s.address || '')}${s.ownerName ? ' · owner ' + esc(s.ownerName) : ''}</div></td><td>${esc(pretty(s.status))}</td><td>${esc(s.proposedBy || '')}</td><td>${s.flags}${s.flagReasons?.length ? ' (' + esc(s.flagReasons.join(', ')) + ')' : ''}</td><td class="row wrap">
        ${!s.adminApproved || s.status === 'NEEDS_RECHECK' ? `<button class="btn btn-primary btn-sm" data-act="spot-admin" data-id="${esc(s.id)}" data-a="APPROVE">Approve — verified</button>` : `<button class="btn btn-ghost btn-sm" data-act="spot-admin" data-id="${esc(s.id)}" data-a="UNAPPROVE">Withdraw approval</button>`}
        ${s.status === 'HIDDEN' ? `<button class="btn btn-ghost btn-sm" data-act="spot-admin" data-id="${esc(s.id)}" data-a="RESTORE">Restore</button>` : `<button class="btn btn-ghost btn-sm" data-act="spot-admin" data-id="${esc(s.id)}" data-a="HIDE">Hide</button>`}</td></tr>`).join('') || '<tr><td colspan="5">No Safe Spots yet.</td></tr>'}</tbody></table>`;
  }
  async function adminSkills() {
    const { items } = await api().req('GET', '/admin/volunteer-skills');
    const apps = items.filter((v) => v.application?.status === 'PENDING');
    const qs = (k) => `<ul class="small badge-qs">${BADGE_QUESTIONS[k].map(([q, a]) => `<li>${esc(q)} <span class="muted">— good answer: ${esc(a)}</span></li>`).join('')}</ul>`;
    const appCard = (v) => { const a = v.application; return `<form class="card form" data-form="badge-confirm" data-id="${esc(v.id)}">
        <div class="row space"><strong>${esc(v.name)}</strong><span class="badge">${esc(pretty(v.verificationStatus))}</span></div>
        <p class="small">${v.phone ? esc(v.phone) + ' · ' : ''}applied ${esc(fmtTime(a.at))}. Ask these on the video call, then tick only what they answered well.</p>
        <label>Gender<select name="gender">${['female', 'male', 'other'].map((g) => `<option ${v.gender === g ? 'selected' : ''}>${g}</option>`).join('')}</select></label>
        ${a.pharmacy ? `<fieldset><legend>💊 Works at a 24×7 pharmacy</legend><p><b>${esc(a.pharmacy.name)}</b> · ${esc(a.pharmacy.address || '')}${a.pharmacy.phone ? ' · ' + esc(a.pharmacy.phone) : ''} · <a href="https://maps.google.com/?q=${a.pharmacy.lat},${a.pharmacy.lng}" target="_blank" rel="noopener">map</a></p>${qs('PHARMACY')}
          <label>Owner / manager who agreed<input name="ownerName" maxlength="60"></label>
          <label class="check"><input type="checkbox" name="pharmacy"> Confirmed — make it a Safe Spot</label></fieldset>` : ''}
        ${a.safeWait ? `<fieldset><legend>🫂 Safe Wait</legend>${qs('SAFE_WAIT')}<label class="check"><input type="checkbox" name="safeWait"> Confirmed — give the Safe Wait badge</label></fieldset>` : ''}
        ${a.buddyTypes.length ? `<fieldset><legend>🤝 Report with a Buddy</legend>${a.buddyTypes.map((k) => `<p class="small"><b>${esc(BUDDY_SKILL_LABELS[k])}</b></p>${qs(k)}<label class="check"><input type="checkbox" name="bt_${k}"> Confirmed — ${esc(BUDDY_SKILL_LABELS[k])}</label>`).join('')}</fieldset>` : ''}
        <label>Note (optional)<input name="note" maxlength="300"></label>
        <button class="btn btn-primary">Save confirmation</button></form>`; };
    return `<h2>Badge applications to confirm (${apps.length})</h2>
      <p class="small">Volunteers tick these when they register (or later from Care requests). Ask the questions on the video verification call. Only what you confirm becomes a badge; buddies only get request types you confirmed.</p>
      ${apps.map(appCard).join('') || '<p class="small">None waiting.</p>'}
      <h2>All volunteers</h2>
      <p class="small">A badge is removed automatically when a woman reports feeling unsafe with that volunteer — review before giving it back.</p>
      <div class="tbl-wrap"><table class="table"><thead><tr><th>Volunteer</th><th>Gender</th><th>Safe Wait</th><th>Buddy</th><th>Track record</th></tr></thead><tbody>${items.filter((v) => v.verificationStatus === 'VERIFIED').map((v) => `<tr><td>${esc(v.name)}<div class="small">${esc(v.area || '')}</div>${v.record.badgesRemovedAt ? `<div class="small danger-text">badges removed ${esc(fmtTime(v.record.badgesRemovedAt))}</div>` : ''}</td>
        <td><select data-change="skill-gender" data-id="${esc(v.id)}"><option value="">—</option>${['female', 'male', 'other'].map((g) => `<option ${v.gender === g ? 'selected' : ''}>${g}</option>`).join('')}</select></td>
        ${['SAFE_WAIT', 'BUDDY'].map((k) => `<td><input type="checkbox" aria-label="${k}" data-change="skill-toggle" data-id="${esc(v.id)}" data-skill="${k}" ${v.skills.includes(k) ? 'checked' : ''}>${k === 'BUDDY' && v.buddyTypes?.length ? `<div class="small">${v.buddyTypes.map((t) => esc(BUDDY_SKILL_LABELS[t].split(' ')[0])).join(', ')}</div>` : ''}</td>`).join('')}
        <td class="small">${v.record.safeWaits} Safe Wait(s)${v.record.leftEarly ? `, left early ${v.record.leftEarly}×` : ''} · ${v.record.buddyDone} buddy visit(s)${v.record.buddyRating != null ? ` · ${v.record.buddyRating}★` : ''}${v.record.feltUnsafe ? ` · <b class="danger-text">${v.record.feltUnsafe} felt unsafe</b>` : ''}</td></tr>`).join('') || '<tr><td colspan="5">No verified volunteers yet.</td></tr>'}</tbody></table></div>`;
  }
  async function adminPartners() {
    const [{ items }, sp] = await Promise.all([api().req('GET', '/admin/submissions'), api().req('GET', '/admin/sponsors')]);
    const pending = items.filter((s) => ['PENDING', 'CHANGES'].includes(s.status));
    const row = (s) => `<article class="card"><div class="row space"><strong>${s.kind === 'SPONSOR' ? '🤝 Sponsor' : '📣 Brand'} · ${esc(s.contact.company)}</strong><span class="badge">${esc(s.ref)} · ${esc(pretty(s.status))}</span></div>
      <p class="small">Contact: ${esc(s.contact.person)} · <a href="mailto:${esc(s.contact.email)}">${esc(s.contact.email)}</a> · <a href="tel:${esc(s.contact.phone)}">${esc(s.contact.phone)}</a>${s.contact.website ? ` · <a href="${esc(s.contact.website)}" target="_blank" rel="noopener">website</a>` : ''}${s.contact.gst ? ' · GST ' + esc(s.contact.gst) : ''}</p>
      ${s.kind === 'SPONSOR' ? `<p>Pledge: <b>${rupees(s.data.pledge)}</b>${s.data.socialHandle ? ' · ' + esc(s.data.socialHandle) : ''}</p>${s.data.message ? `<p class="small">${esc(s.data.message)}</p>` : ''}`
        : `<p><b>${esc(s.data.title)}</b> · ${esc(pretty(s.data.promoKind))} · ${esc(pretty(s.data.category))} · for ${esc(AUD[s.data.audience])} · ${esc(pretty(s.data.placement))} · ${esc(fmtTime(s.data.startsAt))} → ${esc(fmtTime(s.data.endsAt))} · budget ${rupees(s.data.budget)}</p><p class="small">${esc(s.data.text)}</p><p class="small">${s.data.link ? `Link: ${esc(s.data.link)}` : ''}${s.data.coupon ? ` · code ${esc(s.data.coupon)}` : ''}${s.data.videoUrl ? ` · video ${esc(s.data.videoUrl)}` : ''} · ${s.data.imageKeys.length} image(s)</p>`}
      ${['PENDING', 'CHANGES'].includes(s.status) ? `<div class="row"><button class="btn btn-primary btn-sm" data-act="sub-review" data-id="${esc(s.id)}" data-a="APPROVE">Approve</button><button class="btn btn-secondary btn-sm" data-act="sub-review" data-id="${esc(s.id)}" data-a="CHANGES">Ask for changes</button><button class="btn btn-ghost btn-sm" data-act="sub-review" data-id="${esc(s.id)}" data-a="REJECT">Reject</button></div>` : s.reason ? `<p class="small">${esc(s.reason)}</p>` : ''}</article>`;
    return `<h2>Waiting for review (${pending.length})</h2>${pending.map(row).join('') || '<p class="small">Nothing waiting. Companies submit from the website page /partners.</p>'}
      <h2>Sponsors</h2><form class="card form grid-2" data-form="sponsor-add"><label>Name<input name="name" required></label><label>Pledged (₹)<input type="number" name="pledged"></label><label>Website<input name="website"></label><label>Social handle<input name="socialHandle"></label><label>Contact person<input name="contactName"></label><label>Phone<input name="phone"></label><label>Email<input name="email"></label><label>Logo<input type="file" name="logo" accept="image/*"></label><button class="btn btn-secondary">Add sponsor</button></form>
      <ul>${sp.items.map((s) => `<li><b>${esc(s.name)}</b> · ${esc(pretty(s.status))}${s.pledged ? ' · pledged ' + rupees(s.pledged) : ''}${s.contact?.phone ? ' · ' + esc(s.contact.phone) : ''}</li>`).join('') || '<li>No sponsors yet.</li>'}</ul>
      <details class="card"><summary>All submissions (${items.length})</summary>${items.filter((s) => !['PENDING', 'CHANGES'].includes(s.status)).map(row).join('')}</details>`;
  }
  async function adminPromos() {
    const { items } = await api().req('GET', '/admin/promotions');
    return `<form class="card form grid-2" data-form="promo-add"><h2 class="full">New offer / ad / affiliate</h2>
        <label>Type<select name="kind"><option value="OFFER">Offer / coupon</option><option value="AD">Ad / promotion</option><option value="AFFILIATE">Affiliate link</option></select></label>
        <label>Brand<input name="brandName" required></label>
        <label class="full">Title<input name="title" required maxlength="80"></label>
        <label class="full">Text<textarea name="text" rows="2" maxlength="600"></textarea></label>
        <label>Link<input name="link"></label><label>Coupon code<input name="coupon"></label>
        <label>Video (YouTube/Vimeo)<input name="videoUrl"></label>
        <label>Category<select name="category">${['FOOD', 'FASHION', 'HEALTH', 'EDUCATION', 'TRAVEL', 'ELECTRONICS', 'SAFETY_PRODUCTS', 'SERVICES', 'FINANCE', 'OTHER'].map((k) => `<option value="${k}">${esc(pretty(k))}</option>`).join('')}</select></label>
        <label>Show to<select name="audience">${Object.entries(AUD).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></label>
        <label>Where<select name="placement"><option value="OFFERS">Offers section</option><option value="BANNER">Profile banner</option></select></label>
        <label>Starts<input type="datetime-local" name="startsAt" required></label><label>Ends<input type="datetime-local" name="endsAt" required></label>
        <label>Image<input type="file" name="image" accept="image/*"></label>
        <label>Billing<select name="billing"><option value="QUOTED">Not paid yet</option><option value="PAID">Paid / free</option></select></label>
        <p class="small full">Never shown on SOS, Safe Wait, Safe Spots, Khoj or any emergency screen. Always labelled "Sponsored".</p>
        <button class="btn btn-primary">Save promotion</button></form>
      <table class="table"><thead><tr><th>Promotion</th><th>For</th><th>Status</th><th>Billing</th><th>Views / clicks</th><th></th></tr></thead><tbody>${items.map((p) => `<tr><td><b>${esc(p.title)}</b><div class="small">${esc(p.brand?.name || '')} · ${esc(pretty(p.kind))} · ${esc(pretty(p.placement))}${p.submissionRef ? ' · ' + esc(p.submissionRef) : ''}</div><div class="small">${esc(fmtTime(p.startsAt))} → ${esc(fmtTime(p.endsAt))}</div></td>
        <td>${esc(AUD[p.audience])}</td><td>${p.live ? '<span class="badge badge-ok">LIVE</span>' : esc(pretty(p.status))}</td><td>${esc(pretty(p.billing.status))}${p.billing.invoice ? ' · ' + esc(p.billing.invoice) : ''}${p.billing.amount ? ' · ' + rupees(p.billing.amount) : ''}</td><td>${p.views} / ${p.clicks}</td>
        <td class="row wrap">${p.billing.status !== 'PAID' ? `<button class="btn btn-secondary btn-sm" data-act="promo-act" data-id="${esc(p.id)}" data-a="PAID">Mark paid</button>` : ''}${p.status === 'APPROVED' ? `<button class="btn btn-ghost btn-sm" data-act="promo-act" data-id="${esc(p.id)}" data-a="PAUSE">Pause</button>` : p.status === 'PAUSED' ? `<button class="btn btn-ghost btn-sm" data-act="promo-act" data-id="${esc(p.id)}" data-a="RESUME">Resume</button>` : ''}${p.status !== 'ENDED' ? `<button class="btn btn-ghost btn-sm" data-act="promo-act" data-id="${esc(p.id)}" data-a="END">End</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="6">No promotions yet.</td></tr>'}</tbody></table>`;
  }
  async function adminCare() {
    const r = await api().req('GET', '/care/overview');
    return `<h2>Safe Waits (last 24 h)</h2>${r.waits.map((w) => `<div class="card"><b>${esc(w.herName)}</b>${w.herPhone ? ` · <a href="tel:${esc(w.herPhone)}">${esc(w.herPhone)}</a>` : ''} · ${esc(pretty(w.status))}${w.outcome ? ' · ' + esc(pretty(w.outcome)) : ''} · ${w.companion ? 'with ' + esc(w.companion) : `${w.alertedCount} asked, nobody yet`} · ${esc(fmtTime(w.startedAt))}${w.location ? ` · <a href="https://maps.google.com/?q=${w.location.lat},${w.location.lng}" target="_blank" rel="noopener">map</a>` : ''}</div>`).join('') || '<p class="small">None.</p>'}
      <h2>Open buddy requests</h2>${r.buddies.map((b) => `<div class="card"><b>${esc(b.herName)}</b> · ${esc(pretty(b.type))} · ${esc(pretty(b.status))} · ${b.buddy ? 'buddy ' + esc(b.buddy) : `${b.alertedCount} asked`} · ${esc(fmtTime(b.slotAt))}${b.rating?.feltUnsafe ? ' · ⚠️ felt unsafe' : ''}</div>`).join('') || '<p class="small">None.</p>'}`;
  }
  async function adminSettings() {
    const r = await api().req('GET', '/admin/community');
    return `<form class="card form" data-form="community-settings"><h2>Volunteer Discord &amp; Telegram</h2><p class="small">Telegram is suggested to every volunteer from registration; Discord only to verified volunteers. Turn on Discord's verification level and role screening on the server too — an invite link can be passed on. Leave a field empty to hide it.</p><label>Discord invite link<input name="discordUrl" value="${esc(r.discordUrl || '')}" placeholder="https://discord.gg/…"></label><label>Telegram channel link<input name="telegramUrl" value="${esc(r.telegramUrl || '')}" placeholder="https://t.me/…"></label><button class="btn btn-primary">Save</button></form>`;
  }

  // Social media kit: a square thank-you image + caption, made on the admin's phone.
  function drawKit(k) {
    const cv = document.createElement('canvas'); cv.width = 1080; cv.height = 1080;
    const g = cv.getContext('2d');
    const grad = g.createLinearGradient(0, 0, 1080, 1080); grad.addColorStop(0, '#2b1240'); grad.addColorStop(1, '#6a1f4f');
    g.fillStyle = grad; g.fillRect(0, 0, 1080, 1080);
    g.fillStyle = '#f2b705'; g.font = 'bold 64px sans-serif'; g.textAlign = 'center';
    g.fillText('🏆 MONEY-HUNT WINNER', 540, 200);
    g.fillStyle = '#fff'; g.font = 'bold 110px sans-serif'; g.fillText(k.name, 540, 420);
    g.font = '48px sans-serif'; if (k.district) g.fillText(k.district, 540, 490);
    g.font = 'bold 120px sans-serif'; g.fillStyle = '#f2b705'; g.fillText('₹' + Number(k.amount).toLocaleString('en-IN'), 540, 680);
    g.fillStyle = '#fff'; g.font = '44px sans-serif'; g.fillText('for answering the call', 540, 760);
    if (k.sponsor) { g.font = '40px sans-serif'; g.fillText('Prize by ' + k.sponsor, 540, 860); }
    g.font = 'bold 40px sans-serif'; g.fillText('Beti Bachao · betibachao24x7.com', 540, 1000);
    return cv.toDataURL('image/png');
  }

  // ---------------- actions ----------------
  const reload = () => render();
  const actions = {
    'com-sub'(el) { st.communitySub = el.dataset.sub; render(); },
    'badge-goto'() { st.adminTab = 'community'; st.communitySub = 'skills'; render(); },
    async 'prog-rsvp'(el) { try { await api().req('POST', `/programs/${el.dataset.id}/rsvp`, { going: el.dataset.going === '1' }); toast(el.dataset.going === '1' ? "You're in" : 'Place cancelled', 'ok'); reload(); } catch (e) { quiet(e); } },
    async 'hunt-received'(el) { try { await api().req('POST', `/moneyhunt/${el.dataset.id}/received`, {}); toast('Thank you', 'ok'); reload(); } catch (e) { quiet(e); } },
    async 'promo-copy'(el) { try { await navigator.clipboard.writeText(el.dataset.code); toast('Code copied', 'ok'); } catch { toast(el.dataset.code); } api().req('POST', `/promotions/${el.dataset.id}/event`, { event: 'CLICK' }).catch(() => {}); },
    async 'promo-hide'(el) { try { await api().req('POST', `/promotions/${el.dataset.id}/event`, { event: 'HIDE' }); reload(); } catch (e) { quiet(e); } },
    async 'hunt-arrive'(el) { try { await api().req('POST', `/admin/moneyhunts/${el.dataset.id}/arrival`, { volunteerId: el.dataset.vid }); toast('Arrival confirmed — they have been told it was a drill', 'ok'); reload(); } catch (e) { quiet(e); } },
    async 'hunt-end'(el) { try { if (!(await ask('End the Money-Hunt?', '<p>Winners are picked from confirmed arrivals: first, plus anyone within 2 minutes of the first (prize shared). All other alerted volunteers are told it was a drill.</p>', 'End and pick winners'))) return; await api().req('POST', `/admin/moneyhunts/${el.dataset.id}/end`, {}); reload(); } catch (e) { quiet(e); } },
    async 'hunt-paid'(el) { try { const d = await ask('Sponsor paid the winner?', '<label>UPI / bank reference<input name="payRef" required minlength="3" maxlength="60"></label>', 'Mark paid'); if (!d) return; await api().req('POST', `/admin/moneyhunts/${el.dataset.id}/winners/${el.dataset.vid}/paid`, d); reload(); } catch (e) { quiet(e); } },
    async 'hunt-kit'(el) {
      try {
        const k = await api().req('GET', `/admin/moneyhunts/${el.dataset.id}/winners/${el.dataset.vid}/kit`);
        const png = drawKit(k);
        await modal({ title: 'Social media kit', body: `<img src="${png}" alt="Thank-you post" style="width:100%;border-radius:12px"><p><a class="btn btn-primary btn-sm" href="${png}" download="money-hunt-${esc(k.name)}.png">Download image</a></p><label>Caption<textarea rows="6" readonly>${esc(k.caption)}</textarea></label>`, actions: [{ id: 'ok', label: 'Close', kind: 'primary' }] });
      } catch (e) { quiet(e); }
    },
    'prog-edit'(el) { st.editProgram = el.dataset.id; render(); },
    'prog-new'() { st.editProgram = null; render(); },
    async 'prog-cancel'(el) { try { const d = await ask('Cancel this program?', '<p>Everyone who signed up will be told.</p><label>Reason<input name="reason"></label>', 'Cancel program'); if (!d) return; await api().req('POST', `/programs/${el.dataset.id}/cancel`, d); reload(); } catch (e) { quiet(e); } },
    async 'prog-part'(el) {
      try {
        const a = el.dataset.a; let extra = {};
        if (a === 'REJECT') { const d = await ask('Reject submission', '<label>Reason they will see<input name="reason" required></label>', 'Reject'); if (!d) return; extra = d; }
        if (a === 'PAID') { const d = await ask('Mark reward paid', '<label>UPI / bank reference<input name="payRef" required></label>', 'Mark paid'); if (!d) return; extra = d; }
        await api().req('POST', `/programs/${el.dataset.id}/participants/${el.dataset.uid}`, { action: a, ...extra }); reload();
      } catch (e) { quiet(e); }
    },
    async 'spot-admin'(el) { try { await api().req('POST', `/care/spots/${el.dataset.id}/admin`, { action: el.dataset.a }); reload(); } catch (e) { quiet(e); } },
    async 'sub-review'(el) {
      try {
        const a = el.dataset.a; let extra = {};
        if (a !== 'APPROVE') { const d = await ask(a === 'REJECT' ? 'Reject' : 'Ask for changes', '<label>Message to the company<input name="reason" required minlength="3"></label>', 'Send'); if (!d) return; extra = d; }
        await api().req('POST', `/admin/submissions/${el.dataset.id}/review`, { action: a, ...extra });
        toast(a === 'APPROVE' ? 'Approved — brands go live once marked paid (Promotions tab)' : 'Saved', 'ok'); reload();
      } catch (e) { quiet(e); }
    },
    async 'promo-act'(el) {
      try { let extra = {}; if (el.dataset.a === 'PAID') { const d = await ask('Payment received', '<label>Invoice number<input name="invoice"></label><label>Amount (₹)<input name="amount" type="number"></label>', 'Mark paid'); if (!d) return; extra = d; }
        await api().req('POST', `/admin/promotions/${el.dataset.id}/action`, { action: el.dataset.a, ...extra }); reload(); } catch (e) { quiet(e); }
    },
  };
  const pin = (v) => { const m = String(v || '').match(/(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/); return m ? { lat: Number(m[1]), lng: Number(m[2]) } : null; };
  const busy = (f, on) => { const b = f.querySelector('button:not([type=button])'); if (b) b.disabled = on; };
  const forms = {
    async 'prog-submit'(f) { try { await api().req('POST', `/programs/${f.dataset.id}/submit`, { note: f.note.value }); toast('Submitted — the admin will review it', 'ok'); reload(); } catch (e) { quiet(e); } },
    async 'hunt-consent'(f) { try { await api().req('POST', `/moneyhunt/${f.dataset.id}/consent`, { showFullName: f.showFullName.checked, district: f.district.value, allowPost: f.allowPost.checked, socialHandle: f.socialHandle.value }); toast('Saved', 'ok'); reload(); } catch (e) { quiet(e); } },
    async 'hunt-start'(f) {
      busy(f, true);
      try {
        const d = await ask('Start the drill here?', '<p>Volunteers near you will get a real-looking SOS. Stay where you are until they arrive.</p>', 'Start');
        if (!d) return;
        let p = geo.last && Date.now() - Date.parse(geo.last.observedAt) < 60000 ? geo.last : null;
        if (!p) { try { p = await geo.once(12000); } catch { throw new Error('Turn on location — the drill needs your position'); } }
        await api().req('POST', '/admin/moneyhunts', { location: { lat: p.lat, lng: p.lng, accuracyM: p.accuracyM }, prize: Number(f.prize.value), sponsorId: f.sponsorId.value || null, note: f.note.value });
        toast('Money-Hunt started', 'ok'); reload();
      } catch (e) { quiet(e); } finally { busy(f, false); }
    },
    async 'prog-save'(f) {
      busy(f, true);
      try {
        const p = pin(f.pin.value);
        const b = { title: f.title.value, description: f.description.value, audience: f.audience.value, mode: f.mode.value, startsAt: new Date(f.startsAt.value).toISOString(), durationMin: Number(f.durationMin.value), venueLabel: f.venueLabel.value, lat: p?.lat, lng: p?.lng, link: f.link.value, capacity: Number(f.capacity.value) || 0, awardsSkill: f.awardsSkill.value || null, rewardAmount: Number(f.rewardAmount.value) || 0, rewardTask: f.rewardTask.value, formUrl: f.formUrl.value };
        await api().req(f.dataset.id ? 'PATCH' : 'POST', f.dataset.id ? `/programs/${f.dataset.id}` : '/programs', b);
        st.editProgram = null; toast('Saved — it now shows in the right profiles', 'ok'); reload();
      } catch (e) { quiet(e); } finally { busy(f, false); }
    },
    async 'spot-admin-add'(f) { try { const p = pin(f.pin.value); if (!p) throw new Error('Enter the map pin as lat, lng'); await api().req('POST', '/care/spots', { name: f.name.value, phone: f.phone.value, address: f.address.value, ownerName: f.ownerName.value, is24x7: f.is24x7.checked, location: p }); toast('Added — women can see it now', 'ok'); reload(); } catch (e) { quiet(e); } },
    async 'spot-import'(f) {
      try {
        const lines = f.csv.value.trim().split(/\r?\n/).filter(Boolean);
        const head = lines.shift().split(',').map((x) => x.trim());
        const rows = lines.map((l) => { const cells = l.split(','); return Object.fromEntries(head.map((h, i) => [h, (cells[i] || '').trim()])); });
        const r = await api().req('POST', '/care/spots/import', { rows });
        toast(`${r.added} added${r.errors.length ? `, ${r.errors.length} with errors (row ${r.errors[0].row}: ${r.errors[0].error})` : ''}`, r.errors.length ? 'warn' : 'ok', 6000); reload();
      } catch (e) { quiet(e); }
    },
    async 'sponsor-add'(f) { try { const logo = await readPhoto(f.logo, 400); await api().req('POST', '/admin/sponsors', { name: f.name.value, pledged: Number(f.pledged.value) || 0, website: f.website.value, socialHandle: f.socialHandle.value, contactName: f.contactName.value, phone: f.phone.value, email: f.email.value, logo }); toast('Sponsor added', 'ok'); reload(); } catch (e) { quiet(e); } },
    async 'promo-add'(f) {
      busy(f, true);
      try {
        const im = await readPhoto(f.image, 1200);
        await api().req('POST', '/admin/promotions', { kind: f.kind.value, brandName: f.brandName.value, title: f.title.value, text: f.text.value, link: f.link.value, coupon: f.coupon.value, videoUrl: f.videoUrl.value, category: f.category.value, audience: f.audience.value, placement: f.placement.value, startsAt: new Date(f.startsAt.value).toISOString(), endsAt: new Date(f.endsAt.value).toISOString(), billing: f.billing.value, images: im ? [im] : [] });
        toast('Saved', 'ok'); reload();
      } catch (e) { quiet(e); } finally { busy(f, false); }
    },
    async 'badge-confirm'(f) {
      busy(f, true);
      try {
        const buddyTypes = Object.keys(BUDDY_SKILL_LABELS).filter((k) => f['bt_' + k]?.checked);
        await api().req('POST', `/admin/volunteers/${f.dataset.id}/badges`, { gender: f.gender.value, safeWait: !!f.safeWait?.checked, buddyTypes, pharmacy: !!f.pharmacy?.checked, ownerName: f.ownerName?.value || '', note: f.note.value });
        toast('Saved — the volunteer has been told', 'ok'); reload();
      } catch (e) { quiet(e); } finally { busy(f, false); }
    },
    async 'community-settings'(f) { try { await api().req('PATCH', '/admin/community', { discordUrl: f.discordUrl.value, telegramUrl: f.telegramUrl.value }); toast('Saved', 'ok'); } catch (e) { quiet(e); } },
  };
  const changes = {
    async 'skill-toggle'(el) {
      const row = el.closest('tr');
      const skills = [...row.querySelectorAll('[data-change="skill-toggle"]')].filter((x) => x.checked).map((x) => x.dataset.skill);
      try { await api().req('PATCH', `/admin/volunteers/${el.dataset.id}/skills`, { skills }); toast('Saved', 'ok'); } catch (e) { el.checked = !el.checked; quiet(e); }
    },
    async 'skill-gender'(el) {
      const row = el.closest('tr');
      const skills = [...row.querySelectorAll('[data-change="skill-toggle"]')].filter((x) => x.checked).map((x) => x.dataset.skill);
      try { await api().req('PATCH', `/admin/volunteers/${el.dataset.id}/skills`, { skills, gender: el.value || null }); toast('Saved', 'ok'); } catch (e) { quiet(e); }
    },
  };
  // Opening a promotion link counts a click; the link itself opens normally.
  document.addEventListener('click', (e) => { const a = e.target.closest?.('[data-promo-click]'); if (a) api()?.req('POST', `/promotions/${a.dataset.promoClick}/event`, { event: 'CLICK' }).catch(() => {}); }, true);
  // Count a view once per promotion per screen.
  function afterRender() {
    for (const el of document.querySelectorAll('[data-promo]:not([data-seen])')) { el.dataset.seen = '1'; api().req('POST', `/promotions/${el.dataset.promo}/event`, { event: 'VIEW' }).catch(() => {}); }
  }
  return { views: { programs: viewPrograms, moneyhunt: viewMoneyHunt, offers: viewOffers }, adminTab, discordCard, volunteerLinks, banner, landingSection, actions, forms, changes, afterRender };
}
