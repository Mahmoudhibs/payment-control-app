# Payment Control – phone and desktop app

An installable web app (PWA) for monthly payment control: payees, payments, updates and collections.
It works on iPhone, Android and desktop, and keeps your data in your own Supabase project, so every
device signed in to your account shows the same figures and updates live.

This repository holds only the app's code. **None of your financial data is in it.**

## 1. Create the database (once, about 5 minutes)

1. Create a free account and a new project at supabase.com.
2. In the project, open the **SQL Editor**, paste all of [`setup.sql`](setup.sql) and run it.
   It creates one table, `pc_docs`, locked so each signed-in person sees only their own rows.
3. In the project's **Authentication** settings:
   - set the **Site URL** to the app's address (step 2 below), so confirmation emails link back to the app;
   - after you have created your own account (step 4), **turn off new sign-ups**, so nobody else can register.
4. In the project's **API** settings, copy the **Project URL** and the **publishable (anon) key**.
   Never use the `service_role` / secret key in this app.

(Supabase renames menus from time to time; if a name above differs, look for the closest match.)

## 2. Host the app

The app is plain files, so any static host works. With GitHub Pages: repository **Settings → Pages →
Deploy from a branch → `main` / root**. The address will be `https://<your-user>.github.io/<repo>/`.

## 3. Install it

- **iPhone (Safari):** open the address → Share → **Add to Home Screen**.
- **Android (Chrome):** open the address → ⋮ menu → **Install app** (or **Add to Home screen**).
- **Windows / Mac (Chrome or Edge):** open the address → install icon in the address bar.

## 4. First start

1. The app asks for the Project URL and publishable key (once per device).
   Tip: after signing in on one device, use **Account → Copy setup link for another device**
   and open that link on the next device to skip this step.
   Or fill both values into `config.js` so no device has to type them.
2. Tap **Create account** with your email and a password (8+ characters), confirm the email, then sign in.
3. **Account → Import data file** → choose `payment-control-start-data.json` (kept outside this repository).
   It loads the December 2026 starting data: 20 payees, 4 clients, 25 entries.

## Good to know

- Needs an internet connection to load and save data. Offline, the app still opens, but saving shows an error.
- **Account → Download backup** saves everything as a file; **Import data file** can restore it.
- Months change automatically, and each unpaid balance carries forward as the next month's opening.

## Files

| File | What it does |
|---|---|
| `index.html` | The app's screens and calculations |
| `db.js` | Reads and saves data in Supabase, with live updates |
| `auth.js` | Connection, sign-in and the Account screen |
| `config.js` | Optional project URL and publishable key |
| `sw.js`, `manifest.webmanifest`, `icons/` | Make it installable and quick to open |
| `vendor/supabase.js` | Supabase's own JavaScript library, v2.120.1 |
| `setup.sql` | The database setup script |
