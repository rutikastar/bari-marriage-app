# Bari Marriage server

A dependency-free Node.js backend (Node 18 or newer). It serves the app and the API from one address.

## Run it
```
cd server
npm start            # http://localhost:3000
npm test             # runs the backend checks
```
Open http://localhost:3000 on your computer, or http://YOUR-PC-IP:3000 from a phone on the same Wi-Fi.

## Settings (environment variables)
| Name | What it does |
|---|---|
| PORT | Port to listen on (default 3000) |
| DATA_DIR | Folder for the database file db.json (default ./data). Put this on a persistent disk when you deploy |
| JWT_SECRET | Secret for login tokens. If not set, one is created in DATA_DIR/secret.key |
| SEED_DEMO | Set to 0 to skip the 10 sample profiles on first start |
| GOOGLE_TRANSLATE_KEY | Optional. Google Cloud Translation key, used for the biodata PDF translation. Without it the server uses a free, unofficial endpoint |
| CORS_ORIGIN | Only for a Capacitor/mobile app on another origin, e.g. https://localhost |
| AUTO_VERIFY | Set to 1 to auto-approve "Get verified" after 6 seconds (testing only) |

## What it does
Sign-up and login (scrypt password hashing, signed tokens), profiles with photos, search and filters, match % and Guna Milan, interests, mutual-interest contact unlock, chat, saved profiles, profile views, block and report, privacy settings, verification requests, notifications counts, translation proxy for the biodata PDF, and share-link previews at /p/ID.

## Database
Data is stored in one JSON file (DATA_DIR/db.json) with atomic writes. This is fine for early launch and a few thousand members on one server. All data access goes through store.js and the `db` arrays in server.js, so it can be moved to SQLite or PostgreSQL later.

## Before real launch
- Use HTTPS (Render, Railway, Fly.io, or nginx + Let's Encrypt).
- Back up DATA_DIR regularly.
- Add phone OTP login, an admin tool for verification and reports, and a payment gateway. These are not included.
- Review the Terms, Privacy Policy and translations with a lawyer and a native speaker.
