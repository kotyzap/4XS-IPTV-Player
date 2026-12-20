#!/usr/bin/env node
// Build the Chrome extension: dist/4XS-IPTV-Chrome/ (load unpacked) + dist/4XS-IPTV-Chrome.zip (Web Store upload).
// Same player page as the website, made extension-safe: no inline scripts (MV3 CSP), hls.js packed inside,
// only the public channels.example.js (English news first) — never channels.js. No local server, no ČSFD.
// Run: node build-extension.js
const fs = require('fs'), path = require('path'), { execSync } = require('child_process');
const HLS = 'https://cdnjs.cloudflare.com/ajax/libs/hls.js/1.7.5/hls.min.js';
const OUT = path.join(__dirname, 'dist', '4XS-IPTV-Chrome');

(async () => {
  let html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  const version = (html.match(/const VERSION = '([\d.]+)'/) || [])[1];
  if (!version) throw new Error('VERSION not found in index.html');
  fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });

  // hls.js inside the package (MV3 forbids remotely hosted code)
  const cdnTag = `<script src="${HLS}"></script>`;
  if (!html.includes(cdnTag)) throw new Error('hls.js <script> tag changed — update HLS in build-extension.js');
  const r = await fetch(HLS); if (!r.ok) throw new Error('hls.js download failed ' + r.status);
  fs.writeFileSync(path.join(OUT, 'hls.min.js'), Buffer.from(await r.arrayBuffer()));
  html = html.replace(cdnTag, '<script src="hls.min.js"></script>');

  // public list — unless this Mac runs the local app: then mac.js swaps in its channels (ČT, Prima, …) and its proxy
  if (!html.includes('<script src="channels.js"></script>\n')) throw new Error('channels.js <script> tag changed');
  html = html.replace('<script src="channels.js"></script>\n', '<script src="mac.js"></script>\n');
  fs.writeFileSync(path.join(OUT, 'mac.js'),
`// Is the 4XS IPTV app running on this computer (http://localhost:8765)? Then use its full channel list and play
// everything through it, exactly like the local page. Refused at once when it isn't running, so no delay.
(() => {
  const BASE = 'http://localhost:8765';
  try {
    const x = new XMLHttpRequest(); x.open('GET', BASE + '/channels.json', false); x.send();
    const list = x.status === 200 && JSON.parse(x.responseText);
    if (Array.isArray(list) && list.length) { window.BASE_CHANNELS = list; window.MAC_BASE = BASE; }
  } catch {}
})();
`);

  // inline <script> blocks → app-N.js (extension pages may only run scripts from the package)
  let n = 0;
  html = html.replace(/<script>([\s\S]*?)<\/script>/g, (_, code) => {
    const f = `app-${++n}.js`; fs.writeFileSync(path.join(OUT, f), code); return `<script src="${f}"></script>`;
  });
  if (/<script(?![^>]*\bsrc=)[^>]*>/.test(html)) throw new Error('an inline <script> with attributes is left — handle it in build-extension.js');
  fs.writeFileSync(path.join(OUT, 'index.html'), html);
  for (const f of ['channels.example.js', 'LICENSE']) fs.copyFileSync(path.join(__dirname, f), path.join(OUT, f));
  // toolbar popup: Watch · TV guide · ★ favorites with what's on now (extension/)
  for (const f of ['popup.html', 'popup.js', 'csfd-grab.js', 'background.js']) fs.copyFileSync(path.join(__dirname, 'extension', f), path.join(OUT, f));

  // icons: 📺 on the 4XS red tile
  execSync(`python3 - <<'PY'
from PIL import Image, ImageDraw
for s in (16, 32, 48, 128):
    im = Image.new('RGBA', (s, s), (0, 0, 0, 0)); d = ImageDraw.Draw(im); r = max(2, s // 5)
    d.rounded_rectangle([0, 0, s - 1, s - 1], r, fill=(186, 3, 5, 255))
    w = s * 0.62; h = w * 0.62; x0 = (s - w) / 2; y0 = s * 0.30
    d.rounded_rectangle([x0, y0, x0 + w, y0 + h], max(1, s // 16), fill=(255, 255, 255, 255))
    d.line([(s * .38, y0), (s * .5, s * .16)], fill=(255, 255, 255, 255), width=max(1, s // 20))
    d.line([(s * .62, y0), (s * .5, s * .16)], fill=(255, 255, 255, 255), width=max(1, s // 20))
    im.save('${OUT}/icon-%d.png' % s)
PY`);
  const icons = Object.fromEntries([16, 32, 48, 128].map(s => [s, `icon-${s}.png`]));

  fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify({
    manifest_version: 3,
    // fixed public key → the same extension ID (lloieolofdloeibgdgkjmgomdhhcdkef) on every computer, so the Mac app can allow exactly this extension
    key: 'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAviC9ntzWs2v6dgktVEROKWbr5Q1UI+YDlFD4IQW8oe17CIHUmc87XBxq1lUPhYmIvYqeqz/K3OvaZ6dDNHtDDNWjVQ94uF/8PqWLjU7MsUDMKaP6Z/1ahnuHedCD6OILWtFkrbk0dgLUywilNvSXWxFvy7SAzJ17quPCmCntWIPd75IYh5GzZ1tqlKnv2mzG0IJUX7hKqpMt4wfnrWVDdn8X3TgUwUbziRXujngGoB1SfPhJriUoKWTYpmULdWahUsegR5kcZbuc6HAwgMtPkp152N/EDfOartEdDBspPhxCZc1nVr+1RPmBakuk7EQs8cTML6Jt+UANKzWUvCNGOwIDAQAB',
    name: '4XS IPTV',
    version,
    description: 'Free live news TV from the broadcasters\' own public streams, with a TV guide and multiview. By Pavel Kotyza.',
    homepage_url: 'https://iptv.4xs.dev',
    icons,
    action: { default_title: '4XS IPTV', default_icon: icons, default_popup: 'popup.html' },
    background: { service_worker: 'background.js' },
    // streams and playlists come from many broadcasters' servers; access lets the player load them without CORS errors
    host_permissions: ['<all_urls>'],
    // ČSFD ratings button: run the reader in the ČSFD tab you have open, keep the tips for the player
    permissions: ['activeTab', 'scripting', 'storage'],
  }, null, 2));

  execSync(`cd "${path.dirname(OUT)}" && rm -f 4XS-IPTV-Chrome.zip && cd 4XS-IPTV-Chrome && zip -qrX ../4XS-IPTV-Chrome.zip . -x '*.DS_Store'`);
  console.log(`4XS IPTV ${version}: dist/4XS-IPTV-Chrome/ (load unpacked) + dist/4XS-IPTV-Chrome.zip (${n} scripts extracted)`);
})().catch(e => { console.error('✗', e.message); process.exit(1); });
