// ことだまアイランド（仮）の Service Worker。
// アプリ本体と語彙 JSON は先読みし、音声 mp3 は使ったときにキャッシュする。
// VERSION と FILES は app/tools/build.mjs が書きかえる。
const VERSION = '1cfcfc6330';
const CACHE = 'kotodama-' + VERSION;
const AUDIO_CACHE = 'kotodama-audio';
const FILES = [
  './',
  './audio/index.json',
  './data/words.json',
  './icon.svg',
  './images/index.json',
  './index.html',
  './js/audio.js',
  './js/db.js',
  './js/kotodama.js',
  './js/main.js',
  './js/modes.js',
  './js/parent.js',
  './js/srs.js',
  './js/util.js',
  './manifest.webmanifest',
  './style.css',
];

self.addEventListener('install', (event) => {
  // 新しい版はすぐには切りかえない（ラウンド中に画面が変わらないように）。ホームの「更新」ボタンで切りかえる
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('kotodama-') && k !== CACHE && k !== AUDIO_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data === 'skipWaiting') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.pathname.endsWith('.mp3')) {
    event.respondWith(
      caches.open(AUDIO_CACHE).then((c) => c.match(req).then((hit) => hit || fetch(req).then((res) => {
        if (res.ok) c.put(req, res.clone());
        return res;
      })))
    );
    return;
  }
  event.respondWith(caches.match(req, { ignoreSearch: true }).then((hit) => hit || fetch(req)));
});
