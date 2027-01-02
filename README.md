# 4XS IPTV Player

**A full-screen, glass-UI IPTV player — in the browser, as a Mac app, or as a Chrome extension.**
Load any M3U / HLS playlist and watch it like a TV: channel numbers, ←→ zapping, an on-screen
info banner, a slide-in channel guide with what's on now, a TV guide with film ratings, recording,
multiview up to 6×3 (18 channels) — and a built-in health checker that hides channels that don't work.
In English and Czech.

| Where | What you get |
|---|---|
| **[iptv.4xs.dev](https://iptv.4xs.dev)** | Nothing to install. Streams that allow browser playback (https + CORS). |
| **[epg.4xs.dev](https://epg.4xs.dev)** | The TV guide on its own: timeline, on now, rated films, search, reminders (`epg-site/`). |
| **[Mac app](#install-on-a-mac-easiest)** (or `node server.js` anywhere) | Everything: any playlist, HEVC, recording, 6×3 multiview, Stream Deck, Apple Watch. |
| **[Chrome extension](#chrome-extension)** | The player in Chrome / Edge / Brave, no server. Finds the Mac app on the same computer and uses it. |

[![Watch now](https://img.shields.io/badge/▶%20Watch%20now-iptv.4xs.dev-7c3aed?style=flat-square)](https://iptv.4xs.dev)
[![Project page](https://img.shields.io/badge/Project%20page-kotyzap.github.io-2563eb?style=flat-square)](https://kotyzap.github.io/4XS-IPTV-Player/)
![Version](https://img.shields.io/badge/version-6.20-7c3aed?style=flat-square)
![License](https://img.shields.io/badge/license-MIT-16a34a?style=flat-square)

![Player with the info banner](docs/screenshots/player.jpg)

**Big screen:** 6×3 multiview on a 49″ 32:9 monitor — 18 live channels, each tile showing what's on now
(`E`), plus the incoming bandwidth next to the channel check.

![6×3 multiview with tile info](docs/screenshots/multiview-6x3.jpg)
![6×3 multiview with the channel guide](docs/screenshots/multiview-6x3-guide.jpg)

| Channel guide with programme | Multiview with tile info |
|---|---|
| ![Guide](docs/screenshots/guide.jpg) | ![3×3 multiview with tile info](docs/screenshots/multiview-tileinfo.jpg) |

| TV guide (`P`) | Now & next on a phone |
|---|---|
| ![TV guide](docs/screenshots/tvguide.jpg) | <img src="docs/screenshots/phone-tvguide.jpg" alt="TV guide on a phone" width="260"> |

**Circle** what you want to see, like in a paper TV guide:

![TV guide with circled films](docs/screenshots/circle.jpg)

| Settings & stream health | Dark theme |
|---|---|
| ![Settings](docs/screenshots/settings.jpg) | ![Dark theme](docs/screenshots/dark.jpg) |

> **No channels are included.** This is a player. Bring your own playlist — e.g. a provider
> you subscribe to, broadcasters' own free streams, or the [iptv-org](https://github.com/iptv-org/iptv)
> collection (built in, one click). Make sure you have the right to watch what you load.

## Features

- **TV-style OSD** — frosted-glass overlays that fade away after a few seconds; the picture fills the screen.
- **Info banner** — channel number, name, category, resolution, HEVC and latency tags, *now playing* with a
  progress bar, *up next*, and "⏰ switch me then" to jump to a programme when it starts.
- **Channel guide** — search, favorites, colour-coded channel tiles, live status dots, programme progress,
  sort by **number / A–Z / fastest / category**. Filter chips in two rows — countries (flags) and
  genres — combine: e.g. 🇺🇸 + 🇦🇺 + News. The mouse wheel scrolls a chip row sideways.
  A row shows ◯ while a circled programme is on and a pulsing red dot while it's being recorded (local app).
- **iptv-org lists** — add a country in ⚙ Settings, or pick a **category** next to it (News, Business,
  Weather, Sports…) to add just that country's channels from iptv-org's category list — e.g. 🇺🇸 × News = 112
  channels instead of ~1,200 of everything.
- **Stream health checker** — on start and every 15 minutes it loads each channel's playlist *and* a real
  video segment, measures response time and resolution, and (by default) hides channels that are offline.
- **Stop** — `Space` or ⏹ tears the stream down (no data used); the last frame stays on screen, dimmed, under a warning.
- **Keyboard first** — `←` `→` zap, `↑` `↓` volume (0 % = muted), type a number to jump to a channel, `⌫` last channel, `G` guide,
  `P` TV guide, `/` search, `Q` multiview, `L` multiview layout, `[` `]` multiview page, `E` tile info, `I` info banner,
  `Space` stop (no data used), `*` favorite, `F` fullscreen, `M` mute, `T` theme, `S` settings; in the guide `Alt`+`↑` `↓` moves a channel.
- **Your channel order** — drag channels in the guide (or `Alt`+`↑` `↓`); the order sets the channel numbers,
  zapping and multiview. Settings resets it.
- **English / Czech** — switch in ⚙ Settings; Czech is picked automatically for a Czech browser.
- **Picks up where you left off** — a reload within 2 hours returns to the same channel or tiles; later it starts
  fresh (multiview or a single channel, your choice in Settings).
- **Rides out network drops** — a short Wi-Fi drop or a Mac waking up is retried instead of marking channels offline.
- **Multiview** — 2×2 or **3×3** everywhere (optionally your start screen); on your computer also **4×4 and 6×3**
  (`L`). Click a tile for its sound, ★ to add it to favorites (`*` for the focused tile), double-click to go full screen. Tiles hidden by a smaller layout stop streaming.
  **Pages:** `‹ 2/20 ›` in the top bar (or `[` `]`, or swipe on a phone) flips through the channels of the
  current guide filter one page of tiles at a time, so you can preview them before picking. While the tiles are your own
  (favorites or hand-picked) the pager shows `★`; `›` starts at page 1.
  Opened while you watch a channel, multiview keeps it playing on the first tile with sound: among your own tiles if it's
  one of them, otherwise on its page of channels (your own tiles come back next time).
- **Apple Watch** — Settings → *Download watch.m3u*. In the local app every channel then plays through
  `watch.4xs.dev`: `watch-server.js` on the Mac makes an H.264 360p (~450 kbit/s) copy with ffmpeg on demand
  (the watch can't show HEVC or keep up with 2–5 Mbit/s), published by a Cloudflare Tunnel. Both run as launch
  agents (`com.4xs.iptv-watch`, `com.4xs.iptv-watch-tunnel`); the secret in `.watch-key` is part of every URL.
- **Tile info** — hover a tile, or press `E` to show every tile's channel, programme and progress at once.
- **Bandwidth meter** — the channel-check pill takes turns (every 5 s) with how much video is coming in (10 s average).
- **HEVC that just plays** — H.265 streams are transcoded live to H.264 with ffmpeg for single view;
  in multiview, browsers that decode HEVC themselves (Chrome / Safari on a Mac) get it directly, so 18 tiles
  don't mean 18 ffmpeg jobs.
- **Twitch & YouTube live** — add a channel or video URL and it becomes a numbered channel.
- **Programme guide (EPG)** — now / next for ~80 Czech channels from a free XMLTV feed, rebuilt every 12 hours by a
  GitHub Action (`epg-build.js` → `epg.json` on the `epg` branch) and shown in the guide, the info banner and on
  every multiview tile. Works on the hosted site too. Locally you can add any XMLTV feed in `config.json`.
- **TV guide** — `P` or the button on top of the channel list: a timeline from an hour ago to 12 hours ahead
  with a now line, programme details, *watch now* or *⏰ switch me then*. Like on a TV: **click** a programme for its card,
  **double-click** to watch it (on now) or to switch to it when it starts (later). On phones it opens on **Now & next**,
  and a tap on a channel shows its whole day. World news channels (CNN International, NHK World, Al Jazeera, DW,
  Euronews…) from iptv-org lists get their schedule too.
- **Film ratings** — a rating in % before the title, with genres, plot and poster in the guide. From TMDB by default;
  in Czech the ČSFD rating is shown where known (see *Film ratings* below).
- **Best rated & Top films** — a row on top of the TV guide with the best-rated films on air (Top 1/3/5/10, hover for
  everything starting then, click a film to scroll to it in its channel row and open its card; the mouse wheel there scrolls the
  timeline sideways). Gaps are filled with paler stripes: series and documentaries rated 70 %+ and films at 58–64 %. Ranked by
  ČSFD where known (Czech), otherwise TMDB. *Top films* lists every rated film of the next 12 hours, hour by hour.
- **Circle it** — mark programmes like with a pen in a paper TV guide: a pulsing magenta ring on the timeline, first in
  *Best rated*, on top in *Now & next* and *Top films*; other airings of the title get a thin ring. Kept in the browser.
- **Recordings (local app)** — ⏺ REC on a film, the next programme or what's on now; your computer records it as HLS
  (15 min early, 5 min over) to `~/Movies/4XS IPTV Recordings` (or `"recordDir"` in config.json). **REC (n)** in the top bar opens
  the list. A recording plays in the same glass bar as live TV — the programme timeline, seek, ±10 / 30 s, sound, full screen
  (`Space` `←` `→` `M` `F`), and an **Info** card (poster, genres, plot, ČSFD / TMDB) saved with the recording so it stays after
  the guide moves on. While a film is being recorded, drag the live bar back to any moment to watch it from the recording;
  **⏭ Live** (or the 📺 logo, `Esc`) takes you back.
- **From start** — on streams that keep past video (TV Noe, Sky News Australia…) jump to the programme's start or drag the bar.
- **Hide channels** — ⊘ under the picture or on a tile removes an off-air stream everywhere; Settings brings it back.
- **Light & dark theme**, favorites, a start channel, picture fit (fit / zoom / stretch).

## Watch in the browser — iptv.4xs.dev

**[iptv.4xs.dev](https://iptv.4xs.dev)** runs the same player with nothing to install. Video goes straight from
each broadcaster to your browser (the site only serves the page), so it plays streams that allow browser
playback — **https + CORS**: the built-in free channels and any compatible M3U / iptv-org list you load in
⚙ Settings. Plain-http streams, sites that block browsers and HEVC need the local version below.

The hosted copy is deployed to Cloudflare Workers static assets (`npx wrangler deploy`, see `wrangler.jsonc`);
`.assetsignore` allow-lists `index.html` and `channels.example.js` only.

**Private area (optional).** `worker.js` adds `/me/`: your own channel list (stored in Workers KV, not in the
repo) played through a small HLS relay, so plain-http streams work on the https site. In this mode
the video passes through Cloudflare's edge, not through your own computer. HEVC channels need a browser
that decodes HEVC (Safari, Chrome on Mac/Windows).

- **Owner** — a secret key (`wrangler secret put ME_KEY`, then open `/me?key=…` once — a cookie remembers you).
- **Invited people** — an admin page (behind Cloudflare Access, admin emails in the `ADMIN_EMAILS` secret) creates
  invite links: one device each, valid 7 days. The friend sets up a passkey (Face ID / Touch ID) and is in; you can
  revoke invites and remove people there.
- **Limits** — every relayed request is a Worker request, so there is a daily budget for everyone together
  (`IPTV_DAILY`, default 50,000) and one per invited person (`MEMBER_DAILY`, default 30,000). The private player
  stops and asks "Are you still watching?" after 2 hours without a touch (1 hour on a phone) and runs no stream
  checks in a hidden tab.
- **Usage** — the admin page also shows today's Worker and KV use (needs the `CF_API_TOKEN` secret with
  *Account Analytics: Read*), who watched what, and — with the `WATCH_KEY` secret — the local apps that report in.

## Install on a Mac (easiest)

**[⬇︎ Download 4XS IPTV for Mac](https://github.com/kotyzap/4XS-IPTV-Player/releases/latest/download/4XS-IPTV-Mac.zip)** — unzip, double-click
**Install.command** (first time: right-click → Open). It copies the app to `~/Applications/4XS IPTV`, fetches Node.js + ffmpeg
there (no password), offers to start the TV with your Mac and puts a **4XS IPTV** shortcut on your Desktop. Includes 125 channels
from the public [iptv-org](https://github.com/iptv-org/iptv) list and the Stream Deck plugin.

## Install on Windows 10 / 11

**[⬇︎ Download 4XS IPTV for Windows](https://github.com/kotyzap/4XS-IPTV-Player/releases/latest/download/4XS-IPTV-Windows.zip)** — right-click the zip → *Extract All*, then
double-click **Install.cmd** (Windows warns because it isn't signed: *More info → Run anyway*). It copies the app to
`%LOCALAPPDATA%\4XS IPTV`, fetches Node.js + ffmpeg there (no admin password), puts a **4XS IPTV** shortcut on your Desktop
and can start the TV when you sign in. Recordings go to `Videos\4XS IPTV Recordings`. No Stream Deck plugin in this zip.
Build it yourself: `./make-windows-zip.sh` → `dist/4XS-IPTV-Windows.zip`.

## Install on Linux (Ubuntu, Debian, Mint, Fedora, openSUSE)

**⬇︎ Download 4XS IPTV for Linux: [.deb](https://github.com/kotyzap/4XS-IPTV-Player/releases/latest/download/4XS-IPTV-Linux-x64.deb)** (Ubuntu 22.04 or newer, Debian 12, Mint) **or [.rpm](https://github.com/kotyzap/4XS-IPTV-Player/releases/latest/download/4XS-IPTV-Linux-x64.rpm)**
(Fedora, openSUSE) — double-click it, or in a terminal:

```sh
sudo apt install ./4XS-IPTV-Linux-x64.deb                          # Ubuntu, Debian, Mint
sudo dnf install ./4XS-IPTV-Linux-x64.rpm                          # Fedora
sudo zypper install --allow-unsigned-rpm ./4XS-IPTV-Linux-x64.rpm  # openSUSE
```

64-bit ARM: [.deb](https://github.com/kotyzap/4XS-IPTV-Player/releases/latest/download/4XS-IPTV-Linux-arm64.deb), [.rpm](https://github.com/kotyzap/4XS-IPTV-Player/releases/latest/download/4XS-IPTV-Linux-arm64.rpm).

**4XS IPTV** in the applications menu starts the TV in the background and opens it in the browser. Right-click it to stop the TV or
to start it when you log in (`systemctl --user enable --now 4xs-iptv`; log: `journalctl --user -u 4xs-iptv`). Node.js is inside the
package, ffmpeg too in the `.rpm`; the `.deb` uses the system's. HEVC channels are converted on your computer (software x264) —
nothing goes through Cloudflare. Settings (`config.json`) live in `~/.local/share/4xs-iptv`, recordings in
`~/Videos/4XS IPTV Recordings`; both stay when you uninstall. To update, install the new file. No Stream Deck plugin in these packages.

Had the older `.tar.gz` version? Remove it first, otherwise its menu entry keeps starting the old one (recordings stay):

```sh
systemctl --user disable --now 4xs-iptv
rm -rf ~/.local/share/4xs-iptv/runtime ~/.local/share/applications/4xs-iptv.desktop ~/.config/systemd/user/4xs-iptv.service
```

Other distributions: `node server.js` from this repository. Build the packages yourself: `./make-linux-packages.sh`
(needs [nFPM](https://nfpm.goreleaser.com)) → `dist/4XS-IPTV-Linux-*.deb` / `.rpm`.

## Chrome extension

**[⬇︎ Download the Chrome extension](https://github.com/kotyzap/4XS-IPTV-Player/releases/latest/download/4XS-IPTV-Chrome.zip)** — for Chrome,
Edge or Brave. Unzip it, keep the folder, open `chrome://extensions`, switch on *Developer mode*, click *Load unpacked* and pick
the folder. It is not in the Chrome Web Store; for a new version replace the folder and press ↻ on the extension.

The toolbar button opens a small menu: Watch, TV guide, your favorites with what's on now, and an EN / CZ switch. On its own the
extension plays the same free channels as iptv.4xs.dev (no recording, no HEVC conversion). With the Mac app running on the same
computer it finds it and plays all its channels through it, recording included. Build it yourself: `node build-extension.js`
→ `dist/4XS-IPTV-Chrome/`.

## Apple Watch (experimental)

<img src="docs/screenshots/apple-watch.jpg" alt="ČT24 playing on an Apple Watch" width="320" align="right">

ČT1, ČT2 and other Czech channels come in HEVC, which the watch can't play — you'd get sound only. The Mac app turns any
channel into a light H.264 copy (360p, about 450 kbit/s) on demand, so the picture plays on your wrist too.

1. **In the Mac app:** ⚙ Settings → *Download watch.m3u* — your favorites first, then the rest.
2. **On your iPhone:** open the file in a watch IPTV player such as Cable and sync it to the watch.
3. **Pick a channel:** the first start takes about 10 seconds. The Mac stops the copy when nobody is watching.

Your Mac has to be on while you watch. How it works: see *Apple Watch* under [Features](#features).

<br clear="right">

## Quick start

```bash
git clone https://github.com/kotyzap/4XS-IPTV-Player.git
cd 4XS-IPTV-Player
node server.js          # → http://localhost:8765
```

On a Mac you can simply double-click **`StartTV.command`** — it checks for Node, starts the server and
opens your browser. Optional but recommended: `brew install ffmpeg` (needed for HEVC channels).

![4XS IPTV Deck on a 15-key Stream Deck](docs/screenshots/deck-live.jpg)

**Stream Deck (15 keys):** with the local app running, double-click **`streamdeck/4XS IPTV Deck.streamDeckPlugin`** —
the Stream Deck app installs the plugin and a *4XS IPTV Deck* profile. The deck follows the channel you watch in the browser and
works as a TV guide with four pages: channel rows with now / next (the home page), tonight's best-rated films,
the live picture across all keys with the sound on the Mac, and an info card (rating, story, previous / next programme, REC) when you press a title. Press a channel to
switch the TV in the browser to it. Tap NOW to flip now ⇄ next, hold it to record. Needs ffmpeg (`brew install ffmpeg`). Build the Mac zip yourself: `./make-mac-zip.sh` → `dist/4XS-IPTV-Mac.zip`.

No `npm install`, no build step, no account: `server.js` uses only Node's standard library.

**Film ratings.** Ratings in the TV guide come from [TMDB](https://www.themoviedb.org), shown as a percentage (TMDB 7.8 → 78 %).
The EPG workflow looks them up when the repository has a `TMDB_TOKEN` secret (TMDB "API Read Access Token")
and caches them in `ratings.json` on the `epg` branch. *This product uses the TMDB API but is not endorsed or certified by TMDB.*

In Czech, the [ČSFD](https://www.csfd.cz) rating replaces the TMDB one wherever it is known. ČSFD has no public API and nothing here
fetches it from a server: the Chrome extension reads ČSFD's TV programme in a small window of *your own* browser,
or you click the bookmark from `csfd-bookmark.html` on csfd.cz. The extension does so when you first open the extension's menu that day, or by
itself once a day while Chrome runs if you tick that in the menu (Czech only, off by default). The ratings stay on your computer.
The one exception is the owner's computer: if a `.me-key` file (the `ME_KEY` secret) lies next to `config.json`, the local app also
uploads them to iptv.4xs.dev. The private player `/me/` gets all of it; the public player and epg.4xs.dev get the ratings without ČSFD's
descriptions. To turn the public part off, set `CSFD_PUBLIC` to `"0"` in `wrangler.jsonc` and deploy: both sites show TMDB again.

## Your channels

The app loads `channels.example.js` (a few free-to-air Czech streams published by the broadcasters
themselves) and then `channels.js`, which overrides it if present. To make your own list:

```bash
cp channels.example.js channels.js
```

```js
var BASE_CHANNELS = [
  { n:"My Channel", u:"https://example.com/live/playlist.m3u8", g:"News" },
  { n:"Another",    u:"https://example.com/hevc/index.m3u8",    g:"Movies", t:"HEVC" },
];
```

`channels.js` is git-ignored, so your list stays on your machine. You can also load playlists at
runtime from **⚙ Settings**: an M3U URL, a local `.m3u` file, or any iptv-org country list.

## Configuration (`config.json`, optional)

Copy `config.example.json` to `config.json`:

| Key | What it does |
|---|---|
| `epgXmltvUrl` | List of XMLTV feed URLs to merge into the programme guide. |
| `epgXmltvFile` | A local XMLTV file next to `server.js`. |
| `hevcHosts` | Hosts whose streams should always be treated as HEVC (unless the URL contains `_avc_`). |
| `recordDir` | Where recordings go (default `~/Movies/4XS IPTV Recordings`), e.g. a mounted NAS share. |
| `reportAs` | Usage report, **on by default**: every 10 min the app sends today's request and watch-minute counts (with channel names and device types) to the project's usage page, named by this computer's model (e.g. *MacBook Air · Apple M2*) plus the city Cloudflare sees. A name here replaces the model; `false` switches it off. `reportUrl` sets where. |

## How it works

`server.js` serves the page and acts as a local proxy: it adds CORS headers, rewrites HLS playlists,
starts an ffmpeg transcode for HEVC streams (skipped for multiview tiles when the browser decodes HEVC), and
can build the EPG from your own XMLTV feeds. The default programme data comes from `epg.json`, which
`.github/workflows/epg.yml` rebuilds every 12 hours (two days ahead) from a free public XMLTV feed. `index.html` is a single file with
no framework — [hls.js](https://github.com/video-dev/hls.js) does the playback. The health checker
uses the plain pass-through proxy, so checking HEVC channels never starts a transcode.

The server listens on `127.0.0.1` only and answers only its own page and the 4XS IPTV extension: other websites open in your
browser cannot use its proxy or read files from the folder, and it serves just the player files — never `config.json` or keys.

---

Made by **Pavel Kotyza** · [4xs.dev](https://www.4xs.dev) · ☕ [Ko-fi](https://ko-fi.com/pavelk) · MIT License
