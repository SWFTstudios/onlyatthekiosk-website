/**
 * /api/admin/partners — who sells at the kiosk (ADMIN_EMAILS only).
 *
 * GET  → every partner with their store, pieces and checkouts, newest first,
 *        plus the latest trips to partner checkouts
 * POST { handle, status: 'live' | 'paused' | 'pending' }
 */

import { json, error, handleOptions, withCors } from '../../_lib/http.js';
import { requireAdmin } from '../../_lib/admin.js';

async function list(env) {
  const rows = (await env.DB.prepare(
    `SELECT p.handle, p.kind, p.name, p.tagline, p.website, p.status, p.created_at AS createdAt,
       json_extract(p.settings, '$.contactEmail') AS email, s.domain, s.status AS shopStatus,
       (SELECT COUNT(*) FROM partner_products x WHERE x.user_id = p.user_id AND x.status = 'live') AS pieces,
       (SELECT COUNT(*) FROM partner_checkouts c WHERE c.user_id = p.user_id AND c.created_at > datetime('now', '-30 days')) AS checkouts
     FROM partners p LEFT JOIN partner_shops s ON s.user_id = p.user_id
     ORDER BY p.status = 'pending' DESC, p.created_at DESC LIMIT 200`
  ).all()).results || [];
  const trips = (await env.DB.prepare(
    `SELECT click, partner, title, variant, price, currency, quantity, country, created_at AS at FROM partner_checkouts ORDER BY created_at DESC LIMIT 100`
  ).all()).results || [];
  return { partners: rows, trips };
}

export async function onRequest({ request, env }) {
  if (request.method === 'OPTIONS') return handleOptions(request);
  const { response } = await requireAdmin(env, request);
  if (response) return withCors(response, request);
  try {
    if (request.method === 'POST') {
      const body = await request.json().catch(() => ({}));
      if (!['live', 'paused', 'pending'].includes(body.status)) return withCors(error('Choose live, paused or pending.', 422), request);
      const res = await env.DB.prepare(`UPDATE partners SET status = ?, updated_at = datetime('now') WHERE handle = ?`).bind(body.status, String(body.handle || '')).run();
      if (!res.meta || !res.meta.changes) return withCors(error('That partner was not found.', 404), request);
    } else if (request.method !== 'GET') return withCors(error('Method not allowed', 405), request);
    return withCors(json(await list(env)), request);
  } catch (err) {
    console.error('api/admin/partners', err && err.message);
    return withCors(error('Could not load partners. Has the 0009 migration been applied?', 500), request);
  }
}
