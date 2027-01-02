/**
 * A partner's Shopify store, linked without an app or a password.
 *
 * The partner makes a collection named after their code, puts in it what they
 * want to sell at the kiosk and publishes it on their online store. Finding
 * that collection proves the store is theirs, and its products are the list.
 * It is read with Shopify's Storefront API, which answers for published
 * products without a token (up to 1,000 points of query cost a call).
 */

import { randomToken } from './session.js';
import { MAX_PRODUCTS } from './partner.js';

const API_VERSION = '2026-10';
const PAGE = 8;
const VARIANTS = 25;
const STALE_MINUTES = 60;

const oops = (message, status = 400) => Object.assign(new Error(message), { status, friendly: true });

/** my-store.myshopify.com from what people paste, or ''. Only Shopify hosts are ever fetched. */
export function shopDomain(v) {
  const s = String(v || '').trim().toLowerCase().replace(/^https?:\/\//, '');
  const admin = /^admin\.shopify\.com\/store\/([a-z0-9][a-z0-9-]{0,60})(?:[/?#]|$)/.exec(s);
  if (admin) return `${admin[1]}.myshopify.com`;
  const own = /^([a-z0-9][a-z0-9-]{0,60})(?:\.myshopify\.com)?(?:[/?#].*)?$/.exec(s);
  return own ? `${own[1]}.myshopify.com` : '';
}

export const newCode = () => `kiosk-${randomToken(4)}`;

const QUERY = `query Kiosk($handle: String!, $first: Int!, $after: String) {
  shop { name }
  collection(handle: $handle) {
    products(first: $first, after: $after) {
      pageInfo { hasNextPage endCursor }
      nodes {
        id title description onlineStoreUrl
        featuredImage { url }
        variants(first: ${VARIANTS}) { nodes { id title availableForSale price { amount currencyCode } } }
        media(first: 4) { nodes { ... on Model3d { sources { url format } } } }
      }
    }
  }
}`;

async function ask(domain, variables) {
  let res;
  try {
    res = await fetch(`https://${domain}/api/${API_VERSION}/graphql.json`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ query: QUERY, variables }),
      signal: AbortSignal.timeout(8000),
    });
  } catch (e) { throw oops('Shopify didn’t answer. Try again in a minute.', 502); }
  if (res.status === 404 || (res.status >= 300 && res.status < 400)) throw oops('There’s no Shopify store at that address. Check the name in your Shopify admin.', 404);
  if (res.status === 402 || res.status === 423) throw oops('That Shopify store is closed right now.', 409);
  if (!res.ok) throw oops('Shopify didn’t answer. Try again in a minute.', 502);
  const out = await res.json().catch(() => null);
  const errors = (out && out.errors) || [];
  if (errors.some((e) => e && e.extensions && e.extensions.code === 'MAX_COMPLEXITY_EXCEEDED')) return { tooBig: true };
  if (errors.length || !out || !out.data) {
    console.error('partner shop', domain, JSON.stringify(errors).slice(0, 400));
    throw oops('Shopify couldn’t read that store. Try again in a minute.', 502);
  }
  return out.data;
}

const httpsOn = (v, test = () => true) => { try { const u = new URL(v); return u.protocol === 'https:' && test(u) ? u.href : ''; } catch (e) { return ''; } };
const plain = (v, max) => String(v || '').replace(/[\u0000-\u0008\u000b-\u001f\u007f<>]/g, '').trim().slice(0, max);

/** One Shopify product as a kiosk piece; null when it has nothing to sell. */
export function pieceOf(node) {
  const variants = ((node.variants || {}).nodes || []).map((v) => ({
    id: (/(\d+)$/.exec(v.id || '') || [])[1] || '',
    title: v.title === 'Default Title' ? '' : plain(v.title, 120),
    price: Number((v.price || {}).amount),
    currency: String((v.price || {}).currencyCode || ''),
    available: v.availableForSale === true,
  })).filter((v) => v.id && Number.isFinite(v.price) && /^[A-Z]{3}$/.test(v.currency));
  const ref = (/(\d+)$/.exec(node.id || '') || [])[1];
  const title = plain(node.title, 120);
  if (!ref || !title || !variants.length) return null;
  const glb = ((node.media || {}).nodes || []).flatMap((m) => m.sources || []).find((s) => s.format === 'glb');
  return {
    ref,
    title,
    description: plain(node.description, 1200),
    price: Math.min(...variants.map((v) => v.price)),
    currency: variants[0].currency,
    url: httpsOn(node.onlineStoreUrl),
    image: httpsOn((node.featuredImage || {}).url),
    model: httpsOn(glb && glb.url, (u) => u.hostname === 'cdn.shopify.com' || u.hostname.endsWith('.myshopify.com')),
    variants: variants.map(({ currency, ...v }) => v),
  };
}

/** Everything in the partner's kiosk collection → { name, pieces }, pieces null without the collection. */
export async function readCollection(domain, code, limit = MAX_PRODUCTS) {
  const pieces = [];
  let first = PAGE;
  let after = null;
  let name = '';
  while (pieces.length < limit) {
    const data = await ask(domain, { handle: code, first, after });
    if (data.tooBig) {
      if (first === 1) throw oops('One of those products has too much on it for us to read.', 422);
      first = Math.max(1, Math.floor(first / 2));
      continue;
    }
    name = plain((data.shop || {}).name, 80);
    if (!data.collection) return { name, pieces: null };
    const { nodes = [], pageInfo = {} } = data.collection.products || {};
    nodes.forEach((n) => { const p = pieceOf(n); if (p) pieces.push(p); });
    if (!pageInfo.hasNextPage || !pageInfo.endCursor) break;
    after = pageInfo.endCursor;
  }
  return { name, pieces: pieces.slice(0, limit) };
}

const failed = (env, uid, message) => env.DB.prepare(
  `UPDATE partner_shops SET error = ?, checked_at = datetime('now') WHERE user_id = ?`
).bind(message, uid).run();

/**
 * Bring a partner's pieces in line with their collection. New ones go on the
 * kiosk, changed ones are updated (a piece the partner hid stays hidden) and
 * ones taken out of the collection leave. Throws a friendly error.
 */
export async function syncShop(env, shop) {
  const uid = shop.user_id;
  const own = await env.DB.prepare(`SELECT COUNT(*) AS n FROM partner_products WHERE user_id = ? AND source = 'manual'`).bind(uid).first();
  let found;
  try {
    found = await readCollection(shop.domain, shop.code, Math.max(0, MAX_PRODUCTS - ((own && own.n) || 0)));
  } catch (err) {
    await failed(env, uid, err.friendly ? err.message : 'The last check failed.');
    throw err;
  }
  if (!found.pieces) {
    // Unpublishing the collection is how a partner takes everything down
    await env.DB.prepare(`UPDATE partner_shops SET status = 'waiting' WHERE user_id = ?`).bind(uid).run();
    const message = `We reached ${found.name || shop.domain}, but there’s no published collection called ${shop.code} yet.`;
    await failed(env, uid, message);
    throw oops(message, 409);
  }
  const taken = await env.DB.prepare(`SELECT 1 FROM partner_shops WHERE domain = ? AND status = 'linked' AND user_id != ?`).bind(shop.domain, uid).first();
  if (taken) { const m = 'Another partner account already sells from that store.'; await failed(env, uid, m); throw oops(m, 409); }

  const keep = found.pieces.map((p) => p.ref);
  const put = `INSERT INTO partner_products (id, user_id, title, description, price, currency, url, image, status, sort, source, ref, variants, model)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'live', ?, 'shopify', ?, ?, ?)
    ON CONFLICT(user_id, ref) WHERE ref != '' DO UPDATE SET title = excluded.title, description = excluded.description, price = excluded.price,
      currency = excluded.currency, url = excluded.url, image = excluded.image, variants = excluded.variants, model = excluded.model, updated_at = datetime('now')`;
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM partner_products WHERE user_id = ? AND source = 'shopify' AND ref NOT IN (SELECT value FROM json_each(?))`).bind(uid, JSON.stringify(keep)),
    ...found.pieces.map((p, i) => env.DB.prepare(put).bind(randomToken(10), uid, p.title, p.description, p.price, p.currency, p.url, p.image, i, p.ref, JSON.stringify(p.variants), p.model)),
    env.DB.prepare(`UPDATE partner_shops SET status = 'linked', name = ?, error = '', synced_at = datetime('now'), checked_at = datetime('now') WHERE user_id = ?`).bind(found.name, uid),
  ]);
  return found.pieces.length;
}

/** Prices and stock move: re-read a few linked stores that haven't been checked for an hour. */
export async function refreshStale(env, limit = 3) {
  const due = `status = 'linked' AND (checked_at IS NULL OR checked_at < datetime('now', '-${STALE_MINUTES} minutes'))`;
  const rows = (await env.DB.prepare(`SELECT * FROM partner_shops WHERE ${due} ORDER BY checked_at LIMIT ?`).bind(limit).all()).results || [];
  for (const shop of rows) {
    // Claim it first, so visitors arriving together don't all ask Shopify
    const mine = await env.DB.prepare(`UPDATE partner_shops SET checked_at = datetime('now') WHERE user_id = ? AND ${due}`).bind(shop.user_id).run();
    if (!mine.meta || !mine.meta.changes) continue;
    await syncShop(env, shop).catch((err) => console.warn('partner shop refresh', shop.domain, err && err.message));
  }
}

/** Where "Buy" goes for a linked piece: straight to the seller's checkout, with the order marked as ours. */
export function checkoutUrl(domain, variantId, quantity, click) {
  const u = new URL(`https://${domain}/cart/${variantId}:${quantity}`);
  u.searchParams.set('attributes[Sold via]', 'Only at the Kiosk');
  u.searchParams.set('attributes[kiosk_click]', click);
  return tagged(u, click);
}

export function tagged(u, click) {
  u.searchParams.set('ref', 'onlyatthekiosk');
  u.searchParams.set('utm_source', 'onlyatthekiosk');
  u.searchParams.set('utm_medium', 'marketplace');
  u.searchParams.set('utm_campaign', 'kiosk-store');
  u.searchParams.set('kiosk_click', click);
  return u.toString();
}
