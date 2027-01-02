/**
 * KIOSK — the 3D kiosk (kiosk.html)
 * ------------------------------------------------------------
 * A night street of newsstands you walk along. The first stall is what's on
 * sale and newest, then the kiosk's own categories, then one stall for each
 * live partner (/api/partners), then an empty one for the next partner.
 *
 * Nothing here is modelled by hand. Clothes are photographs: the kiosk's own
 * blank tee and hoodie (images/shop/blank/), dyed to the colourway, with the
 * real artwork printed on by KioskMockup.marks(). Everything else is built
 * from the shop's mockup, or its photo (a colourway's `cutout`). Each is then
 * inflated into a front and a back, so a piece added to js/kiosk-content.js
 * shows up on its own. Partner pieces hang as photographs, or as the seller's own 3D model
 * when their Shopify product has one.
 *
 *   kiosk.html?item=<id>   opens with that piece in hand
 *   kiosk.html?sold=out    came back from a piece that has just sold out
 *
 * Kiosk pieces go in the bag through js/kiosk-account.js; partner pieces go
 * to the partner's own checkout through /buy/<id> (functions/buy/).
 * Without WebGL the list under the street does the same job.
 */
import * as T from '/js/vendor/three/three-kiosk.min.js';

const root = document.querySelector('[data-k3]');
const K = window.KIOSK || {};
const C = window.KIOSK_CONTENT || {};
const M = window.KioskMockup;
const esc = K.esc;
const $ = (s, r = root) => r.querySelector(s);
const canvas = $('canvas');
const panel = $('[data-k3-panel]');
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.motion === 'reduced';
const track = (name, data) => { if (window.gtag) window.gtag('event', name, data); };
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const SERIF = "'Instrument Serif', Georgia, serif";
const SANS = "'General Sans', system-ui, sans-serif";

/* ================================================================ stock */

const own = (p) => ({ key: p.id, kind: 'own', p, title: p.title, price: K.price(p), cw: 0, size: '', tag: p.status === 'available' ? '' : 'Soon' });
const cash = (n, cur) => (n == null ? '' : new Intl.NumberFormat(undefined, { style: 'currency', currency: cur || 'USD', minimumFractionDigits: n % 1 ? 2 : 0 }).format(n));
const gone = (x) => x.variants.length > 0 && !x.variants.some((v) => v.available);
const theirs = (x, by) => ({ key: x.id, kind: 'partner', x, by, title: x.title, price: cash(x.price, x.currency), v: (x.variants.find((v) => v.available) || {}).id || '', tag: gone(x) ? 'Sold out' : '' });

/** Every stall on the street, `room` pieces to each. */
function plan(partners, room) {
  const all = (C.products || []).slice();
  const front = all.filter((p) => p.status === 'available')
    .concat(all.filter((p) => p.status !== 'available').sort((a, b) => String(b.added || '').localeCompare(String(a.added || '')))).slice(0, room);
  const stalls = [{ id: 'front', title: 'Front counter', sub: 'On sale now, and next to drop', items: front.map(own) }];

  // big categories get stalls of their own; small neighbours share one
  let shared = null;
  (C.categories || []).forEach((cat) => {
    const items = all.filter((p) => p.category === cat.id && !front.includes(p)).map(own);
    if (!items.length) return;
    if (items.length > room / 2) {
      for (let i = 0; i < items.length; i += room) stalls.push({ id: `${cat.id}${i ? i / room + 1 : ''}`, title: cat.label, sub: items.length > room ? `Stall ${i / room + 1} of ${Math.ceil(items.length / room)}` : 'Kiosk supply', items: items.slice(i, i + room) });
      return;
    }
    if (shared && shared.items.length + items.length <= room) { shared.items.push(...items); shared.names.push(cat.label); } else { shared = { id: cat.id, names: [cat.label], sub: 'Kiosk supply', items }; stalls.push(shared); }
  });
  stalls.forEach((s) => { if (s.names) s.title = s.names.length > 1 ? `${s.names.slice(0, -1).join(', ')} + ${s.names.at(-1)}` : s.names[0]; });

  partners.forEach((by) => {
    for (let i = 0; i < by.products.length; i += room) {
      stalls.push({ id: `p-${by.handle}${i ? i / room + 1 : ''}`, title: by.name, sub: `Sold and shipped by ${by.name}`, by, items: by.products.slice(i, i + room).map((x) => theirs(x, by)) });
    }
  });
  stalls.push({ id: 'yours', title: 'Your stall here', sub: 'Sell at the kiosk', join: true, items: [] });
  return stalls;
}

/* ============================================================== artwork */

const dataUri = (blob) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(blob); });
const memo = new Map();
const once = (key, fn) => { if (!memo.has(key)) memo.set(key, fn().catch((e) => { console.warn('[KIOSK] 3D artwork', key, e.message); return ''; })); return memo.get(key); };
const grab = (url) => once(url, async () => { const r = await fetch(url); if (!r.ok) throw new Error(r.status); return dataUri(await r.blob()); });

/** An SVG used as an image can't see the page's fonts or files: carry them inside it. */
async function face(family) {
  if (family === 'General Sans') {
    const [a, b] = await Promise.all([grab('/fonts/GeneralSans-Variable.ttf'), grab('/fonts/GeneralSans-VariableItalic.ttf')]);
    return `@font-face{font-family:'General Sans';font-weight:200 700;src:url(${a})}@font-face{font-family:'General Sans';font-style:italic;font-weight:200 700;src:url(${b})}`;
  }
  const link = document.querySelector('link[href*="fonts.googleapis.com/css2"]');
  const css = link ? await once(link.href, async () => (await fetch(link.href)).text()) : '';
  const blocks = (css.match(/@font-face\s*{[^}]*}/g) || []).filter((b) => b.includes(`'${family}'`) && /U\+0000-00FF/i.test(b));
  return (await Promise.all(blocks.map(async (b) => { const url = b.match(/url\((https:[^)]+)\)/)[1]; return b.replace(url, await grab(url)); }))).join('');
}
const FACES = ['General Sans', 'Instrument Serif', 'Pinyon Script', 'Homemade Apple', 'IM Fell English', 'Mrs Saint Delafield'];

const fine = Math.min(screen.width, screen.height) > 700;
const W = fine ? 800 : 600; const H = W * 1.2;   // texture pixels for the 400 × 480 mockup
async function raster(svg) {
  let s = svg.replace(/<ellipse[^>]*url\(#shadow[^>]*\/>/g, '').replace('<svg ', `<svg width="${W}" height="${H}" `);
  const text = s.match(/<text[\s\S]*?<\/text>/g) || [];
  const fonts = await Promise.all(FACES.filter((f) => text.some((t) => t.includes(f)) || (s.includes(f) && f !== 'General Sans')).map((f) => once(`face:${f}`, () => face(f))));
  for (const href of new Set([...s.matchAll(/<image[^>]*href="([^"]+)"/g)].map((m) => m[1]))) {
    if (!href.startsWith('data:')) s = s.split(`"${href}"`).join(`"${await grab(href)}"`);
  }
  s = s.replace(/(<svg[^>]*>)/, `$1<style>${fonts.join('')}</style>`);
  const url = URL.createObjectURL(new Blob([s], { type: 'image/svg+xml' }));
  try {
    const img = new Image(); img.src = url; await img.decode();
    return paint(W, H, (c) => c.drawImage(img, 0, 0, W, H));
  } finally { URL.revokeObjectURL(url); }
}
function paint(w, h, draw) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const c = cv.getContext('2d', { willReadFrequently: w < 200 }); c.imageSmoothingQuality = 'high';
  draw(c, w, h);
  return cv;
}
function texture(cv, repeat) {
  const t = new T.CanvasTexture(cv);
  t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4;
  if (repeat) { t.wrapS = T.RepeatWrapping; t.repeat.x = repeat; }
  return t;
}

const lum = (hex) => { const n = parseInt(String(hex).slice(1), 16); return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255; };
/** A colourway in real cloth: the blank's light and shade over the dye and the print. */
async function sewn(m) {
  const [cloth, art] = await Promise.all([load(m.cloth), raster(m.svg)]);
  const shade = paint(W, H, (c) => c.drawImage(cloth, 0, 0, W, H)).getContext('2d').getImageData(0, 0, W, H).data;
  const bright = 1 - 0.1 * lum(m.garment);   // the lamp would burn out white cloth
  const cords = m.cloth.includes('hoodie-front');
  return paint(W, H, (c) => {
    c.fillStyle = m.garment; c.fillRect(0, 0, W, H);
    if (cords) { // the drawcords hang over the print
      c.save(); c.beginPath(); c.rect(0, 0, W, H);
      [[181, 60, 185.6, 192], [214.6, 60, 219.2, 192]].forEach(([a, b, x, y]) => c.rect((a * W) / 400, (b * W) / 400, ((x - a) * W) / 400, ((y - b) * W) / 400));
      c.clip('evenodd');
    }
    c.drawImage(art, 0, 0);
    if (cords) c.restore();
    const px = c.getImageData(0, 0, W, H); const d = px.data;
    const lift = 34 * (1 - lum(m.garment)) ** 3;   // dark cloth still catches some light in its folds
    for (let i = 0; i < d.length; i += 4) {
      const s = shade[i] / 200; const k = (1 + (s - 1) * 1.15) * bright; const up = lift * Math.max(0, s - 0.45);
      d[i] = d[i] * k + up; d[i + 1] = d[i + 1] * k + up; d[i + 2] = d[i + 2] * k + up; d[i + 3] = shade[i + 3];
    }
    c.putImageData(px, 0, 0);
  });
}

/** How each kind of piece fills out: depth, how round its edges are, and how loosely it hangs. */
const BODY = {
  hoodie: [0.17, 0.26, 1], crew: [0.15, 0.24, 1], longsleeve: [0.11, 0.2, 1], tee: [0.11, 0.2, 1], tote: [0.07, 0.14, 0.5], cap: [0.3, 0.55, 0], beanie: [0.26, 0.45, 0.4],
  socks: [0.07, 0.12, 0.4], deck: [0.035, 0.05, 0], vhs: [0.1, 0.02, 0], cassette: [0.06, 0.02, 0], lutbox: [0.13, 0.02, 0], stickers: [0.008, 0.02, 0], keytag: [0.03, 0.03, 0], chain: [0.045, 0.04, 0],
};
const HANGS = new Set(['hoodie', 'crew', 'longsleeve', 'tee']);
const SIZE = 1.58; const WIDE = SIZE * (400 / 480);   // a piece's canvas, in metres
const GX = 80; const GY = 96;

/** One side of a piece: its cut-out pushed outwards by how far each point is from the edge. */
function shell(cv, [depth, round, loose], back) {
  // distance to the edge, measured at four times the mesh so outlines stay smooth
  const DX = GX * 4; const DY = GY * 4;
  const px = paint(DX, DY, (c) => c.drawImage(cv, 0, 0, DX, DY)).getContext('2d').getImageData(0, 0, DX, DY).data;
  const d = new Float32Array(DX * DY);
  const at = (x, y) => (x < 0 || y < 0 || x >= DX || y >= DY ? 0 : d[y * DX + x]);
  for (let i = 0; i < d.length; i += 1) d[i] = px[i * 4 + 3] > 120 ? 1e3 : 0;
  for (let y = 0; y < DY; y += 1) for (let x = 0; x < DX; x += 1) if (d[y * DX + x]) d[y * DX + x] = Math.min(d[y * DX + x], at(x - 1, y) + 1, at(x, y - 1) + 1, at(x - 1, y - 1) + 1.41, at(x + 1, y - 1) + 1.41);
  for (let y = DY - 1; y >= 0; y -= 1) for (let x = DX - 1; x >= 0; x -= 1) if (d[y * DX + x]) d[y * DX + x] = Math.min(d[y * DX + x], at(x + 1, y) + 1, at(x, y + 1) + 1, at(x + 1, y + 1) + 1.41, at(x - 1, y + 1) + 1.41);
  const inside = (x, y) => { for (let j = -1; j <= 5; j += 1) for (let i = -1; i <= 5; i += 1) if (at(x * 4 + i, y * 4 + j)) return true; return false; };
  const cell = WIDE / DX; const sign = back ? -1 : 1;
  const pos = new Float32Array(GX * GY * 3); const uv = new Float32Array(GX * GY * 2); const idx = [];
  for (let y = 0; y < GY; y += 1) {
    for (let x = 0; x < GX; x += 1) {
      const i = y * GX + x; const u = (x + 0.5) / GX; const v = (y + 0.5) / GY;
      const t = clamp(((at(x * 4 + 1, y * 4 + 1) + at(x * 4 + 2, y * 4 + 2) + at(x * 4 + 2, y * 4 + 1) + at(x * 4 + 1, y * 4 + 2)) / 4 * cell) / round, 0, 1);
      const folds = loose * t * 0.016 * (Math.sin(u * 23 + v * 7) * Math.sin(v * 9 + 1) + 0.6 * Math.sin(u * 41 - v * 16));
      pos[i * 3] = sign * (u - 0.5) * WIDE; pos[i * 3 + 1] = (0.5 - v) * SIZE;
      pos[i * 3 + 2] = sign * (depth * t * (2 - t) + folds);
      uv[i * 2] = u; uv[i * 2 + 1] = 1 - v;
      if (x < GX - 1 && y < GY - 1 && inside(x, y)) idx.push(i, i + GX, i + 1, i + 1, i + GX, i + GX + 1);
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.setAttribute('uv', new T.BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

async function ownArt(item) {
  const spec = item.p.mockup || { type: 'tee' };
  const way = K.wayOf(item.p, item.cw) || {};
  const type = BODY[spec.type] ? spec.type : 'tee';
  const real = M.marks(spec, way);
  let front; let rear;
  if (real) { front = await sewn(real); rear = await sewn(M.marks(spec, way, 'back')); } else if (way.cutout) { const img = await load(way.cutout); front = paint(W, H, (c) => c.drawImage(img, 0, 0, W, H)); } else front = await raster(M.render(spec, way));
  if (!rear) rear = paint(W, H, (c) => { c.translate(W, 0); c.scale(-1, 1); c.drawImage(front, 0, 0); c.globalCompositeOperation = 'source-atop'; c.globalAlpha = type === 'chain' ? 0 : 0.94; c.fillStyle = way.garment || '#1b1b1d'; c.fillRect(0, 0, W, H); });
  const g = new T.Group();
  [[front, false], [rear, true]].forEach(([cv, back]) => {
    const look = { map: texture(cv), alphaTest: 0.5, alphaToCoverage: true };
    // cloth has no shine, or black pieces turn grey under the lamp
    const mat = type === 'chain' ? new T.MeshStandardMaterial({ ...look, roughness: 0.35, metalness: 0.45 }) : new T.MeshLambertMaterial(look);
    g.add(new T.Mesh(shell(cv, BODY[type], back), mat));
  });
  // where the hook meets the collar, and a soft shadow for the wall behind
  const top = front.getContext('2d').getImageData(W / 2, 0, 1, H).data;
  let y = 0; while (y < H && top[y * 4 + 3] < 120) y += 1;
  return { group: g, hang: HANGS.has(type) ? (0.5 - y / H) * SIZE : null, shadow: paint(36, 43, (c) => { c.drawImage(front, 0, 0, 36, 43); c.globalCompositeOperation = 'source-in'; c.fillStyle = '#20140a'; c.fillRect(0, 0, 36, 43); }) };
}

const load = (url) => new Promise((ok, no) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => ok(i); i.onerror = () => no(new Error('image')); i.src = url; });
async function partnerArt(item) {
  let img = null;
  // Shopify's image server makes a smaller copy when asked
  const src = item.x.image && /^https:\/\/cdn\.shopify\.com\//.test(item.x.image) ? `${item.x.image}${item.x.image.includes('?') ? '&' : '?'}width=720` : item.x.image;
  try { if (src) img = await load(src); } catch (e) { /* hangs as a name card instead */ }
  const r = img ? clamp(img.width / img.height, 0.7, 1.25) : 0.8;
  const h = Math.min(1.3, 1.16 / r); const w = h * r;
  const cv = paint(Math.round(640 * r), 640, (c, cw, ch) => {
    c.fillStyle = '#f2f0eb'; c.fillRect(0, 0, cw, ch);
    if (img) { const s = Math.max(cw / img.width, ch / img.height); c.drawImage(img, (cw - img.width * s) / 2, (ch - img.height * s) / 2, img.width * s, img.height * s); return; }
    c.fillStyle = '#0c0c0c'; c.textAlign = 'center'; c.font = `64px ${SERIF}`;
    lines(c, item.title, cw - 80).slice(0, 5).forEach((l, i, a) => c.fillText(l, cw / 2, ch / 2 + (i - (a.length - 1) / 2) * 68 + 20));
  });
  const g = new T.Group();
  const edge = new T.MeshStandardMaterial({ color: '#e9e4d8', roughness: 0.8 });
  const photo = new T.MeshLambertMaterial({ map: texture(cv) });
  const board = new T.Mesh(new T.BoxGeometry(w, h, 0.05), [edge, edge, edge, edge, photo, edge]);
  board.position.y = (SIZE - h) / 2 - 0.16;
  g.add(board);
  return { group: g, hang: SIZE / 2 - 0.16, shadow: paint(36, 43, (c) => { c.fillStyle = '#20140a'; const k = 36 / WIDE; c.fillRect(18 - (w * k) / 2, 43 * (0.16 / SIZE), w * k, h * k); }) };
}
/** The seller's own 3D model takes the photo's place once the piece is in hand. */
function partnerModel(item) {
  if (!item.x.model || item.modelled) return;
  item.modelled = true;
  new T.GLTFLoader().load(item.x.model, (gltf) => {
    if (!item.art) return;
    const box = new T.Box3().setFromObject(gltf.scene); const size = box.getSize(new T.Vector3()); const mid = box.getCenter(new T.Vector3());
    const k = Math.min(1.35 / size.y, 1.2 / Math.max(size.x, size.z));
    const g = new T.Group(); gltf.scene.position.copy(mid).multiplyScalar(-1); g.add(gltf.scene); g.scale.setScalar(k);
    item.art.group.clear(); item.art.group.add(g); wake();
  }, undefined, () => {});
}

function lines(c, text, max) {
  const out = [''];
  String(text).split(/\s+/).forEach((w) => { const t = `${out.at(-1)} ${w}`.trim(); if (c.measureText(t).width > max && out.at(-1)) out.push(w); else out[out.length - 1] = t; });
  return out;
}
const fit = (c, text, max) => { let t = String(text); if (c.measureText(t).width <= max) return t; while (t && c.measureText(`${t}…`).width > max) t = t.slice(0, -1); return `${t.trim()}…`; };

/* =============================================================== street */

let renderer; let scene; let camera; let stalls = []; let partners = []; let room = 8; let shape = [4, 2];
let pos = 0; let want = 0; let held = null; let hold = 0; let spin = [0, 0]; let spinTo = [0, 0]; let scrim; let pointer = [0, 0]; let look = [0, 0]; let restless = 0; let alive = true; let seen = true; let checkout = null; let dist = 12; let eye = 2.5;
const mats = {}; const unit = new T.BoxGeometry(1, 1, 1);
const CELL = 1.36; const ROW = 1.86; const COUNTER = 0.86; const GAP = 2.1;
const width = () => shape[0] * CELL + 0.5;
const stride = () => width() + GAP;
const top = () => COUNTER + shape[1] * ROW + 0.32;
const wake = (ms = 900) => { restless = Math.max(restless, performance.now() + ms); };

const box = (parent, mat, x, y, z, w, h, d) => { const m = new T.Mesh(unit, mat); m.position.set(x, y, z); m.scale.set(w, h, d); parent.add(m); return m; };
const flat = (parent, mat, x, y, z, w, h) => { const m = new T.Mesh(new T.PlaneGeometry(w, h), mat); m.position.set(x, y, z); parent.add(m); return m; };
const glow = (cv, color = '#ffffff', opacity = 1) => new T.MeshBasicMaterial({ map: cv, color, opacity, transparent: true, blending: T.AdditiveBlending, depthWrite: false, fog: false });

function materials() {
  mats.steel = new T.MeshStandardMaterial({ color: '#17211d', roughness: 0.42, metalness: 0.55 });
  mats.rail = new T.MeshStandardMaterial({ color: '#c9c3b6', roughness: 0.25, metalness: 0.9 });
  mats.shelf = new T.MeshStandardMaterial({ color: '#2a322e', roughness: 0.5, metalness: 0.3 });
  mats.lamp = new T.MeshBasicMaterial({ color: '#fff3dc', fog: false });
  // the lit wall behind the pieces: light enough for black hoodies to read
  mats.wall = new T.MeshBasicMaterial({ map: texture(paint(256, 256, (c) => {
    const g = c.createLinearGradient(0, 0, 0, 256); g.addColorStop(0, '#e9dcc2'); g.addColorStop(0.35, '#cdbd9f'); g.addColorStop(1, '#8d7f68'); c.fillStyle = g; c.fillRect(0, 0, 256, 256);
    const v = c.createRadialGradient(128, 90, 40, 128, 110, 190); v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(30,18,6,.42)'); c.fillStyle = v; c.fillRect(0, 0, 256, 256);
  })) });
  mats.pool = texture(paint(128, 128, (c) => { const g = c.createRadialGradient(64, 64, 0, 64, 64, 64); g.addColorStop(0, 'rgba(255,255,255,.9)'); g.addColorStop(0.4, 'rgba(255,255,255,.28)'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.fillRect(0, 0, 128, 128); }));
  mats.streak = texture(paint(64, 128, (c) => { const g = c.createLinearGradient(0, 0, 0, 128); g.addColorStop(0, 'rgba(255,255,255,.75)'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.fillRect(0, 0, 64, 128); const s = c.createLinearGradient(0, 0, 64, 0); s.addColorStop(0, '#000'); s.addColorStop(0.3, 'transparent'); s.addColorStop(0.7, 'transparent'); s.addColorStop(1, '#000'); c.fillStyle = s; c.fillRect(0, 0, 64, 128); }));
  mats.press = new T.MeshLambertMaterial({ map: texture(paint(1536, 192, (c) => {
    const inks = [['#ff5b23', '#0c0c0c'], ['#e9e2d2', '#0c0c0c'], ['#23382f', '#f2f0eb'], ['#0f1012', '#ff5b23'], ['#b9c4c9', '#101214'], ['#7a1d17', '#f2e6d0'], ['#d8b45a', '#14110a'], ['#1d2a44', '#e9e2d2']];
    c.fillStyle = '#0d1210'; c.fillRect(0, 0, 1536, 192);
    for (let i = 0; i < 12; i += 1) {
      const [bg, ink] = inks[(i * 5) % 8]; const x = i * 128 + 7;
      c.fillStyle = bg; c.fillRect(x, 10, 114, 176); c.fillStyle = ink; c.textAlign = 'left'; c.font = `600 27px ${SANS}`; c.fillText('KIOSK', x + 9, 40);
      if (i % 3 === 0) { c.beginPath(); c.arc(x + 57, 106, 34, 0, 7); c.fill(); } else if (i % 3 === 1) { c.fillRect(x + 9, 62, 96, 76); } else { for (let j = 0; j < 5; j += 1) c.fillRect(x + 9, 66 + j * 15, 96 - j * 13, 7); }
      c.font = `italic 22px ${SERIF}`; c.fillText(`Issue ${String(i + 1).padStart(2, '0')}`, x + 9, 172);
    }
  })) });
}

const AWNING = ['#ff5b23', '#1f5a45', '#a3281e', '#27406e', '#b88a2c', '#5b3a63', '#2c6b73'];
function signCanvas(stall, color, wide) {
  return paint(wide, 176, (c) => {
    c.fillStyle = '#0d100f'; c.fillRect(0, 0, wide, 176);
    c.fillStyle = color; c.fillRect(0, 168, wide, 8);
    c.textAlign = 'center'; c.fillStyle = '#fff4e2';
    let size = 112; do { size -= 4; c.font = `${size}px ${SERIF}`; } while (c.measureText(stall.title).width > wide - 70 && size > 52);
    c.fillText(fit(c, stall.title, wide - 70), wide / 2, 84 + size * 0.34);
  });
}
function labelCanvas(item) {
  return paint(384, 92, (c) => {
    c.fillStyle = '#f6f2e8'; c.fillRect(0, 0, 384, 92); c.fillStyle = '#121212';
    c.font = `600 31px ${SANS}`; c.fillText(fit(c, item.title, 356), 14, 38);
    c.font = `500 29px ${SANS}`; c.fillText(item.price, 14, 76);
    if (item.tag) { c.textAlign = 'right'; c.fillStyle = '#6b6458'; c.fillText(item.tag, 370, 76); } else { c.fillStyle = '#ff5b23'; c.beginPath(); c.arc(360, 66, 8, 0, 7); c.fill(); }
  });
}

function buildStall(stall, i) {
  const g = new T.Group(); const w = width(); const h = top(); const color = stall.join ? AWNING[0] : AWNING[i % AWNING.length];
  g.position.x = i * stride();
  flat(g, mats.wall, 0, (h + COUNTER) / 2, -0.5, w, h - COUNTER);
  box(g, mats.steel, 0, h / 2, -0.58, w + 0.1, h, 0.1);
  [-1, 1].forEach((s) => box(g, mats.steel, s * (w / 2 + 0.06), h / 2, 0.02, 0.12, h, 1.2));
  box(g, mats.steel, 0, COUNTER / 2 - 0.06, 0.1, w, COUNTER - 0.12, 1.1);
  box(g, mats.shelf, 0, COUNTER - 0.05, 0.16, w + 0.16, 0.08, 1.3);
  const press = flat(g, mats.press, 0, COUNTER / 2 - 0.03, 0.72, w - 0.1, 0.62); press.rotation.x = -0.16;
  box(g, mats.steel, 0, h + 0.09, 0.15, w + 0.5, 0.18, 1.7);
  box(g, mats.lamp, 0, h - 0.035, 0.36, w - 0.3, 0.05, 0.07);
  // awning
  const stripes = texture(paint(128, 64, (c) => { c.fillStyle = color; c.fillRect(0, 0, 128, 64); c.fillStyle = '#efe6d2'; c.fillRect(64, 0, 64, 64); const s = c.createLinearGradient(0, 0, 0, 64); s.addColorStop(0, 'rgba(0,0,0,.35)'); s.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = s; c.fillRect(0, 0, 128, 64); }), Math.round(w * 1.4));
  const aw = flat(g, new T.MeshLambertMaterial({ map: stripes, side: T.DoubleSide, emissive: color, emissiveIntensity: 0.07 }), 0, h + 0.03, 1.24, w + 0.5, 0.62); aw.rotation.x = -0.95;
  // sign
  const sh = Math.min(0.78, w * 0.19);
  box(g, mats.steel, 0, h + 0.24 + sh / 2, 0.42, w + 0.2, sh + 0.1, 0.16);
  flat(g, new T.MeshBasicMaterial({ map: texture(signCanvas(stall, color, Math.round((176 * (w + 0.1)) / sh))) }), 0, h + 0.24 + sh / 2, 0.505, w + 0.1, sh);
  // wet street: the stall's light, and its colour, on the ground
  const pool = flat(g, glow(mats.pool, '#ffd9a0', 0.34), 0, 0.012, 2, w * 1.7, 5.4); pool.rotation.x = -Math.PI / 2;
  const streak = flat(g, glow(mats.streak, '#ffcf92', 0.3), 0, 0.016, 2.6, w * 0.96, 3.8); streak.rotation.x = -Math.PI / 2;
  const tint = flat(g, glow(mats.pool, color, 0.3), 0, 0.02, 4, w * 1.1, 4.4); tint.rotation.x = -Math.PI / 2;

  const [cols, rows] = shape;
  for (let r = 0; r < rows && !stall.join; r += 1) {
    const base = h - 0.12 - (r + 1) * ROW;
    box(g, mats.shelf, 0, base + 0.05, 0.02, w - 0.02, 0.05, 0.9);
  }
  stall.items.forEach((item, n) => {
    const r = Math.floor(n / cols); const inRow = Math.min(cols, stall.items.length - r * cols);
    const x = ((n % cols) - (inRow - 1) / 2) * CELL; const base = h - 0.12 - (r + 1) * ROW;
    const it = new T.Group(); it.position.set(x, base + 0.13 + SIZE / 2, 0.05);
    item.home = it.position.clone(); item.g = it; item.stall = i; item.phase = n * 1.7 + i; item.held = 0; item.art = null;
    const hit = new T.Mesh(new T.PlaneGeometry(CELL * 0.96, ROW * 0.97), mats.wall); hit.visible = false; hit.position.set(x, base + ROW / 2, 0.5); hit.userData.item = item; g.add(hit); item.hit = hit;
    flat(g, new T.MeshBasicMaterial({ map: texture(labelCanvas(item)) }), x, base + 0.06, 0.485, 1.16, 0.278);
    g.add(it);
  });
  if (stall.join) {
    const cv = paint(1024, 1024, (c) => {
      c.textAlign = 'center'; c.fillStyle = '#15110a'; c.font = `132px ${SERIF}`;
      const a = lines(c, 'This stall is empty. Bring your shop.', 900); a.forEach((l, k) => c.fillText(l, 512, 300 + k * 132));
      c.font = `500 42px ${SANS}`; c.fillText('Link your Shopify. Keep your checkout.', 512, 330 + a.length * 132);
      c.fillStyle = '#15110a'; c.beginPath(); c.roundRect(292, 372 + a.length * 132, 440, 104, 52); c.fill(); c.fillStyle = '#fff4e2'; c.font = `600 42px ${SANS}`; c.fillText('Open a stall', 512, 440 + a.length * 132);
    });
    const s = Math.min(w, h - COUNTER) * 0.94;
    const b = flat(g, new T.MeshBasicMaterial({ map: texture(cv), transparent: true }), 0, (h + COUNTER) / 2, -0.47, s, s); b.userData.item = { join: true }; stall.board = b;
  }
  stall.g = g; stall.ready = false; scene.add(g);
}

const scrap = (o) => o.traverse((m) => {
  if (m.geometry && m.geometry !== unit) m.geometry.dispose();
  [].concat(m.material || []).forEach((mt) => { if (Object.values(mats).includes(mt)) return; if (mt.map && !Object.values(mats).includes(mt.map)) mt.map.dispose(); mt.dispose(); });
});
function undress(item) { if (!item.art) return; scrap(item.g); item.g.clear(); item.art = null; item.turn = 0; item.modelled = false; if (item.wallShadow) { scrap(item.wallShadow); item.wallShadow.removeFromParent(); item.wallShadow = null; } }

/** Put a piece on its hook (again, when its colour changes). */
async function dress(item) {
  const turn = (item.turn = (item.turn || 0) + 1);
  const art = await (item.kind === 'own' ? ownArt(item) : partnerArt(item));
  if (turn !== item.turn || !item.g.parent) { scrap(art.group); return; }
  undress(item);
  item.art = art; item.g.add(art.group);
  const parent = item.g.parent;
  const sh = new T.Mesh(new T.PlaneGeometry(WIDE * 1.06, SIZE * 1.04), new T.MeshBasicMaterial({ map: texture(art.shadow), transparent: true, opacity: 0.5, depthWrite: false }));
  sh.position.set(item.home.x + 0.07, item.home.y - 0.07, -0.485); parent.add(sh); item.wallShadow = sh;
  if (art.hang != null) {
    const y = ROW - 0.2 - SIZE / 2 - 0.02;   // the rail, seen from the piece
    const hook = new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3([[0, art.hang - 0.06, 0], [0, y - 0.1, 0], [0.045, y - 0.03, 0], [0.02, y + 0.03, 0], [-0.03, y + 0.01, 0]].map((p) => new T.Vector3(...p))), 14, 0.011, 6), mats.rail);
    item.g.add(hook); item.hook = hook;
    if (!item.rail) { item.rail = box(parent, mats.rail, item.home.x, item.home.y + y + 0.005, 0.05, CELL, 0.022, 0.022); }
  } else item.hook = null;
  wake();
}

let queue = Promise.resolve();
function stockNear() {
  const at = Math.round(pos);
  stalls.forEach((s, i) => {
    const near = Math.abs(i - at);
    if (near <= 1 && !s.ready) { s.ready = true; s.items.forEach((it) => { queue = queue.then(() => (alive && s.ready && !it.art && !it.turn ? dress(it) : null)).catch((e) => console.warn('[KIOSK] 3D piece', it.key, e)); }); }
    if (near > 4 && s.ready) { s.ready = false; s.items.forEach(undress); }
    s.g.visible = Math.abs(i - pos) < 3.2;
  });
}

function surroundings() {
  const L = (stalls.length + 4) * stride(); const mid = ((stalls.length - 1) * stride()) / 2;
  const back = new T.Group(); scene.add(back);
  const ground = flat(back, new T.MeshLambertMaterial({ color: '#0e1115' }), mid, 0, 4, L + 60, 40); ground.rotation.x = -Math.PI / 2;
  const city = texture(paint(2048, 512, (c) => {
    c.fillStyle = '#07090d'; c.fillRect(0, 0, 2048, 512);
    const sky = c.createLinearGradient(0, 0, 0, 512); sky.addColorStop(0, '#07090f'); sky.addColorStop(1, '#1d2430'); c.fillStyle = sky; c.fillRect(0, 0, 2048, 512);
    let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let x = 0; x < 2048;) {
      const w = 70 + rnd() * 120; const h = 150 + rnd() * 290; c.fillStyle = `rgb(${9 + rnd() * 8},${11 + rnd() * 8},${16 + rnd() * 9})`; c.fillRect(x, 512 - h, w, h);
      for (let y = 512 - h + 14; y < 500; y += 10) for (let k = x + 7; k < x + w - 8; k += 8) if (rnd() > 0.8) { c.fillStyle = rnd() > 0.25 ? `rgba(255,${190 + rnd() * 40},130,${0.08 + rnd() * 0.3})` : 'rgba(150,190,255,.16)'; c.fillRect(k, y, 3, 4); }
      x += w + rnd() * 14;
    }
  }), Math.ceil((L + 60) / 44));
  flat(back, new T.MeshBasicMaterial({ map: city, fog: false }), mid, 4.6, -11, L + 60, 11);
  const n = Math.round((L + 40) * 1.4); const p = new Float32Array(n * 3); const col = new Float32Array(n * 3); const c = new T.Color();
  for (let i = 0; i < n; i += 1) { p[i * 3] = mid + (Math.random() - 0.5) * (L + 40); p[i * 3 + 1] = Math.random() ** 2 * 7 + 0.3; p[i * 3 + 2] = -9 + Math.random() * 4; c.set(['#ffb15e', '#ff6a33', '#ffe2b0', '#8fb7ff', '#ff3b2e'][i % 5]).multiplyScalar(0.25 + Math.random() * 0.5); col.set([c.r, c.g, c.b], i * 3); }
  const pg = new T.BufferGeometry(); pg.setAttribute('position', new T.BufferAttribute(p, 3)); pg.setAttribute('color', new T.BufferAttribute(col, 3));
  const dot = texture(paint(64, 64, (x) => { const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,255,255,.75)'); g.addColorStop(0.7, 'rgba(255,255,255,.4)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); }));
  back.add(new T.Points(pg, new T.PointsMaterial({ map: dot, size: 0.42, vertexColors: true, transparent: true, opacity: 0.55, blending: T.AdditiveBlending, depthWrite: false, fog: false })));
  return back;
}

let around = null;
function build() {
  const was = stalls[Math.round(want)] && stalls[Math.round(want)].id;
  stalls.forEach((s) => { s.items.forEach((i) => { i.turn = (i.turn || 0) + 1; }); scrap(s.g); s.g.removeFromParent(); });
  if (around) { scrap(around); around.removeFromParent(); }
  stalls = plan(partners, room);
  stalls.forEach(buildStall);
  around = surroundings();
  const again = stalls.findIndex((s) => s.id === was);
  want = clamp(again, 0, stalls.length - 1); pos = want;
  hud(); list();
}

function size() {
  const w = canvas.clientWidth; const h = canvas.clientHeight; if (!w || !h) return;
  const tall = w / h < 0.95; const next = tall ? [2, 3] : [4, 2];
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, w < 800 ? 2 : 1.75)); renderer.setSize(w, h, false);
  camera.aspect = w / h;
  const changed = next[0] !== shape[0]; shape = next; room = next[0] * next[1];
  if (changed) { const key = held && held.key; if (held) drop(true); build(); if (key) open(key, true); }
  const t = Math.tan((camera.fov * Math.PI) / 360); const padTop = 76; const padBottom = tall ? 178 : 128;
  const free = (h - padTop - padBottom) / h; const high = top() + 1.15;
  const view = Math.max(high / free, (width() + (tall ? 0.34 : 1.6)) / camera.aspect);
  dist = view / (2 * t) + 0.5;
  // the middle of the stall sits in the middle of the space between the bars
  eye = high / 2 - 0.02 + ((padTop - padBottom) / 2 / h) * view;
  camera.updateProjectionMatrix(); wake();
}

/** Where a piece goes when it's picked up: the space the panel leaves free. */
function inHand() {
  const w = canvas.clientWidth; const h = canvas.clientHeight; const t = Math.tan((camera.fov * Math.PI) / 360);
  const r = panel.getBoundingClientRect(); const c = canvas.getBoundingClientRect(); const sheet = r.width > w * 0.7;
  const x0 = 0; const x1 = sheet ? w : r.left - c.left; const y0 = 76; const y1 = sheet ? Math.max(y0 + 160, r.top - c.top) : h - 40;
  const need = Math.max((SIZE * 1.02) / ((y1 - y0) / h), (WIDE * 1.1 * h) / (x1 - x0));
  const per = need / h;
  return new T.Vector3(camera.position.x + ((x0 + x1) / 2 - w / 2) * per, camera.position.y - ((y0 + y1) / 2 - h / 2) * per, camera.position.z - need / (2 * t));
}

let last = 0;
function frame(now) {
  if (!alive) return;
  if (!canvas.isConnected) { shut(); return; }
  requestAnimationFrame(frame);
  if (!seen || document.hidden || (calm && now > restless)) { last = now; return; }
  const dt = Math.min(0.05, (now - last) / 1000 || 0.016); last = now;
  const ease = (r) => (calm ? 1 : 1 - Math.exp(-dt * r));
  pos += (want - pos) * ease(dragging ? 22 : 6);
  if (calm && Math.abs(want - pos) > 0.001) wake();
  look[0] += (pointer[0] - look[0]) * ease(4); look[1] += (pointer[1] - look[1]) * ease(4);
  camera.position.set(pos * stride() + (calm ? 0 : look[0] * 0.28), eye - (calm ? 0 : look[1] * 0.12), dist);
  stockNear();
  hold += ((held ? 1 : 0) - hold) * ease(7);
  scrim.material.opacity = hold * 0.9; scrim.visible = hold > 0.01;
  spin[0] += (spinTo[0] - spin[0]) * ease(10); spin[1] += (spinTo[1] - spin[1]) * ease(10);
  const at = held ? inHand() : null;
  if (at) { scrim.position.set(at.x, at.y, at.z - 1.1); scrim.scale.setScalar(1 / 7); }
  const sec = now / 1000;
  stalls.forEach((s) => {
    if (!s.g.visible) return;
    s.items.forEach((it) => {
      const goal = it === held ? 1 : 0; it.held += (goal - it.held) * ease(7); if (Math.abs(goal - it.held) < 0.002) it.held = goal;
      const k = it.held;
      if (it === held) { it.to = at.clone(); it.to.x -= s.g.position.x; }
      if (k && it.to) it.g.position.lerpVectors(it.home, it.to, k); else it.g.position.copy(it.home);
      const idle = calm ? 0 : Math.sin(sec * 0.9 + it.phase) * 0.05;
      const over = it === hover && !held ? 0.3 : 0; it.lift = (it.lift || 0) + (over - (it.lift || 0)) * ease(8);
      it.g.position.z += it.lift * 0.5;
      const sway = calm ? 0 : Math.sin(sec * 0.55) * 0.3;
      it.g.rotation.set(k * spin[1], (1 - k) * (idle + it.lift * 0.5) + k * (spin[0] + (spun ? 0 : sway)), 0);
      if (it.hook) it.hook.visible = k < 0.4;
      if (it.wallShadow) it.wallShadow.material.opacity = 0.5 * (1 - k);
    });
  });
  renderer.render(scene, camera);
}

/* ============================================================ controls */

let dragging = null; let hover = null; let spun = false;
const ray = new T.Raycaster();
function under(e) {
  const r = canvas.getBoundingClientRect();
  ray.setFromCamera(new T.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), camera);
  const near = stalls.filter((s, i) => Math.abs(i - pos) < 1.6).flatMap((s) => s.items.map((it) => it.hit).concat(s.board || []));
  const hit = ray.intersectObjects(near, false)[0];
  return hit ? hit.object.userData.item : null;
}
const go = (i) => { want = clamp(Math.round(i), 0, stalls.length - 1); wake(1500); hud(); };

function bind() {
  canvas.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    dragging = { x: e.clientX, y: e.clientY, want, moved: 0, spin: spinTo.slice(), t: performance.now() };
    canvas.setPointerCapture(e.pointerId); wake(3000);
  });
  canvas.addEventListener('pointermove', (e) => {
    const r = canvas.getBoundingClientRect(); pointer = [((e.clientX - r.left) / r.width) * 2 - 1, ((e.clientY - r.top) / r.height) * 2 - 1];
    if (!dragging) { if (e.pointerType === 'mouse' && !held) { hover = under(e); canvas.style.cursor = hover ? 'pointer' : 'grab'; } return; }
    const dx = e.clientX - dragging.x; const dy = e.clientY - dragging.y; dragging.moved = Math.max(dragging.moved, Math.hypot(dx, dy)); wake();
    if (held) { spun = true; spinTo = [dragging.spin[0] + dx * 0.011, clamp(dragging.spin[1] + dy * 0.004, -0.5, 0.5)]; return; }
    const per = (2 * dist * Math.tan((camera.fov * Math.PI) / 360)) / r.height;
    want = clamp(dragging.want - (dx * per) / stride(), -0.25, stalls.length - 0.75);
  });
  const up = (e) => {
    const d = dragging; if (!d) return; dragging = null;
    if (e.type === 'pointerup' && d.moved < 7) {
      if (held) { const it = under(e); if (it !== held && performance.now() - d.t < 400) drop(); return; }
      const it = under(e);
      if (it && it.join) { location.href = 'partner.html#pieces'; return; }
      if (it) { pick(it); return; }
    }
    if (held) return;
    const dx = e.clientX - d.x; const flick = Math.abs(dx) > 40 && performance.now() - d.t < 450;
    go(flick ? d.want - Math.sign(dx) : want);
  };
  canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('pointerleave', () => { hover = null; pointer = [0, 0]; });
  let wheel = 0;
  canvas.addEventListener('wheel', (e) => {   // sideways walks the street; up and down still scrolls the page
    if (Math.abs(e.deltaX) <= Math.abs(e.deltaY) || held) return;
    e.preventDefault(); const now = performance.now(); if (now - wheel < 420 || Math.abs(e.deltaX) < 12) return; wheel = now; go(want + Math.sign(e.deltaX));
  }, { passive: false });
  canvas.addEventListener('keydown', (e) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (!step) return;
    e.preventDefault(); if (held) { spun = true; spinTo[0] += step * 0.5; wake(); } else go(want + step);
  });
  document.addEventListener('keydown', onKey, true);
  new ResizeObserver(size).observe(canvas);
  new IntersectionObserver(([en]) => { seen = en.isIntersecting; wake(); }).observe(canvas);
}
// heard before the site's own windows close on the same key, so one press closes one thing
function onKey(e) { if (e.key === 'Escape' && held && ![...document.querySelectorAll('[role="dialog"]')].some((d) => d.checkVisibility({ visibilityProperty: true, opacityProperty: true }))) drop(); }

function shut() {
  alive = false; document.removeEventListener('keydown', onKey, true);
  stalls.forEach((s) => scrap(s.g)); if (renderer) { renderer.dispose(); renderer.forceContextLoss(); }
}

/* ========================================================== in the page */

const url = (key) => { const u = new URL(location.href); u.searchParams.delete('sold'); if (key) u.searchParams.set('item', key); else u.searchParams.delete('item'); history.replaceState(history.state, '', u); };
const find = (key) => { for (let i = 0; i < stalls.length; i += 1) { const it = stalls[i].items.find((x) => x.key === key); if (it) return [it, i]; } return [null, -1]; };
function open(key, quiet) { const [it, i] = find(key); if (!it) return false; want = i; if (calm || quiet || Math.abs(i - pos) > 2) pos = i; hud(); pick(it, quiet); return true; }

let before = null;
function pick(item, quiet) {
  held = item; hover = null; spun = false; spinTo = [0, 0]; spin = [0, 0]; canvas.style.cursor = 'grab'; before = before || document.activeElement;
  if (item.stall != null && renderer) { go(item.stall); if (!item.art && !item.turn) dress(item); }
  sell(item); panel.hidden = false; root.classList.add('is-held'); url(item.key); wake(1600);
  if (item.kind === 'partner' && renderer) partnerModel(item);
  if (!quiet) $('h2', panel).focus({ preventScroll: true });
  const v = item.kind === 'own' ? { item_id: item.p.id, item_name: item.p.title, item_category: item.p.category, price: item.p.price } : { item_id: item.x.id, item_name: item.x.title, item_brand: item.by.name, affiliation: item.by.name, price: item.x.price };
  track('view_item', { currency: item.kind === 'own' ? 'USD' : item.x.currency, value: v.price || 0, items: [v] });
}
function drop(quiet) {
  held = null; panel.hidden = true; root.classList.remove('is-held'); wake(1600);
  if (!quiet) { url(''); const f = before && before.isConnected && before !== document.body ? before : canvas; f.focus({ preventScroll: true }); before = null; }
}

const chip = (kind, value, label, on, off) => `<button class="k-k3-chip" type="button" data-k3-${kind}="${esc(value)}" aria-pressed="${!!on}"${off ? ' disabled' : ''}>${label}</button>`;
function sell(item) {
  const close = '<button class="k-k3-close" type="button" data-k3-close aria-label="Put it back"><svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M6.5 6.5l11 11M17.5 6.5l-11 11" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg></button>';
  if (item.kind === 'partner') {
    const { x, by } = item; const v = x.variants.find((o) => o.id === item.v); const many = x.variants.length > 1; const out = gone(x);
    panel.innerHTML = `${close}<p class="k-k3-from">${esc(by.name)}</p><h2 tabindex="-1">${esc(x.title)}</h2><p class="k-k3-price">${esc(cash(v ? v.price : x.price, x.currency))}</p>
      ${x.description ? `<p class="k-k3-text">${esc(x.description.slice(0, 320))}${x.description.length > 320 ? '…' : ''}</p>` : ''}
      ${many ? `<div class="k-k3-set" role="group" aria-label="Options">${x.variants.map((o) => chip('variant', o.id, esc(o.title), o.id === item.v, !o.available)).join('')}</div>` : ''}
      ${out ? '<button class="k-btn k-btn--solid" type="button" disabled>Sold out</button>' : `<a class="k-btn k-btn--solid" href="/buy/${encodeURIComponent(x.id)}${item.v ? `?v=${encodeURIComponent(item.v)}` : ''}" data-k3-buy rel="nofollow">Buy from ${esc(by.name)}</a>`}
      <p class="k-k3-fine">You pay in ${esc(by.name)}’s own checkout, and they ship it to you. <a href="partner.html?p=${encodeURIComponent(by.handle)}">About ${esc(by.name)}</a></p>`;
    return;
  }
  const { p } = item; const ways = p.colorways || []; const sizes = p.sizes || []; const sale = p.status === 'available';
  const cat = (C.categories || []).find((c) => c.id === p.category) || {};
  panel.innerHTML = `${close}<p class="k-k3-from">${esc(cat.label || 'KIOSK')}</p><h2 tabindex="-1">${esc(p.title)}</h2><p class="k-k3-price">${esc(item.price)}${sale ? '' : ' <span>Coming soon</span>'}</p>
    ${p.detail ? `<p class="k-k3-text">${esc(p.detail)}</p>` : ''}
    ${ways.length > 1 ? `<div class="k-k3-set" role="group" aria-label="Colour">${ways.map((w, i) => chip('cw', i, `<i style="--c:${esc(w.garment || '#888')}"></i>${esc(w.name || `Colour ${i + 1}`)}`, i === item.cw)).join('')}</div>` : ''}
    ${sale && sizes.length > 1 ? `<div class="k-k3-set" role="group" aria-label="Size">${sizes.map((s) => chip('size', s, esc(s), s === item.size)).join('')}</div>` : ''}
    ${sale && checkout !== false ? '<button class="k-btn k-btn--solid" type="button" data-k3-add>Add to bag</button>' : `<button class="k-btn k-btn--solid" type="button" data-notify="${esc(p.id)}" data-notify-title="${esc(p.title)}">Notify me</button>`}
    <p class="k-k3-fine">${sale && checkout === false ? 'Checkout isn’t open yet. Leave your email and you’ll hear first. ' : ''}<button type="button" data-pdp="${esc(p.id)}" data-cw="${item.cw}">See full details</button></p>`;
}

function hud() {
  const i = clamp(Math.round(want), 0, stalls.length - 1); const s = stalls[i]; if (!s) return;
  if (hud.at === s) return; hud.at = s;
  $('[data-k3-title]').textContent = s.title; $('[data-k3-sub]').textContent = s.sub;
  $('[data-k3-prev]').disabled = i === 0; $('[data-k3-next]').disabled = i === stalls.length - 1;
  const nav = $('[data-k3-stalls]');
  if (nav.childElementCount !== stalls.length || nav.dataset.room !== String(room)) {
    nav.dataset.room = room; nav.innerHTML = stalls.map((x, n) => `<button type="button" data-k3-go="${n}"><span class="k-sr">${esc(x.title)}</span></button>`).join('');
  }
  [...nav.children].forEach((b, n) => { b.toggleAttribute('aria-current', n === i); });
}

function list() {
  const line = (it) => `<li><button type="button" data-k3-item="${esc(it.key)}"><b>${esc(it.title)}</b><span>${esc(it.price)}${it.tag ? ` · ${esc(it.tag)}` : ''}</span></button></li>`;
  $('[data-k3-list]').innerHTML = stalls.filter((s) => s.items.length).map((s) => `<section><h3>${esc(s.title)}</h3>${s.by ? `<p>Sold and shipped by <a href="partner.html?p=${encodeURIComponent(s.by.handle)}">${esc(s.by.name)}</a></p>` : ''}<ul>${s.items.map(line).join('')}</ul></section>`).join('');
}

root.addEventListener('click', (e) => {
  const on = (sel) => e.target.closest(sel);
  let b;
  if ((b = on('[data-k3-go]'))) { if (held) drop(true); go(Number(b.dataset.k3Go)); } else if (on('[data-k3-prev]')) { if (held) drop(true); go(want - 1); } else if (on('[data-k3-next]')) { if (held) drop(true); go(want + 1); } else if (on('[data-k3-close]')) drop();
  else if ((b = on('[data-k3-item]'))) { before = b; if (renderer) $('.k-k3-stage').scrollIntoView({ behavior: calm ? 'auto' : 'smooth' }); open(b.dataset.k3Item); } else if (held && (b = on('[data-k3-cw]'))) { held.cw = Number(b.dataset.k3Cw); sell(held); $(`[data-k3-cw="${held.cw}"]`, panel).focus(); if (renderer) dress(held); } else if (held && (b = on('[data-k3-size]'))) { held.size = b.dataset.k3Size; sell(held); $(`[data-k3-size="${held.size}"]`, panel).focus(); } else if (held && (b = on('[data-k3-variant]'))) { held.v = b.dataset.k3Variant; sell(held); $(`[data-k3-variant="${held.v}"]`, panel).focus(); } else if (held && on('[data-k3-add]')) {
    const { p, cw } = held; const size = held.size || ((p.sizes || []).length === 1 ? p.sizes[0] : '');
    if ((p.sizes || []).length > 1 && !size) { K.toast('Pick a size first.'); const f = $('[data-k3-size]', panel); if (f) f.focus(); return; }
    document.dispatchEvent(new CustomEvent('kiosk:add-to-cart', { detail: { productId: p.id, cw, size } }));
  } else if (held && on('[data-k3-buy]')) {
    const { x, by } = held; const v = x.variants.find((o) => o.id === held.v);
    track('partner_checkout', { currency: x.currency, value: (v ? v.price : x.price) || 0, affiliation: by.name, items: [{ item_id: x.id, item_name: x.title, item_brand: by.name, item_variant: v ? v.title : '', price: v ? v.price : x.price }], transport_type: 'beacon' });
  }
});

/* ================================================================= open */

async function start() {
  const params = new URLSearchParams(location.search);
  fetch('/api/cart', { credentials: 'same-origin' }).then((r) => { checkout = r.status !== 503; if (held && held.kind === 'own') sell(held); }).catch(() => {});
  const arriving = fetch('/api/partners').then((r) => (r.ok ? r.json() : {})).then((d) => (d.partners || []).filter((p) => p.products && p.products.length).map((p) => ({ ...p, products: p.products.map((x) => ({ ...x, variants: x.variants || [] })) }))).catch(() => []);
  await Promise.all([document.fonts.load(`40px 'Instrument Serif'`), document.fonts.load(`600 30px 'General Sans'`)]).catch(() => {});

  try { renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }); } catch (e) { renderer = null; }
  if (renderer) {
    // no tone mapping: a piece's colour on the wall is its colour in the shop
   
    scene = new T.Scene(); scene.background = new T.Color('#07090d'); scene.fog = new T.FogExp2('#0a0d12', 0.018);
    camera = new T.PerspectiveCamera(30, 1, 0.5, 80);
    const pm = new T.PMREMGenerator(renderer); scene.environment = pm.fromScene(new T.RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.35; pm.dispose();
    const key = new T.DirectionalLight('#fff3e0', 1.45); key.position.set(-3, 6, 7); scene.add(key);
    scene.add(new T.HemisphereLight('#fff6e6', '#6b6a72', 1.15));
    const rim = new T.DirectionalLight('#9db8ff', 0.35); rim.position.set(6, 2, 3); scene.add(rim);
    materials();
    const spot = texture(paint(512, 256, (c) => { const g = c.createRadialGradient(256, 128, 0, 256, 128, 64); g.addColorStop(0, '#9a8a6e'); g.addColorStop(0.45, '#54493a'); g.addColorStop(1, '#0a0b0e'); c.fillStyle = g; c.fillRect(0, 0, 512, 256); }));
    scrim = new T.Mesh(new T.PlaneGeometry(120, 60), new T.MeshBasicMaterial({ map: spot, transparent: true, opacity: 0, depthWrite: false, fog: false })); scrim.renderOrder = 9; scene.add(scrim);
    shape = canvas.clientWidth / canvas.clientHeight < 0.95 ? [2, 3] : [4, 2]; room = shape[0] * shape[1];
    build(); size(); bind(); root.classList.add('is-ready'); wake(2500); requestAnimationFrame(frame);
  } else {
    root.classList.add('is-flat'); stalls = plan([], 8); list();
  }

  const item = params.get('item');
  let opened = item && open(item, true);
  if (params.get('sold')) { K.toast('That piece just sold out, or isn’t at the kiosk any more.'); url(''); }
  partners = await arriving;
  if (partners.length) {
    if (renderer) { const key = held && held.key; if (held) drop(true); build(); if (key) open(key, true); } else { stalls = plan(partners, 8); list(); }
    if (item && !opened) opened = open(item, true);
  }
}
if (root && esc && M) start();
