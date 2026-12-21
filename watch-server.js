// watch-server.js — small copies of live streams for the Apple Watch.
// Any channel becomes H.264 360p ~450 kbit/s HLS, made on demand by ffmpeg and stopped when nobody watches.
// Listens on 127.0.0.1:8766 only; a Cloudflare Tunnel publishes it as https://watch.4xs.dev.
// URL: /<key>/<base64url of the source URL>/index.m3u8  (key = .watch-key, created on first start)
// Playlist for the watch app: /<key>/watch.m3u — saved by the local app's "Download watch.m3u" (server.js writes watch.m3u).
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os'), crypto = require('crypto');
const { spawn } = require('child_process');

const PORT = 8766, IDLE_MS = 120000, MAX_JOBS = 3;   // 2 min: the watch stops fetching while its screen is off
const KEY_FILE = path.join(__dirname, '.watch-key');
if (!fs.existsSync(KEY_FILE)) fs.writeFileSync(KEY_FILE, crypto.randomBytes(12).toString('hex') + '\n', { mode: 0o600 });
const KEY = fs.readFileSync(KEY_FILE, 'utf8').trim();
const FFMPEG = ['/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg'].find(f => fs.existsSync(f));
if (!FFMPEG) { console.error('ffmpeg not found — brew install ffmpeg'); process.exit(1); }
const ROOT = path.join(os.tmpdir(), 'iptv-watch');
fs.rmSync(ROOT, { recursive: true, force: true }); fs.mkdirSync(ROOT, { recursive: true });

const jobs = new Map();   // id → { proc, dir, timer, started }
function stop(id) {
  const j = jobs.get(id); if (!j) return;
  jobs.delete(id); clearTimeout(j.timer);
  try { j.proc.kill('SIGTERM'); } catch {}
  setTimeout(() => fs.rmSync(j.dir, { recursive: true, force: true }), 2000);
  console.log(`[watch] stop ${id}`);
}
function touch(id) { const j = jobs.get(id); if (j) { clearTimeout(j.timer); j.timer = setTimeout(() => stop(id), IDLE_MS); } }
function start(id, src) {
  if (jobs.size >= MAX_JOBS) stop([...jobs.entries()].sort((a, b) => a[1].started - b[1].started)[0][0]);
  const dir = path.join(ROOT, `${id}-${Date.now()}`); fs.mkdirSync(dir, { recursive: true });
  const proc = spawn(FFMPEG, [
    '-loglevel', 'error', '-fflags', '+genpts+discardcorrupt',
    '-reconnect', '1', '-reconnect_streamed', '1', '-reconnect_delay_max', '3',
    '-user_agent', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
    '-readrate', '1', '-readrate_initial_burst', '10',
    '-i', src, '-map', '0:v:0', '-map', '0:a:0?',
    '-vf', 'scale=-2:360,fps=25',
    '-c:v', 'h264_videotoolbox', '-profile:v', 'main', '-b:v', '450k', '-maxrate', '600k', '-bufsize', '1200k', '-realtime', 'true',
    '-force_key_frames', 'expr:gte(t,n_forced*4)',
    '-c:a', 'aac', '-b:a', '64k', '-ac', '2', '-ar', '44100',
    '-f', 'hls', '-hls_time', '4', '-hls_list_size', '6', '-hls_delete_threshold', '4', '-hls_flags', 'delete_segments+omit_endlist',
    '-hls_segment_filename', path.join(dir, 'seg%05d.ts'), path.join(dir, 'index.m3u8'),
  ]);
  proc.stderr.on('data', d => console.log(`[ff ${id}] ${d.toString().trim().slice(0, 160)}`));
  proc.on('close', code => { if (jobs.get(id)?.proc === proc) { console.log(`[watch] ${id} exited ${code}`); stop(id); } });
  jobs.set(id, { proc, dir, started: Date.now(), timer: setTimeout(() => stop(id), IDLE_MS) });
  console.log(`[watch] start ${id} ← ${src.slice(0, 90)}`);
}
// first playlist only once 2 segments exist, so the watch starts with something in the buffer
function ready(dir, ms) {
  return new Promise(res => {
    const t0 = Date.now(), t = setInterval(() => {
      let ok = false; try { ok = (fs.readFileSync(path.join(dir, 'index.m3u8'), 'utf8').match(/\.ts/g) || []).length >= 2; } catch {}
      if (ok || Date.now() - t0 > ms) { clearInterval(t); res(ok); }
    }, 300);
  });
}

const M3U_FILE = path.join(__dirname, 'watch.m3u');
// Free usage (not Cloudflare Workers): local apps report { name, day, requests }; watch requests counted here.
// GET /<key>/usage → today's totals (names + counts only), read by the iptv.4xs.dev invite page (its WATCH_KEY secret).
const USE_FILE = path.join(__dirname, 'usage.json');
let usage = {}; try { usage = JSON.parse(fs.readFileSync(USE_FILE, 'utf8')); } catch {}
const today = () => new Date().toISOString().slice(0, 10);
let saveT = null;
function saveUsage() { clearTimeout(saveT); saveT = setTimeout(() => {
  fs.writeFile(USE_FILE, JSON.stringify(usage), () => {}); }, 5000); }
const devOf = ua => { ua = String(ua || '');   // device type from the User-Agent — no model: browsers don't send one
  const w = ua.match(/\b(Watch\d+,\d+)\b/); if (w || /Apple ?Watch|watchOS|\(Watch;/i.test(ua)) return w ? 'Apple Watch ' + w[1] : 'Apple Watch';
  if (/iPhone/.test(ua)) return 'iPhone'; if (/iPad/.test(ua)) return 'iPad';
  if (/Android/.test(ua)) return /Mobile/.test(ua) ? 'Android phone' : 'Android tablet';
  if (/Windows/.test(ua)) return 'Windows'; if (/Macintosh|Mac OS X/.test(ua)) return 'Mac'; if (/CrOS/.test(ua)) return 'Chromebook';
  if (/Linux/.test(ua)) return 'Linux'; return /AppleCoreMedia/.test(ua) ? 'Apple device' : 'Other'; };
const dayUse = () => (usage[today()] ??= { local: {}, watch: 0 });
const SEG_S = 4;   // -hls_time below: each segment fetched by the watch = 4 s watched
http.createServer(async (req, res) => {
  // every day so far (for the invite page's 7 days / 30 days / All time): minutes, channels, devices, place — no ids
  if (req.url === `/${KEY}/history` && req.method === 'GET') {
    const days = {};
    for (const [d, u] of Object.entries(usage)) days[d] = {
      local: Object.fromEntries(Object.entries(u.local || {}).filter(([, v]) => typeof v === 'object').map(([n, v]) => [n, { m: v.minutes || 0, ch: v.ch || {}, dev: v.dev || {}, hr: v.hr || {}, cc: v.cc, city: v.city }])),
      watchHr: Object.fromEntries(Object.entries(u.wsegh || {}).map(([h, n]) => [h, Math.round(n * SEG_S / 60)])),
      watch: u.wseg ? Math.round(Object.values(u.wseg).reduce((a, b) => a + b, 0) * SEG_S / 60) : Math.round((u.watch || 0) / 2 * SEG_S / 60), watchEst: !u.wseg };
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    return res.end(JSON.stringify({ today: today(), days }));
  }
  if (req.url === `/${KEY}/usage` && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    const u = dayUse(); return res.end(JSON.stringify({ day: today(), ...u, wdev: { 'Apple Watch': Math.round(Object.values(u.wseg || {}).reduce((a, b) => a + b, 0) * SEG_S / 60) } }));
  }
  if (req.url === '/report' && req.method === 'POST') {
    let body = ''; req.setEncoding('utf8'); req.on('data', c => { body += c; if (body.length > 20000) req.destroy(); });   // a day's report (40 channels + devices + hours) is 1–3 kB
    return req.on('end', () => {
      try {
        const r = JSON.parse(body), n = Math.max(0, Math.min(1e7, Math.floor(+r.requests || 0)));
        let name = String(r.name || '').replace(/[<>&"]/g, '').trim().slice(0, 40);
        const rid = String(r.id || '').replace(/[^0-9a-f]/gi, '').slice(0, 12);
        if (r.auto && name) {   // automatic name: model · city (from Cloudflare); a different install with the same name gets #id
          const city = decodeURIComponent(String(req.headers['cf-ipcity'] || '')).replace(/[<>&"]/g, '').slice(0, 40), cc = String(req.headers['cf-ipcountry'] || '').replace(/[^A-Z]/gi, '').slice(0, 2);
          let country = cc; try { country = new Intl.DisplayNames(['en'], { type: 'region' }).of(cc.toUpperCase()) || cc; } catch {}
          name += ' · ' + (city || country || '?');   // city only with Cloudflare's "Add visitor location headers" on
          const same = dayUse().local[name];
          if (same && same.id && rid && same.id !== rid) name += ' #' + rid.slice(0, 4);
        }
        if (name && r.day === today()) {
          const u = dayUse(), clamp = v => Math.max(0, Math.min(1e7, Math.floor(+v || 0)));
          if (Object.keys(u.local).length < 50 || name in u.local) {
            const ch = {}; for (const [k, v] of Object.entries(r.ch && typeof r.ch === 'object' ? r.ch : {}).slice(0, 40)) ch[String(k).replace(/[<>&"]/g, '').slice(0, 60)] = clamp(v);
            // keep the highest count seen today, so a restarted local app doesn't wipe its earlier numbers
            const old = typeof u.local[name] === 'object' ? u.local[name] : { requests: +u.local[name] || 0, minutes: 0, ch: {} };
            for (const [k, v] of Object.entries(old.ch || {})) ch[k] = Math.max(ch[k] || 0, v);
            // where the report came from: Cloudflare (tunnel) adds the visitor's country, and the city if location headers are on
            const cc = String(req.headers['cf-ipcountry'] || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 2);
            const city = decodeURIComponent(String(req.headers['cf-ipcity'] || '')).replace(/[<>&"]/g, '').slice(0, 40);
            const dev = { ...(old.dev || {}) }; for (const [k, v] of Object.entries(r.dev && typeof r.dev === 'object' ? r.dev : {}).slice(0, 12)) { const kk = String(k).replace(/[<>&"]/g, '').slice(0, 50); dev[kk] = Math.max(dev[kk] || 0, clamp(v)); }
            const hr = { ...(old.hr || {}) };
            for (const [h, o] of Object.entries(r.hr && typeof r.hr === 'object' ? r.hr : {}).slice(0, 24)) if (/^\d\d$/.test(h) && o && typeof o === 'object') {
              const t = hr[h] = { ...(hr[h] || {}) }; for (const [k, v] of Object.entries(o).slice(0, 12)) { const kk = String(k).replace(/[<>&"]/g, '').slice(0, 50); t[kk] = Math.max(t[kk] || 0, clamp(v)); } }
            u.local[name] = { requests: Math.max(old.requests, n), minutes: Math.max(old.minutes || 0, clamp(r.minutes)), ch, dev, hr, id: rid || old.id,
              cc: (cc && cc !== 'XX' && cc !== 'T1') ? cc : old.cc, city: city || old.city };
          }
          saveUsage();
        }
      } catch {}
      res.writeHead(204); res.end();
    });
  }
  if (req.url === `/${KEY}/watch.m3u`) {
    return fs.readFile(M3U_FILE, (err, data) => {
      if (err) { res.writeHead(404); return res.end('Open the local app → Settings → Download watch.m3u first'); }
      res.writeHead(200, { 'Content-Type': 'audio/x-mpegurl; charset=utf-8', 'Cache-Control': 'no-cache', 'Content-Disposition': 'inline; filename="watch.m3u"' }); res.end(data);
    });
  }
  const m = req.url.split('?')[0].match(/^\/([0-9a-f]+)\/([A-Za-z0-9_-]+)\/(index\.m3u8|seg\d+\.ts)$/);
  if (!m || m[1] !== KEY) { res.writeHead(404); return res.end(); }
  let src; try { src = Buffer.from(m[2], 'base64url').toString('utf8'); } catch {}
  if (!/^https?:\/\//.test(src || '')) { res.writeHead(400); return res.end(); }
  const id = crypto.createHash('sha1').update(src).digest('hex').slice(0, 12), file = m[3];
  if (!jobs.has(id)) { if (file !== 'index.m3u8') { res.writeHead(404); return res.end(); } start(id, src); }
  touch(id); const du = dayUse(); du.watch++;
  // only watch.m3u comes here, and watch players (Cable) send a stock iPhone User-Agent — so every segment counts as the watch
  if (file !== 'index.m3u8') { du.wseg ??= {}; du.wseg['Apple Watch'] = (du.wseg['Apple Watch'] || 0) + 1; du.wsegh ??= {}; const hh = new Date().toISOString().slice(11, 13); du.wsegh[hh] = (du.wsegh[hh] || 0) + 1; du.ua = { 'Apple Watch': String(req.headers['user-agent'] || '').slice(0, 160) }; }
  saveUsage();
  const dir = jobs.get(id).dir;
  if (file === 'index.m3u8' && !(await ready(dir, 25000))) { res.writeHead(503, { 'Retry-After': '3' }); return res.end('starting'); }
  fs.readFile(path.join(dir, file), (err, data) => {
    if (err) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': file.endsWith('.ts') ? 'video/mp2t' : 'application/vnd.apple.mpegurl', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
}).listen(PORT, '127.0.0.1', () => console.log(`⌚ watch server on 127.0.0.1:${PORT}`));
['SIGINT', 'SIGTERM'].forEach(s => process.on(s, () => { try { fs.writeFileSync(USE_FILE, JSON.stringify(usage)); } catch {} [...jobs.keys()].forEach(stop); setTimeout(() => process.exit(0), 300); }));
