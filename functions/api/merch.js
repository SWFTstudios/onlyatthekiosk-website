/**
 * GET /api/merch: what's on the counter right now, for our other projects.
 *
 * The SWFT SNOW ski game (SWFTstudios/Ski-DIN-Calculator, src/kiosk.js) reads
 * this so KIOSK pieces in its wardrobe show the right "On sale" or "Coming
 * soon", and leave the rack when they're taken off js/kiosk-content.js.
 * Public catalogue facts only, and only our own label (not partner stores).
 */
import '../_lib/kiosk-data.js';
import '../../js/kiosk-content.js';

export function onRequestGet() {
  const { products = [] } = globalThis.window.KIOSK_CONTENT || {};
  const items = products
    .filter((p) => (p.store || 'kiosk') === 'kiosk')
    .map((p) => ({ id: p.id, title: p.title, status: p.status === 'available' ? 'available' : 'soon' }));
  return Response.json({ items }, {
    headers: { 'Cache-Control': 'public, max-age=600', 'Access-Control-Allow-Origin': '*' },
  });
}
