/**
 * GET /api/partners — the public directory: live partners who chose to be
 * listed, with their live pieces. No emails or settings leave the server.
 *   ?handle=…  → one partner (or 404)
 */

import { json, error, handleOptions, withCors } from '../_lib/http.js';
import { accountsReady } from '../_lib/session.js';
import { productOut } from '../_lib/partner.js';
import { refreshStale } from '../_lib/partner-shop.js';

const pub = (r) => ({
  handle: r.handle, kind: r.kind, name: r.name, tagline: r.tagline, bio: r.bio,
  city: r.city, country: r.country, website: r.website, instagram: r.instagram, logo: r.logo, cover: r.cover,
});

export async function onRequest(context) {
  const { request, env } = context;
  if (request.method === 'OPTIONS') return handleOptions(request);
  if (request.method !== 'GET') return withCors(error('Method not allowed', 405), request);
  if (!accountsReady(env)) return withCors(json({ partners: [] }), request);

  try {
    const handle = (new URL(request.url).searchParams.get('handle') || '').toLowerCase().slice(0, 40);
    const rows = await env.DB.prepare(
      `SELECT * FROM partners WHERE status = 'live' AND json_extract(settings, '$.listed') IS NOT 0
       ${handle ? 'AND handle = ?' : ''} ORDER BY name LIMIT 200`
    ).bind(...(handle ? [handle] : [])).all();
    const list = rows.results || [];
    if (handle && !list.length) return withCors(error('Partner not found.', 404), request);
    const products = list.length ? await env.DB.prepare(
      `SELECT * FROM partner_products WHERE status = 'live' AND user_id IN (${list.map(() => '?').join(',')}) ORDER BY sort, created_at`
    ).bind(...list.map((r) => r.user_id)).all() : { results: [] };
    // Pieces from Shopify only show while the store is linked (no table before migration 0009)
    const linked = new Set(((await env.DB.prepare(`SELECT user_id FROM partner_shops WHERE status = 'linked'`).all().catch(() => ({}))).results || []).map((r) => r.user_id));
    if (linked.size && context.waitUntil) context.waitUntil(refreshStale(env).catch((err) => console.warn('partner refresh', err && err.message)));
    const byUser = {};
    (products.results || []).forEach((p) => {
      if (p.source === 'shopify' && !linked.has(p.user_id)) return;
      const { status, sort, updatedAt, ...piece } = productOut(p);
      (byUser[p.user_id] = byUser[p.user_id] || []).push(piece);
    });
    const partners = list.map((r) => ({ ...pub(r), products: byUser[r.user_id] || [] }));
    return withCors(json({ partners }, 200, { 'Cache-Control': 'public, max-age=120' }), request);
  } catch (err) {
    console.error('api/partners', err && err.message);
    return withCors(error('Could not load partners.', 500), request);
  }
}
