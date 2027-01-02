# The kiosk in 3D

`kiosk.html` (`/kiosk`) is a street of stalls: the front counter (on sale now, then the newest), the kiosk's own categories, one stall for each live partner, and an empty one that leads to the Partner Hub.

**Adding merch needs nothing extra.** Add the product to `js/kiosk-content.js` as usual. The page builds its 3D shape from the same mockup the shop draws (`js/kiosk-mockups.js`): it cuts the drawing out and inflates a front and a back. A new `mockup.type` works too; give it a depth in `BODY` in `js/kiosk-3d.js` if it shouldn't fill out like a tee.

- **Prints come from the mockup, not the photographs.** If a product's photo shows a different print, fix its `mockup`.
- **Partner pieces** hang as their product photo, or as the seller's own 3D model when they have one.
- **Buying:** KIOSK pieces go in the normal bag. While checkout isn't set up (`docs/COMMERCE.md`), *Notify me* shows instead. Partner pieces open the partner's checkout.
- **Links:** `/kiosk?item=<product id>` opens with that piece in hand.
- **Without WebGL** the list under the street sells everything. Arrow keys walk the street, and reduced motion is respected.
- **Google Analytics:** `view_item`, `add_to_cart`, `begin_checkout`, `partner_checkout`, `partner_store_linked`.
- **three.js** is a cut-down copy in `js/vendor/three/`; `entry.mjs` there says how to rebuild it.

The STEEZ! game draws its wardrobe from the same two files, so keep product ids stable.
