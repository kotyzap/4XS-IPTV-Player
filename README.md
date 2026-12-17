# 4XS IPTV Player

**A full-screen, glass-UI IPTV player for your Mac (or any computer with Node.js).**
Load any M3U / HLS playlist and watch it like a TV: channel numbers, ↑↓ zapping, an on-screen
info banner, a slide-in channel guide, 2×2 multiview — and a built-in health checker that hides
channels that don't work.

[![Watch now](https://img.shields.io/badge/▶%20Watch%20now-iptv.4xs.dev-7c3aed?style=flat-square)](https://iptv.4xs.dev)
[![Project page](https://img.shields.io/badge/Project%20page-kotyzap.github.io-2563eb?style=flat-square)](https://kotyzap.github.io/4XS-IPTV-Player/)
![Version](https://img.shields.io/badge/version-2.2-7c3aed?style=flat-square)
![License](https://img.shields.io/badge/license-MIT-16a34a?style=flat-square)

![Player with the info banner](docs/screenshots/player.jpg)

| Channel guide | 2×2 multiview |
|---|---|
| ![Guide](docs/screenshots/guide.jpg) | ![Multiview](docs/screenshots/multiview.jpg) |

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
- **Channel guide** — search, category chips, favorites, colour-coded channel tiles, live status dots,
  programme progress, sort by **number / A–Z / fastest / category**.
- **Stream health checker** — on start and every 15 minutes it loads each channel's playlist *and* a real
  video segment, measures response time and resolution, and (by default) hides channels that are offline.
- **Keyboard first** — `↑` `↓` zap, type a number to jump to a channel, `⌫` last channel, `G` guide,
  `/` search, `Q` 2×2, `F` fullscreen, `M` mute, `T` theme, `S` settings.
- **2×2 multiview** — four channels at once (optionally your start screen), click a tile for its sound, double-click to go full screen.
- **HEVC → H.264 on the fly** — H.265 streams that browsers can't play are transcoded live with ffmpeg
  (hardware-accelerated on Apple Silicon / Intel Macs).
- **Twitch & YouTube live** — add a channel or video URL and it becomes a numbered channel.
- **Programme guide (EPG)** — ČT schedules built in; add any XMLTV feed in `config.json`.
- **Light & dark theme**, favorites, a start channel, picture fit (fit / zoom / stretch).

## Watch in the browser — iptv.4xs.dev

**[iptv.4xs.dev](https://iptv.4xs.dev)** runs the same player with nothing to install. Video goes straight from
each broadcaster to your browser (the site only serves the page), so it plays streams that allow browser
playback — **https + CORS**: the built-in free channels and any compatible M3U / iptv-org list you load in
⚙ Settings. Plain-http streams, sites that block browsers and HEVC need the local version below.

The hosted copy is deployed to Cloudflare Workers static assets (`npx wrangler deploy`, see `wrangler.jsonc`);
`.assetsignore` allow-lists `index.html` and `channels.example.js` only.

**Private area (optional).** `worker.js` adds `/me/`: your own channel list (stored in Workers KV, not in the
repo) played through a small HLS relay, so plain-http streams work on the https site. It is unlocked by a
secret key (`wrangler secret put ME_KEY`, then open `/me?key=…` once — a cookie remembers you). In this mode
the video passes through Cloudflare's edge, not through your own computer. HEVC channels need a browser
that decodes HEVC (Safari, Chrome on Mac/Windows).

## Quick start

```bash
git clone https://github.com/kotyzap/4XS-IPTV-Player.git
cd 4XS-IPTV-Player
node server.js          # → http://localhost:8765
```

On a Mac you can simply double-click **`StartTV.command`** — it checks for Node, starts the server and
opens your browser. Optional but recommended: `brew install ffmpeg` (needed for HEVC channels).

No `npm install`, no build step, no account: `server.js` uses only Node's standard library.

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

## How it works

`server.js` serves the page and acts as a local proxy: it adds CORS headers, rewrites HLS playlists,
starts an ffmpeg transcode for HEVC streams, and builds the EPG. `index.html` is a single file with
no framework — [hls.js](https://github.com/video-dev/hls.js) does the playback. The health checker
uses the plain pass-through proxy, so checking HEVC channels never starts a transcode.

---

Made by **Pavel Kotyza** · [4xs.dev](https://www.4xs.dev) · ☕ [Ko-fi](https://ko-fi.com/pavelk) · MIT License
