# A83 marketplace: launch guide

A83 is a marketplace website for Ghana. Sellers create a free account and post ads
(with a photo, price in cedis, region and phone/WhatsApp). Buyers browse, search by
category and region, and contact sellers directly. A free account keeps up to 5 ads at a
time. Sellers can pay by Mobile Money for **Boost** or **Featured** (per ad, per week) or the
**Seller plan** (up to 30 ads, per month), and you switch those on from the Admin panel.

## What's in this folder

| Folder / file | What it is |
|---|---|
| `site/` | **The real website.** These are the files that go online. |
| `site/config.js` | **The only file you edit**: database keys, your MoMo details, prices. |
| `tools/build_pages.py` | Makes a page for every ad and category, for Google and link previews. GitHub runs it. |
| `supabase/setup.sql` | Creates the database. You paste it into Supabase once. |
| `prototype/` | The earlier one-page demo (also on your Claude link). Not needed to launch. |

Until `config.js` has database keys, the site runs as a **preview** with example ads.
Nothing posted in preview mode is saved.

---

## Step 1: Create the database (free, about 10 minutes)

A83 uses **Supabase** for accounts, ads and photos. The free plan is enough to launch.

1. Go to <https://supabase.com>, click **Start your project**, and sign up (you can use your GitHub account).
2. Click **New project**. Name it `a83`, set a strong database password (save it somewhere safe),
   and pick the region nearest to Ghana from the list. Wait a minute or two while it's created.
3. In the left menu open **SQL Editor** → **New query**. Open `supabase/setup.sql` from this folder,
   copy everything, paste it in, and click **Run**. You should see "Success".
4. Open **Project Settings → API** (or the **Connect** button). Copy:
   - the **Project URL** (looks like `https://abcd1234.supabase.co`)
   - the **anon public** key (or **publishable** key)

   Never share or use the **service_role** / **secret** key on the website.

## Step 2: Connect the website

Open `site/config.js` in Notepad and fill in:

```js
supabaseUrl: 'https://abcd1234.supabase.co',
supabaseKey: 'paste-the-anon-or-publishable-key-here',
momoName: 'A83 Ventures',        // the name on your Mobile Money account
momoNumber: '024 123 4567',      // where sellers send Boost/Featured payments
supportWhatsApp: '024 123 4567', // optional, shown in the footer
prices: { boost: 50, featured: 100, seller: 100 },  // cedis; Seller plan is per month
```

Save the file. The anon/publishable key is designed to be public, so it's safe on the website.

Then open `site/index.html` and, near the top, find the line starting with
`<meta http-equiv="Content-Security-Policy"`. Replace the Supabase address in it
(`tvuklbaopkevfdhllone.supabase.co`, three times) with yours. This line is a safety net that
only lets the page talk to the places listed, so photos and sign-in stop working if it's wrong.

## Step 3: Tell Supabase your website address

In Supabase open **Authentication → URL Configuration**:

- **Site URL**: your website address, e.g. `https://YOUR-GITHUB-NAME.github.io/a83/`
- **Redirect URLs**: add the same address.

This makes the "confirm your email" and "reset password" links open your site.

Optional, in **Authentication → Sign In / Providers → Email**: if you turn off
**Confirm email**, new sellers can post straight away without clicking an email link.
Supabase's built-in email sender only sends a small number of emails per hour, so before
a big launch, connect your own email sender under **Authentication → Emails → SMTP**.

## Step 4: Make yourself an admin

1. Open your website, click **Sign in → Create an account**, and sign up with your email.
2. In Supabase, open **SQL Editor → New query**, paste this with **your** email, and click **Run**:

   ```sql
   insert into public.admins (user_id)
   select id from auth.users where email = 'YOUR-EMAIL-HERE' on conflict do nothing;
   ```

3. Reload the website, click **My ads**, and you'll see an **Admin** button.

## Step 5: Put it online for free

The website is plain files (no server), so it can be hosted free on **GitHub Pages** at
`https://YOUR-GITHUB-NAME.github.io/a83/`. This folder already includes the setup
(`.github/workflows/pages.yml`): every time the files are pushed to GitHub, the site updates
by itself within a minute or two.

To publish changes after editing `config.js` (or anything in `site/`), push them to GitHub
again. Claude can do this for you.

**Your own domain** (like `a83.com.gh` or `a83shop.com`) is optional and costs a yearly fee
from a domain seller. Once bought, add it in the GitHub repository under
**Settings → Pages → Custom domain**, and update the Site URL in Step 3.

---

## Running A83 day to day

**Switching on Boost / Featured**
1. A seller picks Boost or Featured. Their ad goes live free straight away, and they're shown
   your MoMo number, the price and a reference like `A83-3F9K2D`.
2. When the MoMo payment arrives, open **My ads → Admin → Plan requests**. Find the ad with
   that reference and click **Feature 7 days** or **Boost 7 days**.
3. It switches off by itself after 7 days. Clicking again extends it by another 7 days.

**Switching on the Seller plan**
1. A free account can keep 5 ads at a time. When a seller tries to post a 6th, they're offered
   the Seller plan (up to 30 ads) and shown your MoMo number and a reference like `A83-S-3F9K2D`.
2. When the payment arrives, open **My ads → Admin → Seller plans**. Find the seller with that
   reference and click **Switch on 30 days** (or **Add 30 days** to renew).
3. If the plan ends and the seller has more than 5 ads, their 5 newest stay up and the rest
   are paused (hidden from buyers) until they delete some or renew. Boosted and Featured ads
   are never paused.

**Moderating**
In **Admin → All ads** you can search by title, seller or phone, and **Hide**, **Unhide**
or **Delete** any ad. Hidden ads disappear from the site but the seller can still see them.

**Reports**
Every ad has a **Report this ad** link. Buyers pick a reason (scam, sold, wrong details,
offensive, something else) and can add a note. Reports are anonymous. Check
**Admin → Reports** often: ads with the most reports come first. **Hide ad** removes it from
the site, **Delete ad** removes it for good, and **Dismiss reports** clears reports you've
checked. Reports never hide an ad on their own, so a rival seller can't take an ad down.

**Anti-bot check (Cloudflare Turnstile)**
Stops bots from creating fake accounts or guessing passwords. Most people just see a small box
with a green tick; a few are asked to tick it. It covers sign-in, sign-up and password reset.
1. Create a free account at <https://dash.cloudflare.com>, open **Turnstile** → **Add widget**.
   Name it `A83`, add the hostnames `www.a83market.com` and `a83market.com`, choose
   **Managed**, and create it.
2. Put the **Site Key** into `turnstileSiteKey` in `site/config.js` and publish. Wait until
   the live site shows the check in the Sign in window.
3. Then, in Supabase → **Authentication → Attack Protection**, turn on **Captcha protection**,
   choose **Turnstile by Cloudflare**, paste the **Secret Key** and save. Never put the secret
   key in the website files. Doing step 3 before step 2 would block every sign-in.
To switch it off: turn it off in Supabase first, then empty `turnstileSiteKey`.

**Google, Bing and link previews**
Every ad has its own page (`www.a83market.com/ad/…`) and so does every category
(`www.a83market.com/category/fashion/`). GitHub checks for new, changed and deleted ads by
itself, usually every 30 to 60 minutes, and updates the pages and `sitemap.xml`. Links shared before an ad has
its page open the ad on the home page instead. Sellers' phone numbers are never written into these
pages; they're loaded when a buyer opens the ad.
- `site/google501bc032c9654203.html` proves to Google that the site is yours. Don't delete it.
- To update the pages right now: GitHub → **Actions → Publish website → Run workflow**.
- GitHub switches timed jobs off if nothing in the repository changes for 60 days, and emails you
  first. If that happens: **Actions → Publish website → Enable workflow**.

**Built-in limits**: 5 ads at a time on a free account, 30 on the Seller plan; up to 10 new
ads a day (30 on the Seller plan); photos are shrunk before upload
and capped at 2 MB; sellers can't give themselves a paid plan.

## Good next steps

- **Online payments**: connect Paystack (supports MoMo and cards in Ghana) so Boost/Featured
  switch on automatically instead of by hand.
- **Report an ad** button so buyers can flag scams.
- **Sign in with phone number** (SMS codes) for sellers without email. This needs a paid SMS provider.
- **Visitor statistics**, for example a free Google Analytics or Plausible account.
