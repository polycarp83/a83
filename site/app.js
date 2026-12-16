/* A83 marketplace — app logic.
   Runs against Supabase when config.js has keys; otherwise runs a demo
   with example ads kept in memory. Settings live in config.js. */
{
const CFG = window.A83_CONFIG || {};
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const LS = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }
};
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const SITE = location.origin + location.pathname;
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10));

const HAS_KEYS = !!(CFG.supabaseUrl && CFG.supabaseKey);
const LIVE = HAS_KEYS && !!(window.supabase && window.supabase.createClient);
const sb = LIVE ? window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseKey) : null;
const PRICES = { boost: +(CFG.prices && CFG.prices.boost) || 50, featured: +(CFG.prices && CFG.prices.featured) || 100, seller: +(CFG.prices && CFG.prices.seller) || 100 };
const DAYS = +CFG.planDays || 7;
// Ad limits. The database enforces them (supabase/setup.sql, section 3); these numbers are for the wording.
const FREE_ADS = +CFG.freeAds || 5, SELLER_ADS = +CFG.sellerAds || 30, SELLER_DAYS = +CFG.sellerDays || 30;

const REGIONS = ['Greater Accra','Ashanti','Central','Eastern','Western','Western North','Volta','Oti','Northern','Savannah','North East','Upper East','Upper West','Bono','Bono East','Ahafo'];
const CATS = [['fashion','Fashion','shoe'],['electronics','Electronics','phones'],['food','Food & drink','cake'],['home','Home & living','chair'],['beauty','Beauty','bottle'],['vehicles','Vehicles','car'],['property','Property','house'],['services','Services','camera'],['other','Other','box']].map(([id, name, art]) => ({ id, name, art }));
const catOf = id => CATS.find(c => c.id === id) || CATS[CATS.length - 1];
const PLANS = [
  { id: 'free', name: 'Free listing', price: 0, per: '', cta: 'Post for free', pts: [`Up to ${FREE_ADS} ads live at a time`, 'One photo and a full description', 'Buyers call or WhatsApp you directly'] },
  { id: 'boost', name: 'Boost', price: PRICES.boost, per: 'a week', cta: 'Post and boost', pts: ['Shown above free ads in every search', 'Boosted badge on your ad', 'Everything in Free listing'] },
  { id: 'featured', name: 'Featured', price: PRICES.featured, per: 'a week', cta: 'Post as featured', pts: ['A spot in the featured showcase at the top of the home page', 'Featured badge on your ad', 'Everything in Boost'] }
];
const PLAN_NAME = { free: 'Free listing', boost: 'Boost', featured: 'Featured' };
const RANK = { featured: 0, boost: 1, free: 2 };
const cedis = n => { const f = n % 1 ? 2 : 0; return 'GH₵ ' + Number(n).toLocaleString('en-GH', { minimumFractionDigits: f, maximumFractionDigits: f }); };
const money = a => a.price ? cedis(a.price) : 'Price on request';
const ago = t => { const m = Math.max(0, Math.round((Date.now() - t) / 6e4)); if (m < 1) return 'just now'; if (m < 60) return m + ' min ago'; const h = Math.round(m / 60); if (h < 24) return h + ' h ago'; const d = Math.round(h / 24); return d < 2 ? 'yesterday' : d + ' days ago'; };
const day = t => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const waDigits = p => { let d = String(p || '').replace(/\D/g, ''); if (/^0\d{9}$/.test(d)) d = '233' + d.slice(1); return d; };
const ref = a => 'A83-' + a.id.replace(/[^a-zA-Z0-9]/g, '').slice(0, 6).toUpperCase();
const sellerRef = uid => 'A83-S-' + String(uid).replace(/[^a-zA-Z0-9]/g, '').slice(0, 6).toUpperCase();
const NO_LIMIT = 1000; // admins get a very large limit from the database
// Ads that buyers can't see because the seller has more ads than their limit allows
// (the oldest go first; Boosted and Featured ads are never paused). Mirrors ad_is_live() in the database.
const pausedIds = (ads, limit) => {
  const p = new Set(); if (limit >= NO_LIMIT) return p;
  ads.filter(a => !a.hidden).sort((x, y) => y.created - x.created || (y.id > x.id ? 1 : -1))
    .forEach((a, i) => { if (i >= limit && a.plan === 'free') p.add(a.id); });
  return p;
};

/* ---------- Drawings used when an ad has no photo ---------- */
const TONES = [{ bg: '#e7f0e6', c: '#2f7d3f' }, { bg: '#f4eedf', c: '#c99a3f' }, { bg: '#eeefe9', c: '#2f7d3f' }];
const tone = id => { let h = 7; for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return TONES[h % 3]; };
const K = 'stroke="#111" stroke-width="3" stroke-linejoin="round"';
const SH = (rx, cy) => `<ellipse cx="100" cy="${cy || 132}" rx="${rx}" ry="6" fill="#000" opacity=".18"/>`;
const ART = {
  shoe: c => `${SH(78,128)}<path d="M28 114c0-16 10-28 28-32l26-20c8-5 17-2 21 6l9 15c20 4 46 8 56 16 7 5 7 13 2 17H32c-3 0-4-1-4-2z" fill="${c}" ${K}/><path d="M26 114h146v6c0 3-2 5-5 5H31c-3 0-5-2-5-5z" fill="#fff" ${K}/><path d="M80 70l10 16M91 64l10 16M101 62l8 14" stroke="#111" stroke-width="3" stroke-linecap="round"/><path d="M44 98c12-4 22-4 34 2" stroke="#fff" stroke-width="4" stroke-linecap="round" fill="none" opacity=".75"/>`,
  phones: c => `${SH(60)}<path d="M58 98V78a42 42 0 0 1 84 0v20" fill="none" stroke="#111" stroke-width="11" stroke-linecap="round"/><path d="M58 98V78a42 42 0 0 1 84 0v20" fill="none" stroke="${c}" stroke-width="4" stroke-linecap="round"/><rect x="42" y="84" width="30" height="44" rx="12" fill="${c}" ${K}/><rect x="128" y="84" width="30" height="44" rx="12" fill="${c}" ${K}/><rect x="66" y="90" width="10" height="32" rx="4" fill="#111"/><rect x="124" y="90" width="10" height="32" rx="4" fill="#111"/><path d="M51 94v22" stroke="#fff" stroke-width="4" stroke-linecap="round" opacity=".7"/>`,
  cake: c => `${SH(68)}<rect x="40" y="118" width="120" height="9" rx="4" fill="#fff" ${K}/><rect x="52" y="82" width="96" height="38" rx="6" fill="${c}" ${K}/><path d="M54 92q7 8 15 0t15 0 15 0 15 0 15 0 15 0" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round"/><rect x="68" y="56" width="64" height="28" rx="6" fill="#fff" ${K}/><rect x="97" y="38" width="6" height="18" rx="2" fill="#111"/><path d="M100 22c6 7 6 12 0 15-6-3-6-8 0-15z" fill="#ff7a1a" stroke="#111" stroke-width="2"/>`,
  chair: c => `${SH(66)}<rect x="60" y="32" width="80" height="62" rx="16" fill="${c}" ${K}/><path d="M100 42v40" stroke="#111" stroke-width="2" opacity=".35"/><rect x="64" y="86" width="72" height="26" rx="8" fill="${c}" ${K}/><path d="M72 93h56" stroke="#fff" stroke-width="4" stroke-linecap="round" opacity=".7"/><rect x="42" y="68" width="26" height="52" rx="12" fill="${c}" ${K}/><rect x="132" y="68" width="26" height="52" rx="12" fill="${c}" ${K}/><path d="M54 120l-4 11M146 120l4 11" stroke="#111" stroke-width="5" stroke-linecap="round"/>`,
  bottle: c => `${SH(46)}<rect x="66" y="58" width="68" height="72" rx="14" fill="${c}" ${K}/><rect x="88" y="44" width="24" height="16" fill="#111"/><rect x="82" y="24" width="36" height="22" rx="5" fill="#fff" ${K}/><rect x="78" y="82" width="44" height="26" rx="3" fill="#fff" stroke="#111" stroke-width="2"/><path d="M86 92h28M90 99h20" stroke="#111" stroke-width="2"/><path d="M75 68v52" stroke="#fff" stroke-width="5" stroke-linecap="round" opacity=".7"/>`,
  car: c => `${SH(76,130)}<path d="M30 112v-16c0-6 4-10 10-11l18-3 16-18c4-4 9-6 15-6h34c6 0 11 3 15 7l15 17 15 4c5 1 8 5 8 10v16z" fill="${c}" ${K}/><path d="M66 82l12-14h22v14zM108 68h16l14 14h-30z" fill="#fff" ${K}/><path d="M40 98h12" stroke="#fff" stroke-width="4" stroke-linecap="round" opacity=".75"/><path d="M164 94h8" stroke="#fff" stroke-width="5" stroke-linecap="round"/><circle cx="62" cy="114" r="15" fill="#111"/><circle cx="62" cy="114" r="6" fill="#d9d9d9"/><circle cx="142" cy="114" r="15" fill="#111"/><circle cx="142" cy="114" r="6" fill="#d9d9d9"/>`,
  house: c => `${SH(70,132)}<rect x="126" y="38" width="14" height="28" fill="#111"/><rect x="50" y="74" width="100" height="56" fill="${c}" ${K}/><path d="M36 80l64-48 64 48z" fill="#fff" ${K}/><rect x="88" y="96" width="24" height="34" fill="#fff" ${K}/><rect x="60" y="88" width="20" height="18" fill="#fff" ${K}/><rect x="120" y="88" width="20" height="18" fill="#fff" ${K}/><circle cx="106" cy="114" r="2.5" fill="#111"/>`,
  camera: c => `${SH(66,134)}<path d="M74 56l8-14h36l8 14z" fill="#111"/><rect x="38" y="54" width="124" height="74" rx="12" fill="${c}" ${K}/><circle cx="100" cy="92" r="28" fill="#111"/><circle cx="100" cy="92" r="18" fill="#2f3a36"/><circle cx="93" cy="85" r="6" fill="#fff" opacity=".75"/><rect x="134" y="62" width="18" height="9" rx="2" fill="#fff" stroke="#111" stroke-width="2"/>`,
  box: c => `${SH(62,134)}<path d="M44 58l56-20 56 20v62l-56 14-56-14z" fill="${c}" ${K}/><path d="M44 58l56 16v60l-56-14z" fill="#000" opacity=".12"/><path d="M44 58l56 16 56-16M100 74v60" fill="none" ${K}/><path d="M72 48l56 18v18" fill="none" stroke="#fff" stroke-width="6" opacity=".75"/>`
};
const art = (cat, t) => `<svg viewBox="0 0 200 150" aria-hidden="true">${ART[catOf(cat).art](t.c)}</svg>`;

/* ---------- Demo data (used only when the database isn't connected) ---------- */
const DEMO_UID = 'demo-user';
const demo = { rows: [], seller: { ends: 0, req: 0 }, reports: [] };
const demoLimit = () => demo.seller.ends > Date.now() ? SELLER_ADS : FREE_ADS;
const SAMPLE_ROWS = [
  ['Handmade leather sneakers','fashion',450,'Greater Accra','Osu','featured','Stride Workshop','Stitched by hand from full-grain leather on a rubber sole. Sizes 38 to 46, made to order in about five days.',3],
  ['Wireless noise-cancelling headphones','electronics',1200,'Greater Accra','Circle','boost','Volt Electronics','Over-ear, 30-hour battery, USB-C charging. Sealed in the box with a one-year shop warranty.',5],
  ['Custom birthday cakes to order','food',350,'Greater Accra','East Legon','featured','Sugar & Crumb Bakery','Two-tier sponge cakes in any flavour, with your message piped on top. Order two days ahead; delivery in Accra.',8],
  ['Toyota Corolla 2016, automatic','vehicles',145000,'Ashanti','Kumasi','boost','Private seller','Home-used, 82,000 km, full service history, new tyres. Registered and ready to drive.',12],
  ['Velvet armchair, like new','home',2500,'Greater Accra','Tema','free','Private seller','Deep green velvet with wooden legs. Bought last year, no marks. Buyer collects.',20],
  ['Pure shea body butter, 250 g','beauty',85,'Northern','Tamale','boost','Glow Naturals','Unrefined shea from Northern Region women’s cooperatives. Bulk prices for salons and shops.',26],
  ['Event and portrait photography','services',1500,'Ashanti','Kumasi','featured','Frame Studio','Weddings, outdoorings and brand shoots. Half-day session with 50 edited photos delivered within a week.',30],
  ['Chamber and hall for rent','property',1800,'Central','Cape Coast','free','Private seller','Self-contained, tiled, with water and prepaid meter. Two years’ advance, per month price shown.',40],
  ['Kids’ ankara outfits, ages 4 to 10','fashion',180,'Ashanti','Kejetia','free','Little Threads','Bright cotton prints, sewn to order. Mix sizes for church, parties or gifts.',44],
  ['Refurbished smartphone, 128 GB','electronics',2800,'Greater Accra','Circle','free','Phone Fix Hub','Fully tested, new battery, works on every network. Comes with a charger and a 3-month warranty.',52],
  ['Hand-woven Bolga baskets','home',120,'Upper East','Bolgatanga','boost','Weave House','Woven straw baskets with leather handles, made in Bolgatanga. Good for market, laundry or plants.',96],
  ['Barbering at home','services',80,'Greater Accra','Spintex','free','Fade Mobile','Haircut and beard trim at your door, evenings and weekends. Book a day ahead.',120]
].map(([title, category, price, region, location, plan, seller_name, description, h], i) => ({
  id: 's' + (i + 1), user_id: 'sample', title, category, price, region, location, description, seller_name, phone: '', email: '',
  photo_path: '', plan, plan_until: null, requested_plan: null, hidden: false, created_at: new Date(Date.now() - h * 36e5).toISOString()
}));

/* ---------- Data access: Supabase when live, memory in demo ---------- */
const newest = (a, b) => Date.parse(b.created_at) - Date.parse(a.created_at);
const api = {
  async list() {
    if (!LIVE) { const p = pausedIds(demo.rows.filter(r => r.user_id === DEMO_UID).map(fromRow), demoLimit()); return demo.rows.filter(r => !r.hidden && !p.has(r.id)).sort(newest); }
    const { data, error } = await sb.from('ads').select('*').eq('hidden', false).order('created_at', { ascending: false }).limit(500);
    if (error) throw error; return data;
  },
  async mine() {
    if (!LIVE) return demo.rows.filter(r => r.user_id === DEMO_UID).sort(newest);
    const { data, error } = await sb.from('ads').select('*').eq('user_id', S.user.id).order('created_at', { ascending: false });
    if (error) throw error; return data;
  },
  async all() {
    if (!LIVE) return demo.rows.slice().sort(newest);
    const { data, error } = await sb.from('ads').select('*').order('created_at', { ascending: false }).limit(1000);
    if (error) throw error; return data;
  },
  async one(id) {
    if (!LIVE) return demo.rows.find(r => r.id === id) || null;
    const { data, error } = await sb.from('ads').select('*').eq('id', id).maybeSingle();
    if (error) throw error; return data;
  },
  async insert(row) {
    if (!LIVE) {
      if (demo.rows.filter(r => r.user_id === DEMO_UID && !r.hidden).length >= demoLimit()) throw new Error('A83_LIMIT ' + demoLimit());
      const r = { ...row, id: 'd' + Date.now().toString(36), user_id: DEMO_UID, plan: 'free', plan_until: null, hidden: false, created_at: new Date().toISOString() };
      demo.rows.push(r); return r;
    }
    const { data, error } = await sb.from('ads').insert(row).select().single();
    if (error) throw error; return data;
  },
  async update(id, patch) {
    if (!LIVE) { const r = demo.rows.find(x => x.id === id); if (!r) throw new Error('not found'); Object.assign(r, patch); return r; }
    const { data, error } = await sb.from('ads').update(patch).eq('id', id).select().single();
    if (error) throw error; return data;
  },
  async remove(id) {
    if (!LIVE) { demo.rows = demo.rows.filter(x => x.id !== id); demo.reports = demo.reports.filter(r => r.ad_id !== id); return; }
    const { error } = await sb.from('ads').delete().eq('id', id);
    if (error) throw error;
  },
  async upload(photo) {
    if (!LIVE) return photo.dataUrl;
    const path = S.user.id + '/' + uuid() + '.jpg';
    const { error } = await sb.storage.from('ad-photos').upload(path, photo.blob, { contentType: 'image/jpeg', cacheControl: '31536000', upsert: false });
    if (error) throw error; return path;
  },
  async report(adId, reason, note) {
    if (!LIVE) { demo.reports.push({ id: uuid(), ad_id: adId, reason, note, at: new Date().toISOString() }); return; }
    const { error } = await sb.from('reports').insert({ ad_id: adId, reason, note }); // no .select(): visitors can't read reports
    if (error) throw error;
  },
  async reports() {
    if (!LIVE) return demo.reports.slice().reverse();
    const { data, error } = await sb.from('reports').select('*').order('at', { ascending: false }).limit(1000);
    if (error) throw error; return data || [];
  },
  async clearReports(adId) {
    if (!LIVE) { demo.reports = demo.reports.filter(r => r.ad_id !== adId); return; }
    const { error } = await sb.from('reports').delete().eq('ad_id', adId);
    if (error) throw error;
  },
  async sellerPlan() {
    if (!LIVE) return { ends: demo.seller.ends, requested: !!demo.seller.req, limit: demoLimit() };
    const { data, error } = await sb.rpc('my_seller_plan'); if (error) throw error;
    const d = data || {};
    return { ends: d.ends_at ? Date.parse(d.ends_at) : 0, requested: !!d.requested, limit: +d.limit || FREE_ADS };
  },
  async requestSeller() {
    if (!LIVE) { demo.seller.req = Date.now(); return; }
    const { error } = await sb.rpc('request_seller_plan'); if (error) throw error;
  },
  async adminSellers() {
    if (!LIVE) {
      const mine = demo.rows.filter(r => r.user_id === DEMO_UID), last = mine.slice().sort(newest)[0] || {};
      if (!mine.length && !demo.seller.req && !demo.seller.ends) return [];
      return [{ user_id: DEMO_UID, email: 'you@example.com', seller_name: last.seller_name || '', phone: last.phone || '', ends_at: demo.seller.ends ? new Date(demo.seller.ends).toISOString() : null, requested_at: demo.seller.req ? new Date(demo.seller.req).toISOString() : null, ads: mine.filter(r => !r.hidden).length }];
    }
    const { data, error } = await sb.rpc('admin_seller_plans'); if (error) throw error; return data || [];
  },
  async adminSeller(uid, action) {
    if (!LIVE) {
      if (action === 'add') { demo.seller.ends = Math.max(Date.now(), demo.seller.ends) + SELLER_DAYS * 864e5; demo.seller.req = 0; return new Date(demo.seller.ends).toISOString(); }
      if (action === 'end') demo.seller.ends = 0; else demo.seller.req = 0; return null;
    }
    const { data, error } = await sb.rpc('admin_seller_plan', { uid, action }); if (error) throw error; return data;
  },
  async unlink(path) {
    if (!LIVE || !path) return;
    try { await sb.storage.from('ad-photos').remove([path]); } catch (e) { console.warn(e); }
  }
};

const photoUrl = p => {
  if (!p) return '';
  if (!LIVE) return /^data:image\/jpeg;base64,/.test(p) ? p : '';
  const u = sb.storage.from('ad-photos').getPublicUrl(p).data.publicUrl;
  return /^https:\/\//.test(u) ? u : '';
};
const fromRow = r => {
  const until = r.plan_until ? Date.parse(r.plan_until) : 0;
  const active = r.plan !== 'free' && RANK[r.plan] !== undefined && (!until || until > Date.now());
  return {
    id: String(r.id), uid: String(r.user_id || ''), title: String(r.title || ''), cat: catOf(r.category).id,
    price: +r.price > 0 ? +r.price : 0, region: REGIONS.includes(r.region) ? r.region : '', loc: String(r.location || ''),
    desc: String(r.description || ''), seller: String(r.seller_name || ''), phone: String(r.phone || ''), email: String(r.email || ''),
    photoPath: String(r.photo_path || ''), photo: photoUrl(r.photo_path), plan: active ? r.plan : 'free', rawPlan: r.plan, until,
    req: r.requested_plan === 'boost' || r.requested_plan === 'featured' ? r.requested_plan : '', hidden: !!r.hidden,
    created: Date.parse(r.created_at) || 0, sample: r.user_id === 'sample'
  };
};
const where = a => [a.loc, a.region].filter(Boolean).join(', ');

/* ---------- Ad pages ---------- */
/* Every ad also has its own page at /ad/<id>/ for Google and link previews, made by
   tools/build_pages.py a little while after it's posted. Until then, share the #ad- link. */
let pages = new Set();
async function loadPages() {
  if (!LIVE) return;
  try { const r = await fetch('/pages.json', { cache: 'no-cache' }); if (r.ok) pages = new Set((await r.json()).ads); } catch (e) { /* older links still work */ }
}
const adLink = a => pages.has(a.id) ? location.origin + '/ad/' + a.id + '/' : SITE + '#ad-' + a.id;
const adHref = a => LIVE ? '/ad/' + a.id + '/' : '#ad-' + a.id;

/* ---------- State ---------- */
const SELLER0 = () => ({ ends: 0, requested: false, limit: FREE_ADS });
const S = { ads: [], loading: true, error: '', q: '', cat: 'all', region: '', sort: 'promoted', user: null, admin: false, mine: [], seller: SELLER0(), admAds: [], admSellers: null, admReports: null, admView: 'req' };
let editing = null, fp = {}, cur = null, afterAuth = null, authMode = 'in';
const myId = () => LIVE ? (S.user && S.user.id) : DEMO_UID;
const findAd = id => [...S.ads, ...S.mine, ...S.admAds].find(x => x.id === id);

/* ---------- Rendering ---------- */
const picHTML = (a, cls) => { const t = tone(a.id); return `<div class="pic${cls ? ' ' + cls : ''}" style="background:${t.bg}">${a.photo ? `<img src="${esc(a.photo)}" alt="" loading="lazy">` : art(a.cat, t)}</div>`; };
const tagHTML = a => a.plan === 'featured' ? '<span class="tag tf">Featured</span>' : a.plan === 'boost' ? '<span class="tag tb">Boosted</span>' : '';
const tagsRow = a => tagHTML(a) ? `<div class="tags">${tagHTML(a)}</div>` : '';
const card = a => `<article class="card">${picHTML(a)}<div class="body">${tagsRow(a)}<h3><a class="open" href="${esc(adHref(a))}" data-id="${esc(a.id)}">${esc(a.title)}</a></h3><div class="price">${esc(money(a))}</div><div class="meta">${esc(where(a) || catOf(a.cat).name)} · ${esc(ago(a.created))}</div></div></article>`;

function filtered() {
  const q = S.q.trim().toLowerCase();
  const by = { promoted: (a, b) => RANK[a.plan] - RANK[b.plan] || b.created - a.created, newest: (a, b) => b.created - a.created, low: (a, b) => (a.price || 1e15) - (b.price || 1e15), high: (a, b) => b.price - a.price }[S.sort] || ((a, b) => b.created - a.created);
  return S.ads.filter(a => (S.cat === 'all' || a.cat === S.cat) && (!S.region || a.region === S.region) &&
    (!q || [a.title, a.desc, a.loc, a.region, a.seller, catOf(a.cat).name].join(' ').toLowerCase().includes(q))).sort(by);
}

function renderGrid() {
  const g = $('#grid');
  if (S.loading) { g.innerHTML = '<div class="empty"><p>Loading ads…</p></div>'; $('#count').textContent = ''; $('#chips').innerHTML = ''; return; }
  if (S.error) { g.innerHTML = `<div class="empty"><p>${esc(S.error)}</p><button type="button" class="btn" id="retry">Try again</button></div>`; $('#count').textContent = ''; $('#chips').innerHTML = ''; return; }
  if (!S.ads.length) {
    g.innerHTML = '<div class="empty"><h3>No ads yet</h3><p>Be the first seller on A83. Posting is free.</p><button type="button" class="btn" data-post>Post the first ad</button></div>';
    $('#count').textContent = ''; $('#chips').innerHTML = ''; return;
  }
  const list = filtered();
  $('#count').textContent = list.length + (list.length === 1 ? ' ad' : ' ads') + (S.cat !== 'all' ? ' in ' + catOf(S.cat).name : '') + (S.region ? ' · ' + S.region : '') + (S.q.trim() ? ' matching “' + S.q.trim() + '”' : '');
  g.innerHTML = list.length ? list.map(card).join('') : '<div class="empty"><p>No ads match these filters.</p><button type="button" class="btn ghost" id="clr">Clear filters</button></div>';
  $('#chips').innerHTML = [{ id: 'all', name: 'All' }, ...CATS]
    .map(c => ({ ...c, n: c.id === 'all' ? S.ads.length : S.ads.filter(a => a.cat === c.id).length }))
    .filter(c => c.id === 'all' || c.n || S.cat === c.id)
    .map(c => `<button type="button" data-cat="${c.id}" aria-pressed="${S.cat === c.id}">${esc(c.name)}<b>${c.n}</b></button>`).join('');
}

const rail = $('#rail');
const fIdx = () => Math.round(rail.scrollLeft / Math.max(1, rail.clientWidth));
const fPos = () => { const n = rail.querySelectorAll('.slide').length; $('#fpos').textContent = n > 1 ? Math.min(n, fIdx() + 1) + ' / ' + n : ''; $('#fprev').hidden = $('#fnext').hidden = n < 2; };
const fGo = i => { const n = rail.children.length; if (!n) return; i = (i + n) % n; rail.scrollTo({ left: i * rail.clientWidth, behavior: reduce ? 'auto' : 'smooth' }); };
function renderFeat() {
  let f = S.ads.filter(a => a.plan === 'featured');
  if (!f.length) f = S.ads.filter(a => a.plan === 'boost');
  if (!f.length) f = S.ads.slice();
  f = f.sort((a, b) => b.created - a.created).slice(0, 8);
  rail.innerHTML = f.length
    ? f.map(a => `<article class="slide">${picHTML(a)}<div class="body">${tagsRow(a)}<h3><a class="open" href="${esc(adHref(a))}" data-id="${esc(a.id)}">${esc(a.title)}</a></h3><div class="row sp"><span class="price">${esc(money(a))}</span><span class="meta">${esc(where(a))}</span></div></div></article>`).join('')
    : `<div class="promo"><h3>${S.loading ? 'Loading…' : 'Your product could be here'}</h3>${S.loading ? '' : `<p>Featured ads sit at the top of A83’s home page for ${DAYS} days.</p><button type="button" class="btn" data-post data-plan="featured">Feature your ad</button>`}</div>`;
  fPos();
}
const render = () => { renderGrid(); renderFeat(); };

/* ---------- Loading ---------- */
async function loadAds() {
  if (!LIVE && HAS_KEYS) { S.loading = false; S.error = 'A83 couldn’t connect. Check your internet connection and reload the page.'; render(); return; }
  S.error = '';
  try { S.ads = (await api.list()).map(fromRow); }
  catch (e) { console.error(e); S.error = 'Ads couldn’t load. Check your internet connection and try again.'; }
  S.loading = false; render();
}
async function refreshMine() {
  if (LIVE && !S.user) { S.mine = []; S.seller = SELLER0(); return; }
  await Promise.all([
    api.mine().then(r => { S.mine = r.map(fromRow); S.mineLoaded = true; }, e => console.error(e)),
    api.sellerPlan().then(p => { S.seller = p; }, e => console.error(e))
  ]);
  renderMine();
}
async function refreshAdmin() {
  if (!S.admin) return;
  await Promise.all([
    api.all().then(r => { S.admAds = r.map(fromRow); }, e => { console.error(e); toast('Couldn’t load the admin list.'); }),
    api.adminSellers().then(r => { S.admSellers = r; }, e => { console.error(e); S.admSellers = S.admSellers || []; }),
    api.reports().then(r => { S.admReports = r; }, e => { console.error(e); S.admReports = S.admReports || []; })
  ]);
  renderAdmin();
}
const refreshAll = () => Promise.all([loadAds(), refreshMine(), $('#dAdmin').open ? refreshAdmin() : null]);

/* ---------- Visitor counts (anonymous; admins aren't counted) ---------- */
const ymd = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
function track(kind, adId) {
  if (!LIVE || S.admin) return;
  sb.from('events').insert(adId ? { kind, ad_id: adId } : { kind })
    .then(({ error }) => { if (error) console.warn('Visitor count not saved:', error.message); }, () => {});
}
function trackVisit() {
  const today = ymd(new Date());
  if (LS.get('a83-day', '') === today) return; // each phone or computer counts once a day
  LS.set('a83-day', today);
  track('visit');
}

/* ---------- Ad details ---------- */
function clearHash() { if (/^#(ad|report)-/.test(location.hash)) { try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {} } }
async function openAd(id, setHash = true) {
  let a = findAd(id);
  if (!a) { try { const r = await api.one(id); if (r) a = fromRow(r); } catch (e) { console.error(e); } }
  if (!a) { clearHash(); toast('That ad isn’t available any more.'); return; }
  cur = a;
  const own = a.uid === myId(), link = adLink(a), wa = waDigits(a.phone);
  const contact = a.sample
    ? '<p>This is an example listing, so there’s no real seller to contact.</p>'
    : `<p class="big">${esc(a.phone)}</p><div class="acts">${wa.length >= 9 ? `<a class="btn" href="${esc('https://wa.me/' + wa + '?text=' + encodeURIComponent('Hi, I saw your ad “' + a.title + '” on A83: ' + link))}" target="_blank" rel="noopener">WhatsApp</a>` : ''}<a class="btn ghost" href="${esc('tel:' + a.phone.replace(/[^\d+]/g, ''))}">Call</a><button type="button" class="btn ghost" id="cp">Copy number</button></div>${a.email ? `<p>Email: <a href="${esc('mailto:' + a.email)}">${esc(a.email)}</a></p>` : ''}`;
  $('#adBody').innerHTML = `<div class="dh"><div class="tags">${tagHTML(a)}<span class="tag">${esc(catOf(a.cat).name)}</span>${a.hidden ? '<span class="tag tw">Hidden</span>' : ''}</div><button type="button" class="x" data-close aria-label="Close">×</button></div>
  <div class="adv">${picHTML(a)}<div class="info"><h2 id="adT">${esc(a.title)}</h2><div class="price">${esc(money(a))}</div><div class="meta">${esc([where(a), 'Posted ' + ago(a.created)].filter(Boolean).join(' · '))}</div>${a.desc ? `<p class="desc">${esc(a.desc)}</p>` : ''}
  <div class="seller"><p><span class="meta">Sold by</span><br><b>${esc(a.seller || 'Seller')}</b></p>${contact}</div>
  <p class="tip">Meet somewhere public and check the item before you pay. Never send Mobile Money for an item you haven’t seen.</p>
  ${own ? '' : `<p class="rep" id="rp-box">${reportedIds().includes(a.id) ? 'You reported this ad. Thank you, A83 will check it.' : '<button type="button" class="link" id="rp">Report this ad</button>'}</p>`}
  <div class="acts"><a class="btn ghost sm" href="${esc('https://wa.me/?text=' + encodeURIComponent(a.title + ' on A83: ' + link))}" target="_blank" rel="noopener">Share on WhatsApp</a><button type="button" class="btn ghost sm" id="cl">Copy link</button></div>
  ${own ? `<div class="acts"><button type="button" class="btn ghost" data-act="edit" data-id="${esc(a.id)}">Edit ad</button><button type="button" class="btn ghost" data-act="del" data-id="${esc(a.id)}">Delete ad</button></div>` : ''}</div></div>`;
  if (setHash) { try { history.replaceState(null, '', '#ad-' + a.id); } catch (e) {} }
  if (!$('#dAd').open) $('#dAd').showModal();
  if (!own && !a.sample && !seenOnPage(a.id)) track('view', a.id);
}
// Already counted when they came from the ad's own page (page.js)
const seenOnPage = id => { try { return sessionStorage.getItem('a83-v-' + id) === 'true'; } catch (e) { return false; } };
async function route() {
  if (location.hash === '#post') { history.replaceState(null, '', location.pathname); needAccount(() => startPost(), 'Sign in or create a free account to post your ad.'); return; }
  const m = location.hash.match(/^#(ad|report)-([A-Za-z0-9-]{1,64})$/); if (!m) return;
  cur = null; await openAd(m[2], false);
  if (m[1] === 'report' && cur && $('#rp')) openReport(cur);
}

/* ---------- Reporting an ad ---------- */
const REASONS = { scam: 'Looks like a scam or fraud', sold: 'Sold, or the seller doesn’t answer', wrong: 'Wrong price, photo or category', offensive: 'Offensive or not allowed', other: 'Something else' };
const reportedIds = () => { const v = LS.get('a83-reported', []); return Array.isArray(v) ? v : []; };
let repAd = null;
function openReport(a) {
  repAd = a; $('#rf').reset(); $('#r-err').textContent = '';
  $('#r-ad').textContent = '“' + a.title + '”' + (a.seller ? ' by ' + a.seller : '');
  $('#r-reasons').innerHTML = Object.entries(REASONS).map(([k, t]) => `<label><input type="radio" name="reason" value="${k}" required> ${esc(t)}</label>`).join('');
  $('#dReport').showModal();
}
$('#rf').addEventListener('submit', async e => {
  e.preventDefault();
  const reason = (($('#rf').querySelector('[name=reason]:checked')) || {}).value;
  if (!reason || !repAd) { $('#r-err').textContent = 'Choose what’s wrong with this ad.'; return; }
  const go = $('#r-go'); go.disabled = true; go.textContent = 'Sending…';
  try {
    await api.report(repAd.id, reason, $('#r-note').value.trim().slice(0, 300));
    LS.set('a83-reported', [...reportedIds(), repAd.id].slice(-200));
    $('#dReport').close();
    const box = $('#rp-box'); if (box && cur && cur.id === repAd.id) box.textContent = 'You reported this ad. Thank you, A83 will check it.';
    toast('Thank you. A83 will check this ad.');
  } catch (err) { console.error(err); $('#r-err').textContent = dbErr(err); }
  finally { go.disabled = false; go.textContent = 'Send report'; }
});

/* ---------- Post / edit form ---------- */
const pf = $('#pf');
const val = k => $('#f-' + k).value.trim();
const readForm = () => ({ title: val('title'), cat: val('cat'), price: Math.max(0, parseFloat(val('price')) || 0), region: val('region'), loc: val('loc'), desc: val('desc'), seller: val('seller'), phone: val('phone'), email: val('email'), plan: (pf.querySelector('[name=plan]:checked') || {}).value || 'free' });
const FIELDS = ['title', 'cat', 'price', 'region', 'loc', 'desc', 'seller', 'phone', 'email'];
function setPhoto(o) {
  fp = { preview: '', blob: null, dataUrl: '', keepPath: '', ...o };
  const im = $('#f-prev'); im.hidden = !fp.preview;
  if (fp.preview) im.src = fp.preview; else im.removeAttribute('src');
  $('#f-rm').hidden = !fp.preview; $('#f-pick').textContent = fp.preview ? 'Change photo' : 'Choose photo';
}
function needAccount(then, why) {
  if (!LIVE || S.user) { then(); return; }
  afterAuth = then; openAuth('in', why);
}
function openPost(a, plan) {
  editing = a || null;
  pf.reset(); $('#f-err').textContent = '';
  const d = a ? { title: a.title, cat: a.cat, price: a.price || '', region: a.region, loc: a.loc, desc: a.desc, seller: a.seller, phone: a.phone, email: a.email } : (LS.get('a83-draft', {}) || {});
  for (const k of FIELDS) if (d[k] != null) $('#f-' + k).value = d[k];
  if (!$('#f-region').value) $('#f-region').value = 'Greater Accra';
  if (!$('#f-cat').value) $('#f-cat').value = CATS[0].id;
  $('#f-planbox').hidden = !!a;
  const r = $('#f-plan-' + (RANK[plan] !== undefined ? plan : 'free')); if (r) r.checked = true;
  setPhoto(a && a.photo ? { preview: a.photo, keepPath: a.photoPath } : {});
  $('#postT').textContent = a ? 'Edit your ad' : 'Post an ad';
  $('#f-go').textContent = a ? 'Save changes' : 'Publish ad';
  if (!$('#dPost').open) $('#dPost').showModal();
}
const liveCount = () => S.mine.filter(a => !a.hidden).length;
const atLimit = () => S.seller.limit < NO_LIMIT && liveCount() >= S.seller.limit;
async function startPost(plan) {
  if (!S.mineLoaded && (!LIVE || S.user)) await refreshMine();
  if (atLimit()) openLimit(); else openPost(null, plan);
}
async function shrink(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = url; });
    const k = Math.min(1, 1280 / Math.max(img.naturalWidth, img.naturalHeight));
    const cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round(img.naturalWidth * k)); cv.height = Math.max(1, Math.round(img.naturalHeight * k));
    const ctx = cv.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height); ctx.drawImage(img, 0, 0, cv.width, cv.height);
    let q = .82, blob = await new Promise(r => cv.toBlob(r, 'image/jpeg', q));
    while (blob && blob.size > 350000 && q > .4) { q -= .1; blob = await new Promise(r => cv.toBlob(r, 'image/jpeg', q)); }
    if (!blob) throw new Error('encode failed');
    return { blob, dataUrl: cv.toDataURL('image/jpeg', q) };
  } finally { URL.revokeObjectURL(url); }
}
const dbErr = e => {
  const m = String((e && (e.message || e.error_description)) || '');
  const daily = m.match(/up to (\d+) ads a day/); if (daily) return `You can post up to ${daily[1]} ads a day. Please try again tomorrow.`;
  if (/JWT|not authenticated|row-level security|violates row/i.test(m)) return 'Please sign in again, then try once more.';
  if (/check constraint/i.test(m)) return 'Some details aren’t valid. Check the title (3+ letters), your name and phone number.';
  if (/Failed to fetch|NetworkError|network/i.test(m)) return 'No connection. Check your internet and try again.';
  if (/Payload too large|exceeded the maximum/i.test(m)) return 'That photo is too large. Try another one.';
  return 'That didn’t work. Please try again.';
};

pf.addEventListener('submit', async e => {
  e.preventDefault();
  const d = readForm(), was = editing;
  if (d.title.length < 3 || d.seller.length < 2 || d.phone.replace(/\D/g, '').length < 7 || !d.region) { $('#f-err').textContent = 'Add a title, your name, a phone number and a region.'; return; }
  const go = $('#f-go'); go.disabled = true; go.textContent = 'Saving…'; $('#f-err').textContent = '';
  let newPath = '';
  try {
    if (fp.blob) newPath = await api.upload(fp);
    const path = newPath || fp.keepPath || '';
    const row = { title: d.title, category: d.cat, price: d.price || null, region: d.region, location: d.loc, description: d.desc, seller_name: d.seller, phone: d.phone, email: d.email, photo_path: path };
    let saved;
    if (was) {
      saved = await api.update(was.id, row);
      if (was.photoPath && was.photoPath !== path) api.unlink(was.photoPath);
    } else {
      if (d.plan !== 'free') row.requested_plan = d.plan;
      saved = await api.insert(row);
      LS.set('a83-draft', { seller: d.seller, phone: d.phone, email: d.email, region: d.region, loc: d.loc });
    }
    $('#dPost').close();
    S.cat = 'all'; S.q = ''; $('#find').value = ''; $('#hq').value = '';
    await refreshAll();
    if (was) toast('Changes saved');
    else {
      const ad = fromRow(saved);
      // Paid plan: payment details first; the share screen opens when that window closes.
      if (d.plan !== 'free') { shareNext = ad; openPay(ad, d.plan); } else openShare(ad);
    }
  } catch (err) {
    console.error(err);
    if (newPath) api.unlink(newPath);
    if (/A83_LIMIT/.test(String(err && err.message))) { $('#dPost').close(); await refreshMine(); openLimit(); return; }
    $('#f-err').textContent = dbErr(err);
  } finally { go.disabled = false; go.textContent = was ? 'Save changes' : 'Publish ad'; }
});
pf.addEventListener('input', e => {
  if (editing || e.target.type === 'file' || e.target.type === 'radio') return;
  const d = readForm(); delete d.plan; if (!d.price) d.price = ''; LS.set('a83-draft', d);
});
$('#f-pick').addEventListener('click', () => $('#f-photo').click());
$('#f-rm').addEventListener('click', () => setPhoto({}));
$('#f-photo').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try { const p = await shrink(f); setPhoto({ preview: p.dataUrl, blob: p.blob, dataUrl: p.dataUrl }); $('#f-err').textContent = ''; }
  catch (err) { $('#f-err').textContent = 'That photo couldn’t be read. Try a JPEG or PNG.'; }
});

/* ---------- Sharing an ad (shown right after posting, and from My ads) ---------- */
let shareAd = null, shareNext = null;
const shareText = a => `For sale on A83: ${a.title} – ${money(a)}${where(a) ? ' (' + where(a) + ')' : ''}. See photos and contact me here: ${adLink(a)}`;
async function openShare(a, fresh = true) {
  shareAd = a;
  if (!pages.has(a.id)) await Promise.race([loadPages(), new Promise(r => setTimeout(r, 1500))]);
  $('#shareBody').innerHTML = `<div class="dh"><h2 id="shareT">${fresh ? 'Your ad is live' : 'Share your ad'}</h2><button type="button" class="x" data-close aria-label="Close">×</button></div>
  <div class="shr">${picHTML(a, 'th')}<div><h3>${esc(a.title)}</h3><div class="price">${esc(money(a))}</div><div class="meta">${esc(where(a))}</div></div></div>
  <p>${fresh ? 'Now get it seen. ' : ''}Every share brings buyers to your ad. Post it on your <b>WhatsApp Status</b> and in your groups.</p>
  <div class="stack">
    <a class="btn" href="${esc('https://wa.me/?text=' + encodeURIComponent(shareText(a)))}" target="_blank" rel="noopener">Share on WhatsApp</a>
    ${navigator.share ? '<button type="button" class="btn ghost" id="sh-more">More apps: Facebook, Instagram, SMS…</button>' : ''}
    <button type="button" class="btn ghost" id="sh-copy">Copy link</button>
  </div>
  <p class="tip">For your Status: tap Share on WhatsApp, then choose <b>My status</b> at the top of the list.</p>
  ${LIVE && a.photo && !pages.has(a.id) ? '<p class="tip">Share it again in about an hour from <b>My ads</b>, and the link will show your own photo.</p>' : ''}
  <button type="button" class="link" data-close>${fresh ? 'Done, take me to the ads' : 'Close'}</button>`;
  $('#dShare').showModal();
}
$('#dPay').addEventListener('close', () => { if (shareNext) { const a = shareNext; shareNext = null; openShare(a); } });

/* ---------- Paying for Boost / Featured ---------- */
function openPay(a, plan) {
  const price = PRICES[plan], name = PLAN_NAME[plan];
  // Renewing: the same plan is still running, so the new days are added after it ends.
  const renew = a.plan === plan && a.until > Date.now();
  const after = renew
    ? `We’ll add ${DAYS} more days as soon as the payment arrives, so your ad stays ${esc(name)} until at least ${esc(day(a.until + DAYS * 864e5))}. You won’t lose the days you have left.`
    : `We’ll switch on ${esc(name)} for ${DAYS} days as soon as the payment arrives. You’ll see it under My ads.`;
  const how = CFG.momoNumber
    ? `<div class="paybox"><span>Send by Mobile Money</span><b>${esc(cedis(price))}</b><span>to ${esc(CFG.momoName || 'A83')}, ${esc(CFG.momoNumber)}</span><span>Reference: <b>${esc(ref(a))}</b></span></div><p>${after}</p>`
    : `<div class="paybox"><span>${esc(name)} for ${DAYS} ${renew ? 'more ' : ''}days</span><b>${esc(cedis(price))}</b><span>Reference: <b>${esc(ref(a))}</b></span></div><p>A83 will contact you on ${esc(a.phone)} with payment details, and ${renew ? `add ${DAYS} more days to ${esc(name)}` : `switch on ${esc(name)}`} once payment arrives.</p>`;
  const intro = renew ? `Your ad “${esc(a.title)}” is ${esc(name)} until ${esc(day(a.until))}.` : `Your ad “${esc(a.title)}” is live now as a free listing.`;
  $('#payBody').innerHTML = `<div class="dh"><h2 id="payT">${renew ? 'Renew' : 'Switch on'} ${esc(name)}</h2><button type="button" class="x" data-close aria-label="Close">×</button></div><p>${intro}</p>${how}<button type="button" class="btn" data-close>Done</button>`;
  $('#dPay').showModal();
}

/* ---------- Ad limit and the Seller plan ---------- */
function openLimit() {
  const lim = S.seller.limit, n = liveCount(), onPlan = S.seller.ends > Date.now();
  const body = onPlan
    ? `<p>The Seller plan keeps up to ${lim} ads at a time, and you have ${n}. Delete an ad you’ve sold to post a new one.</p><button type="button" class="btn" data-mine>Go to My ads</button>`
    : `<p>A free account keeps up to ${lim} ads at a time, and you have ${n}. To post another:</p><ul class="opts"><li>delete an ad you’ve sold, or</li><li>get the <b>Seller plan</b>: up to ${SELLER_ADS} ads for ${esc(cedis(PRICES.seller))} a month.</li></ul>
      <div class="stack"><button type="button" class="btn" data-seller>${S.seller.requested ? 'How to pay for the Seller plan' : 'Get the Seller plan'}</button><button type="button" class="btn ghost" data-mine>Go to My ads</button></div>`;
  $('#payBody').innerHTML = `<div class="dh"><h2 id="payT">You have ${n} ads</h2><button type="button" class="x" data-close aria-label="Close">×</button></div>${body}`;
  if (!$('#dPay').open) $('#dPay').showModal();
}
async function sellerFlow() {
  if (!S.mineLoaded && (!LIVE || S.user)) await refreshMine();
  if (!S.seller.requested) {
    try { await api.requestSeller(); S.seller.requested = true; renderMine(); }
    catch (err) { console.error(err); toast(dbErr(err)); return; }
  }
  openSellerPay();
}
function openSellerPay() {
  const renew = S.seller.ends > Date.now(), price = cedis(PRICES.seller), code = sellerRef(myId());
  const after = renew
    ? `We’ll add ${SELLER_DAYS} more days as soon as the payment arrives, so your Seller plan runs until at least ${esc(day(S.seller.ends + SELLER_DAYS * 864e5))}.`
    : `We’ll switch it on for ${SELLER_DAYS} days as soon as the payment arrives. You’ll see it at the top of My ads.`;
  const how = CFG.momoNumber
    ? `<div class="paybox"><span>Send by Mobile Money</span><b>${esc(price)}</b><span>to ${esc(CFG.momoName || 'A83')}, ${esc(CFG.momoNumber)}</span><span>Reference: <b>${esc(code)}</b></span></div><p>${after}</p>`
    : `<div class="paybox"><span>Seller plan for ${SELLER_DAYS} days</span><b>${esc(price)}</b><span>Reference: <b>${esc(code)}</b></span></div><p>A83 will contact you with payment details. ${after}</p>`;
  const intro = renew ? `Your Seller plan runs until ${esc(day(S.seller.ends))}.` : `Keep up to ${SELLER_ADS} ads live at once instead of ${FREE_ADS}. Boost or feature any of them on top.`;
  $('#payBody').innerHTML = `<div class="dh"><h2 id="payT">${renew ? 'Renew the Seller plan' : 'Get the Seller plan'}</h2><button type="button" class="x" data-close aria-label="Close">×</button></div><p>${intro}</p>${how}<button type="button" class="btn" data-close>Done</button>`;
  if (!$('#dPay').open) $('#dPay').showModal();
}
function planNote() {
  const sp = S.seller, lim = sp.limit, n = liveCount(), paused = pausedIds(S.mine, lim).size;
  if (lim >= NO_LIMIT || (LIVE && !S.user)) return '';
  const onPlan = sp.ends > Date.now();
  const btn = sp.requested ? 'How to pay' : onPlan ? 'Renew' : 'Get the Seller plan';
  const line = onPlan
    ? `<b>Seller plan</b> until ${esc(day(sp.ends))} · ${n} of ${lim} ads`
    : `<b>${n} of ${lim}</b> free ads used. Need more? The Seller plan keeps up to ${SELLER_ADS} ads live for ${esc(cedis(PRICES.seller))} a month.`;
  return `<div class="plannote"><p>${line}${sp.requested ? `<span class="req">${onPlan ? 'Renewal' : 'Seller plan'} requested: waiting for your payment.</span>` : ''}</p><button type="button" class="btn sm${onPlan && !sp.requested ? ' ghost' : ''}" data-seller>${btn}</button>
    ${paused ? `<p class="warn">${paused === 1 ? '1 ad is' : paused + ' ads are'} paused: buyers can’t see ${paused === 1 ? 'it' : 'them'} because you have more than ${lim} ads. Delete ads you’ve sold, or get the Seller plan, to bring ${paused === 1 ? 'it' : 'them'} back.</p>` : ''}</div>`;
}

/* ---------- My ads ---------- */
function statusTags(a, paused) {
  const t = [];
  if (a.hidden) t.push('<span class="tag tw">Hidden by A83</span>');
  if (paused) t.push('<span class="tag tw">Paused: over your ad limit</span>');
  if (a.plan !== 'free') t.push(`<span class="tag ${a.plan === 'featured' ? 'tf' : 'tb'}">${PLAN_NAME[a.plan]}${a.until ? ' until ' + esc(day(a.until)) : ''}</span>`);
  if (a.req) t.push(`<span class="tag">${PLAN_NAME[a.req]} ${a.req === a.plan ? 'renewal ' : ''}requested</span>`);
  if (!t.length) t.push('<span class="tag">Live · free</span>');
  return `<div class="tags">${t.join('')}</div>`;
}
function renderMine() {
  $('#m-who').textContent = LIVE ? (S.user ? 'Signed in as ' + S.user.email : '') : 'Demo account';
  $('#m-admin').hidden = !S.admin;
  $('#m-out').hidden = !LIVE;
  $('#m-plan').innerHTML = planNote();
  const paused = pausedIds(S.mine, S.seller.limit);
  $('#m-list').innerHTML = S.mine.length ? S.mine.map(a => `<div class="r">${picHTML(a, 'th')}<div><h3>${esc(a.title)}</h3><div class="meta">${esc(money(a))} · ${esc(ago(a.created))}</div>${statusTags(a, paused.has(a.id))}</div><div class="acts">
    <button type="button" class="btn ghost sm" data-act="view" data-id="${esc(a.id)}">View</button>
    <button type="button" class="btn ghost sm" data-act="edit" data-id="${esc(a.id)}">Edit</button>
    ${!a.hidden && !paused.has(a.id) ? `<button type="button" class="btn ghost sm" data-act="share" data-id="${esc(a.id)}">Share</button>` : ''}
    ${a.plan === 'free' && !a.req && !a.hidden ? `<button type="button" class="btn ghost sm" data-act="req-boost" data-id="${esc(a.id)}">Boost</button><button type="button" class="btn sm" data-act="req-featured" data-id="${esc(a.id)}">Feature</button>` : ''}
    ${a.plan !== 'free' && !a.req && !a.hidden ? `<button type="button" class="btn sm" data-act="req-${a.plan}" data-id="${esc(a.id)}">Renew ${esc(PLAN_NAME[a.plan])}</button>` : ''}
    ${a.req ? `<button type="button" class="btn ghost sm" data-act="pay" data-id="${esc(a.id)}">How to pay</button>` : ''}
    <button type="button" class="btn ghost sm" data-act="del" data-id="${esc(a.id)}">Delete</button></div></div>`).join('')
    : '<div class="empty"><p>You haven’t posted any ads yet.</p><button type="button" class="btn" data-post>Post an ad</button></div>';
}
async function openMine() { renderMine(); if (!$('#dMine').open) $('#dMine').showModal(); await refreshMine(); }

/* ---------- Admin ---------- */
async function loadStats() {
  S.stats = null; S.statsErr = '';
  if (LIVE) {
    try { const { data, error } = await sb.rpc('visit_stats', { days: 30 }); if (error) throw error; S.stats = data || []; }
    catch (e) { console.error(e); S.statsErr = 'Visitor numbers couldn’t load. Check your connection and try again.'; }
  }
  if (S.admView === 'stats') renderAdmin();
}
function statsHTML() {
  if (!LIVE) return '<div class="empty"><p>Visitor numbers appear once A83 is connected to its database.</p></div>';
  if (S.statsErr) return `<div class="empty"><p>${esc(S.statsErr)}</p></div>`;
  if (!S.stats) return '<div class="empty"><p>Loading visitor numbers…</p></div>';
  const by = {}; S.stats.forEach(r => { by[String(r.day)] = { v: +r.visits || 0, a: +r.views || 0, c: +r.contacts || 0 }; });
  const days = []; const d = new Date();
  for (let i = 0; i < 30; i++) { const k = ymd(d); days.push({ k, d: new Date(d), ...(by[k] || { v: 0, a: 0, c: 0 }) }); d.setDate(d.getDate() - 1); }
  const sum = (n, f) => days.slice(0, n).reduce((t, x) => t + x[f], 0);
  const n = x => x.toLocaleString('en-GB');
  const top = Math.max(1, ...days.slice(0, 14).map(x => x.v));
  return `<div class="stats">
    <div><b>${n(sum(7, 'v'))}</b><span>visitors</span></div>
    <div><b>${n(sum(7, 'a'))}</b><span>ad views</span></div>
    <div><b>${n(sum(7, 'c'))}</b><span>WhatsApp and call taps</span></div></div>
  <p class="meta">Last 7 days. Last 30 days: ${n(sum(30, 'v'))} visitors, ${n(sum(30, 'a'))} ad views, ${n(sum(30, 'c'))} taps. Each phone or computer counts once a day; your own visits as admin aren’t counted.</p>
  <div class="days">${days.slice(0, 14).map(x => `<div class="dr"><span>${esc(x.d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }))}</span><div class="dt"><i style="width:${(x.v / top * 100).toFixed(1)}%"></i></div><span>${n(x.v)} visitors · ${n(x.a)} views · ${n(x.c)} taps</span></div>`).join('')}</div>`;
}
function reportsHTML(q) {
  if (!S.admReports) return '<div class="empty"><p>Loading reports…</p></div>';
  const by = new Map();
  for (const r of S.admReports) { const k = String(r.ad_id); if (!by.has(k)) by.set(k, []); by.get(k).push(r); }
  let list = [...by.entries()].map(([id, rs]) => ({ a: S.admAds.find(x => x.id === id), rs })).filter(x => x.a);
  if (q) list = list.filter(x => [x.a.title, x.a.seller, x.a.phone, x.a.region, x.a.loc].join(' ').toLowerCase().includes(q));
  if (!list.length) return `<div class="empty"><p>${q ? 'No reported ads match.' : 'No reports right now.'}</p></div>`;
  list.sort((x, y) => y.rs.length - x.rs.length || Date.parse(y.rs[0].at) - Date.parse(x.rs[0].at));
  return list.map(({ a, rs }) => {
    const n = {}; rs.forEach(r => { n[r.reason] = (n[r.reason] || 0) + 1; });
    const why = Object.keys(REASONS).filter(k => n[k]).map(k => `<span class="tag">${esc(REASONS[k])}${n[k] > 1 ? ' ×' + n[k] : ''}</span>`).join('');
    const notes = rs.filter(r => r.note).slice(0, 3).map(r => `<li>“${esc(r.note)}” <span class="meta">· ${esc(ago(Date.parse(r.at)))}</span></li>`).join('');
    return `<div class="r">${picHTML(a, 'th')}<div><h3>${esc(a.title)}</h3><div class="meta">${esc([a.seller, a.phone, where(a)].filter(Boolean).join(' · '))}</div>
    <div class="tags"><span class="tag tw">${rs.length} ${rs.length === 1 ? 'report' : 'reports'}</span>${why}${a.hidden ? '<span class="tag tw">Hidden</span>' : ''}</div>${notes ? `<ul class="notes">${notes}</ul>` : ''}</div><div class="acts">
    <button type="button" class="btn ghost sm" data-act="view" data-id="${esc(a.id)}">View</button>
    <button type="button" class="btn sm" data-act="a-hide" data-id="${esc(a.id)}">${a.hidden ? 'Unhide' : 'Hide ad'}</button>
    <button type="button" class="btn ghost sm" data-act="del" data-id="${esc(a.id)}">Delete ad</button>
    <button type="button" class="btn ghost sm" data-ract="clear" data-id="${esc(a.id)}">Dismiss reports</button></div></div>`;
  }).join('');
}
async function clearReports(b) {
  b.disabled = true;
  try { await api.clearReports(b.dataset.id); toast('Reports dismissed'); await refreshAdmin(); }
  catch (err) { console.error(err); toast(dbErr(err)); b.disabled = false; }
}
function sellersHTML(q) {
  if (!S.admSellers) return '<div class="empty"><p>Loading sellers…</p></div>';
  let list = S.admSellers.map(r => ({ uid: String(r.user_id), email: String(r.email || ''), name: String(r.seller_name || ''), phone: String(r.phone || ''), ends: r.ends_at ? Date.parse(r.ends_at) : 0, req: !!r.requested_at, ads: +r.ads || 0 }));
  if (q) list = list.filter(x => [x.name, x.email, x.phone, sellerRef(x.uid)].join(' ').toLowerCase().includes(q));
  if (!list.length) return `<div class="empty"><p>${q ? 'No sellers found.' : 'No sellers yet.'}</p></div>`;
  return list.map(x => { const on = x.ends > Date.now(); return `<div class="r"><div class="th ini" aria-hidden="true">${esc((x.name || x.email || '?').charAt(0).toUpperCase())}</div><div><h3>${esc(x.name || x.email)}</h3><div class="meta">${esc([x.email, x.phone, x.ads + (x.ads === 1 ? ' ad' : ' ads')].filter(Boolean).join(' · '))}</div>
    <div class="tags">${on ? `<span class="tag tf">Seller plan until ${esc(day(x.ends))}</span>` : x.ends ? '<span class="tag">Seller plan ended</span>' : '<span class="tag">Free account</span>'}${x.req ? `<span class="tag">Seller plan ${on ? 'renewal ' : ''}requested</span>` : ''}</div>
    ${x.req ? `<p class="meta">Payment reference: <b>${esc(sellerRef(x.uid))}</b> · ${esc(cedis(PRICES.seller))}</p>` : ''}</div><div class="acts">
    <button type="button" class="btn sm" data-sact="add" data-uid="${esc(x.uid)}">${on ? `Add ${SELLER_DAYS} days` : `Switch on ${SELLER_DAYS} days`}</button>
    ${on ? `<button type="button" class="btn ghost sm" data-sact="end" data-uid="${esc(x.uid)}">End plan</button>` : ''}
    ${x.req ? `<button type="button" class="btn ghost sm" data-sact="clear" data-uid="${esc(x.uid)}">Clear request</button>` : ''}</div></div>`; }).join('');
}
async function sellerAct(b) {
  const k = b.dataset.sact;
  if (k === 'end' && !b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'Tap again to end'; return; }
  b.disabled = true;
  try {
    const e = await api.adminSeller(b.dataset.uid, k);
    toast(k === 'add' ? 'Seller plan on until ' + day(Date.parse(e)) : k === 'end' ? 'Seller plan ended' : 'Request cleared');
    await Promise.all([refreshAdmin(), loadAds(), b.dataset.uid === myId() ? refreshMine() : null]);
  } catch (err) { console.error(err); toast(dbErr(err)); b.disabled = false; }
}
function renderAdmin() {
  document.querySelectorAll('[data-view]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.view === S.admView)));
  $('#adm-q').hidden = S.admView === 'stats';
  const sReq = (S.admSellers || []).filter(r => r.requested_at).length;
  document.querySelector('[data-view=sellers]').textContent = 'Seller plans' + (sReq ? ' (' + sReq + ' new)' : '');
  if (S.admView === 'stats') { $('#adm-list').innerHTML = statsHTML(); return; }
  const nRep = new Set((S.admReports || []).map(r => String(r.ad_id))).size;
  document.querySelector('[data-view=reports]').textContent = 'Reports' + (nRep ? ' (' + nRep + ')' : '');
  if (S.admView === 'sellers') { $('#adm-list').innerHTML = sellersHTML($('#adm-q').value.trim().toLowerCase()); return; }
  if (S.admView === 'reports') { $('#adm-list').innerHTML = reportsHTML($('#adm-q').value.trim().toLowerCase()); return; }
  const q = $('#adm-q').value.trim().toLowerCase();
  let list = S.admAds;
  if (S.admView === 'req') list = list.filter(a => a.req);
  if (q) list = list.filter(a => [a.title, a.seller, a.phone, a.region, a.loc].join(' ').toLowerCase().includes(q));
  const nReq = S.admAds.filter(a => a.req).length;
  document.querySelector('[data-view=req]').textContent = 'Plan requests (' + nReq + ')';
  $('#adm-list').innerHTML = list.length ? list.map(a => `<div class="r">${picHTML(a, 'th')}<div><h3>${esc(a.title)}</h3><div class="meta">${esc(a.seller)} · ${esc(a.phone)} · ${esc(where(a))} · ${esc(ago(a.created))}</div>${statusTags(a)}${a.req ? `<p class="meta">Payment reference: <b>${esc(ref(a))}</b> · ${esc(cedis(PRICES[a.req]))}</p>` : ''}</div><div class="acts">
    <button type="button" class="btn ghost sm" data-act="view" data-id="${esc(a.id)}">View</button>
    <button type="button" class="btn sm" data-act="a-featured" data-id="${esc(a.id)}">Feature ${DAYS} days</button>
    <button type="button" class="btn ghost sm" data-act="a-boost" data-id="${esc(a.id)}">Boost ${DAYS} days</button>
    ${a.plan !== 'free' ? `<button type="button" class="btn ghost sm" data-act="a-end" data-id="${esc(a.id)}">End plan</button>` : ''}
    ${a.req ? `<button type="button" class="btn ghost sm" data-act="a-decline" data-id="${esc(a.id)}">Clear request</button>` : ''}
    <button type="button" class="btn ghost sm" data-act="a-hide" data-id="${esc(a.id)}">${a.hidden ? 'Unhide' : 'Hide'}</button>
    <button type="button" class="btn ghost sm" data-act="del" data-id="${esc(a.id)}">Delete</button></div></div>`).join('')
    : `<div class="empty"><p>${S.admView === 'req' ? 'No plan requests right now.' : 'No ads found.'}</p></div>`;
}
async function openAdmin() { renderAdmin(); if (!$('#dAdmin').open) $('#dAdmin').showModal(); await refreshAdmin(); }

/* ---------- Accounts ---------- */
function setAuthMode(m) {
  authMode = m;
  $('#authT').textContent = { in: 'Sign in', up: 'Create your account', reset: 'Reset your password' }[m];
  $('#a-passbox').hidden = m === 'reset'; $('#a-pass').required = m !== 'reset';
  $('#a-pass').autocomplete = m === 'up' ? 'new-password' : 'current-password';
  $('#a-go').textContent = { in: 'Sign in', up: 'Create account', reset: 'Send reset link' }[m];
  $('#a-toup').hidden = m === 'up'; $('#a-toin').hidden = m === 'in'; $('#a-toreset').hidden = m === 'reset';
  $('#a-err').textContent = ''; $('#a-ok').textContent = '';
}
function openAuth(m, why) {
  setAuthMode(m || 'in');
  $('#a-why').hidden = !why; $('#a-why').textContent = why || '';
  if (!$('#dAuth').open) $('#dAuth').showModal();
  showCaptcha();
}

/* Anti-bot check (Cloudflare Turnstile) on sign-in, sign-up and password reset.
   Off until config.js has turnstileSiteKey; Supabase checks the answer once its
   Bot and Abuse Protection is switched on with the matching secret key. */
const CAP_KEY = String(CFG.turnstileSiteKey || '');
// capErr: Cloudflare's error code when the check failed on this phone; capNoLoad: its script didn't load;
// capRetried: we already loaded the check again once after a failure.
let capId = null, capToken = '', capLoading = null, capNoLoad = false, capErr = '', capRetried = false, capTimer = 0;
function loadCaptcha() {
  if (window.turnstile) return Promise.resolve(true);
  return capLoading || (capLoading = new Promise(res => {
    const sc = document.createElement('script');
    sc.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    sc.async = true; sc.onload = () => res(true); sc.onerror = () => { capLoading = null; res(false); };
    document.head.appendChild(sc);
  }));
}
// Always draws a fresh check: an old one can stop working while the phone is locked
// or the page sits in the background, and then it never gives an answer.
async function showCaptcha() {
  if (!CAP_KEY) return;
  $('#a-cap').hidden = false; $('#a-recap').hidden = true;
  capToken = ''; capErr = ''; clearTimeout(capTimer);
  if (!(await loadCaptcha()) || !window.turnstile) {
    capNoLoad = true; $('#a-recap').hidden = false;
    $('#a-err').textContent = 'The security check couldn’t load. Check your internet connection, then tap “Load the security check again”.';
    return;
  }
  capNoLoad = false;
  if (capId !== null) { try { window.turnstile.remove(capId); } catch (e) {} capId = null; }
  capId = window.turnstile.render('#a-cap', {
    sitekey: CAP_KEY, theme: 'auto', size: 'flexible', language: 'en',
    callback: t => {
      capToken = t; capErr = ''; capRetried = false; clearTimeout(capTimer); $('#a-recap').hidden = true;
      if (/^(Please wait a moment for the security check|The security check had a problem|The security check couldn’t load)/.test($('#a-err').textContent)) $('#a-err').textContent = '';
    },
    'expired-callback': () => { capToken = ''; },
    'timeout-callback': () => { capToken = ''; $('#a-recap').hidden = false; },
    'error-callback': code => { capToken = ''; capErr = String(code || 'unknown'); $('#a-recap').hidden = false; console.warn('Security check error', capErr); return true; }
  });
  // No tick after 20 seconds: offer to load the check again.
  capTimer = setTimeout(() => { if (!capToken && $('#dAuth').open) $('#a-recap').hidden = false; }, 20000);
}
$('#a-recap').addEventListener('click', () => { $('#a-err').textContent = ''; showCaptcha(); });
// Coming back to the page (after locking the phone or switching apps) with no valid check: draw a fresh one.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && CAP_KEY && $('#dAuth').open && !capToken) showCaptcha();
});
const authErr = e => {
  const m = String((e && e.message) || '');
  if (/Invalid login credentials/i.test(m)) return 'Wrong email or password.';
  if (/Email not confirmed/i.test(m)) return 'Please confirm your email first: open the link we sent you (check Spam too), then sign in.';
  if (/already registered|already exists/i.test(m)) return 'There’s already an account with this email. Sign in instead.';
  if (/Password should|at least 6/i.test(m)) return 'Use a password of at least 6 characters.';
  if (/rate limit|too many|429/i.test(m)) return 'Too many tries. Please wait a few minutes and try again.';
  if (/Failed to fetch|network/i.test(m)) return 'No connection. Check your internet and try again.';
  if (/captcha/i.test(m)) return 'The security check didn’t work on this phone' + (capErr ? ' (code ' + capErr + ')' : '') + '. Wait for its tick, then try again. If it keeps failing, try another browser, or switch between Wi-Fi and mobile data.';
  return m ? 'That didn’t work: ' + m : 'That didn’t work. Please try again.';
};
$('#af').addEventListener('submit', async e => {
  e.preventDefault();
  if (!LIVE) { $('#a-err').textContent = 'Accounts work once the database is connected (see README.md).'; return; }
  const email = $('#a-email').value.trim(), password = $('#a-pass').value, go = $('#a-go');
  if (CAP_KEY && !capToken) {
    const broken = capErr || capNoLoad;
    // Still working on it: wait for the tick.
    if (!broken) { $('#a-err').textContent = 'Please wait a moment for the security check above to finish (tick its box if it asks), then try again.'; $('#a-recap').hidden = false; return; }
    // It failed on this phone: load it once more before anything else.
    if (!capRetried) { capRetried = true; $('#a-err').textContent = 'The security check had a problem' + (capErr ? ' (code ' + capErr + ')' : '') + ', so we’ve loaded it again. Wait for the tick, then try again.'; showCaptcha(); return; }
    // Failed again: send without it and let Supabase decide, so switching the check off in Supabase still lets people in.
  }
  const captchaToken = capToken || undefined;
  $('#a-err').textContent = ''; $('#a-ok').textContent = ''; go.disabled = true;
  try {
    if (authMode === 'in') {
      const { error } = await sb.auth.signInWithPassword({ email, password, options: { captchaToken } });
      if (error) throw error;
      $('#dAuth').close(); toast('Signed in');
    } else if (authMode === 'up') {
      const { data, error } = await sb.auth.signUp({ email, password, options: { emailRedirectTo: SITE, captchaToken } });
      if (error) throw error;
      if (data.session) { $('#dAuth').close(); toast('Welcome to A83'); }
      else { setAuthMode('in'); $('#a-ok').textContent = 'Almost done: we’ve sent a confirmation link to ' + email + '. Open it, then sign in here. Can’t find it? Check your Spam folder.'; }
    } else {
      const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: SITE, captchaToken });
      if (error) throw error;
      $('#a-ok').textContent = 'If there’s an account for that email, a reset link is on its way.';
    }
  } catch (err) { $('#a-err').textContent = authErr(err); if (CAP_KEY && /captcha/i.test(String(err && err.message))) $('#a-recap').hidden = false; }
  finally { go.disabled = false; if (CAP_KEY) { capToken = ''; if ($('#dAuth').open) showCaptcha(); } } // each check can be used only once
});
$('#npf').addEventListener('submit', async e => {
  e.preventDefault();
  const { error } = await sb.auth.updateUser({ password: $('#np').value });
  if (error) { $('#np-err').textContent = authErr(error); return; }
  $('#dPass').close(); toast('Password updated');
});
async function setUser(u) {
  const changed = (u && u.id) !== (S.user && S.user.id);
  S.user = u || null;
  $('#acct').textContent = S.user ? 'My ads' : 'Sign in';
  if (!S.user) LS.set('a83-me', {}); // page.js reads this, so ad pages don't count a seller's own ads or an admin's visits
  if (!changed) return;
  S.admin = false; S.mine = []; S.mineLoaded = false; S.seller = SELLER0(); S.admSellers = null; S.admReports = null; $('#m-admin').hidden = true;
  if (S.user) LS.set('a83-me', { id: S.user.id });
  if (!S.user) { if ($('#dMine').open) $('#dMine').close(); if ($('#dAdmin').open) $('#dAdmin').close(); return; }
  refreshMine();
  try { const { data } = await sb.rpc('is_admin'); S.admin = data === true; } catch (e) { S.admin = false; }
  $('#m-admin').hidden = !S.admin;
  if (S.admin) LS.set('a83-me', { id: S.user.id, admin: true });
  if (afterAuth) { const f = afterAuth; afterAuth = null; f(); }
}

/* ---------- Toast ---------- */
let tt;
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('on');
  clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 3500);
}
async function copy(text, done) {
  try { await navigator.clipboard.writeText(text); toast(done); } catch (e) { toast('Couldn’t copy. Select it and copy instead.'); }
}

/* ---------- Actions on ads (owner and admin) ---------- */
async function act(b) {
  const a = findAd(b.dataset.id); if (!a) return;
  const k = b.dataset.act;
  if (k === 'view') { openAd(a.id); return; }
  if (k === 'edit') { if ($('#dAd').open) $('#dAd').close(); openPost(a); return; }
  if (k === 'pay') { openPay(a, a.req); return; }
  if (k === 'share') { openShare(a, false); return; }
  if (k === 'del' && !b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'Tap again to delete'; return; }
  b.disabled = true;
  try {
    if (k === 'del') {
      await api.remove(a.id); api.unlink(a.photoPath);
      if ($('#dAd').open && cur && cur.id === a.id) $('#dAd').close();
      toast('Ad deleted');
    } else if (k === 'req-boost' || k === 'req-featured') {
      const plan = k.slice(4);
      await api.update(a.id, { requested_plan: plan });
      await refreshMine(); openPay(a, plan); return;
    } else if (k === 'a-boost' || k === 'a-featured') {
      const plan = k.slice(2), base = Math.max(Date.now(), a.plan === plan && a.until ? a.until : 0);
      await api.update(a.id, { plan, plan_until: new Date(base + DAYS * 864e5).toISOString(), requested_plan: null });
      toast(PLAN_NAME[plan] + ' switched on until ' + day(base + DAYS * 864e5));
    } else if (k === 'a-end') {
      await api.update(a.id, { plan: 'free', plan_until: null }); toast('Plan ended');
    } else if (k === 'a-decline') {
      await api.update(a.id, { requested_plan: null }); toast('Request cleared');
    } else if (k === 'a-hide') {
      await api.update(a.id, { hidden: !a.hidden }); toast(a.hidden ? 'Ad visible again' : 'Ad hidden');
    }
    await refreshAll();
  } catch (err) { console.error(err); toast(dbErr(err)); b.disabled = false; }
}

/* ---------- Events ---------- */
document.addEventListener('click', e => {
  const el = e.target;
  if (el.tagName === 'DIALOG') { el.close(); return; }
  if (cur && el.closest('#adBody .seller a, #cp') && cur.uid !== myId()) track('contact', cur.id);
  const o = el.closest('.open'); if (o) { if (e.ctrlKey || e.metaKey || e.shiftKey) return; e.preventDefault(); openAd(o.dataset.id); return; } // Ctrl/Cmd-click opens the ad's page in a new tab
  const p = el.closest('[data-post]'); if (p) { const plan = p.dataset.plan; if ($('#dPay').open) $('#dPay').close(); needAccount(() => startPost(plan), 'Sign in or create a free account to post your ad.'); return; }
  if (el.closest('[data-seller]')) { needAccount(sellerFlow, 'Sign in or create a free account to get the Seller plan.'); return; }
  if (el.closest('[data-mine]')) { if ($('#dPay').open) $('#dPay').close(); openMine(); return; }
  const sa = el.closest('[data-sact]'); if (sa) { sellerAct(sa); return; }
  if (el.closest('[data-close]')) { el.closest('dialog').close(); return; }
  const c = el.closest('[data-cat]'); if (c) { S.cat = c.dataset.cat; renderGrid(); if (c.closest('#quick')) $('#browse').scrollIntoView(); return; }
  const a = el.closest('[data-act]'); if (a) { act(a); return; }
  const m = el.closest('[data-mode]'); if (m) { setAuthMode(m.dataset.mode); return; }
  const v = el.closest('[data-view]'); if (v) { S.admView = v.dataset.view; renderAdmin(); if (S.admView === 'stats') loadStats(); return; }
  if (el.closest('#acct')) { if (LIVE && !S.user) openAuth('in'); else openMine(); return; }
  if (el.closest('#m-out')) { sb.auth.signOut().then(() => toast('Signed out')); return; }
  if (el.closest('#m-admin')) { openAdmin(); return; }
  if (el.closest('#clr')) { S.q = ''; S.cat = 'all'; S.region = ''; $('#find').value = $('#hq').value = ''; $('#freg').value = $('#hr').value = ''; renderGrid(); return; }
  if (el.closest('#retry')) { S.loading = true; render(); loadAds(); return; }
  if (el.closest('#cp') && cur) { copy(cur.phone, 'Number copied'); return; }
  if (el.closest('#cl') && cur) { copy(adLink(cur), 'Link copied'); return; }
  if (el.closest('#rp') && cur) { openReport(cur); return; }
  const rc = el.closest('[data-ract]'); if (rc) { clearReports(rc); return; }
  if (el.closest('#sh-copy') && shareAd) { copy(adLink(shareAd), 'Link copied. Paste it anywhere.'); return; }
  if (el.closest('#sh-more') && shareAd) { navigator.share({ title: shareAd.title + ' on A83', text: shareText(shareAd) }).catch(() => {}); return; }
});
$('#dAd').addEventListener('close', clearHash);
window.addEventListener('hashchange', route);
$('#hs').addEventListener('submit', e => {
  e.preventDefault();
  S.q = $('#hq').value; S.region = $('#hr').value; $('#find').value = S.q; $('#freg').value = S.region;
  renderGrid(); $('#browse').scrollIntoView();
});
$('#find').addEventListener('input', e => { S.q = e.target.value; renderGrid(); });
$('#freg').addEventListener('change', e => { S.region = e.target.value; $('#hr').value = S.region; renderGrid(); });
$('#sort').addEventListener('change', e => { S.sort = e.target.value; LS.set('a83-sort', S.sort); renderGrid(); });
$('#adm-q').addEventListener('input', renderAdmin);
$('#fprev').addEventListener('click', () => fGo(fIdx() - 1));
$('#fnext').addEventListener('click', () => fGo(fIdx() + 1));
rail.addEventListener('keydown', e => { if (e.key === 'ArrowLeft') { e.preventDefault(); fGo(fIdx() - 1); } else if (e.key === 'ArrowRight') { e.preventDefault(); fGo(fIdx() + 1); } });
rail.addEventListener('scroll', fPos, { passive: true });

/* ---------- Start ---------- */
async function start() {
  const opts = a => a.map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join('');
  const regionOpts = '<option value="">All of Ghana</option>' + opts(REGIONS.map(r => [r, r]));
  $('#hr').innerHTML = regionOpts; $('#freg').innerHTML = regionOpts;
  $('#f-region').innerHTML = opts(REGIONS.map(r => [r, r]));
  $('#f-cat').innerHTML = opts(CATS.map(c => [c.id, c.name]));
  $('#f-plans').innerHTML = PLANS.map(p => `<label><input type="radio" name="plan" value="${p.id}" id="f-plan-${p.id}"${p.id === 'free' ? ' checked' : ''}><span><b>${p.name}</b><small>${esc(cedis(p.price))}${p.per ? ' ' + p.per : ''}</small></span></label>`).join('');
  $('#tiers').innerHTML = PLANS.map(p => `<div class="tier${p.id === 'featured' ? ' hot' : ''}"><h3>${p.name}</h3><div class="amt">${esc(cedis(p.price))}${p.per ? ` <small>${p.per}</small>` : ''}</div><ul>${p.pts.map(x => `<li>${x}</li>`).join('')}</ul><button type="button" class="btn${p.id === 'featured' ? '' : ' ghost'}" data-post data-plan="${p.id}">${p.cta}</button></div>`).join('');
  $('#sellerPlan').innerHTML = `<div><h3>Seller plan</h3><p>For shops and busy sellers: keep up to <b>${SELLER_ADS} ads</b> live at once instead of ${FREE_ADS}. Boost or feature any of them on top.</p></div><div class="buy"><div class="amt">${esc(cedis(PRICES.seller))} <small>a month</small></div><button type="button" class="btn" data-seller>Get the Seller plan</button></div>`;
  $('#quick').innerHTML = CATS.slice(0, 8).map(c => `<button type="button" data-cat="${c.id}">${esc(c.name)}</button>`).join('');
  $('#year').textContent = new Date().getFullYear();
  if (CFG.supportWhatsApp) $('#support').innerHTML = `<a href="${esc('https://wa.me/' + waDigits(CFG.supportWhatsApp))}" target="_blank" rel="noopener">WhatsApp A83</a>`;
  const s = LS.get('a83-sort', 'promoted'); S.sort = ['promoted', 'newest', 'low', 'high'].includes(s) ? s : 'promoted'; $('#sort').value = S.sort;

  if (!LIVE && !HAS_KEYS) {
    $('#demo').hidden = false;
    demo.rows = SAMPLE_ROWS.map(r => ({ ...r }));
    S.admin = true; $('#acct').textContent = 'My ads';
  }
  render();
  loadPages();
  await loadAds();
  const wantsPost = LIVE && location.hash === '#post';
  if (!wantsPost) route();
  if (LIVE) {
    const { data } = await sb.auth.getSession();
    await setUser(data && data.session ? data.session.user : null);
    if (wantsPost) route(); // after the sign-in check, so signed-in sellers go straight to the form
    trackVisit(); // after sign-in check, so the admin's own visits aren't counted
    sb.auth.onAuthStateChange((ev, session) => {
      setTimeout(() => {
        if (ev === 'PASSWORD_RECOVERY') { $('#np-err').textContent = ''; $('#dPass').showModal(); }
        setUser(session ? session.user : null);
      }, 0);
    });
  }
}
start();
}
