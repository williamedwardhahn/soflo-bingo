# SoFlo Bingo 🐊

A real-world Florida photo bingo game. Each player gets a 5×5 card of Florida wildlife and Florida moments
(gators, manatees, lifted trucks, sun showers, lovebug swarms…). Tap a square, take the picture, and a
Claude vision referee decides whether it counts. Every catch posts to the community feed, where players
give 🤙 Respect, comment, and flag fakes.

**Live demo:** https://williamedwardhahn.github.io/soflo-bingo/ (open it on your phone)

The demo runs entirely in the browser: your game is saved on your phone, a few sample players fill the
feed, and the referee approves every photo. Real AI judging and a shared community feed need the
server below.

## Run

```bash
cp .env.example .env        # put your ANTHROPIC_API_KEY in it
./run.sh                    # prints a LAN address: open it on your phone (same Wi-Fi)
./run.sh --https            # self-signed HTTPS, for installing to the home screen
```

With no API key the game runs in **demo mode**: the referee approves every photo and a banner says so.

## Game rules

| Mechanic | Effect |
|---|---|
| Rarity | common 100 · uncommon 250 · rare 500 · legendary 1000 base points |
| Florida Score | Claude rates the shot 1–10, which multiplies points ×0.6 to ×1.5 |
| Heat ★ | each claim within 3 h of the last adds a star (max 5), +15% per star |
| Bingo line | +1000 per row, column or diagonal |
| Blackout | +5000, and a fresh card is unlocked |
| Daily bounty | one uncommon or rare item pays ×2 today |
| Pioneer | first player anywhere to log an item: +250 |
| Swamp Log | your collection of all 60 sightings; first time you log one: +50 |
| Respect | +10 XP to the poster |
| Sus flags | 3 flags strike a post: points are removed and the squares reopen |
| Crews | Team Gator / Flamingo / Iguana; crew XP totals on the Ranks tab |

Anti-cheat: Claude rejects screenshots, photos of screens, and stock or AI-made images. The server
rejects re-uploads of the exact same file and caps each player at 30 referee calls per hour.
Uploaded photos have EXIF data (including GPS) stripped before they are stored.

## Layout

- `app/main.py`: FastAPI routes, SQLite schema, scoring
- `app/judge.py`: Claude vision referee (`claude-opus-5-5`, structured JSON output, refusal fallback)
- `app/catalog.py`: the 60 sightings, crews and rank titles; edit this to add squares
- `static/`: the single-page phone UI (vanilla JS, no build step)
- `data/`: SQLite database and photos, created on first run

Settings in `.env`: `SOFLO_MODEL`, `SOFLO_EFFORT` (`low` is fastest; `medium`/`high` judge more
strictly), `PORT`, and `SOFLO_DEMO=1` to force demo mode.

## GitHub Pages demo

`pages/local-backend.js` reimplements the API in the browser (localStorage plus IndexedDB for photos),
so the same front end runs with no server. `pages/deploy.sh` builds `site/` and publishes it to the
`gh-pages` branch. Keep its scoring constants in sync with `app/main.py`.

## Not built yet

Players are identified by a token stored on their phone, with no password or account recovery.
There is no moderation queue beyond community flags. Run it behind real auth and HTTPS before
opening it to the public.
