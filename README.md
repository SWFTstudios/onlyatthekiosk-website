# Only at The Kiosk - Website

Official website for Only at The Kiosk — Exclusive drops you can't find anywhere else.

## 🏁 KIOSK Glass (magazine · radio · film · store)

The home page and the new sections run on the **KIOSK Glass** design system:

| Page | What it is |
| --- | --- |
| `index.html` | Issue home: hero film, Garage rail, films, KIOSK Radio, Vault, Dispatch signup |
| `atlas.html` | Archive of films, photo stories and interviews with filters |
| `story.html?s=<slug>` | A story page: specs, story, subjects, slideshow, colour guide, behind the scenes, interview, shop the look |
| `radio.html` | KIOSK Radio: phonk playlists (Spotify) in a site-wide player with a live waveform |
| `kiosk.html` | The kiosk in 3D: stalls of KIOSK merch and partner pieces (`docs/KIOSK_3D.md`) |
| `vault.html` | KIOSK Supply skateshop: apparel, headwear, skate, accessories, films and LUT packs |

All content lives in `js/kiosk-content.js`. Rendering is in `js/kiosk-glass.js` and styles in `css/kiosk-glass.css`. The editorial layer on top (serif headlines, story spreads, smooth scrolling, scroll reveals, swipe galleries and page curtains) is `css/kiosk-editorial.css` + `js/kiosk-editorial.js`, with Lenis vendored in `js/vendor/lenis/`.
**To add a shoot, film, mix or product, see [docs/CONTENT_GUIDE.md](docs/CONTENT_GUIDE.md).**

## 🛒 Checkout and back office

Until the Shopify store is live, the shop sells through **Stripe Checkout**, with orders and stock in D1, order emails, an Airtable copy and a back office at `/admin.html` (USPS shipping). Setup, shipping rates and the move to Shopify: **[docs/COMMERCE.md](docs/COMMERCE.md)**.

## 🏗️ Architecture

### **Shopify** - E-commerce Platform
- Products management
- Inventory tracking
- Order processing
- Payments & shipping

### **Supabase** - CRM & Backend
- Customer data
- Email subscriptions
- Lead management
- Customer interactions

### **Website** - Frontend
- Static site (HTML/CSS/JS)
- Deployed on Cloudflare Pages
- Email signup integration
- Product display (Shopify)

## 📁 Project Structure

```
onlyatthekiosk-website/
├── index.html              # Landing/Coming Soon page
├── vault.html              # Shop (KIOSK Glass)
├── store.html              # Partner store directory
├── css/                    # Stylesheets
├── js/                     # JavaScript files
├── images/                 # Images and assets
├── fonts/                  # Font files
├── functions/              # Cloudflare Pages Functions
│   └── api/
│       └── subscribe.js    # Email signup endpoint
├── supabase/               # Supabase configuration
│   ├── migrations/         # Database migrations
│   └── functions/          # Edge Functions (archived/unused)
└── docs/                   # Documentation
```

See `PROJECT_STRUCTURE.md` for detailed project organization.

## 🚀 Quick Start

### Prerequisites
- Cloudflare Pages account
- Supabase account (for future CRM features)
- Airtable account (for email subscriptions)

### Setup

1. **Clone the repository**
   ```bash
   git clone https://github.com/SWFTstudios/onlyatthekiosk-website.git
   cd onlyatthekiosk-website
   ```

2. **Configure Cloudflare Pages**
   - Connect your GitHub repository
   - Build command: (leave empty or use `./build.sh`)
   - Output directory: `/` (root)

3. **Set up Environment Variables**
   - In Cloudflare Pages → Settings → Environment Variables:
     - `AIRTABLE_ACCESS_TOKEN`: Your Airtable Personal Access Token
     - `AIRTABLE_BASE_ID`: Your Airtable Base ID

4. **Deploy**
   - Push to `main` branch triggers automatic deployment
   - Or deploy manually via Cloudflare Pages dashboard

## 📧 Email Signup

Email signups are handled via:
- **Frontend**: `js/email-signup.js` - Form handling
- **Backend**: `functions/api/subscribe.js` - Cloudflare Pages Function
- **Storage**: Airtable "Incoming Interest" table

### How It Works

1. User submits email on website
2. Form calls `/api/subscribe` endpoint
3. Cloudflare Pages Function validates and stores email in Airtable
4. Success/error message displayed to user

See `docs/EMAIL_SIGNUP.md` for detailed documentation.

## 🔧 Technologies

- **Frontend**: HTML5, CSS3, JavaScript (vanilla)
- **Backend**: Cloudflare Pages Functions
- **Database**: Airtable (email subscriptions)
- **Deployment**: Cloudflare Pages
- **CDN**: Cloudflare

## 📚 Documentation

See `docs/` directory for detailed documentation:
- `docs/ARCHITECTURE.md` - System architecture overview
- `docs/SETUP.md` - Setup instructions
- `docs/EMAIL_SIGNUP.md` - Email signup integration
- `docs/SUPABASE_SETUP.md` - Supabase setup guide
- `docs/archive/` - Archived documentation (product sync, not in use)

## 🔒 Environment Variables

Required environment variables in Cloudflare Pages:

- `AIRTABLE_ACCESS_TOKEN` - Airtable Personal Access Token
- `AIRTABLE_BASE_ID` - Airtable Base ID

## 🧪 Development

### Local Development

1. Serve files locally:
   ```bash
   python3 -m http.server 8000
   # or
   npx serve .
   ```

2. Test email signup:
   - Update `js/email-signup.js` if needed
   - Form submits to `/api/subscribe` (works on Cloudflare Pages)

### Testing

- Test email signup form on local server
- Verify Cloudflare Pages Function logs
- Check Airtable for stored emails

## 📝 License

Private project - All rights reserved

## 🔗 Links

- **Website**: https://onlyatthekiosk.com
- **Store**: https://onlyatthekiosk.com/store
- **GitHub**: https://github.com/SWFTstudios/onlyatthekiosk-website


## Cloudflare Worker (`onlyatthekiosk`)

The site runs as a Cloudflare Worker named **onlyatthekiosk-website** (`wrangler.jsonc`), serving onlyatthekiosk.com and www, deployed from the `main` branch with Workers Builds:

| Setting | Value |
| --- | --- |
| Build command | `npm run build:worker` |
| Deploy command | `npx wrangler deploy` |
| Build variable | `PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1` (skips a dev-only browser download) |

`npm run build:worker` builds the nav, copies only the public files into `dist/`, and compiles `functions/api/*` into the Worker. Run `npm run deploy:worker` to build and deploy from your own machine (needs `wrangler login`).

The `/api` endpoints need these as Worker **Variables and Secrets** (copy them from the Pages project): `AIRTABLE_ACCESS_TOKEN`, `AIRTABLE_BASE_ID`, `AIRTABLE_ORDERS_TABLE`, `AIRTABLE_PRODUCTS_TABLE`, `SHOPIFY_STORE`, `SHOPIFY_STOREFRONT_TOKEN`, `SHOPIFY_API_VERSION`, `SITE_ORIGIN`, `IMAGE_SYNC_SECRET`, `IMAGE_GEN_API_KEY`, `OPENAI_API_KEY`, `OPENAI_IMAGE_MODEL`. The Flights page's gate and schedule data uses the secret `aviationstack_api` (Aviationstack access key).
