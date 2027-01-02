# The kiosk in 3D

`kiosk.html` (`/kiosk`) is a street of stalls: the front counter (on sale now, then the newest), the kiosk's own categories, one stall for each live partner, and an empty one that leads to the Partner Hub.

**Adding merch needs nothing extra.** Add the product to `js/kiosk-content.js` as usual.

- **Clothes are photographs.** `images/shop/blank/` holds the kiosk's blank tee, hoodie and crew, cut out of the product photos. The page dyes one to the colourway's `garment` and prints the mockup's artwork on it (`KioskMockup.marks()` in `js/kiosk-mockups.js`), then inflates a front and a back.
- **Everything else** is built from the drawing the shop uses. Give a colourway a `cutout` (a 900 x 1080 cut-out photo) to use a photo instead, as the chains do.
- **A new `mockup.type`** works too; give it a depth in `BODY` in `js/kiosk-3d.js` if it shouldn't fill out like a tee.

- **Prints come from the `mockup`, and should match the photographs.** A colourway with its own print sets its own `mockup` (the Terminal Code and Travel Stamp pieces do). `chestW` and `printW` set the size.
- **Partner pieces** hang as their product photo, or as the seller's own 3D model when they have one.
- **Buying:** KIOSK pieces go in the normal bag. While checkout isn't set up (`docs/COMMERCE.md`), *Notify me* shows instead. Partner pieces open the partner's checkout.
- **Links:** `/kiosk?item=<product id>` opens with that piece in hand.
- **Without WebGL** the list under the street sells everything. Arrow keys walk the street, and reduced motion is respected.
- **Google Analytics:** `view_item`, `add_to_cart`, `begin_checkout`, `partner_checkout`, `partner_store_linked`.
- **three.js** is a cut-down copy in `js/vendor/three/`; `entry.mjs` there says how to rebuild it.

The SWFT SNOW game draws its wardrobe from the same two files, so keep product ids stable.
