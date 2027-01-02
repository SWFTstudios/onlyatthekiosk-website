#!/usr/bin/env node
/**
 * Partner Hub tests: field cleaning, then the real /api/partner,
 * /api/partner/products and /api/partners handlers against the real
 * migrations in an in-memory SQLite database standing in for D1.
 * Run: node scripts/test-partner-unit.mjs   (Node 22.13+ for node:sqlite)
 */

import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { cleanPartner, cleanProduct, safeUrl, handleOf } from '../functions/_lib/partner.js';
import { sha256Hex } from '../functions/_lib/session.js';
import { onRequest as partnerApi } from '../functions/api/partner/index.js';
import { onRequest as productsApi } from '../functions/api/partner/products.js';
import { onRequest as directoryApi } from '../functions/api/partners.js';
import { onRequest as shopApi } from '../functions/api/partner/shop.js';
import { onRequest as adminApi } from '../functions/api/admin/partners.js';
import { onRequestGet as buy } from '../functions/buy/[id].js';
import { shopDomain } from '../functions/_lib/partner-shop.js';

let passed = 0;
let failed = 0;
function assert(cond, msg) {
  if (cond) { passed += 1; console.log(`  ok  ${msg}`); } else { failed += 1; console.error(`  FAIL ${msg}`); }
}

console.log('cleaning');
assert(safeUrl('kiosk.example.com/shop') === 'https://kiosk.example.com/shop', 'bare domain becomes https');
assert(safeUrl('http://insecure.example.com') === '', 'http links refused');
assert(safeUrl('javascript:alert(1)') === '', 'script links refused');
assert(handleOf('Café Lisboa — Vintage!') === 'cafe-lisboa-vintage', 'handle from a name');
assert(handleOf('ab') === '', 'handle needs three characters');
assert(cleanPartner({ kind: 'store' }).error, 'name required');
assert(cleanPartner({ name: 'X Shop', kind: 'reseller' }).error, 'kind must be store, brand or sponsor');
const cp = cleanPartner({ name: ' Casa  <b>Lisboa</b> ', kind: 'store', instagram: 'https://instagram.com/casa.lisboa/', settings: { payout: 'wire', listed: false } }, 'me@x.co');
assert(cp.name === 'Casa bLisboa/b' && cp.handle === 'casa-blisboa-b', 'tags stripped from names');
assert(cp.instagram === 'casa.lisboa', 'instagram handle from a profile link');
assert(cp.settings.payout === 'link' && cp.settings.listed === false && cp.settings.contactEmail === 'me@x.co', 'settings cleaned with defaults');
assert(cleanProduct({ title: 'Tee', price: 'abc' }).error, 'price must be a number');
const pr = cleanProduct({ title: 'Tee', price: '35.499', currency: 'eur', status: 'live', image: 'https://cdn.example.com/a.jpg' });
assert(pr.price === 35.5 && pr.currency === 'EUR' && pr.status === 'live', 'product cleaned');

// D1 over node:sqlite
const db = new DatabaseSync(':memory:');
db.exec('PRAGMA foreign_keys = ON');
readdirSync(new URL('../migrations/', import.meta.url)).filter((f) => f.endsWith('.sql')).sort()
  .forEach((f) => db.exec(readFileSync(new URL(`../migrations/${f}`, import.meta.url), 'utf8')));
const stmt = (sql) => {
  let args = [];
  const s = {
    bind: (...a) => { args = a; return s; },
    first: async () => db.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...args) }),
    run: async () => { const r = db.prepare(sql).run(...args); return { meta: { changes: Number(r.changes) } }; },
  };
  return s;
};
const env = { DB: { prepare: stmt, batch: async (list) => { const out = []; for (const s of list) out.push(await s.run()); return out; } }, EMAIL: { send: async () => {} }, ADMIN_EMAILS: 'desk@example.com' };
const later = [];

async function member(id, email) {
  db.prepare('INSERT INTO users (id, email, member_number) VALUES (?, ?, (SELECT COALESCE(MAX(member_number), 0) + 1 FROM users))').run(id, email);
  const sid = `session-${id}`;
  db.prepare('INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?, ?, ?)').run(await sha256Hex(sid), id, new Date(Date.now() + 86400000).toISOString());
  return `kiosk_session=${sid}`;
}
const call = async (api, path, { method = 'GET', cookie = '', body } = {}) => {
  const req = new Request(`https://onlyatthekiosk.com${path}`, { method, headers: { Cookie: cookie, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const res = await api({ request: req, env, waitUntil: (p) => later.push(p) });
  return { status: res.status, data: await res.json().catch(() => ({})) };
};

console.log('api/partner');
const ada = await member('u-ada', 'ada@example.com');
const bo = await member('u-bo', 'bo@example.com');
assert((await call(partnerApi, '/api/partner')).status === 401, 'signed out → 401');
let r = await call(partnerApi, '/api/partner', { cookie: ada });
assert(r.status === 200 && r.data.partner === null, 'no profile yet');
r = await call(partnerApi, '/api/partner', { method: 'PUT', cookie: ada, body: { partner: { name: 'Casa Lisboa', kind: 'store', bio: 'Workwear.', website: 'casa.example.com' } } });
assert(r.status === 200 && r.data.partner.handle === 'casa-lisboa' && r.data.partner.status === 'pending', 'profile created, pending');
assert(r.data.partner.website === 'https://casa.example.com/' && r.data.partner.settings.contactEmail === 'ada@example.com', 'links and contact filled in');
r = await call(partnerApi, '/api/partner', { method: 'PUT', cookie: bo, body: { partner: { name: 'Casa Lisboa', kind: 'brand' } } });
assert(r.status === 409, 'handle taken by someone else → 409');
r = await call(partnerApi, '/api/partner', { method: 'PUT', cookie: ada, body: { partner: { name: 'Casa Lisboa', kind: 'store', tagline: 'Sourced in Portugal' } } });
assert(r.status === 200 && r.data.partner.tagline === 'Sourced in Portugal', 'owner can update');
r = await call(partnerApi, '/api/partner', { method: 'PUT', cookie: ada, body: { partner: { kind: 'store' } } });
assert(r.status === 422, 'invalid profile → 422');

console.log('api/partner/products');
assert((await call(productsApi, '/api/partner/products', { method: 'POST', cookie: bo, body: { product: { title: 'X' } } })).status === 409, 'products need a profile');
r = await call(productsApi, '/api/partner/products', { method: 'POST', cookie: ada, body: { product: { title: 'Chore coat', price: 180, status: 'live' } } });
assert(r.status === 200 && r.data.products.length === 1 && r.data.products[0].status === 'live', 'piece added');
const coat = r.data.products[0].id;
r = await call(productsApi, '/api/partner/products', { method: 'POST', cookie: ada, body: { product: { title: 'Cap', price: 30 } } });
const cap = r.data.products[1].id;
assert(r.data.products[1].status === 'draft', 'new pieces default to draft');
r = await call(productsApi, '/api/partner/products', { method: 'PUT', cookie: ada, body: { id: coat, product: { title: 'Chore coat, indigo', price: 190, status: 'live' } } });
assert(r.data.products[0].title === 'Chore coat, indigo' && r.data.products[0].price === 190, 'piece updated');
r = await call(productsApi, '/api/partner/products', { method: 'PUT', cookie: ada, body: { order: [cap, coat] } });
assert(r.data.products[0].id === cap, 'pieces re-ordered');
assert((await call(productsApi, '/api/partner/products', { method: 'PUT', cookie: bo, body: { id: coat, product: { title: 'Mine now' } } })).status === 409, 'another member cannot edit');

console.log('api/partners (public)');
r = await call(directoryApi, '/api/partners');
assert(r.status === 200 && r.data.partners.length === 0, 'pending partners stay private');
db.prepare("UPDATE partners SET status = 'live' WHERE user_id = 'u-ada'").run();
r = await call(directoryApi, '/api/partners');
assert(r.data.partners.length === 1 && r.data.partners[0].products.length === 1, 'live partner listed with live pieces only');
assert(!JSON.stringify(r.data).includes('ada@example.com') && !('settings' in r.data.partners[0]), 'no emails or settings in public data');
assert((await call(directoryApi, '/api/partners?handle=casa-lisboa')).data.partners[0].name === 'Casa Lisboa', 'one partner by handle');
await call(partnerApi, '/api/partner', { method: 'PUT', cookie: ada, body: { partner: { name: 'Casa Lisboa', kind: 'store', settings: { listed: false } } } });
assert((await call(directoryApi, '/api/partners')).data.partners.length === 0, 'unlisted partners hidden');

console.log('api/partner/shop (Shopify stood in for)');
assert(shopDomain('https://Casa-Lisboa.myshopify.com/admin') === 'casa-lisboa.myshopify.com' && shopDomain('admin.shopify.com/store/casa-lisboa/products') === 'casa-lisboa.myshopify.com' && shopDomain('casa-lisboa') === 'casa-lisboa.myshopify.com', 'store address from what people paste');
assert(!shopDomain('casa-lisboa.com') && !shopDomain('evil.com/x.myshopify.com') && !shopDomain('a.b.myshopify.com') && !shopDomain('127.0.0.1') && !shopDomain(''), 'only myshopify.com hosts are ever asked');

const product = (n, title, { available = true, model } = {}) => ({
  id: `gid://shopify/Product/${n}`, title, description: 'Made <b>well</b>', onlineStoreUrl: `https://casa.example.com/products/${n}`, featuredImage: { url: 'https://cdn.shopify.com/a.jpg' },
  variants: { nodes: [{ id: `gid://shopify/ProductVariant/${n}1`, title: 'S', availableForSale: false, price: { amount: '45.0', currencyCode: 'EUR' } }, { id: `gid://shopify/ProductVariant/${n}2`, title: 'M', availableForSale: available, price: { amount: '40.0', currencyCode: 'EUR' } }] },
  media: { nodes: [{}, ...(model ? [{ sources: [{ url: model, format: 'glb' }] }] : [])] },
});
let shelf = null;   // the collection: null = not published
let limit = 8;      // products a call before Shopify calls it too complex
const asked = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  const { variables } = JSON.parse(init.body);
  asked.push({ url, ...variables });
  if (variables.first > limit) return Response.json({ errors: [{ message: 'Complexity exceeded', extensions: { code: 'MAX_COMPLEXITY_EXCEEDED' } }] });
  const from = Number(variables.after || 0);
  return Response.json({ data: { shop: { name: 'Casa Lisboa' }, collection: shelf && { products: { nodes: shelf.slice(from, from + variables.first), pageInfo: { hasNextPage: from + variables.first < shelf.length, endCursor: String(from + variables.first) } } } } });
};
const shopCall = (cookie, method, body) => call(shopApi, '/api/partner/shop', { method, cookie, body });
assert((await shopCall(ada, 'PUT', { domain: 'casa.example.com' })).status === 422, 'a custom domain is refused with help');
r = await shopCall(ada, 'PUT', { domain: 'casa-lisboa' });
const code = r.data.shop.code;
assert(/^kiosk-[a-f0-9]{8}$/.test(code) && r.data.shop.status === 'waiting', 'store saved, waiting for proof');
r = await shopCall(ada, 'POST');
assert(r.status === 409 && r.data.error.includes(code), 'no collection yet → told what is missing');
shelf = Array.from({ length: 11 }, (_, i) => product(i + 1, `Piece ${i + 1}`)); limit = 4;
shelf[0] = product(1, 'Lamp', { model: 'https://cdn.shopify.com/3d/lamp.glb' });
r = await shopCall(ada, 'POST');
const linked = r.data.products.filter((p) => p.source === 'shopify');
assert(r.status === 200 && r.data.shop.status === 'linked' && linked.length === 11, 'every page of the collection comes in, in smaller bites when Shopify asks');
assert(asked.every((a) => a.url.startsWith('https://casa-lisboa.myshopify.com/api/') && a.handle === code), 'only the partner’s own store is asked');
const lamp = linked.find((p) => p.title === 'Lamp');
assert(lamp.price === 40 && lamp.currency === 'EUR' && lamp.variants.length === 2 && lamp.variants[1].id === '12' && lamp.model.endsWith('lamp.glb') && lamp.description === 'Made bwell/b', 'price, options and 3D model kept, markup dropped');
await shopCall(bo, 'PUT', { domain: 'casa-lisboa' });
assert((await shopCall(bo, 'POST')).status === 409, 'no profile → no store');
await call(partnerApi, '/api/partner', { method: 'PUT', cookie: bo, body: { partner: { name: 'Copycat', kind: 'store' } } });
await shopCall(bo, 'PUT', { domain: 'casa-lisboa' });
assert((await shopCall(bo, 'POST')).status === 409 && db.prepare("SELECT COUNT(*) AS n FROM partner_products WHERE user_id = 'u-bo'").get().n === 0, 'a store that is already linked can’t be linked again');

r = await call(productsApi, '/api/partner/products', { method: 'PUT', cookie: ada, body: { id: linked[1].id, product: { title: 'Renamed here', price: 1, status: 'draft' } } });
assert(r.data.products.find((p) => p.id === linked[1].id).title === 'Piece 2' && r.data.products.find((p) => p.id === linked[1].id).status === 'draft', 'a linked piece can be hidden but not rewritten');
assert((await call(productsApi, `/api/partner/products?id=${lamp.id}`, { method: 'DELETE', cookie: ada })).status === 409, 'a linked piece is removed in Shopify');
shelf = [product(1, 'Lamp, brass'), product(2, 'Piece 2')];
r = await shopCall(ada, 'POST');
const now = r.data.products.filter((p) => p.source === 'shopify');
assert(now.length === 2 && now.find((p) => p.id === lamp.id).title === 'Lamp, brass' && now.find((p) => p.id === linked[1].id).status === 'draft', 'the next check updates, removes and keeps hidden pieces hidden');
assert(r.data.products.some((p) => p.source === 'manual'), 'pieces typed in by hand are left alone');

console.log('buy');
await call(partnerApi, '/api/partner', { method: 'PUT', cookie: ada, body: { partner: { name: 'Casa Lisboa', kind: 'store' } } });
const go = async (id, q = '') => (await buy({ request: new Request(`https://onlyatthekiosk.com/buy/${id}${q}`), params: { id }, env })).headers.get('Location');
let to = new URL(await go(lamp.id, '?v=12&q=2'));
const trip = db.prepare('SELECT * FROM partner_checkouts').get();
assert(to.origin === 'https://casa-lisboa.myshopify.com' && to.pathname === '/cart/12:2' && to.searchParams.get('attributes[kiosk_click]') === trip.click, 'buy opens the seller’s checkout with the kiosk code on the order');
assert(trip.partner === 'casa-lisboa' && trip.price === 40 && trip.quantity === 2 && trip.variant === 'M', 'the trip is on record for billing');
assert((await go(lamp.id, '?v=11')).endsWith('/kiosk?sold=out') && (await go(lamp.id, '?v=999')).endsWith('/kiosk?sold=out'), 'sold-out and made-up options go nowhere');
assert((await go(linked[1].id)).endsWith('/kiosk?sold=out') && (await go('nope')).endsWith('/kiosk?sold=out'), 'hidden and unknown pieces go nowhere');
assert(db.prepare('SELECT COUNT(*) AS n FROM partner_checkouts').get().n === 1, 'dead ends are not billed');

console.log('going stale');
db.exec("UPDATE partner_shops SET checked_at = datetime('now', '-3 hours')");
shelf = [product(1, 'Lamp, brass', { available: false })];
asked.length = 0; later.length = 0; limit = 8;
r = await call(directoryApi, '/api/partners');
assert(r.data.partners[0].products.some((p) => p.id === lamp.id && p.variants[1].available), 'visitors get what we have straight away');
await Promise.all(later);
assert(asked.length === 1 && !(await call(directoryApi, '/api/partners')).data.partners[0].products.find((p) => p.id === lamp.id).variants[1].available, 'stock is refreshed behind them, once');
shelf = null; db.exec("UPDATE partner_shops SET checked_at = NULL"); later.length = 0;
await call(directoryApi, '/api/partners'); await Promise.all(later);
assert((await call(directoryApi, '/api/partners')).data.partners[0].products.every((p) => p.source === 'manual'), 'unpublishing the collection takes the pieces down');

console.log('api/admin/partners');
const desk = await member('u-desk', 'desk@example.com');
assert((await call(adminApi, '/api/admin/partners')).status === 401 && (await call(adminApi, '/api/admin/partners', { cookie: ada })).status === 403, 'only the desk gets in');
r = await call(adminApi, '/api/admin/partners', { cookie: desk });
assert(r.data.partners[0].handle === 'copycat' && r.data.partners.find((p) => p.handle === 'casa-lisboa').checkouts === 1 && r.data.trips[0].click === trip.click, 'new partners first, with checkouts to bill');
r = await call(adminApi, '/api/admin/partners', { method: 'POST', cookie: desk, body: { handle: 'casa-lisboa', status: 'paused' } });
assert(r.data.partners.find((p) => p.handle === 'casa-lisboa').status === 'paused' && (await go(lamp.id, '?v=12')).endsWith('/kiosk?sold=out'), 'pausing a partner stops their sales');
globalThis.fetch = realFetch;

console.log('before migration 0009');
const old = new DatabaseSync(':memory:');
readdirSync(new URL('../migrations/', import.meta.url)).filter((f) => f.endsWith('.sql') && f < '0009').sort().forEach((f) => old.exec(readFileSync(new URL(`../migrations/${f}`, import.meta.url), 'utf8')));
old.exec("INSERT INTO users (id, email, member_number) VALUES ('u', 'u@example.com', 1); INSERT INTO partners (user_id, handle, kind, name, status) VALUES ('u', 'old-shop', 'store', 'Old Shop', 'live'); INSERT INTO partner_products (id, user_id, title, status) VALUES ('p', 'u', 'Mug', 'live')");
const oldEnv = { EMAIL: {}, DB: { prepare: (sql) => { let a = []; const s = { bind: (...x) => { a = x; return s; }, all: async () => ({ results: old.prepare(sql).all(...a) }), first: async () => old.prepare(sql).get(...a) ?? null }; return s; } } };
const was = await (await directoryApi({ request: new Request('https://onlyatthekiosk.com/api/partners'), env: oldEnv, waitUntil() {} })).json();
assert(was.partners && was.partners[0].products[0].title === 'Mug', 'the directory keeps working until the migration is applied');

console.log('delete');
r = await call(productsApi, `/api/partner/products?id=${cap}`, { method: 'DELETE', cookie: ada });
assert(!r.data.products.some((p) => p.id === cap), 'piece removed');
r = await call(partnerApi, '/api/partner', { method: 'DELETE', cookie: ada });
assert(r.data.partner === null && db.prepare('SELECT COUNT(*) AS n FROM partner_products').get().n === 0 && db.prepare("SELECT COUNT(*) AS n FROM partner_shops WHERE user_id = 'u-ada'").get().n === 0, 'profile, pieces and store link removed');

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
