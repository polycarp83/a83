// =====================================================================
// A83 settings. This is the only file you need to edit.
// Fill in the first two lines after creating your Supabase project
// (see README.md, step 2). Until then the site runs in demo mode.
// =====================================================================
window.A83_CONFIG = {
  // Supabase → Project Settings → API (or "Connect"):
  supabaseUrl: 'https://tvuklbaopkevfdhllone.supabase.co',
  supabaseKey: 'sb_publishable_2zzniArwpSpfqMuz8Ufetg_TPZ2dT3J', // publishable key: safe to put on a website

  // How sellers pay you for Boost and Featured (Mobile Money):
  momoName: 'Polycarp Alphonsus Awortwi-Mensah',
  momoNumber: '053 706 0310',

  // Anti-bot check on sign-in and sign-up: the Cloudflare Turnstile "site key"
  // (README, "Anti-bot check"). The site key is public. Its SECRET key goes only
  // into Supabase, never here. Leave empty to switch the check off.
  turnstileSiteKey: '0x4AAAAAAGwAcCSSbXKx_k0g',

  // Your support WhatsApp number, shown in the footer (optional):
  supportWhatsApp: '053 706 0310',  // shown as "WhatsApp A83" in the footer

  // Prices in cedis: Boost and Featured are per week, the Seller plan per month:
  prices: { boost: 50, featured: 100, seller: 100 },

  // How many days Boost or Featured lasts once you switch it on:
  planDays: 7,

  // Ad limits, as the database enforces them (supabase/setup.sql, section 3).
  // Change them there too if you change them here.
  freeAds: 5,       // ads a free account can keep at once
  sellerAds: 30,    // ads on the Seller plan
  sellerDays: 30    // how long one Seller plan payment lasts
};
