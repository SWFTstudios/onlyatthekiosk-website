/**
 * /buy/<piece>?v=<variant>&q=<quantity> — "Buy" on a partner's piece.
 *
 * Notes the trip in partner_checkouts, then sends the shopper to the seller's
 * own checkout. On Shopify the order carries "Sold via: Only at the Kiosk" and
 * the same kiosk_click, which is what the kiosk's share is billed from. Only
 * live pieces of approved partners can be targets. No IP or user agent is kept.
 */

import { checkoutUrl, tagged } from '../_lib/partner-shop.js';

export async function onRequestGet({ request, params, env }) {
  const here = new URL(request.url);
  const back = () => Response.redirect(new URL('/kiosk?sold=out', here).toString(), 302);
  try {
    const row = env.DB && await env.DB.prepare(
      `SELECT pp.*, p.handle, s.domain, s.status AS shop_status FROM partner_products pp
       JOIN partners p ON p.user_id = pp.user_id LEFT JOIN partner_shops s ON s.user_id = pp.user_id
       WHERE pp.id = ? AND pp.status = 'live' AND p.status = 'live'`
    ).bind(String(params.id || '').slice(0, 64)).first();
    if (!row) return back();

    const click = crypto.randomUUID();
    const quantity = Math.min(10, Math.max(1, Math.floor(Number(here.searchParams.get('q')) || 1)));
    let variant = null;
    let to;
    if (row.source === 'shopify') {
      const variants = JSON.parse(row.variants || '[]');
      const asked = here.searchParams.get('v');
      variant = asked ? variants.find((v) => v.id === asked) : variants.find((v) => v.available);
      if (row.shop_status !== 'linked' || !variant || !variant.available) return back();
      to = checkoutUrl(row.domain, variant.id, quantity, click);
    } else {
      if (!row.url) return back();
      to = tagged(new URL(row.url), click);
    }
    await env.DB.prepare(
      `INSERT INTO partner_checkouts (click, user_id, partner, product_id, title, variant, price, currency, quantity, country)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(click, row.user_id, row.handle, row.id, row.title, variant ? variant.title : '', variant ? variant.price : row.price, row.currency, quantity, (request.cf && request.cf.country) || '').run();
    return new Response(null, { status: 302, headers: { Location: to, 'Cache-Control': 'no-store', 'Referrer-Policy': 'origin', 'X-Robots-Tag': 'noindex, nofollow' } });
  } catch (err) {
    console.error('buy', err && err.message);
    return back();
  }
}
