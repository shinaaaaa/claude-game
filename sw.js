// Offline support: cache every game file; serve from cache, refresh in the background.
const CACHE = 'nemu-v12';
const FILES = [
  './', './index.html', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png', './icons/icon-maskable-512.png', './icons/favicon-32.png', './icons/apple-touch-icon.png', './favicon.ico',
  './src/main.js', './src/game.js', './src/input.js', './src/util.js', './src/player.js', './src/weapons.js',
  './src/enemies.js', './src/pickups.js', './src/upgrades.js', './src/ui.js', './src/fx.js', './src/audio.js',
  './src/characters.js', './src/save.js', './src/run.js', './src/runui.js', './src/view.js', './src/special.js',
  './src/render/renderer.js', './src/render/textures.js', './src/render/atlas.js', './src/render/batch.js', './src/render/gfx.js',
  './src/render/world.js', './src/render/entities.js', './src/render/fxview.js', './src/render/overlay.js', './src/render/hud.js', './src/render/uiart.js', './vendor/pixi.min.mjs',
  './assets/nemu/manifest.json', './assets/nemu/sprite_idle.png', './assets/nemu/sprite_run.png', './assets/nemu/nemu_sleepy.webp', './assets/nemu/nemu_smile.webp', './assets/nemu/nemu_happy.webp', './assets/nemu/nemu_pout.webp', './assets/nemu/nemu_teary.webp', './assets/nemu/nemu_surprised.webp', './assets/nemu/nemu_awake.webp',
  './assets/nemu/poses/nemu_pose_wave.webp', './assets/nemu/poses/nemu_pose_moon.webp', './assets/nemu/poses/nemu_pose_bunny.webp', './assets/nemu/poses/nemu_pose_yawn.webp', './assets/nemu/poses/nemu_pose_cloud.webp', './assets/nemu/poses/nemu_pose_star.webp', './assets/nemu/poses/nemu_pose_peek.webp', './assets/nemu/poses/nemu_pose_blanket.webp',
];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then(async (cache) => {
    const cached = await cache.match(e.request, { ignoreSearch: true });
    const network = fetch(e.request).then((res) => { if (res.ok) cache.put(e.request, res.clone()); return res; }).catch(() => cached);
    return cached || network;
  }));
});
