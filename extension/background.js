// Czech users: when you press Watch or TV guide in the toolbar menu, the extension refreshes ČSFD's ratings — at most
// every 6 hours. It opens csfd.cz/televize in a small window of your own browser (like you visiting it), runs the
// same reader as the "ČSFD ratings" button there and closes the window when it's done. Other languages: TMDB only,
// ČSFD is never opened.
const EVERY = 6 * 3600e3, MAX = 2 * 60e3;   // give up (and close the window) after 2 min
let job = null;   // { winId, tabId, timer }

chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg?.csfdSync) sync(msg.force);
  if (msg?.csfdDone && job && sender.tab?.id === job.tabId) finish();
});

async function sync(force) {
  if (job) return;
  const { csfd } = await chrome.storage.local.get('csfd');
  if (!force && csfd?.at && Date.now() - csfd.at < EVERY) return;
  const w = await chrome.windows.create({ url: 'https://www.csfd.cz/televize/', type: 'popup', width: 460, height: 340, top: 40, left: 40, focused: false });
  job = { winId: w.id, tabId: w.tabs[0].id, timer: setTimeout(finish, MAX) };
}
function finish() {
  if (!job) return;
  clearTimeout(job.timer); chrome.windows.remove(job.winId).catch(() => {}); job = null;
}
// every time the ČSFD page finishes loading (the first load may be ČSFD's "are you a robot" check that your browser
// passes by itself, then the real page), try the reader; it only starts on the real TV tips page
chrome.tabs.onUpdated.addListener((tabId, info) => {
  if (!job || tabId !== job.tabId || info.status !== 'complete') return;
  chrome.scripting.executeScript({ target: { tabId }, files: ['csfd-grab.js'] }).catch(() => {});
});
chrome.windows.onRemoved.addListener((id) => { if (job && id === job.winId) { clearTimeout(job.timer); job = null; } });
