#!/usr/bin/env node
/**
 * 4XS IPTV – proxy + live HEVC→H.264 transcoding server + EPG
 * Run:  node server.js
 * Open: http://localhost:8765
 *
 * EPG sources:
 *   • Public XMLTV feed (no account)  → all channels, matched by name
 *   • ceskatelevize.cz schedule API   → overlay for ČT channels (more reliable)
 * Configure the feed URL(s) in config.json via "epgXmltvUrl".
 */
const http   = require('http');
const https  = require('https');
const url    = require('url');
const fs     = require('fs');
const path   = require('path');
const os     = require('os');
const zlib   = require('zlib');
const { execSync, execFileSync, spawn } = require('child_process');

const PORT       = 8765;
const PROXY_BASE = `http://localhost:${PORT}/proxy?url=`;

// Where config.json and everything the app saves live: next to server.js, or IPTV_DATA (the .deb / .rpm install the app read-only)
const DATA = process.env.IPTV_DATA || __dirname;
fs.mkdirSync(DATA, { recursive: true });

// ── Config ────────────────────────────────────────────────────────────────────
function loadConfig() {
  try { return JSON.parse(fs.readFileSync(path.join(DATA, 'config.json'), 'utf8')); }
  catch { return {}; }
}
const CFG = loadConfig();
const XMLTV_URLS = (Array.isArray(CFG.epgXmltvUrl) ? CFG.epgXmltvUrl : [CFG.epgXmltvUrl])
  .filter(Boolean);
// Optional local XMLTV file (e.g. epg.xml produced by sledovanitv.mjs).
const XMLTV_FILE = CFG.epgXmltvFile || '';

// ── FFmpeg ──────────────────────────────────────────────────────────────────
let FFMPEG = null;
let HW_ENCODER = null; // h264_videotoolbox on macOS if available
const WIN = process.platform === 'win32';
try {
  // Windows: no `which`, and the path may contain spaces (C:\Users\Jan Novák\…) → `where` + no shell for the checks
  FFMPEG = execSync(WIN ? 'where ffmpeg' : 'which ffmpeg', { encoding: 'utf8' }).split(/\r?\n/)[0].trim();
  const ver = execFileSync(FFMPEG, ['-version'], { encoding: 'utf8' }).split('\n')[0];
  try {
    const encoders = execFileSync(FFMPEG, ['-hide_banner', '-encoders'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    if (encoders.includes('h264_videotoolbox')) HW_ENCODER = 'h264_videotoolbox';
  } catch {}
  console.log(`   ${ver}`);
  console.log(`   HEVC live transcoding: ENABLED (${HW_ENCODER || 'libx264 software'})\n`);
} catch {
  console.warn(`   ffmpeg not found — HEVC streams will show black video\n   Fix: ${WIN ? 'run Install.cmd' : process.platform === 'darwin' ? 'brew install ffmpeg' : 'sudo apt install ffmpeg'}\n`);
}

// ── Fetch helper ────────────────────────────────────────────────────────────
function fetchUrl(targetUrl, extraHeaders, onResponse, onError, _redirects, signal) {
  if ((_redirects || 0) > 5) { onError(new Error('Too many redirects')); return; }
  let p;
  try { p = new URL(targetUrl); } catch (e) { onError(e); return; }
  const lib = p.protocol === 'https:' ? https : http;
  const req = lib.request({
    hostname: p.hostname,
    port:     p.port || (p.protocol === 'https:' ? 443 : 80),
    path:     (p.pathname + p.search) || '/',
    method:   'GET', timeout: 15000, signal,
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/149.0.0.0 Safari/537.36',
      'Accept': '*/*',
      'Accept-Encoding': 'identity',
      ...extraHeaders,
    },
  }, (res) => {
    if ((res.statusCode === 301 || res.statusCode === 302 || res.statusCode === 307 || res.statusCode === 308) && res.headers.location) {
      res.resume(); // drain the redirect body
      const next = new URL(res.headers.location, p).href;
      fetchUrl(next, extraHeaders, onResponse, onError, (_redirects || 0) + 1, signal);
      return;
    }
    onResponse(res);
  });
  req.on('error', onError);
  req.on('timeout', () => { req.destroy(); onError(new Error('Timeout')); });
  req.end();
}

// The viewer hung up before the answer was complete (a tile was replaced, the channel check read its first bytes):
// stop the download from the broadcaster too, instead of leaving it open until the 15 s timeout.
function gone(res) {
  const ac = new AbortController();
  res.on('close', () => { if (!res.writableFinished) ac.abort(); });
  return ac.signal;
}

// SledovaniTV.cz's CDN (moderntv.eu, *.mtvreg.com, "stream.vlc?content-id=channel:..."
// URLs) appears to anti-leech-gate on Referer/Origin — our generic proxy requests
// were coming back as hangs/timeouts rather than clean errors. Attach a Referer
// pointing at sledovanitv.cz for anything that looks like one of its stream URLs.
function sledovanitvExtraHeaders(targetUrl) {
  if (/moderntv\.eu|mtvreg\.com|content-id=channel:/i.test(targetUrl)) {
    return { 'Referer': 'https://sledovanitv.cz/', 'Origin': 'https://sledovanitv.cz' };
  }
  return {};
}

// Minimal GET into a Buffer using the WHATWG URL API (no url.parse deprecation),
// following redirects, with full control over request headers.
function httpGet(targetUrl, headers, redirects = 0) {
  return new Promise((resolve, reject) => {
    if (redirects > 5) { reject(new Error('Too many redirects')); return; }
    let p;
    try { p = new URL(targetUrl); } catch (e) { reject(e); return; }
    const lib = p.protocol === 'https:' ? https : http;
    const req = lib.request({
      hostname: p.hostname,
      port:     p.port || (p.protocol === 'https:' ? 443 : 80),
      path:     p.pathname + p.search,
      method:   'GET', timeout: 20000, headers,
    }, (res) => {
      const sc = res.statusCode || 0;
      if ([301, 302, 303, 307, 308].includes(sc) && res.headers.location) {
        res.resume();
        resolve(httpGet(new URL(res.headers.location, p).href, headers, redirects + 1));
        return;
      }
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: sc, headers: res.headers, buf: Buffer.concat(chunks) }));
    });
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(); reject(new Error('Timeout')); });
    req.end();
  });
}

// Some hosts (old Apache on tvpc.cz) return an empty body unless the request
// looks like a specific client. Try several header profiles; use the first that
// actually returns bytes.
const FEED_PROFILES = [
  { name: 'wget',    headers: { 'User-Agent': 'Wget/1.21.4', 'Accept': '*/*' } },
  { name: 'curl',    headers: { 'User-Agent': 'curl/8.5.0', 'Accept': '*/*' } },
  { name: 'browser', headers: {
      'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'cs,en;q=0.9',
      'Accept-Encoding': 'gzip, deflate',
    } },
];

async function fetchFeed(u) {
  for (const prof of FEED_PROFILES) {
    try {
      const { status, headers, buf: raw } = await httpGet(u, prof.headers);
      let buf = raw;
      const enc = (headers['content-encoding'] || '').toLowerCase();
      try {
        if (enc.includes('gzip') || (buf.length > 1 && buf[0] === 0x1f && buf[1] === 0x8b)) buf = zlib.gunzipSync(buf);
        else if (enc.includes('deflate')) buf = zlib.inflateSync(buf);
      } catch (e) { console.log('[epg] decompress failed: ' + e.message); }
      console.log(`[epg] GET ${u} [${prof.name}] → HTTP ${status}, ct=${headers['content-type'] || '?'}, enc=${enc || 'none'}, raw=${raw.length}b, decoded=${buf.length}b`);
      if (status >= 400 || !buf.length) continue;
      return { buf, contentType: headers['content-type'] || '' };
    } catch (e) { console.log(`[epg] fetch failed ${u} [${prof.name}]: ${e.message}`); }
  }
  return null;
}

// Decode an XML Buffer to a string, honoring its charset (handles Czech
// windows-1250 / iso-8859-2 feeds, not just UTF-8).
function decodeXml(buf, contentType) {
  let enc = (String(contentType).match(/charset=([\w-]+)/i) || [])[1];
  if (!enc) {
    const head = buf.slice(0, 300).toString('latin1');
    enc = (head.match(/encoding=["']([\w-]+)["']/i) || [])[1];
  }
  enc = (enc || 'utf-8').toLowerCase();
  if (['utf-8', 'utf8', 'us-ascii', 'ascii'].includes(enc)) return buf.toString('utf8');
  try { return new TextDecoder(enc).decode(buf); }
  catch { return buf.toString('utf8'); }
}

// ── HEVC detection ──────────────────────────────────────────────────────────
function detectHEVC(content, targetUrl) {
  if (/hevc|hvc|h265/i.test(targetUrl)) return true;
  // Optional: hosts whose streams are HEVC unless the URL says _avc_ (config.json "hevcHosts").
  if ((CFG.hevcHosts || []).some(h => targetUrl.includes(h)) && !/_avc_/i.test(targetUrl)) return true;
  for (const m of (content.match(/CODECS="([^"]+)"/gi) || [])) {
    if (/hev1|hvc1|dvh1|dvhe/i.test(m)) return true;
  }
  return false;
}

// ── M3U8 rewriters ──────────────────────────────────────────────────────────
function rewriteM3U8(content, baseUrl, extra = '') {
  const base = new URL(baseUrl);
  return content.split('\n').map(line => {
    const t = line.trim();
    // URI="…" in tags (fMP4 init #EXT-X-MAP, audio/subtitle #EXT-X-MEDIA, keys) must go through the proxy too —
    // left relative they'd resolve against localhost and fail (ABC News Live, NHK World)
    if (t.startsWith('#')) return line.replace(/URI="([^"]+)"/g, (m, u) => { try { return `URI="${PROXY_BASE + encodeURIComponent(new URL(u, base).href) + extra}"`; } catch { return m; } });
    if (!t) return line;
    try { return PROXY_BASE + encodeURIComponent(new URL(t, base).href) + extra; }
    catch { return line; }
  }).join('\n');
}
function rewriteM3U8ForFFmpeg(content, baseUrl) {
  const base = new URL(baseUrl);
  return content.split('\n').map(line => {
    const t = line.trim();
    if (!t || t.startsWith('#')) return line;
    try { return `http://localhost:${PORT}/rawproxy?url=` + encodeURIComponent(new URL(t, base).href); }
    catch { return line; }
  }).join('\n');
}

// ── Live transcode job manager ──────────────────────────────────────────────
const txJobs = new Map();

function urlHash(s) {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = (Math.imul(h, 33) ^ s.charCodeAt(i)) >>> 0;
  return h.toString(16);
}

function touchJob(id) {
  const j = txJobs.get(id); if (!j) return;
  clearTimeout(j.timer);
  j.timer = setTimeout(() => stopJob(id, j), 50000);
}

// `job`: stop only if that very job is still the one running for this stream — a timer or exit of an earlier job
// must not take down the one that replaced it.
function stopJob(id, job) {
  const j = txJobs.get(id); if (!j || (job && j !== job)) return;
  console.log(`[tx] stopping ${id}`);
  clearTimeout(j.timer);
  try { j.proc.kill('SIGTERM'); } catch {}
  setTimeout(() => { try { fs.rmSync(j.dir, { recursive: true, force: true }); } catch {} }, 2000);
  txJobs.delete(id);
}

async function getOrStartJob(sourceUrl) {
  const id = urlHash(sourceUrl);
  if (txJobs.has(id)) { touchJob(id); return id; }

  const dir = path.join(os.tmpdir(), `iptv-${id}-${Date.now()}`);   // a folder per job: cleaning up the old one can't delete the new one's video
  fs.mkdirSync(dir, { recursive: true });

  const ffInput = `http://localhost:${PORT}/rawproxy?url=` + encodeURIComponent(sourceUrl);

  const proc = spawn(FFMPEG, [
    '-loglevel',             'warning',
    '-fflags',               '+genpts+discardcorrupt',
    '-reconnect',            '1',
    '-reconnect_streamed',   '1',
    '-reconnect_delay_max',  '3',
    '-i',                    ffInput,
    '-map',                  '0:v:0',
    '-map',                  '0:a:0?',
    ...(HW_ENCODER
      ? ['-c:v', HW_ENCODER, '-b:v', '4000k', '-realtime', 'true']
      : ['-c:v', 'libx264', '-preset', 'ultrafast', '-tune', 'zerolatency', '-crf', '23']),
    '-c:a',                  'aac',
    '-b:a',                  '192k',
    '-ar',                   '48000',
    '-f',                    'hls',
    '-hls_time',             '2',
    '-hls_list_size',        '8',
    '-hls_flags',            'delete_segments+omit_endlist+append_list',
    '-hls_segment_filename', path.join(dir, 'seg%05d.ts'),
    path.join(dir, 'stream.m3u8'),
  ]);

  proc.stderr.on('data', d => {
    const m = d.toString().trim(); if (m) console.log(`[ff:${id}] ${m.slice(0,120)}`);
  });
  const job = { proc, dir };
  proc.on('close', code => { console.log(`[tx] job ${id} exited ${code}`); stopJob(id, job); });

  job.timer = setTimeout(() => stopJob(id, job), 50000);
  txJobs.set(id, job);

  await new Promise((resolve, reject) => {
    let n = 0;
    const t = setInterval(() => {
      if (fs.existsSync(path.join(dir, 'stream.m3u8'))) { clearInterval(t); resolve(); }
      else if (++n > 100) { clearInterval(t); reject(new Error('Transcode startup timeout')); }
    }, 200);
  });

  console.log(`[tx] started ${id} → ${sourceUrl.slice(0, 70)}`);
  return id;
}

// ══════════════════════════════════════════════════════════════════════════════
//  EPG
// ══════════════════════════════════════════════════════════════════════════════

// Normalized channel-name key — MUST match epgKey() in index.html.
function epgNorm(s) {
  return String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '').replace(/(hd|fhd|uhd|sd|4k)$/, '');
}

function decodeEntities(s) {
  return String(s)
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&amp;/g, '&');
}

function hhmmMs(ms) {
  const d = new Date(ms);
  return String(d.getHours()).padStart(2,'0') + ':' + String(d.getMinutes()).padStart(2,'0');
}

// Local timezone offset like "+02:00" (server runs in the user's tz = Europe/Prague)
function localOffsetIso() {
  const o = -new Date().getTimezoneOffset();
  const sign = o >= 0 ? '+' : '-';
  const a = Math.abs(o);
  return sign + String(Math.floor(a/60)).padStart(2,'0') + ':' + String(a%60).padStart(2,'0');
}

// XMLTV time "YYYYMMDDHHMMSS +ZZZZ" (offset optional) → ms
function xmltvToMs(s) {
  const m = String(s).match(/^\s*(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?\s*([+-]\d{4})?/);
  if (!m) return NaN;
  const [, Y, Mo, D, H, Mi, S, tz] = m;
  let iso = `${Y}-${Mo}-${D}T${H}:${Mi}:${S || '00'}`;
  iso += tz ? `${tz.slice(0,3)}:${tz.slice(3)}` : localOffsetIso();
  const t = Date.parse(iso);
  return isNaN(t) ? NaN : t;
}

// Parse an XMLTV document → { idToNames, progs }
function parseXMLTV(xml) {
  const idToNames = {};
  const chanRe = /<channel\b[^>]*\bid="([^"]+)"[^>]*>([\s\S]*?)<\/channel>/g;
  let m;
  while ((m = chanRe.exec(xml))) {
    const id = decodeEntities(m[1]);
    const names = [];
    const nameRe = /<display-name[^>]*>([\s\S]*?)<\/display-name>/g;
    let nm;
    while ((nm = nameRe.exec(m[2]))) {
      const v = decodeEntities(nm[1].replace(/<[^>]*>/g, '').trim());
      if (v) names.push(v);
    }
    idToNames[id] = names;
  }

  const progs = {};
  const progRe = /<programme\b([^>]*)>([\s\S]*?)<\/programme>/g;
  while ((m = progRe.exec(xml))) {
    const attrs = m[1];
    const start = (attrs.match(/\bstart="([^"]+)"/) || [])[1];
    const stop  = (attrs.match(/\bstop="([^"]+)"/)  || [])[1];
    const chan  = (attrs.match(/\bchannel="([^"]+)"/) || [])[1];
    if (!start || !chan) continue;
    const tm = m[2].match(/<title\b[^>]*>([\s\S]*?)<\/title>/);
    const title = tm ? decodeEntities(tm[1].replace(/<[^>]*>/g, '').trim()) : '';
    const cid = decodeEntities(chan);
    (progs[cid] || (progs[cid] = [])).push({
      start: xmltvToMs(start),
      stop:  stop ? xmltvToMs(stop) : null,
      title,
    });
  }
  for (const k in progs) progs[k].sort((a, b) => a.start - b.start);
  return { idToNames, progs };
}

// Given a channel's sorted programme list, derive { current, next }
function currentNext(arr) {
  if (!arr || !arr.length) return { current: null, next: null };
  const now = Date.now();
  for (let i = 0; i < arr.length; i++) {
    const p   = arr[i];
    const end = p.stop != null ? p.stop : (arr[i+1] ? arr[i+1].start : p.start);
    if (p.start <= now && now < end) {
      const np = arr[i+1];
      return {
        current: { title: p.title || '?', start: hhmmMs(p.start), end: hhmmMs(end) },
        next:    np ? { title: np.title || '?', start: hhmmMs(np.start) } : null,
      };
    }
  }
  const nx = arr.find(p => p.start > now);
  return { current: null, next: nx ? { title: nx.title || '?', start: hhmmMs(nx.start) } : null };
}

// ── XMLTV feed cache ──────────────────────────────────────────────────────────
let xmltvCache = null, xmltvCacheTs = 0;
const XMLTV_TTL = 3 * 60 * 60 * 1000; // 3 h

function mergeInto(merged, parsed) {
  for (const [id, names] of Object.entries(parsed.idToNames)) {
    merged.idToNames[id] = merged.idToNames[id]
      ? [...new Set([...merged.idToNames[id], ...names])] : names.slice();
  }
  for (const [id, arr] of Object.entries(parsed.progs)) {
    merged.progs[id] = (merged.progs[id] || []).concat(arr);
  }
}

async function getXMLTV() {
  const now = Date.now();
  if (xmltvCache && now - xmltvCacheTs < XMLTV_TTL) return xmltvCache;
  const merged = { idToNames: {}, progs: {} };
  let ok = 0;

  // (a) Local XMLTV file (e.g. epg.xml from sledovanitv.mjs) — most reliable.
  if (XMLTV_FILE) {
    const lp = path.join(DATA, XMLTV_FILE);
    if (fs.existsSync(lp)) {
      try {
        const xml = decodeXml(fs.readFileSync(lp), '');
        if (/<tv[\s>]/.test(xml)) {
          const parsed = parseXMLTV(xml); mergeInto(merged, parsed); ok++;
          console.log(`[epg] local ${XMLTV_FILE}: ${Object.keys(parsed.idToNames).length} channels`);
        } else console.log(`[epg] local ${XMLTV_FILE}: not XMLTV`);
      } catch (e) { console.log('[epg] local file failed: ' + e.message); }
    } else console.log(`[epg] local ${XMLTV_FILE}: not found (skipping)`);
  }

  // (b) Remote feed URL(s) — merge every one that responds with data.
  for (const u of XMLTV_URLS) {
    const got = await fetchFeed(u);
    if (!got) continue;
    const xml = decodeXml(got.buf, got.contentType);
    if (!/<tv[\s>]/.test(xml)) {
      console.log(`[epg] ${u}: not XMLTV (${got.buf.length}b, head: ${xml.slice(0,80).replace(/\s+/g,' ')})`);
      continue;
    }
    const parsed = parseXMLTV(xml); mergeInto(merged, parsed); ok++;
    console.log(`[epg] XMLTV ${u}: ${Object.keys(parsed.idToNames).length} channels, ${Object.values(parsed.progs).reduce((a, b) => a + b.length, 0)} programmes`);
  }

  if (!ok) return null;
  // dedupe + sort merged programmes per channel
  for (const id in merged.progs) {
    const seen = new Set();
    merged.progs[id] = merged.progs[id]
      .filter(p => { const k = p.start + '|' + p.title; if (seen.has(k)) return false; seen.add(k); return true; })
      .sort((a, b) => a.start - b.start);
  }
  console.log(`[epg] merged ${ok} source(s): ${Object.keys(merged.idToNames).length} channels total`);
  xmltvCache = merged; xmltvCacheTs = now;
  return merged;
}

// ── ceskatelevize.cz schedule API (ČT overlay) ────────────────────────────────
function fetchJSON(reqUrl, referer) {
  return new Promise(resolve => {
    fetchUrl(reqUrl, { 'Referer': referer, 'Accept': 'application/json, */*' }, proxyRes => {
      let body = ''; proxyRes.setEncoding('utf8');
      proxyRes.on('data', c => body += c);
      proxyRes.on('end', () => {
        try { resolve(JSON.parse(body)); }
        catch { resolve(null); }
      });
    }, () => resolve(null));
  });
}
function parseStopaz(s) {
  if (!s || typeof s !== 'string') return 0;
  const [m, sec] = s.split(':').map(Number);
  return (m || 0) * 60 + (sec || 0);
}
function parseScheduleTime(datum, cas) {
  const mo     = parseInt(datum.split('-')[1], 10);
  const offset = (mo >= 4 && mo <= 10) ? '+02:00' : '+01:00';
  return new Date(`${datum}T${cas}:00${offset}`).getTime() / 1000;
}
function hhmmSec(unixSec) {
  const d = new Date(unixSec * 1000);
  return String(d.getHours()).padStart(2,'0') + ':' + String(d.getMinutes()).padStart(2,'0');
}
function pickCurrentNextFromSchedule(porady) {
  if (!Array.isArray(porady) || !porady.length) return { current: null, next: null };
  const now = Date.now() / 1000;
  for (let i = 0; i < porady.length; i++) {
    const p     = porady[i];
    const start = parseScheduleTime(p.datum, p.cas);
    const end   = start + parseStopaz(p.stopaz);
    if (start <= now && now < end) {
      const np = porady[i + 1];
      return {
        current: { title: p.nazvy?.nazev || '?', start: p.cas, end: hhmmSec(end) },
        next:    np ? { title: np.nazvy?.nazev || '?', start: np.cas } : null,
      };
    }
  }
  const nx = porady.find(p => parseScheduleTime(p.datum, p.cas) > now);
  return { current: null, next: nx ? { title: nx.nazvy?.nazev || '?', start: nx.cas } : null };
}
function ctDateStr(d) {
  return d.getDate().toString().padStart(2,'0') + '.' +
         (d.getMonth() + 1).toString().padStart(2,'0') + '.' +
         d.getFullYear();
}
function fetchSchedule(ch, dateStr) {
  return fetchJSON(
    `https://www.ceskatelevize.cz/services-old/programme/xml/schedule.php?user=test&date=${dateStr}&channel=${ch}&json=1`,
    'https://www.ceskatelevize.cz/'
  );
}
// Returns { <normKey>: {current, next} } for ČT channels that have a current programme.
async function buildCTEpg() {
  const now = new Date(), todayStr = ctDateStr(now), result = {};
  // Fetch all ČT channels in parallel (was sequential — 4× slower).
  await Promise.all([['ct1','ct1'],['ct2','ct2'],['ct24','ct24'],['ctsport','ct4']].map(async ([key, ch]) => {
    const raw = await fetchSchedule(ch, todayStr);
    let r = { current: null, next: null };
    if (raw?.porad) {
      r = pickCurrentNextFromSchedule(raw.porad);
      if (!r.current && raw.porad.length > 0) {
        const firstStart = parseScheduleTime(raw.porad[0].datum, raw.porad[0].cas);
        if (Date.now() / 1000 < firstStart) {
          const yesterday = new Date(now.getTime() - 86400000);
          const rawY = await fetchSchedule(ch, ctDateStr(yesterday));
          if (rawY?.porad) r = pickCurrentNextFromSchedule(rawY.porad);
        }
      }
    }
    if (r.current) result[key] = r;
  }));
  return result;
}

// ── Merge both sources → { <normName>: {current, next} } ──────────────────────
async function buildEPG() {
  const result = {};
  // 1) XMLTV feed → every channel, keyed by each normalized display-name
  const x = await getXMLTV();
  if (x) {
    for (const [id, names] of Object.entries(x.idToNames)) {
      const cn = currentNext(x.progs[id]);
      if (!cn.current && !cn.next) continue;
      for (const n of names) {
        const k = epgNorm(n);
        if (k && !result[k]) result[k] = cn;
      }
      const ik = epgNorm(id);
      if (ik && !result[ik]) result[ik] = cn;
    }
  }
  // 2) ceskatelevize.cz fallback — fills ČT channels only where the XMLTV feed
  //    didn't provide data, so ČT EPG keeps working even if the feed is down.
  try {
    const ct = await buildCTEpg();
    for (const [k, v] of Object.entries(ct)) if (!result[k]) result[k] = v;
  } catch (e) { console.log('[epg] CT fallback failed: ' + e.message); }
  return result;
}

let epgCache = null, epgCacheTs = 0, epgBuilding = null;
const EPG_TTL = 5 * 60 * 1000;

// ══════════════════════════════════════════════════════════════════════════════
//  LIVE STATUS  (Twitch / YouTube)
// ══════════════════════════════════════════════════════════════════════════════
// Public Twitch web client-id — read-only, used by many open-source tools to ask
// "is this channel live?" via the GraphQL endpoint. No account/secret needed.
const TWITCH_WEB_CLIENT_ID = 'kimne78kx3ncx6brgo4mv6wki5h1ko';
const DESKTOP_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

function twitchLive(login) {
  return new Promise(resolve => {
    const clean = String(login || '').replace(/[^A-Za-z0-9_]/g, '');
    if (!clean) { resolve(false); return; }
    const body = JSON.stringify({ query: `query{user(login:"${clean}"){stream{id}}}` });
    const req = https.request({
      hostname: 'gql.twitch.tv', path: '/gql', method: 'POST', timeout: 10000,
      headers: { 'Client-ID': TWITCH_WEB_CLIENT_ID, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
    }, r => {
      let d = ''; r.on('data', c => d += c);
      r.on('end', () => { try { const j = JSON.parse(d); resolve(!!(j.data && j.data.user && j.data.user.stream)); } catch { resolve(false); } });
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => { req.destroy(); resolve(false); });
    req.write(body); req.end();
  });
}

async function youtubeLive(sub, ref) {
  const r = String(ref || '');
  if (!r) return false;
  const u = sub === 'channel'
    ? `https://www.youtube.com/channel/${encodeURIComponent(r)}/live`
    : `https://www.youtube.com/watch?v=${encodeURIComponent(r)}`;
  try {
    const got = await httpGet(u, { 'User-Agent': DESKTOP_UA, 'Accept-Language': 'en-US,en;q=0.9' });
    const html = got.buf.toString('utf8');
    // A live watch page carries "isLive":true together with an HLS manifest.
    return /"isLive"\s*:\s*true/.test(html) && /hlsManifestUrl/.test(html);
  } catch { return false; }
}

// Resolve a YouTube @handle / /c/ / /user/ URL to its UC… channelId.
async function ytResolveChannelId(pageUrl) {
  try {
    const got = await httpGet(pageUrl, { 'User-Agent': DESKTOP_UA, 'Accept-Language': 'en-US,en;q=0.9' });
    const html = got.buf.toString('utf8');
    const m = html.match(/"(?:channelId|externalId)"\s*:\s*"(UC[\w-]{20,})"/)
          || html.match(/channel\/(UC[\w-]{20,})/);
    return m ? m[1] : null;
  } catch { return null; }
}

// The owner's computer only (it has the .me-key file): the ČSFD ratings also go to iptv.4xs.dev, for the hosted
// player and epg.4xs.dev (worker.js). Without .me-key nothing leaves this computer.
function shareCsfd(body) {
  let key; try { key = fs.readFileSync(path.join(DATA, '.me-key'), 'utf8').trim(); } catch {}
  if (!key) return;
  const fail = m => console.log('[csfd] not shared with iptv.4xs.dev/me: ' + m);
  const r = https.request('https://iptv.4xs.dev/me/csfd', { method: 'POST', headers: { Cookie: 'iptv_me=' + key, 'Content-Type': 'application/json' }, timeout: 15000 },
    res => { res.resume(); if (res.statusCode !== 200) fail('HTTP ' + res.statusCode); });
  r.on('error', e => fail(e.message)); r.on('timeout', () => r.destroy(new Error('timeout'))); r.end(body);
}

// ── CORS + MIME ─────────────────────────────────────────────────────────────
// Access-Control-Allow-Origin is not here on purpose: the request handler adds it only for this app's own pages.
const OWN_HOSTS  = [`localhost:${PORT}`, `127.0.0.1:${PORT}`];
// the local page, and the 4XS IPTV extension (fixed ID, see build-extension.js; Chrome / Edge / Brave / Comet name the scheme differently)
const OWN_ORIGIN = new RegExp(`^(http://(localhost|127\\.0\\.0\\.1):${PORT}|[a-z]+-extension://lloieolofdloeibgdgkjmgomdhhcdkef)$`);
const PAGES      = ['/', '/index.html', '/csfd-bookmark.html'];
// the only files served from this folder — never config.json, .me-key or anything else that happens to lie here
const STATIC     = ['/index.html', '/channels.example.js', '/channels.js', '/csfd-bookmark.html', '/.watch-key'];
const CORS = {
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': '*',
};
const MIME = { '.html':'text/html; charset=utf-8', '.js':'text/javascript', '.css':'text/css', '.ico':'image/x-icon', '.m3u':'audio/x-mpegurl; charset=utf-8', '.xml':'application/xml; charset=utf-8' };

// ── /tx/<id>/<file> – serve transcoded HLS files ────────────────────────────
function serveTx(parsed, res) {
  const parts = parsed.pathname.split('/').filter(Boolean);
  const id    = parts[1];
  const file  = parts[2];
  if (!id || !file) { res.writeHead(400, CORS); res.end('Bad tx path'); return; }
  touchJob(id);
  const job = txJobs.get(id);
  if (!job) { res.writeHead(503, CORS); res.end('Transcode job not running'); return; }
  const filePath = path.join(job.dir, file);

  if (file.endsWith('.m3u8')) {
    try {
      let content = fs.readFileSync(filePath, 'utf8');
      content = content.split('\n').map(line => {
        const t = line.trim();
        if (t && !t.startsWith('#') && t.endsWith('.ts')) return `/tx/${id}/${t}`;
        return line;
      }).join('\n');
      res.writeHead(200, { ...CORS, 'Content-Type': 'application/vnd.apple.mpegurl', 'Cache-Control': 'no-cache' });
      res.end(content);
    } catch { res.writeHead(503, CORS); res.end('Manifest not ready yet'); }
    return;
  }

  if (file.endsWith('.ts')) {
    fs.readFile(filePath, (err, data) => {
      if (err) { res.writeHead(404, CORS); res.end('Segment not found'); return; }
      res.writeHead(200, { ...CORS, 'Content-Type': 'video/mp2t', 'Cache-Control': 'max-age=60' });
      res.end(data);
    });
    return;
  }

  res.writeHead(404, CORS); res.end('Unknown tx file');
}

// ── Main HTTP server ─────────────────────────────────────────────────────────
const server = http.createServer(async (req, res) => {
  const parsed = url.parse(req.url, true);

  // Only this computer's own pages may use the server — a website open in the browser must not read files here
  // or reach the home network through /proxy.
  //  · the Host must be ours (stops DNS rebinding)
  //  · a foreign Origin or cross-site request is refused, except /ping and /csfd (they check their callers below)
  //    and plain navigation to a page ("Switch to local" on iptv.4xs.dev, the ČSFD bookmark's fallback)
  if (!OWN_HOSTS.includes(req.headers.host)) { res.writeHead(403); res.end(); return; }
  const origin = req.headers.origin, own = OWN_ORIGIN.test(origin || '');
  if (own) { res.setHeader('Access-Control-Allow-Origin', origin); res.setHeader('Vary', 'Origin'); }
  const foreign = !own && (origin || req.headers['sec-fetch-site'] === 'cross-site');
  const pageNav = req.headers['sec-fetch-mode'] === 'navigate' && PAGES.includes(parsed.pathname);
  if (foreign && !pageNav && parsed.pathname !== '/ping' && parsed.pathname !== '/csfd') { res.writeHead(403); res.end(); return; }

  // /ping — lets iptv.4xs.dev (open on this same computer) see that the free local app is running and offer to switch.
  // Answers only that page; Access-Control-Allow-Private-Network is what browsers ask before a public site may call localhost.
  if (parsed.pathname === '/ping') {
    const ok = req.headers.origin === 'https://iptv.4xs.dev';
    res.writeHead(req.method === 'OPTIONS' ? 204 : 200, ok ? { 'Access-Control-Allow-Origin': 'https://iptv.4xs.dev', 'Access-Control-Allow-Private-Network': 'true', 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } : {});
    res.end(req.method === 'OPTIONS' || !ok ? '' : JSON.stringify({ app: '4xs-iptv' })); return;
  }
  // /csfd — ČSFD TV tips. POST only from the "ČSFD tips → 4XS IPTV" bookmark clicked on csfd.cz in your own
  // browser (ČSFD blocks automated fetching, so nothing here ever contacts csfd.cz). GET → saved csfd.json for the guide.
  if (parsed.pathname === '/csfd') {
    const fromCsfd = req.headers.origin === 'https://www.csfd.cz' || req.headers.origin === `http://localhost:${PORT}`;   // localhost: csfd-bookmark.html fallback
    const h = fromCsfd ? { 'Access-Control-Allow-Origin': req.headers.origin, 'Access-Control-Allow-Private-Network': 'true', 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type' } : {};
    const f = path.join(DATA, 'csfd.json');
    if (req.method === 'OPTIONS') { res.writeHead(204, h); res.end(); return; }
    if (req.method === 'POST') {
      if (!fromCsfd) { res.writeHead(403); res.end(); return; }
      let body = ''; req.setEncoding('utf8');
      req.on('data', c => { body += c; if (body.length > 900000) req.destroy(); });
      req.on('end', () => {
        try {
          const j = JSON.parse(body);
          const tips = (Array.isArray(j.tips) ? j.tips : []).slice(0, 1000).map(t => ({ s: +t.s, e: +t.e, t: String(t.t).slice(0, 120), y: String(t.y || '').slice(0, 4), c: String(t.c || '').slice(0, 40), r: ['red', 'blue', 'grey', 'gray'].includes(t.r) ? t.r : '', u: String(t.u || '').slice(0, 160), g: String(t.g || '').slice(0, 100), d: String(t.d || '').slice(0, 900) })).filter(t => t.s && t.t);
          // ČSFD % per film page, kept between clicks so the bookmark only looks up films it hasn't seen in 2 weeks
          let films = {}; try { films = JSON.parse(fs.readFileSync(f, 'utf8')).films || {}; } catch {}
          for (const [u, p] of Object.entries(j.films || {})) if (/^\/film\//.test(u) && +p >= 0 && +p <= 100) films[u.slice(0, 160)] = { p: +p, at: Date.now() };
          for (const u of Object.keys(films)) if (Date.now() - films[u].at > 60 * 86400e3) delete films[u];
          const saved = JSON.stringify({ at: Date.now(), tips, films });
          fs.writeFileSync(f, saved); shareCsfd(saved);
          res.writeHead(200, { ...h, 'Content-Type': 'application/json' }); res.end(JSON.stringify({ ok: true, n: tips.length }));
        } catch { res.writeHead(400, h); res.end(); }
      });
      return;
    }
    fs.readFile(f, (err, data) => { res.writeHead(200, { ...h, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(err ? '{"tips":[],"films":{}}' : data); });
    return;
  }
  if (req.method === 'OPTIONS') { res.writeHead(204, CORS); res.end(); return; }

  if (parsed.pathname.startsWith('/tx/')) { serveTx(parsed, res); return; }

  // PUT /watch.m3u – the app's "Download watch.m3u" saves the playlist here; watch-server.js serves it
  // as https://watch.4xs.dev/<key>/watch.m3u so the watch app can load it by URL.
  if (parsed.pathname === '/watch.m3u' && req.method === 'PUT') {
    let body = ''; req.setEncoding('utf8');
    req.on('data', c => { body += c; if (body.length > 2e6) req.destroy(); });
    req.on('end', () => { fs.writeFileSync(path.join(DATA, 'watch.m3u'), body); res.writeHead(204, CORS); res.end(); });
    return;
  }

  // ── Recordings (local app only): /rec list/add/delete, /rec/files/<id>/… playback ──
  if (parsed.pathname === '/rec' || parsed.pathname.startsWith('/rec/')) { recRoute(req, res, parsed); return; }

  // /rawproxy?url=... – plain proxy for FFmpeg
  if (parsed.pathname === '/rawproxy') {
    const rawUrl = parsed.query.url;
    if (!rawUrl) { res.writeHead(400, CORS); res.end('Missing ?url='); return; }
    let targetUrl;
    try { targetUrl = decodeURIComponent(rawUrl); }
    catch { res.writeHead(400, CORS); res.end('Bad encoding'); return; }

    fetchUrl(targetUrl, sledovanitvExtraHeaders(targetUrl), (proxyRes) => {
      const ct    = (proxyRes.headers['content-type'] || '').toLowerCase();
      const ext   = targetUrl.split('?')[0].split('.').pop().toLowerCase();
      const isM3U8 = ['m3u8','m3u8s','m3u'].includes(ext) || ct.includes('mpegurl');

      if (isM3U8) {
        let body = ''; proxyRes.setEncoding('utf8');
        proxyRes.on('data', c => { body += c; });
        proxyRes.on('end', () => {
          res.writeHead(200, { ...CORS, 'Content-Type': 'application/vnd.apple.mpegurl', 'Cache-Control': 'no-cache' });
          res.end(rewriteM3U8ForFFmpeg(body, targetUrl));
        });
      } else {
        const outH = { ...CORS, 'Content-Type': ct || 'video/mp2t' };
        if (proxyRes.headers['content-length']) outH['Content-Length'] = proxyRes.headers['content-length'];
        res.writeHead(proxyRes.statusCode || 200, outH);
        proxyRes.pipe(res);
      }
    }, err => {
      if (err.name === 'AbortError') return;
      if (!res.headersSent) { res.writeHead(502, CORS); res.end('rawproxy error: ' + err.message); }
    }, 0, gone(res));
    return;
  }

  // Stream Deck (4XS IPTV Deck plugin): /deck/channels → [{num, n}] from channels.js; /deck/mjpeg?num=N → that
  // channel as MJPEG (ffmpeg, small and few fps — the deck shows 15 tiny keys), &audio=1 adds the sound on the Mac's
  // speakers. ffmpeg stops when the deck hangs up.
  // /channels.json — the whole channel list (channels.js) for the 4XS IPTV Chrome extension on this Mac,
  // which then plays them through /proxy here (HEVC transcode, ČT/Prima quirks) instead of only its public list.
  if (parsed.pathname === '/channels.json') {
    res.writeHead(200, { ...CORS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(allChannels())); return;
  }
  if (parsed.pathname === '/deck/channels') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(deckChannels().map((c, i) => ({ num: i + 1, n: c.n, u: c.u })))); return;
  }
  // Stream Deck guide: what the browser is watching (POST /now from the local page), a channel's schedule with REC state
  if (parsed.pathname === '/now' && req.method === 'POST') {
    let b = ''; req.setEncoding('utf8'); req.on('data', c => { b += c; if (b.length > 4000) req.destroy(); });
    req.on('end', () => { try { const j = JSON.parse(b); if (/^https?:\/\//.test(j.u)) nowWatching = { u: j.u, at: Date.now() }; } catch {} res.writeHead(204); res.end(); });
    return;
  }
  // circled programmes + light / dark, sent by the page (they live in the browser) → the deck shows the same
  if (parsed.pathname === '/deck/state' && req.method === 'POST') {
    let b = ''; req.setEncoding('utf8'); req.on('data', c => { b += c; if (b.length > 100000) req.destroy(); });
    req.on('end', () => {
      try {
        const j = JSON.parse(b);
        if (typeof j.dark === 'boolean') deckState.dark = j.dark;
        if (Array.isArray(j.circ)) deckState.circ = j.circ.filter(q => q && q.k && q.t && q.s > 0).slice(-500).map(q => ({ k: String(q.k), s: +q.s, t: String(q.t) }));
        deckState.v = Date.now(); fs.writeFileSync(DECK_STATE, JSON.stringify(deckState));
      } catch {}
      res.writeHead(204); res.end();
    });
    return;
  }
  if (parsed.pathname === '/deck/now') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify({ ...nowWatching, dark: deckState.dark, v: deckState.v })); return;
  }
  if (parsed.pathname === '/deck/guide') {
    const ch = deckChannels()[(+parsed.query.num || 1) - 1];
    if (!ch) { res.writeHead(404); res.end(); return; }
    deckSchedule(ch).then(list => {
      const now = Date.now() / 1000;
      const out = list.filter(p => p[1] > now).slice(0, 14).map(p => deckProg(ch, p));
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify({ n: ch.n, u: ch.u, list: out }));
    });
    return;
  }
  // Stream Deck "tonight's best": rated films (70+ min, so no series) still to start in the next 6 h on any channel, best first (one per title)
  if (parsed.pathname === '/deck/best') {
    const chans = deckChannels(), now = Date.now() / 1000;
    Promise.all(chans.map((ch, i) => deckSchedule(ch).then(l => l.filter(p => p[3] && p[4] && p[0] > now && p[0] < now + 6 * 3600 && p[1] - p[0] >= 70 * 60
      && deckEpg && deckEpg.films && deckEpg.films[p[4]]).map(p => ({ ...deckProg(ch, p), num: i + 1, n: ch.n }))))).then(all => {
      const seen = new Set(), out = all.flat().sort((a, b) => b.r - a.r || a.s - b.s).filter(p => !seen.has(p.t) && seen.add(p.t)).slice(0, 24);
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(out));
    });
    return;
  }
  if (parsed.pathname === '/deck/mjpeg') {
    const list = deckChannels(), ch = list[(+parsed.query.num || 1) - 1];
    if (!ch || !FFMPEG) { res.writeHead(404); res.end(); return; }
    const fps = Math.min(15, Math.max(1, +parsed.query.fps || 8));
    // -re: read at the stream's own pace — without it ffmpeg bursts a whole segment at once, then freezes until the next
    const ff = spawn(FFMPEG, ['-loglevel', 'error', '-fflags', '+discardcorrupt', '-re',
      '-i', `http://localhost:${PORT}/rawproxy?url=` + encodeURIComponent(ch.u),
      '-map', '0:v:0', '-an', '-vf', `fps=${fps},scale=640:-2`, '-q:v', '6', '-f', 'mpjpeg', 'pipe:1',
      // &audio=1: the same ffmpeg plays the channel's sound on this Mac's speakers, in step with the picture
      ...(parsed.query.audio === '1' && process.platform === 'darwin' ? ['-map', '0:a:0?', '-f', 'audiotoolbox', '-'] : [])]);   // audiotoolbox = macOS only
    res.writeHead(200, { 'Content-Type': 'multipart/x-mixed-replace; boundary=ffmpeg', 'Cache-Control': 'no-store' });
    ff.stdout.pipe(res);
    ff.on('close', () => res.end());
    req.on('close', () => ff.kill('SIGKILL'));
    return;
  }

  // POST /hb – once a minute from the player: channels on screen → watch minutes in the usage report
  if (parsed.pathname === '/hb' && req.method === 'POST') {
    let b = ''; req.setEncoding('utf8'); req.on('data', c => { b += c; if (b.length > 4000) req.destroy(); });
    req.on('end', () => { try { countWatch(JSON.parse(b).ch, /^(::1|127\.|::ffff:127\.)/.test(req.socket.remoteAddress || '') ? HOST : devOf(req.headers['user-agent'])); } catch {} res.writeHead(204, CORS); res.end(); });
    return;
  }

  // /proxy?url=... – proxy + optional HEVC detection/launch
  if (parsed.pathname === '/proxy') {
    countUse();
    const rawUrl = parsed.query.url;
    if (!rawUrl) { res.writeHead(400, CORS); res.end('Missing ?url='); return; }
    let targetUrl;
    try { targetUrl = decodeURIComponent(rawUrl); }
    catch { res.writeHead(400, CORS); res.end('Bad encoding'); return; }

    const fwdHeaders = { ...sledovanitvExtraHeaders(targetUrl) };
    if (req.headers.range) fwdHeaders['Range'] = req.headers.range;

    fetchUrl(targetUrl, fwdHeaders, async (proxyRes) => {
      const ct    = (proxyRes.headers['content-type'] || '').toLowerCase();
      const ext   = targetUrl.split('?')[0].split('.').pop().toLowerCase();
      const isM3U8 = ['m3u8','m3u8s','m3u'].includes(ext) ||
                     ct.includes('mpegurl') || ct.includes('x-mpegurl');

      if (isM3U8) {
        let body = ''; proxyRes.setEncoding('utf8');
        proxyRes.on('data', c => { body += c; });
        proxyRes.on('end', async () => {
          // tx=0: the browser decodes HEVC itself (multiview tiles) — pass through, no ffmpeg.
          const noTx = parsed.query.tx === '0';
          if (!noTx && detectHEVC(body, targetUrl) && FFMPEG) {
            try {
              const id = await getOrStartJob(targetUrl);
              const manifest = [
                '#EXTM3U',
                '#EXT-X-VERSION:3',
                `#EXT-X-STREAM-INF:BANDWIDTH=2000000,CODECS="avc1.42c01f,mp4a.40.2"`,
                `/tx/${id}/stream.m3u8`,
              ].join('\n');
              res.writeHead(200, { ...CORS, 'Content-Type': 'application/vnd.apple.mpegurl', 'Cache-Control': 'no-cache' });
              res.end(manifest);
            } catch(e) {
              console.error('Transcode start failed:', e.message);
              res.writeHead(503, CORS); res.end('Transcode failed: ' + e.message);
            }
          } else {
            res.writeHead(200, { ...CORS, 'Content-Type': 'application/vnd.apple.mpegurl', 'Cache-Control': 'no-cache' });
            res.end(rewriteM3U8(body, targetUrl, noTx ? '&tx=0' : ''));
          }
        });
        return;
      }

      const outH = { ...CORS, 'Content-Type': ct || 'video/mp2t' };
      if (proxyRes.headers['content-length']) outH['Content-Length'] = proxyRes.headers['content-length'];
      if (proxyRes.headers['content-range'])  outH['Content-Range']  = proxyRes.headers['content-range'];
      if (proxyRes.headers['accept-ranges'])  outH['Accept-Ranges']  = proxyRes.headers['accept-ranges'];
      res.writeHead(proxyRes.statusCode || 200, outH);
      proxyRes.pipe(res);
    }, err => {
      if (err.name === 'AbortError') return;
      console.error('Upstream:', err.message, targetUrl.slice(0,80));
      if (!res.headersSent) { res.writeHead(502, CORS); res.end('Upstream error: ' + err.message); }
    }, 0, gone(res));
    return;
  }

  // /epg/channels – debug: list every channel in the XMLTV feed + match key
  if (parsed.pathname === '/epg/channels') {
    const x = await getXMLTV();
    const lines = [];
    if (!x) {
      lines.push('No XMLTV feed loaded. URLs tried:\n  ' + XMLTV_URLS.join('\n  '));
    } else {
      lines.push(`Feed channels: ${Object.keys(x.idToNames).length}   (URLs: ${XMLTV_URLS.join(', ')})`);
      lines.push('display-name(s)  |  [id]  |  norm-key  |  #programmes');
      lines.push('─'.repeat(80));
      for (const [id, names] of Object.entries(x.idToNames)) {
        const n = x.progs[id]?.length || 0;
        lines.push(`${(names.join(' / ') || '(no name)')}  |  [${id}]  |  ${epgNorm(names[0] || id)}  |  ${n}`);
      }
    }
    res.writeHead(200, { ...CORS, 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(lines.sort().join('\n'));
    return;
  }

  // /livecheck?kind=twitch|youtube&sub=video|channel&ref=… – is this stream live?
  if (parsed.pathname === '/livecheck') {
    const { kind, sub, ref } = parsed.query;
    let live = false;
    try {
      if (kind === 'twitch')       live = await twitchLive(ref);
      else if (kind === 'youtube') live = await youtubeLive(sub, ref);
    } catch (e) { console.log('[live] check failed: ' + e.message); }
    res.writeHead(200, { ...CORS, 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' });
    res.end(JSON.stringify({ live }));
    return;
  }

  // /yt-resolve?url=… – turn a YouTube @handle / /c/ / /user/ URL into a UC… id
  if (parsed.pathname === '/yt-resolve') {
    let target = '';
    try { target = decodeURIComponent(parsed.query.url || ''); } catch {}
    const channelId = target ? await ytResolveChannelId(target) : null;
    res.writeHead(200, { ...CORS, 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' });
    res.end(JSON.stringify({ channelId }));
    return;
  }

  // /epg – current + next programme for every channel (5 min cache)
  if (parsed.pathname === '/epg') {
    const now = Date.now();
    if (now - epgCacheTs > EPG_TTL && !epgBuilding) {
      epgBuilding = buildEPG()
        .then(d => { epgCache = d; epgCacheTs = Date.now(); })
        .catch(e => console.error('[epg] build failed (keeping stale cache):', e.message))
        .finally(() => { epgBuilding = null; });
      // First ever request: wait for the build; later requests get stale data instantly.
      if (!epgCache) await epgBuilding;
    }
    res.writeHead(200, { ...CORS, 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' });
    res.end(JSON.stringify(epgCache || {}));
    return;
  }

  // Static files
  const safePath = parsed.pathname === '/' ? '/index.html' : parsed.pathname;
  if (!STATIC.includes(safePath)) { res.writeHead(404); res.end('Not found'); return; }
  const filePath = path.join(__dirname, safePath);
  fs.readFile(filePath, (err, data) => {
    if (err) { res.writeHead(404); res.end('Not found'); return; }
    const ext = path.extname(filePath);
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', ...CORS });
    res.end(data);
  });
});

// Channel list for the Stream Deck: channels.js (else channels.example.js), HLS only — no YouTube / Twitch.
function deckChannels() { return allChannels().filter(c => /\.m3u8?s?(\?|$)/i.test(c.u)); }
function allChannels() {
  for (const f of ['channels.js', 'channels.example.js']) {
    try {
      const list = require('vm').runInNewContext(fs.readFileSync(path.join(__dirname, f), 'utf8') + ';BASE_CHANNELS', {});
      if (Array.isArray(list) && list.length) return list;
    } catch {}
  }
  return [];
}

// ── Usage report (on unless "reportAs": false): today's stream requests (all free — straight from the broadcasters),
// minutes, channel names and device types go to Pavel's Mac every 10 min, shown on the iptv.4xs.dev invite page.
const use = { day: '', n: 0, min: 0, ch: {}, dev: {}, hr: {} };   // hr: { 'HH' (UTC): { device: minutes } }
const devOf = ua => { ua = String(ua || '');   // device type from the User-Agent — no model: browsers don't send one
  const w = ua.match(/\b(Watch\d+,\d+)\b/); if (w || /Apple ?Watch|watchOS|\(Watch;/i.test(ua)) return w ? 'Apple Watch ' + w[1] : 'Apple Watch';
  if (/iPhone/.test(ua)) return 'iPhone'; if (/iPad/.test(ua)) return 'iPad';
  if (/Android/.test(ua)) return /Mobile/.test(ua) ? 'Android phone' : 'Android tablet';
  if (/Windows/.test(ua)) return 'Windows'; if (/Macintosh|Mac OS X/.test(ua)) return 'Mac'; if (/CrOS/.test(ua)) return 'Chromebook';
  if (/Linux/.test(ua)) return 'Linux'; return /AppleCoreMedia/.test(ua) ? 'Apple device' : 'Other'; };
// this computer's own model for minutes watched on it (browsers can't tell): "Mac mini · Apple M4", "Windows PC", …
let HOST = process.platform === 'win32' ? 'Windows PC' : process.platform === 'darwin' ? 'Mac' : 'Linux';
if (process.platform === 'darwin') require('child_process').execFile('system_profiler', ['SPHardwareDataType', '-json'], { timeout: 15000 }, (e, out) => {
  try { const h = JSON.parse(out).SPHardwareDataType[0]; HOST = [h.machine_name, h.chip_type || h.cpu_type].filter(Boolean).join(' · ') || HOST; } catch {}
});
// today's counters survive a restart / update (kept in DATA; a new day starts from zero)
const USE_FILE = path.join(DATA, '.usage-today.json');
try { const u = JSON.parse(fs.readFileSync(USE_FILE, 'utf8')); if (u.day === new Date().toISOString().slice(0, 10)) Object.assign(use, u); } catch {}
let useSaveT = null;
const saveUse = () => { if (!useSaveT) useSaveT = setTimeout(() => { useSaveT = null; fs.writeFile(USE_FILE, JSON.stringify(use), () => {}); }, 10000); };
// stopping (Ctrl+C, update, restart) writes them right away instead of within 10 s
for (const sig of ['SIGINT', 'SIGTERM']) process.once(sig, () => { try { fs.writeFileSync(USE_FILE, JSON.stringify(use)); } catch {} process.exit(0); });
function useDay() { const d = new Date().toISOString().slice(0, 10); if (use.day !== d) Object.assign(use, { day: d, n: 0, min: 0, ch: {}, dev: {}, hr: {} }); }
function countUse() { useDay(); use.n++; saveUse(); }
function countWatch(ch, dev) {
  useDay(); ch = (Array.isArray(ch) ? ch : []).slice(0, 18).map(s => String(s).slice(0, 60)); if (!ch.length) return;
  use.min++; use.dev[dev] = (use.dev[dev] || 0) + 1; use.hr ??= {}; const hh = (use.hr[new Date().toISOString().slice(11, 13)] ??= {}); hh[dev] = (hh[dev] || 0) + 1; saveUse(); for (const c of ch) use.ch[c] = (use.ch[c] || 0) + 1;
}
// No "reportAs" → automatic: this computer's model (the city is added on Pavel's side from Cloudflare) and a random
// install id so two identical laptops stay apart. "reportAs": false switches reporting off; a name replaces the model.
const REPORT_ID = (() => { const f = path.join(DATA, '.report-id');
  try { return fs.readFileSync(f, 'utf8').trim(); } catch {}
  const id = require('crypto').randomBytes(6).toString('hex'); try { fs.writeFileSync(f, id); } catch {} return id; })();
function reportUse() {
  if (CFG.reportAs === false || !(use.n || use.min)) return;
  const named = typeof CFG.reportAs === 'string' && CFG.reportAs.trim();
  const top = Object.fromEntries(Object.entries(use.ch).sort((a, b) => b[1] - a[1]).slice(0, 40));
  const body = JSON.stringify({ name: String(named || HOST).slice(0, 40), auto: !named, id: REPORT_ID, day: use.day, requests: use.n, minutes: use.min, ch: top, dev: use.dev, hr: use.hr });
  const r = https.request(CFG.reportUrl || 'https://watch.4xs.dev/report', { method: 'POST', headers: { 'Content-Type': 'application/json' }, timeout: 10000 }, res => res.resume());
  r.on('error', () => {}); r.on('timeout', () => r.destroy()); r.end(body);
}
setInterval(reportUse, 600000); setTimeout(reportUse, 60000);

server.listen(PORT, '127.0.0.1', () => {
  console.log('\n📺  4XS IPTV ready');
  console.log(`\n   → \x1b[1;36mhttp://localhost:${PORT}\x1b[0m`);
  console.log(`   EPG feed: ${XMLTV_URLS.join(', ')}`);
  console.log(`   Debug:    http://localhost:${PORT}/epg/channels\n`);
  console.log('   Ctrl+C to stop.\n');
});

// ══════════════════════════════════════════════════════════════════════════════
//  RECORDINGS — films picked in the TV guide, recorded by this Mac as HLS (H.264) for the local app.
//  Folder: config.json "recordDir" (e.g. a QNAP share mounted on the Mac), default ~/Movies/4XS IPTV Recordings (~/Videos on Windows and Linux).
// ══════════════════════════════════════════════════════════════════════════════
const REC_DIR = CFG.recordDir || path.join(os.homedir(), process.platform === 'darwin' ? 'Movies' : 'Videos', '4XS IPTV Recordings');
// Stop a recording so ffmpeg finishes its last segment: SIGINT on Mac; on Windows a signal kills it outright, 'q' ends it cleanly
const recStop = ff => { if (WIN) { try { ff.stdin.write('q'); } catch {} } else ff.kill('SIGINT'); };
const REC_DB = path.join(REC_DIR, 'recordings.json');
const PRE = 900, POST = 300;            // start 15 min early (channels often start films before the guide says), keep going 5 min after the guide's end
const recProcs = new Map();
let recs = [];
try { fs.mkdirSync(REC_DIR, { recursive: true }); recs = JSON.parse(fs.readFileSync(REC_DB, 'utf8')); } catch {}
const recSave = () => { try { fs.writeFileSync(REC_DB, JSON.stringify(recs, null, 1)); } catch (e) { console.warn('[rec] save failed:', e.message); } };
const recDir = r => path.join(REC_DIR, r.id);
// a finished recording's size no longer changes: measured once, kept (r.bytes), instead of a stat of every segment on each list
function recSize(r) {
  if (r.state === 'done' && r.bytes) return r.bytes;
  let n = 0; try { n = fs.readdirSync(recDir(r)).reduce((a, f) => a + fs.statSync(path.join(recDir(r), f)).size, 0); } catch {}
  if (r.state === 'done') r.bytes = n;
  return n;
}

function recStart(r) {
  const now = Date.now() / 1000, secs = Math.round(r.end + POST - now);
  if (secs < 30 || !FFMPEG) return;
  fs.mkdirSync(recDir(r), { recursive: true });
  // append_list: after a restart of this server the same recording carries on in the same playlist
  const ff = spawn(FFMPEG, ['-loglevel', 'warning', '-fflags', '+genpts+discardcorrupt',
    '-reconnect', '1', '-reconnect_streamed', '1', '-reconnect_delay_max', '5',
    '-i', `http://localhost:${PORT}/rawproxy?url=` + encodeURIComponent(r.u), '-t', String(secs),
    '-map', '0:v:0', '-map', '0:a:0?',
    ...(HW_ENCODER ? ['-c:v', HW_ENCODER, '-b:v', '3500k'] : ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23']),
    '-c:a', 'aac', '-b:a', '160k', '-ar', '48000',
    '-f', 'hls', '-hls_time', '6', '-hls_list_size', '0', '-hls_playlist_type', 'event', '-hls_flags', 'append_list',
    '-hls_segment_filename', path.join(recDir(r), 'seg%05d.ts'), path.join(recDir(r), 'index.m3u8')]);
  ff.stderr.on('data', d => { const m = d.toString().trim(); if (m) console.log(`[rec:${r.id}] ${m.slice(0, 120)}`); });
  ff.on('close', code => {
    recProcs.delete(r.id);
    if (!recs.includes(r)) return;                       // deleted meanwhile
    if (Date.now() / 1000 >= r.end) {                    // finished: close the playlist so players can seek to the end
      const f = path.join(recDir(r), 'index.m3u8');
      try { const t = fs.readFileSync(f, 'utf8'); if (!t.includes('#EXT-X-ENDLIST')) fs.appendFileSync(f, '#EXT-X-ENDLIST\n'); } catch {}
      r.state = fs.existsSync(f) ? 'done' : 'failed';
    } else r.state = 'scheduled';                        // stream dropped early → the scheduler tries again
    recSave(); console.log(`[rec] ${r.title}: ${r.state} (ffmpeg ${code})`);
  });
  if (!r.from) r.from = Math.round(now);              // when the file really begins — the player seeks from here, not from the guide's start
  ff.since = Date.now(); recProcs.set(r.id, ff); r.state = 'recording'; recSave();
  console.log(`[rec] recording ${r.title} (${r.n}) for ${secs}s → ${recDir(r)}`);
}
// ffmpeg can hang on a dead connection without ending: the playlist grows every few seconds, so a minute without a change = stuck
function recStuck(r, ff) {
  let t = ff.since; try { t = Math.max(t, fs.statSync(path.join(recDir(r), 'index.m3u8')).mtimeMs); } catch {}
  return Date.now() - t > 60e3;
}
function recTick() {
  const now = Date.now() / 1000;
  for (const r of recs) {   // stuck → kill; its 'close' puts it back to scheduled and the next tick carries on in the same recording
    const ff = recProcs.get(r.id);
    if (ff && recStuck(r, ff)) { console.log(`[rec] ${r.title}: nothing saved for a minute — restarting it`); ff.kill('SIGKILL'); }
  }
  for (const r of recs) {
    if (recProcs.has(r.id) || r.state === 'done' || r.state === 'failed' || r.stopped) continue;
    if (now >= r.end + POST - 30) { r.state = fs.existsSync(path.join(recDir(r), 'index.m3u8')) ? 'done' : 'missed'; recSave(); continue; }
    if (now >= r.start - PRE) recStart(r);
  }
}
setInterval(recTick, 15000); setTimeout(recTick, 3000);

function recRoute(req, res, parsed) {
  // only the local app's own pages may change recordings (no other website via the browser)
  const o = req.headers.origin;
  // …and the 4XS IPTV extension (fixed ID, see build-extension.js; Chrome / Edge / Brave / Comet name the scheme differently)
  if (o && !/^http:\/\/(localhost|127\.0\.0\.1):8765$/.test(o) && !/^[a-z]+-extension:\/\/lloieolofdloeibgdgkjmgomdhhcdkef$/.test(o)) { res.writeHead(403); res.end(); return; }
  const json = (code, v) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(v)); };
  const list = () => recs.map(r => ({ ...r, size: recSize(r) }));
  // film details (TMDB / ČSFD) saved with the recording, so its Info still works after the guide has moved on
  const info = v => { try { const s = JSON.stringify(v); return v && typeof v === 'object' && s.length < 16000 ? JSON.parse(s) : null; } catch { return null; } };
  if (parsed.pathname === '/rec' && req.method === 'GET') return json(200, { dir: REC_DIR, recs: list() });
  if (parsed.pathname === '/rec' && req.method === 'POST') {
    let b = ''; req.setEncoding('utf8'); req.on('data', c => { b += c; if (b.length > 32000) req.destroy(); });
    req.on('end', () => {
      try {
        const q = JSON.parse(b);
        if (!/^https?:\/\//.test(q.u) || !(q.end > q.start) || q.end < Date.now() / 1000) return json(400, { error: 'bad request' });
        if (recs.some(r => r.u === q.u && r.start === q.start)) return json(200, { recs: list() });
        const slug = String(q.title || 'rec').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w]+/g, '-').slice(0, 40);
        recs.push({ id: `${new Date(q.start * 1000).toISOString().slice(0, 10)}-${slug}-${Date.now().toString(36)}`,
          u: q.u, n: String(q.n || ''), title: String(q.title || ''), start: +q.start, end: +q.end, r: q.r || null, f: q.f || null, i: info(q.i), state: 'scheduled' });
        recSave(); recTick(); json(200, { recs: list() });
      } catch { json(400, { error: 'bad json' }); }
    });
    return;
  }
  // POST /rec/info?id= {i} — add the film details to a recording made before they were saved with it
  if (parsed.pathname === '/rec/info' && req.method === 'POST') {
    let b = ''; req.setEncoding('utf8'); req.on('data', c => { b += c; if (b.length > 32000) req.destroy(); });
    req.on('end', () => {
      const r = recs.find(x => x.id === parsed.query.id); if (!r) return json(404, { error: 'not found' });
      try { const i = info(JSON.parse(b).i); if (i) { r.i = i; recSave(); } json(200, { recs: list() }); } catch { json(400, { error: 'bad json' }); }
    });
    return;
  }
  // POST /rec/stop?id= — end a running recording now and keep it (its end moves to now)
  if (parsed.pathname === '/rec/stop' && req.method === 'POST') {
    const r = recs.find(x => x.id === parsed.query.id); if (!r) return json(404, { error: 'not found' });
    r.end = Math.min(r.end, Date.now() / 1000); r.stopped = true;   // stopped by hand: the scheduler won't restart it
    const ff = recProcs.get(r.id); if (ff) recStop(ff); else { r.state = 'missed'; recSave(); }
    return json(200, { recs: list() });
  }
  if (parsed.pathname === '/rec' && req.method === 'DELETE') {
    const r = recs.find(x => x.id === parsed.query.id); if (!r) return json(404, { error: 'not found' });
    recs = recs.filter(x => x !== r); recSave();
    { const ff = recProcs.get(r.id); if (ff) recStop(ff); }
    setTimeout(() => { try { fs.rmSync(recDir(r), { recursive: true, force: true }); } catch {} }, 1500);
    return json(200, { recs: list() });
  }
  // /rec/files/<id>/index.m3u8 | seg00001.ts
  const m = parsed.pathname.match(/^\/rec\/files\/([\w.-]+)\/(index\.m3u8|seg\d+\.ts)$/);
  const r = m && recs.find(x => x.id === m[1]);
  if (!r) { res.writeHead(404); res.end(); return; }
  const f = path.join(recDir(r), m[2]);
  fs.stat(f, (err, st) => {
    if (err) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': m[2].endsWith('.m3u8') ? 'application/vnd.apple.mpegurl' : 'video/mp2t', 'Content-Length': st.size, 'Cache-Control': 'no-store' });
    fs.createReadStream(f).pipe(res);
  });
}

// ── Stream Deck guide: the same schedule the page uses (epg branch on GitHub, ratings included), cached 15 min ──
const DECK_STATE = path.join(DATA, '.deck-state.json');
let deckState = { dark: false, circ: [], v: 0 };
try { deckState = { ...deckState, ...JSON.parse(fs.readFileSync(DECK_STATE, 'utf8')) }; } catch {}
let nowWatching = null, deckEpg = null, deckEpgAt = 0, deckEpgLoad = null;
// One programme for the deck: times, title, rating, REC state, and film details (year, genres, Czech overview) when known
function deckProg(ch, p) {
  const r = recs.find(x => x.u === ch.u && x.start === p[0]), f = p[4] && deckEpg && deckEpg.films ? deckEpg.films[p[4]] : null;
  const c = csfdFor(p, ch);   // ČSFD (from the bookmark) wins over TMDB, like in the player
  const t = csfdNorm(p[2]) || String(p[2]), k = csfdNorm(ch.n).replace(/ /g, '');   // circled: same rule as isC() in index.html
  return { s: p[0], e: p[1], t: p[2], r: p[3] || null, rec: r ? r.state : null, id: r ? r.id : null,
    ...(deckState.circ.some(q => q.t === t && q.k === k && Math.abs(q.s - p[0]) < 1200) ? { circ: true } : {}),
    ...(f ? { y: f.y || null, g: f.g || [], o: f.o || '' } : {}),
    ...(c ? { c: c.pct, ...(c.tip.d ? { o: c.tip.d } : {}), ...(c.tip.y ? { y: +c.tip.y || null } : {}) } : {}) };
}
// ČSFD tip for a programme: same title, starting within 20 min (csfd.json, re-read at most every minute)
let csfdCache = null, csfdAt = 0;
const csfdNorm = s => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
function csfdFor(p, ch) {
  if (Date.now() - csfdAt > 60e3) { csfdAt = Date.now(); try { csfdCache = JSON.parse(fs.readFileSync(path.join(DATA, 'csfd.json'), 'utf8')); } catch { csfdCache = null; } }
  const ck = n => csfdNorm(n).replace(/ /g, '');   // same title within 20 min — or same channel within 5 min (ČSFD in English has English titles)
  const tip = csfdCache?.tips?.find(t => Math.abs(t.s - p[0]) < 1200 && csfdNorm(t.t) === csfdNorm(p[2]))
    || (ch && csfdCache?.tips?.find(t => t.c && Math.abs(t.s - p[0]) <= 300 && ck(t.c) === ck(ch.n)));
  const pct = tip && csfdCache.films?.[tip.u]?.p;
  return tip ? { tip, pct: pct ?? null } : null;
}
// same map as index.html (international news channels the Czech feed carries)
const WORLD_EPG = { cnninternational: 'cnninternational', cnninternationaleurope: 'cnninternational', skynews: 'skynews', skynewsinternational: 'skynews',
  aljazeera: 'aljazeera', aljazeeraenglish: 'aljazeera', euronews: 'euronews', euronewsenglish: 'euronews', france24english: 'france24en', france24en: 'france24en',
  dw: 'deutschewelle', dwenglish: 'deutschewelle', deutschewelle: 'deutschewelle', nhkworld: 'nhkworldtv', nhkworldjapan: 'nhkworldtv', nhkworldtv: 'nhkworldtv',
  bloomberg: 'bloomberg', bloombergtv: 'bloomberg', cnbceurope: 'cnbceurope', bbcnews: 'bbcworldnews', bbcnewseurope: 'bbcworldnews', bbcworldnews: 'bbcworldnews', trtworld: 'trtworld', cgtn: 'cgtnenglish', cgtnenglish: 'cgtnenglish',
  arirang: 'arirang', arirangtv: 'arirang', kbsworld: 'kbsworld', newsmax: 'newsmaxtv', newsmaxtv: 'newsmaxtv' };
async function deckSchedule(ch) {
  if (!deckEpg || Date.now() - deckEpgAt > 15 * 60e3) {
    // one download for everyone asking at once — "tonight's best" asks for every channel together, and the file is 3 MB
    deckEpgLoad ??= httpGet('https://raw.githubusercontent.com/kotyzap/4XS-IPTV-Player/epg/epg.json?t=' + Math.floor(Date.now() / 300e3))
      .then(r => { deckEpg = JSON.parse(r.buf.toString("utf8")); deckEpgAt = Date.now(); })
      .catch(e => console.log('[deck] epg: ' + e.message)).finally(() => { deckEpgLoad = null; });
    await deckEpgLoad;
  }
  // channels flagged with a foreign country use only their own guide ("~key", see epg-build.js EXTRA) or the
  // international news map — never a Czech/Polish channel that happens to share the name (News24)
  const k = epgNorm(ch.n), foreign = String(ch.g || '').split(/[;|]/).some(g => /^[\u{1F1E6}-\u{1F1FF}]{2}/u.test(g.trim()) && !/^(🇨🇿|🇸🇰)/u.test(g.trim()));
  const l = (deckEpg && deckEpg.ch && (foreign ? deckEpg.ch['~' + k] || deckEpg.ch[WORLD_EPG[k]] : deckEpg.ch[k])) || [];
  return l.map((p, i) => l[i + 1] && l[i + 1][0] < p[1] ? [p[0], l[i + 1][0], p[2], p[3], p[4]] : p).filter(p => p[1] > p[0]);
}
