/**
 * /api/partner/shop — link a Shopify store (functions/_lib/partner-shop.js)
 *
 *   PUT    { domain }  → saves the store and gives the code to name a collection with
 *   POST               → checks the collection and brings the pieces in
 *   DELETE             → unlinks the store and removes its pieces
 * Every call answers with the whole profile: { partner, products, shop }.
 */

import { json, error, handleOptions, withCors, rateLimit } from '../../_lib/http.js';
import { requireSession } from '../../_lib/session.js';
import { readPartner } from '../../_lib/partner.js';
import { shopDomain, newCode, syncShop } from '../../_lib/partner-shop.js';

export async function onRequest(context) {
  const { request, env } = context;
  if (request.method === 'OPTIONS') return handleOptions(request);
  const { session, response } = await requireSession(env, request);
  if (response) return withCors(response, request);
  const fail = (msg, status = 400) => withCors(error(msg, status), request);
  const uid = session.userId;

  try {
    const partner = await env.DB.prepare('SELECT user_id FROM partners WHERE user_id = ?').bind(uid).first();
    if (!partner) return fail('Set up your partner profile first.', 409);
    if (!rateLimit(`partner-shop:${uid}`, { limit: 10, windowMs: 60_000 })) return fail('Give it a minute, then check again.', 429);
    const shop = await env.DB.prepare('SELECT * FROM partner_shops WHERE user_id = ?').bind(uid).first();

    if (request.method === 'PUT') {
      const body = await request.json().catch(() => ({}));
      const domain = shopDomain(body.domain);
      if (!domain) return fail('Use the address that ends in .myshopify.com. It’s in your Shopify admin under Settings, Domains.', 422);
      if (!shop || shop.domain !== domain) {
        await env.DB.batch([
          env.DB.prepare(`DELETE FROM partner_products WHERE user_id = ? AND source = 'shopify'`).bind(uid),
          env.DB.prepare('DELETE FROM partner_shops WHERE user_id = ?').bind(uid),
          env.DB.prepare('INSERT INTO partner_shops (user_id, domain, code) VALUES (?, ?, ?)').bind(uid, domain, newCode()),
        ]);
      }
    } else if (request.method === 'POST') {
      if (!shop) return fail('Add your Shopify store first.', 409);
      await syncShop(env, shop);
    } else if (request.method === 'DELETE') {
      await env.DB.batch([
        env.DB.prepare(`DELETE FROM partner_products WHERE user_id = ? AND source = 'shopify'`).bind(uid),
        env.DB.prepare('DELETE FROM partner_shops WHERE user_id = ?').bind(uid),
      ]);
    } else return fail('Method not allowed', 405);

    return withCors(json(await readPartner(env, uid)), request);
  } catch (err) {
    if (err && err.friendly) return fail(err.message, err.status);
    console.error('api/partner/shop', err && err.message);
    return fail('Could not link your store.', 500);
  }
}
