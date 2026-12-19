// Sponsor & advertise page (website only). A normal form for people; the browser sends it to
// the server as JSON. Photos are resized here before sending.
(() => {
  const API = '/api/v1';
  const post = async (path, body) => {
    const r = await fetch(API + path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-BB-CSRF': '1' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error?.message || 'Something went wrong. Please try again.');
    return j;
  };
  const shrink = (file, max) => new Promise((res, rej) => {
    if (!/^image\/(png|jpeg)$/.test(file.type)) return rej(new Error('Photos must be JPEG or PNG'));
    const url = URL.createObjectURL(file);
    const im = new Image();
    im.onload = () => { const k = Math.min(1, max / Math.max(im.width, im.height)); const c = document.createElement('canvas'); c.width = Math.round(im.width * k); c.height = Math.round(im.height * k); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); URL.revokeObjectURL(url); res({ data: c.toDataURL('image/jpeg', 0.85).split(',')[1] }); };
    im.onerror = () => { URL.revokeObjectURL(url); rej(new Error('Could not read a photo')); };
    im.src = url;
  });
  for (const form of document.querySelectorAll('.partner-form')) {
    const err = form.querySelector('.form-error');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      err.hidden = true;
      const btn = form.querySelector('button[type=submit]');
      const v = (k) => (form[k] ? String(form[k].value || '').trim() : '');
      const need = [['company', 'your company name'], ['contactName', 'a contact person'], ['email', 'an email'], ['phone', 'a phone number']];
      if (form.dataset.kind === 'BRAND') need.push(['category', 'a category'], ['title', 'a title'], ['link', 'a link'], ['startsAt', 'a start date'], ['endsAt', 'an end date']);
      const miss = need.find(([k]) => !v(k));
      if (miss) { err.textContent = `Please enter ${miss[1]}.`; err.hidden = false; return; }
      if (!form.acceptRules.checked) { err.textContent = 'Please tick the box to agree.'; err.hidden = false; return; }
      btn.disabled = true; btn.textContent = 'Sending…';
      try {
        const body = { kind: form.dataset.kind, acceptRules: true, website2: v('website2') };
        for (const el of form.elements) if (el.name && !['logo', 'images', 'acceptRules', 'website2'].includes(el.name)) body[el.name] = el.type === 'number' ? Number(el.value) || 0 : el.value;
        if (body.startsAt) body.startsAt = new Date(body.startsAt + 'T00:00:00').toISOString();
        if (body.endsAt) body.endsAt = new Date(body.endsAt + 'T23:59:59').toISOString();
        if (form.logo?.files?.[0]) body.logo = await shrink(form.logo.files[0], 400);
        if (form.images?.files?.length) body.images = await Promise.all([...form.images.files].slice(0, 2).map((f) => shrink(f, 1200)));
        const r = await post('/public/partners', body);
        window.BBAnalytics?.event('partner_form_submit', { kind: String(form.dataset.kind || '').toLowerCase() });
        form.innerHTML = `<p><b>Thank you!</b> Your reference is <b>${r.ref}</b>. Our team will review it and contact you at the email or phone you gave. You can check the status below.</p>`;
      } catch (ex) { err.textContent = ex.message; err.hidden = false; btn.disabled = false; btn.textContent = 'Try again'; }
    });
  }
  const sf = document.getElementById('status-form');
  if (sf) sf.addEventListener('submit', async (e) => {
    e.preventDefault();
    const out = document.getElementById('status-out'); const err = sf.querySelector('.form-error'); err.hidden = true;
    try {
      const r = await post('/public/partners/status', { ref: sf.ref.value, email: sf.email.value });
      out.textContent = `${r.ref}: ${r.status.toLowerCase()}${r.reason ? ' — ' + r.reason : ''}${r.promotion ? ` · promotion ${r.promotion.status.toLowerCase()}, billing ${r.promotion.billing.toLowerCase()}, ${r.promotion.views} views, ${r.promotion.clicks} clicks` : ''}`;
    } catch (ex) { err.textContent = ex.message; err.hidden = false; }
  });
})();
