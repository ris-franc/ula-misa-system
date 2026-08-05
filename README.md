# Misa Ula — website + admin system

One Node.js app: the public website, the admin panel, the database, and
M-Pesa payments, all served from a single process. No separate frontend
project, no CORS setup, no second thing to deploy.

## What's inside

- **Public website** (`/`) — the site itself: hero, about, gallery, music,
  events with live ticket purchasing, shop with live checkout, and an
  invite-to-minister form. Served as a static page, but its Events and
  Merch sections load real data from this same app's API and let visitors
  actually pay via M-Pesa.
- **Admin panel** (`/admin`) — dashboard, event and ticket-type management,
  shop/product management, order list with M-Pesa status, and a ticket
  check-in scanner for the door.
- **Database**: SQLite via Prisma (zero setup — it's just a file).
- **M-Pesa**: Safaricom Daraja STK Push — the buyer gets a payment prompt on
  their phone; Safaricom calls back to confirm; the system marks the order
  paid, mints ticket codes, and decrements stock automatically.

## 1. Install

Requires Node.js 18+.

```bash
cd misa-ula-system
npm install
cp .env.example .env
```

Open `.env` and fill in:
- `SESSION_SECRET` — any long random string
- `ADMIN_EMAIL` / `ADMIN_PASSWORD` — the admin login the seed script creates
- M-Pesa credentials (see section 4) — you can skip these for now; the
  site and admin panel work fine without them, only checkout needs them

## 2. Set up the database

```bash
npx prisma generate
npx prisma migrate dev --name init
npm run seed
```

Creates `prisma/dev.db` (a file — no separate database server needed),
plus one admin account and sample events/products.

## 3. Run it

```bash
npm run dev
```

- **Public website**: http://localhost:3000
- **Admin panel**: http://localhost:3000/admin — log in with the
  `ADMIN_EMAIL` / `ADMIN_PASSWORD` from `.env`

That's it — one server, both things. Add an event or product in `/admin`
and it appears on the public site immediately (refresh the page).

## 4. Connect M-Pesa (Daraja API)

1. Create a free account at https://developer.safaricom.co.ke
2. Create an app to get a **Consumer Key** and **Consumer Secret**
3. For testing, use the sandbox **Lipa Na M-Pesa Online Shortcode** (`174379`)
   and its test **Passkey**, both published on the Daraja site under
   "Test Credentials"
4. Fill these into `.env`:
   ```
   MPESA_ENV=sandbox
   MPESA_CONSUMER_KEY=...
   MPESA_CONSUMER_SECRET=...
   MPESA_SHORTCODE=174379
   MPESA_PASSKEY=...
   MPESA_CALLBACK_URL=https://YOUR-PUBLIC-URL/api/mpesa/callback
   ```
5. **Safaricom needs a public HTTPS URL** to send payment results to —
   `localhost` isn't reachable from the internet. For local testing:
   ```bash
   npx ngrok http 3000
   ```
   Use the `https://...ngrok-free.app` URL it gives you (plus
   `/api/mpesa/callback`) as `MPESA_CALLBACK_URL`, and also visit the site
   itself through that same ngrok URL so the "Get tickets"/"Buy now" flow
   in the browser and the callback Safaricom sends both land on the same
   running server.
6. For real payments: apply for a production shortcode (Paybill or Till
   Number) through Safaricom, switch `MPESA_ENV=production`, and update
   credentials/callback URL to your live domain.

### How a payment actually confirms

STK Push is a *request* for the customer to approve on their phone — it
doesn't mean payment succeeded. The system never marks an order "paid"
until Safaricom's callback arrives at `POST /api/mpesa/callback` with a
success result. Ticket codes are generated and shop stock decremented at
that point — not when the checkout form is submitted — so a failed or
abandoned payment never issues a real ticket or reserves real inventory.

## 5. What visitors experience on the public site

- **Events** section loads upcoming events and their ticket types live.
  Tapping "Get tickets" opens a popup: name, M-Pesa phone, quantity → an
  M-Pesa prompt is sent to their phone → the popup polls until payment
  clears → shows their ticket code(s).
- **Merch** section works the same way via "Buy now".
- **Invite to minister** is unrelated to payment — it just opens the
  visitor's email app with a pre-filled message. Update the email address
  in `src/public/index.html` (search for `hello@misaula.com`) before this
  goes live.

## 6. What you manage from `/admin`

- **Dashboard** — revenue (total, tickets, shop), tickets sold, pending
  orders, recent orders
- **Events** — create/edit events, publish or draft them, add ticket types
  (e.g. Regular / VIP) with price and quantity — these are exactly what
  shows up on the public site
- **Shop** — create/edit products with stock, price, photo — same, feeds
  the public Merch section directly
- **Orders** — every order, filterable, with full M-Pesa receipt details
  and generated ticket codes
- **Check-in** (`/admin/tickets/scan`) — type or scan a ticket code at the
  door to check a guest in; blocks reuse of an already-used code

## 7. Personalizing the site

Open `src/public/index.html` in a text editor:
- `hello@misaula.com` — her real email (footer + invite form)
- The `href="#"` social links near the bottom — real Instagram/YouTube/Facebook
- The bio text, stats (`10+`, `50+`, `3`), and track titles in the Music
  section — her real details
- Photos live in `src/public/img/` — replace with real ones using the same
  filenames, or update the `src=` paths if you rename them

Events and shop products are **not** edited in this file — manage those
from `/admin` instead.

## 8. Deploying

This is a normal Node.js + SQLite app — it runs anywhere that runs
Node (Render, Railway, Fly.io, a VPS). A few notes:

- **SQLite file persistence**: on platforms with ephemeral filesystems
  (most free tiers), `dev.db` can be wiped on redeploy. For production,
  use a host with a persistent disk/volume, or switch `DATABASE_URL` to a
  managed Postgres instance (one-line change in `prisma/schema.prisma`:
  `provider = "postgresql"`).
- **Uploaded images** (`src/public/uploads`) need the same kind of
  persistent storage, or move to S3/Cloudinary for production — the only
  place that would need to change is `src/middleware/upload.js`.
- Set `NODE_ENV=production`, a strong `SESSION_SECRET`, and real M-Pesa
  production credentials/callback URL before going live.
- Run `npx prisma migrate deploy` (instead of `migrate dev`) on the server.
- Once deployed, the public site and the admin panel are both reachable at
  your one domain — e.g. `https://misaula.com` and
  `https://misaula.com/admin`. No second deployment, no CORS config.

## Project structure

```
misa-ula-system/
├── prisma/
│   ├── schema.prisma      database models
│   └── seed.js             creates the first admin + sample data
├── src/
│   ├── app.js               Express app — serves the public site AND the API AND admin
│   ├── server.js             entrypoint
│   ├── lib/
│   │   ├── prisma.js          shared Prisma client
│   │   ├── mpesa.js            Daraja STK push / query
│   │   └── ticket.js            ticket code + QR generation
│   ├── middleware/           auth, file upload, error handling
│   ├── routes/
│   │   ├── api/                public JSON endpoints (events, products, checkout, mpesa callback)
│   │   └── admin/               admin panel routes
│   ├── views/                 EJS templates for the admin panel
│   └── public/                 ← the public website lives here
│       ├── index.html            the site itself
│       ├── img/                    her photos
│       ├── css/admin.css           admin panel styling
│       └── uploads/                 event/product images uploaded via admin
└── .env.example
```
