-- KIOSK marketplace: partners link their Shopify store and choose the pieces
-- they sell here (docs/MARKETPLACE.md). Apply with:
--   npx wrangler d1 migrations apply kiosk-accounts --local
--   npx wrangler d1 migrations apply kiosk-accounts --remote

-- One Shopify store per partner. It is 'waiting' until the partner publishes a
-- collection named after `code`, which only the store's own staff can do.
CREATE TABLE IF NOT EXISTS partner_shops (
  user_id TEXT PRIMARY KEY REFERENCES partners(user_id) ON DELETE CASCADE,
  domain TEXT NOT NULL,                       -- always <name>.myshopify.com
  code TEXT NOT NULL,                         -- the collection's handle: kiosk-xxxxxxxx
  name TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'linked')),
  error TEXT NOT NULL DEFAULT '',             -- why the last check failed
  synced_at TEXT,                             -- last check that reached Shopify
  checked_at TEXT,                            -- last attempt
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
-- Only a proven link holds a store; an unproven claim blocks nobody
CREATE UNIQUE INDEX IF NOT EXISTS partner_shops_linked ON partner_shops(domain) WHERE status = 'linked';

ALTER TABLE partner_products ADD COLUMN source TEXT NOT NULL DEFAULT 'manual';   -- manual | shopify
ALTER TABLE partner_products ADD COLUMN ref TEXT NOT NULL DEFAULT '';            -- Shopify product id
ALTER TABLE partner_products ADD COLUMN variants TEXT NOT NULL DEFAULT '[]';     -- JSON [{ id, title, price, available }]
ALTER TABLE partner_products ADD COLUMN model TEXT NOT NULL DEFAULT '';          -- the seller's own 3D model (.glb)
CREATE UNIQUE INDEX IF NOT EXISTS partner_products_ref ON partner_products(user_id, ref) WHERE ref != '';

-- Every trip from the kiosk to a partner's checkout. `click` is written on the
-- partner's order as kiosk_click, so the share can be billed from real orders.
-- No foreign key: the record outlives a partner who leaves.
CREATE TABLE IF NOT EXISTS partner_checkouts (
  click TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  partner TEXT NOT NULL,
  product_id TEXT NOT NULL,
  title TEXT NOT NULL,
  variant TEXT NOT NULL DEFAULT '',
  price REAL,
  currency TEXT NOT NULL DEFAULT 'USD',
  quantity INTEGER NOT NULL DEFAULT 1,
  country TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS partner_checkouts_user ON partner_checkouts(user_id, created_at);
