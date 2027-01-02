# Partner Hub

`partner.html` is where **stores, brands and sponsors** keep their page on the kiosk. It runs on the member accounts (`docs/ACCOUNTS.md`): a partner signs in with their email and a six-digit code, then sets up a partner profile on the same account.

| Tab | What the partner does |
|---|---|
| Overview | Sees their status (In review / Live / Paused), counts, and what stores, brands and sponsors get |
| Profile | Name, kind (store, brand, sponsor), handle, tagline, bio, city, country, website, Instagram, logo and cover image links, with a live preview card |
| Pieces | Links their Shopify store, so its products come in with photos, prices, options and stock; or adds pieces by hand (name, price, currency, buy link, image link, description). Each can be hidden or shown |
| Settings | Contact email, directory listing on/off, email notices, whether they sell or sponsor (see `docs/MARKETPLACE.md`), and removing the profile |
| Media kit | KIOSK brand files to download (`images/brand/`) |
| On the kiosk | The directory: stores from `js/kiosk-content.js` plus every live, listed partner |

A live partner's public page is `partner.html?p=<handle>`: cover, name, bio, links and their live pieces.

## Going live (the KIOSK desk)

New profiles start **pending** and stay private. Open **`/admin.html` › Partners** (your email must be in `ADMIN_EMAILS`): new ones are at the top, and **Approve** puts them live. **Pause** takes a partner's page and pieces down and stops their Buy buttons.

Only `live` partners with *List me in the directory* on appear in `/api/partners`, and only their `live` pieces. Emails and settings never leave the server.

## Linking a Shopify store

No app and no password changes hands. The partner:

1. enters their `something.myshopify.com` address;
2. makes a collection in Shopify titled with the code the hub shows (`kiosk-xxxxxxxx`), puts the products to sell in it, and publishes it to their Online Store;
3. presses **Check now**.

Only the store's owner could publish a collection with that name, so it proves the store is theirs, and it is also how they choose what sells here. The kiosk reads it through Shopify's public Storefront API (`functions/_lib/partner-shop.js`). It is read again when someone visits and the last look is over an hour old; unpublishing the collection takes the pieces down. A product with a 3D model in Shopify is shown as that model in the 3D kiosk.

A store with password protection switched on can't be read.

## Setup

1. Apply the migration once: `npx wrangler d1 migrations apply kiosk-accounts --remote` (adds `partners` and `partner_products`, `0003_partners.sql`; store links and checkouts, `0009_partner_shops.sql`). Until 0009 is applied the hub works as before, but stores can't be linked and the back office tab shows an error.
2. Deploy. With accounts switched off (no `DB` or `EMAIL` binding) the hub shows an *Apply to partner* button instead. It adds the email to the Dispatch list through `/api/subscribe` (the same list as the newsletter; the `partner` interest is only remembered on the visitor's device), so follow up from there.

## API

| Route | Who | Does |
|---|---|---|
| `GET /api/partner` | signed in | `{ partner, products }` (partner is `null` until created) |
| `PUT /api/partner` `{ partner }` | signed in | creates or updates the profile; `409` if the handle is taken |
| `DELETE /api/partner` | signed in | removes the profile and its pieces (the account stays) |
| `POST /api/partner/products` `{ product }` | partner | adds a piece (60 at most) |
| `PUT /api/partner/products` `{ id, product }` or `{ order: [ids] }` | partner | edits a piece, or re-orders them |
| `DELETE /api/partner/products?id=` | partner | removes a piece |
| `PUT /api/partner/shop` `{ domain }` | partner | saves the store and returns the collection code |
| `POST /api/partner/shop` | partner | checks the collection and brings the pieces in |
| `DELETE /api/partner/shop` | partner | unlinks the store and removes its pieces |
| `GET /buy/<piece>?v=&q=` | anyone | records the trip and opens the partner's checkout |
| `GET`, `POST /api/admin/partners` | `ADMIN_EMAILS` | partners and recent checkouts; `{ handle, status }` approves or pauses |
| `GET /api/partners[?handle=]` | anyone | live, listed partners and their live pieces |

Every field is cleaned in `functions/_lib/partner.js`: links must be `https`, names and text lose tags and control characters, unknown fields are dropped. Images are links the partner hosts; there are no uploads yet.

Tests: `npm run test:partner` runs the real migrations and handlers on an in-memory SQLite database (Node 22.13+).
