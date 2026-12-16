/* A83: the small script behind the ad pages (/ad/…), category pages and the
   "not found" page. Those pages are made by tools/build_pages.py. The main
   site uses app.js instead. */
{
const CFG = window.A83_CONFIG || {};
const $ = s => document.querySelector(s);
const read = (store, k, d) => { try { const v = store.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } };
const write = (store, k, v) => { try { store.setItem(k, JSON.stringify(v)); } catch (e) {} };
const rest = (path, opts = {}) => fetch(CFG.supabaseUrl + '/rest/v1/' + path, { ...opts, headers: { apikey: CFG.supabaseKey, ...opts.headers } });
const id = document.body.dataset.ad || '';
const me = read(localStorage, 'a83-me', {}) || {}; // saved by app.js while signed in

let hide = 0;
function toast(t) { const b = $('#toast'); b.textContent = t; b.classList.add('on'); clearTimeout(hide); hide = setTimeout(() => b.classList.remove('on'), 3500); }

/* Anonymous visitor counts, the same ones as on the main site. Admins aren't counted. */
function track(kind) {
  if (!CFG.supabaseUrl || me.admin) return;
  rest('events', { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json', Prefer: 'return=minimal' }, body: JSON.stringify(kind === 'visit' ? { kind } : { kind, ad_id: id }) }).catch(() => {});
}

/* Not found: an ad posted minutes ago has no page yet, so open it on the live site. */
const lost = document.body.dataset.page === '404' && location.pathname.match(/^\/ad\/([A-Za-z0-9-]{1,64})\/?$/);
if (lost) { $('#lost').textContent = 'Opening the ad…'; location.replace('/#ad-' + lost[1]); }

if (document.body.dataset.page !== '404') {
  const d = new Date(), today = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  if (read(localStorage, 'a83-day', '') !== today) { write(localStorage, 'a83-day', today); track('visit'); }
}

if (id && CFG.supabaseUrl) {
  const wa = $('#wa'), call = $('#call');
  let ad = null, counted = false;
  const contact = () => { if (!counted && ad.user_id !== me.id) { counted = true; track('contact'); } };
  const digits = p => { const n = String(p || '').replace(/\D/g, ''); return /^0\d{9}$/.test(n) ? '233' + n.slice(1) : n; };

  // The number isn't in the page itself, so robots can't collect it. Until it arrives
  // (or if it can't), both buttons open the ad on the main site, which also works.
  rest('ads?select=user_id,title,price,phone&id=eq.' + encodeURIComponent(id)).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }).then(rows => {
    if (!rows.length) { $('#gone').hidden = false; $('#seller').hidden = true; return; }
    ad = rows[0];
    const p = +ad.price, f = p % 1 ? 2 : 0;
    $('#price').textContent = p > 0 ? 'GH₵ ' + p.toLocaleString('en-GH', { minimumFractionDigits: f, maximumFractionDigits: f }) : 'Price on request';
    if (digits(ad.phone).length < 9) wa.hidden = true;
    if (ad.user_id !== me.id && !read(sessionStorage, 'a83-v-' + id, false)) { write(sessionStorage, 'a83-v-' + id, true); track('view'); }
  }).catch(e => console.warn('Live details not loaded:', e));

  wa.addEventListener('click', () => {
    if (!ad) return;
    wa.href = 'https://wa.me/' + digits(ad.phone) + '?text=' + encodeURIComponent('Hi, I saw your ad “' + ad.title + '” on A83: ' + location.origin + location.pathname);
    wa.target = '_blank'; wa.rel = 'noopener nofollow'; contact();
  });
  call.addEventListener('click', e => {
    if (!ad || !$('#num').hidden) return;
    e.preventDefault();
    $('#num').textContent = ad.phone; $('#num').hidden = false;
    call.textContent = 'Call'; call.href = 'tel:' + String(ad.phone).replace(/[^\d+]/g, ''); contact();
  });
  $('#cl').addEventListener('click', () => {
    const link = location.origin + location.pathname;
    (navigator.clipboard ? navigator.clipboard.writeText(link) : Promise.reject()).then(() => toast('Link copied'), () => toast(link));
  });
}
}
