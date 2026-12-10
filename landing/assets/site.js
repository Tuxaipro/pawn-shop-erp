// Shared helpers for the public pages (no framework).
const API = '/v1/public';

async function call(path, body) {
  const res = await fetch(API + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json().catch(() => null);
  if (!json || !json.success) {
    const err = new Error((json && json.error && json.error.message) || 'Something went wrong. Please try again.');
    err.code = json && json.error && json.error.code;
    err.details = json && json.error && json.error.details;
    throw err;
  }
  return json.data;
}

const inr = (n) => '₹' + Number(n).toLocaleString('en-IN');
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];

async function fillContact() {
  try {
    const c = await call('/contact');
    $$('[data-phone]').forEach((el) => {
      if (!c.phone || c.phone.startsWith('[')) return el.remove();
      el.href = el.dataset.phone === 'wa' ? `https://wa.me/${c.phone.replace(/\D/g, '')}` : `tel:${c.phone}`;
    });
    $$('[data-company]').forEach((el) => (el.textContent = c.company));
    $$('[data-phone-text]').forEach((el) => (el.textContent = c.phone && !c.phone.startsWith('[') ? c.phone : el.textContent));
    $$('[data-address]').forEach((el) => (el.textContent = c.address && !c.address.startsWith('[') ? c.address : el.textContent));
    $$('[data-grievance]').forEach((el) => (el.textContent = c.grievanceOfficer || el.textContent));
  } catch (e) {
    /* offline: keep defaults */
  }
}
