#!/usr/bin/env python3
"""Makes A83's search-engine pages.

Copies site/ to an output folder and adds, from the ads that are live right now:
  ad/<id>/index.html          one page per ad (its own title, price, photo and link preview)
  category/<name>/index.html  one page per category
  404.html                    sends links to brand-new ads to the live site
  sitemap.xml                 the list of pages for Google and Bing
  pages.json                  which ads have a page, plus a fingerprint of the whole site

GitHub runs this on every publish and every few minutes (.github/workflows/pages.yml).
Phone numbers and emails are never written into these pages: page.js asks the
database for them when somebody opens the ad.

  python tools/build_pages.py site _site
  python tools/build_pages.py site _site --ads example.json   (practice, no database)
"""
import argparse, gzip, hashlib, html, json, re, shutil, sys, time, urllib.parse, urllib.request
from datetime import datetime, timezone
from pathlib import Path

BASE = 'https://www.a83market.com'
BUCKET = '/storage/v1/object/public/ad-photos/'
# id, short name (as in app.js), page heading, what the page offers, for search results
CATS = [
    ('fashion', 'Fashion', 'Clothes, shoes and jewellery for sale in Ghana', 'clothes, shoes, bags and jewellery'),
    ('electronics', 'Electronics', 'Phones and electronics for sale in Ghana', 'phones, laptops, TVs and other electronics'),
    ('food', 'Food & drink', 'Food and drink for sale in Ghana', 'meals, pastries, drinks and groceries'),
    ('home', 'Home & living', 'Furniture and home items for sale in Ghana', 'furniture, kitchen items and home decor'),
    ('beauty', 'Beauty', 'Beauty and skincare products for sale in Ghana', 'skincare, hair and beauty products'),
    ('vehicles', 'Vehicles', 'Cars and motorbikes for sale in Ghana', 'cars, motorbikes and parts'),
    ('property', 'Property', 'Houses, rooms and land in Ghana', 'houses, rooms, shops and land to rent or buy'),
    ('services', 'Services', 'Services in Ghana', 'local services, from repairs to photography'),
    ('other', 'Other', 'More items for sale in Ghana', 'items that don’t fit another category'),
]
CAT = {c[0]: c for c in CATS}
GOODS = {'fashion', 'electronics', 'food', 'home', 'beauty', 'vehicles', 'other'}
RANK = {'featured': 0, 'boost': 1, 'free': 2}
UUID = re.compile(r'[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}')
PHOTO = re.compile(r'[0-9a-f-]{36}/[0-9a-f-]{8,40}\.(jpg|jpeg|png|webp)')
MONTHS = 'January February March April May June July August September October November December'.split()

esc = lambda v: html.escape(str(v), quote=True)


def fetch_ads(url, key):
    """Every ad buyers can see. Raises if the database can't be reached, so a bad
    moment never publishes a site with all its ad pages missing."""
    cols = 'id,title,category,price,region,location,description,seller_name,photo_path,plan,plan_until,created_at,updated_at'
    rows, page = [], 500
    while True:
        q = f'{url}/rest/v1/ads?select={cols}&hidden=is.false&order=created_at.desc,id&limit={page}&offset={len(rows)}'
        for attempt in range(5):
            try:
                req = urllib.request.Request(q, headers={'apikey': key, 'Accept-Encoding': 'gzip', 'User-Agent': 'page-builder'})
                with urllib.request.urlopen(req, timeout=30) as r:
                    body = r.read()
                    if r.headers.get('Content-Encoding') == 'gzip':
                        body = gzip.decompress(body)
                got = json.loads(body)
                break
            except Exception as e:
                if attempt == 4:
                    raise
                print(f'Database not answering ({e}); trying again', file=sys.stderr)
                time.sleep(10 * (attempt + 1))
        rows += got
        if len(got) < page:
            return rows


def when(s):
    d = datetime.fromisoformat(re.sub(r'\.\d+', '', str(s)).replace('Z', '+00:00'))
    return d if d.tzinfo else d.replace(tzinfo=timezone.utc)


def clean(rows, supabase):
    ads = []
    for r in rows:
        aid = str(r.get('id') or '').lower()
        if not UUID.fullmatch(aid) or not str(r.get('title') or '').strip():
            continue
        plan = r.get('plan') if r.get('plan') in RANK else 'free'
        if plan != 'free' and r.get('plan_until') and when(r['plan_until']) <= datetime.now(timezone.utc):
            plan = 'free'
        line = lambda k: ' '.join(str(r.get(k) or '').split())
        path = str(r.get('photo_path') or '')
        price = float(r['price']) if r.get('price') else 0
        ads.append({
            'id': aid, 'title': line('title'), 'cat': r.get('category') if r.get('category') in CAT else 'other',
            'price': price, 'where': ', '.join(x for x in (line('location'), line('region')) if x),
            'desc': str(r.get('description') or '').strip(), 'seller': line('seller_name') or 'Seller', 'plan': plan,
            'photo': supabase + BUCKET + path if PHOTO.fullmatch(path) else '',
            'made': when(r['created_at']), 'changed': when(r.get('updated_at') or r['created_at']),
            'url': f'/ad/{aid}/',
        })
    return sorted(ads, key=lambda a: (RANK[a['plan']], -a['made'].timestamp(), a['id']))


def money(a):
    p = a['price']
    return ('GH₵ ' + (f'{p:,.0f}' if p == int(p) else f'{p:,.2f}')) if p else 'Price on request'


def date(d):
    return f'{d.day} {MONTHS[d.month - 1]} {d.year}'


def short(text, n):
    text = ' '.join(text.split())
    return text if len(text) <= n else text[:n - 1].rsplit(' ', 1)[0].rstrip(' ,.;:-') + '…'


def data(obj):
    # "<" is written as \u003c so text typed by a seller can never end the script tag
    return '<script type="application/ld+json">' + json.dumps(obj, ensure_ascii=False).replace('<', '\\u003c') + '</script>'


def crumbs_data(items):
    return data({'@context': 'https://schema.org', '@type': 'BreadcrumbList', 'itemListElement': [
        {'@type': 'ListItem', 'position': i + 1, 'name': n, 'item': BASE + u} for i, (n, u) in enumerate(items)]})


class Site:
    """The shared frame, taken from index.html so the two always match."""
    def __init__(self, index):
        def grab(pattern, what):
            m = re.search(pattern, index, re.S)
            if not m:
                raise SystemExit(f'index.html: could not find {what}')
            return m.group(0)
        self.csp = grab(r'<meta http-equiv="Content-Security-Policy"[^>]*>', 'the security line')
        self.icon = grab(r'<link rel="icon"[^>]*>', 'the icon')
        self.fonts = '\n'.join(re.findall(r'<link [^>]*fonts\.g[^>]*>', index))
        self.mark = grab(r'<svg class="mark".*?</svg>', 'the logo')

    def page(self, *, title, desc, path, body, image='', image_alt='', head='', attrs='', index=True):
        pic = image or BASE + '/share.png'
        size = '' if image else '<meta property="og:image:width" content="1200">\n<meta property="og:image:height" content="630">\n'
        links = ''.join(f'<a href="/category/{c[0]}/">{esc(c[1])}</a>' for c in CATS)
        canon = f'<link rel="canonical" href="{BASE}{path}">\n<meta property="og:url" content="{BASE}{path}">\n' if path else ''
        return f'''<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
{self.csp}
<meta name="referrer" content="strict-origin-when-cross-origin">
<title>{esc(title)}</title>
<meta name="description" content="{esc(desc)}">
{'' if index else '<meta name="robots" content="noindex, follow">' + chr(10)}{canon}<meta property="og:title" content="{esc(title)}">
<meta property="og:description" content="{esc(desc)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="A83">
<meta property="og:image" content="{esc(pic)}">
{size}<meta property="og:image:alt" content="{esc(image_alt or 'A83: buy and sell across Ghana')}">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#0b3d17">
{self.icon}
{self.fonts}
<link rel="stylesheet" href="/style.css">
{head}</head>
<body{attrs}>
<header class="nav">
  <div class="wrap row">
    <a class="logo" href="/">{self.mark}A83</a>
    <nav aria-label="Main"><a href="/#browse">Browse ads</a><a href="/#plans">Advertise</a><a href="/#how">How it works</a></nav>
    <a class="btn" href="/#post">Post an ad</a>
  </div>
</header>
<main class="band page"><div class="wrap">
{body}
</div></main>
<footer class="foot band">
  <div class="wrap row">
    <a class="logo" href="/">{self.mark}A83</a>
    <nav aria-label="Footer"><a href="/#browse">Browse ads</a><a href="/#plans">Advertise</a><a href="/#how">How it works</a></nav>
    <p class="small">© A83 · Ghana</p>
  </div>
  <nav class="wrap cats" aria-label="Categories">{links}</nav>
</footer>
<div class="toast" id="toast" role="status" aria-live="polite"></div>
<script src="/config.js"></script>
<script src="/page.js"></script>
</body>
</html>
'''

    def pic(self, a, lazy=True):
        inner = f'<img src="{esc(a["photo"])}" alt="{esc(a["title"])}"{" loading=" + chr(34) + "lazy" + chr(34) if lazy else ""}>' if a['photo'] else self.mark
        return f'<div class="pic{"" if a["photo"] else " nopic"}">{inner}</div>'

    def card(self, a, h='h2'):
        return (f'<article class="card">{self.pic(a)}<div class="body">{tags(a)}<{h} class="ct"><a class="open" href="{a["url"]}">{esc(a["title"])}</a></{h}>'
                f'<div class="price">{esc(money(a))}</div><div class="meta">{esc(a["where"])} · {esc(date(a["made"]))}</div></div></article>')


def tags(a):
    t = {'featured': '<span class="tag tf">Featured</span>', 'boost': '<span class="tag tb">Boosted</span>'}.get(a['plan'])
    return f'<div class="tags">{t}</div>' if t else ''


def crumbs(items, last):
    return '<nav class="crumbs" aria-label="You are here">' + ''.join(f'<a href="{u}">{esc(n)}</a><span aria-hidden="true">›</span>' for n, u in items) + f'<span>{esc(last)}</span></nav>'


def ad_page(site, a, ads):
    cid, cname = CAT[a['cat']][:2]
    link = BASE + a['url']
    place = f' in {a["where"]}' if a['where'] else ''
    title = f'{short(a["title"], 60)}, {money(a)}{place} | A83'
    desc = short(f'{money(a)}{place}. {a["desc"] or a["title"]}', 158)
    trail = [('Home', '/'), (cname, f'/category/{cid}/')]
    head = crumbs_data(trail + [(a['title'], a['url'])]) + '\n'
    if a['price'] and cid in GOODS:
        head += data({
            '@context': 'https://schema.org', '@type': 'Product', 'name': a['title'], 'description': a['desc'] or a['title'],
            **({'image': [a['photo']]} if a['photo'] else {}), 'category': cname,
            'offers': {'@type': 'Offer', 'url': link, 'price': f'{a["price"]:.2f}', 'priceCurrency': 'GHS',
                       'availability': 'https://schema.org/InStock', 'areaServed': 'GH'}}) + '\n'
    same = [x for x in ads if x['cat'] == a['cat'] and x['id'] != a['id']][:4]
    more = same or [x for x in ads if x['id'] != a['id']][:4]
    heading = f'More in {cname}' if same else 'More ads on A83'
    share = f'For sale on A83: {a["title"]} – {money(a)}{" (" + a["where"] + ")" if a["where"] else ""}. {link}'
    live = f'/#ad-{a["id"]}'
    meta = ' · '.join(x for x in (a['where'], 'Posted ' + date(a['made'])) if x)
    body = f'''{crumbs(trail, a['title'])}
<p class="gone" id="gone" hidden>This ad has been sold or taken down. Have a look at the other ads below.</p>
<article class="adv adp">{site.pic(a, lazy=False)}
<div class="info">{tags(a)}<h1>{esc(a['title'])}</h1>
<div class="price" id="price">{esc(money(a))}</div>
<div class="meta">{esc(meta)}</div>
<div class="seller" id="seller"><p><span class="meta">Sold by</span><br><b>{esc(a['seller'])}</b></p>
<p class="big" id="num" hidden></p>
<div class="acts"><a class="btn" id="wa" href="{live}" rel="nofollow">WhatsApp</a><a class="btn ghost" id="call" href="{live}" rel="nofollow">Show number</a></div></div>
{f'<p class="desc">{esc(a["desc"])}</p>' if a['desc'] else ''}
<p class="tip">Meet somewhere public and check the item before you pay. Never send Mobile Money for an item you haven’t seen.</p>
<div class="acts"><a class="btn ghost sm" href="{esc('https://wa.me/?text=' + urllib.parse.quote(share))}" target="_blank" rel="noopener nofollow">Share on WhatsApp</a><button type="button" class="btn ghost sm" id="cl">Copy link</button></div>
<p class="rep"><a class="link" href="/#report-{a['id']}" rel="nofollow">Report this ad</a></p>
</div></article>
''' + (f'<section class="more"><div class="bh"><h2>{esc(heading)}</h2><a class="link" href="/category/{cid}/">See all {esc(cname)}</a></div><div class="grid">{"".join(site.card(x, "h3") for x in more)}</div></section>' if more else '')
    return site.page(title=title, desc=desc, path=a['url'], body=body, image=a['photo'], image_alt=a['title'], head=head, attrs=f' data-ad="{a["id"]}"')


def cat_page(site, c, ads):
    cid, cname, heading, offer = c
    mine = [a for a in ads if a['cat'] == cid]
    path = f'/category/{cid}/'
    n = len(mine)
    count = f'{n} ad{"" if n == 1 else "s"}'
    desc = f'Browse {offer} from sellers across Ghana. Prices in cedis, and you contact sellers directly by phone or WhatsApp.'
    grid = ''.join(site.card(a) for a in mine) or '<div class="empty"><h2 class="ct">No ads here yet</h2><p>Be the first to post one. It’s free.</p><a class="btn" href="/#post">Post an ad</a></div>'
    others = ''.join(f'<a href="/category/{x[0]}/">{esc(x[1])}</a>' for x in CATS if x[0] != cid)
    body = f'''{crumbs([('Home', '/')], cname)}
<h1>{esc(heading)}</h1>
<p class="lead">{esc(desc)}</p>
<p class="count">{count if n else ''}</p>
<div class="grid">{grid}</div>
<section class="more"><h2>Other categories</h2><nav class="pills" aria-label="Other categories">{others}</nav></section>'''
    return site.page(title=f'{heading} | A83', desc=desc, path=path, body=body, index=bool(n),
                     image=next((a['photo'] for a in mine if a['photo']), ''), head=crumbs_data([('Home', '/'), (cname, path)]) + '\n')


def missing_page(site):
    body = '''<h1>We can’t find that page</h1>
<p class="lead" id="lost">The ad may have been sold or taken down, or the link is incomplete.</p>
<p class="acts"><a class="btn" href="/#browse">Browse the latest ads</a></p>'''
    return site.page(title='Page not found | A83', desc='Browse ads from sellers across Ghana on A83.', path='', body=body, index=False, attrs=' data-page="404"')


def sitemap(ads):
    newest = max((a['changed'] for a in ads), default=None)
    rows = [('/', newest)]
    for c in CATS:
        mine = [a['changed'] for a in ads if a['cat'] == c[0]]
        if mine:  # an empty category isn't worth a visit from Google yet
            rows.append((f'/category/{c[0]}/', max(mine)))
    rows += [(a['url'], a['changed']) for a in sorted(ads, key=lambda a: a['made'], reverse=True)]
    return '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + ''.join(
        f'  <url><loc>{BASE}{u}</loc>{f"<lastmod>{d:%Y-%m-%d}</lastmod>" if d else ""}</url>\n' for u, d in rows) + '</urlset>\n'


def main():
    p = argparse.ArgumentParser()
    p.add_argument('site', type=Path); p.add_argument('out', type=Path); p.add_argument('--ads', type=Path)
    o = p.parse_args()
    if o.out.resolve() == o.site.resolve():
        raise SystemExit('The output folder must not be the site folder')
    cfg = (o.site / 'config.js').read_text('utf-8')
    url, key = (re.search(k + r":\s*'([^']+)'", cfg).group(1) for k in ('supabaseUrl', 'supabaseKey'))
    ads = clean(json.loads(o.ads.read_text('utf-8')) if o.ads else fetch_ads(url, key), url)

    if o.out.exists():
        shutil.rmtree(o.out)
    shutil.copytree(o.site, o.out)
    site = Site((o.site / 'index.html').read_text('utf-8'))

    def put(name, text):
        f = o.out / name
        f.parent.mkdir(parents=True, exist_ok=True)
        f.write_text(text, 'utf-8', newline='\n')
    for a in ads:
        put(f'ad/{a["id"]}/index.html', ad_page(site, a, ads))
    for c in CATS:
        put(f'category/{c[0]}/index.html', cat_page(site, c, ads))
    put('404.html', missing_page(site))
    put('sitemap.xml', sitemap(ads))

    h = hashlib.sha256()
    for f in sorted(x for x in o.out.rglob('*') if x.is_file()):
        h.update(f.relative_to(o.out).as_posix().encode() + b'\0' + f.read_bytes() + b'\0')
    put('pages.json', json.dumps({'version': h.hexdigest(), 'ads': sorted(a['id'] for a in ads)}))
    print(f'{len(ads)} ad pages, {len(CATS)} category pages, version {h.hexdigest()[:12]}')


if __name__ == '__main__':
    main()
