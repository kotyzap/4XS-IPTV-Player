// Czech users: the first time you open the toolbar menu each day, the extension refreshes ČSFD's ratings. It opens csfd.cz/televize in a small window of your own browser (like you visiting it), runs the
// same reader as the "ČSFD ratings" button there and closes the window when it's done. Other languages: TMDB only,
// ČSFD is never opened. With "every day by itself" ticked in the menu (csfdAuto, off by default) it needs no click: once
// a day, whenever Chrome runs.
const MAX = 10 * 60e3, RETRY = 3600e3;   // give up (and close the window) after 10 min (120 new films take 2–4); after a failed day, try again in an hour
// the open window: { winId, tabId } — in storage, because Chrome stops this script after 30 s without events
const getJob = async () => (await chrome.storage.session.get('job')).job;

chrome.runtime.onMessage.addListener(async (msg, sender) => {
  if (msg?.csfdSync) sync(msg.force);
  if (msg && 'csfdAuto' in msg) { await chrome.storage.local.set({ csfdAuto: !!msg.csfdAuto }); auto(); }
  if (msg?.csfdDone && sender.tab?.id === (await getJob())?.tabId) finish();
});

// the automatic update: looks every 30 min whether today's is still missing (also catches up after sleep or a restart)
async function auto() {
  if ((await chrome.storage.local.get('csfdAuto')).csfdAuto) { await chrome.alarms.create('csfd', { periodInMinutes: 30 }); sync(); }
  else chrome.alarms.clear('csfd');
}
chrome.runtime.onStartup.addListener(auto);
chrome.runtime.onInstalled.addListener(auto);
chrome.alarms.onAlarm.addListener((a) => { if (a.name === 'csfd') sync(); if (a.name === 'csfd-max') finish(); });

async function sync(force) {
  if (await getJob()) return;
  const { csfd, csfdTry } = await chrome.storage.local.get(['csfd', 'csfdTry']);
  const today = new Date().toDateString();
  if (!force && ((csfd?.at && new Date(csfd.at).toDateString() === today) || (csfdTry && Date.now() - csfdTry < RETRY))) return;
  await chrome.storage.local.set({ csfdTry: Date.now() });
  const w = await chrome.windows.create({ url: 'https://www.csfd.cz/televize/', type: 'popup', width: 460, height: 340, top: 40, left: 40, focused: false });
  await chrome.storage.session.set({ job: { winId: w.id, tabId: w.tabs[0].id } });
  chrome.alarms.create('csfd-max', { when: Date.now() + MAX });
  if ((await chrome.tabs.get(w.tabs[0].id)).status === 'complete') read(w.tabs[0].id);   // loaded before the job was saved
}
async function finish() {
  const job = await getJob(); if (!job) return;
  await chrome.storage.session.remove('job'); chrome.alarms.clear('csfd-max');
  chrome.windows.remove(job.winId).catch(() => {});
}
// every time the ČSFD page finishes loading (the first load may be ČSFD's "are you a robot" check that your browser
// passes by itself, then the real page), try the reader; it only starts on the real TV tips page
const read = (tabId) => chrome.scripting.executeScript({ target: { tabId }, files: ['csfd-grab.js'] }).catch(() => {});
chrome.tabs.onUpdated.addListener(async (tabId, info) => {
  if (info.status === 'complete' && tabId === (await getJob())?.tabId) read(tabId);
});
chrome.windows.onRemoved.addListener(async (id) => { if (id === (await getJob())?.winId) finish(); });
