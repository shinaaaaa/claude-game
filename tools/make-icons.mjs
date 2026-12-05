// Generates icons/icon-192.png and icons/icon-512.png from the game's own drawing code.
// Usage: node tools/make-icons.mjs   (needs Playwright)
import { createRequire } from 'node:module';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const server = http.createServer((req, res) => {
  if (req.url === '/icon.html') { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end(`<canvas id=c width=512 height=512></canvas><script type=module>
    import { drawNemuPortrait } from './src/characters.js';
    const c = document.getElementById('c'), x = c.getContext('2d');
    const g = x.createRadialGradient(256, 200, 20, 256, 256, 360); g.addColorStop(0, '#3a2f6e'); g.addColorStop(1, '#0b0a1f');
    x.fillStyle = g; x.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 60; i++) { x.fillStyle = 'rgba(255,246,216,' + (0.3 + Math.random() * 0.6) + ')'; x.beginPath(); x.arc(Math.random() * 512, Math.random() * 512, Math.random() * 2.2, 0, 7); x.fill(); }
    const K = Number(new URLSearchParams(location.search).get('k') || 0), H = 512 * 2.6;
    x.save(); x.beginPath(); x.arc(256, 256, 256, 0, 7); x.clip();
    try { drawNemuPortrait(x, 256, 300 + H * (window.FACE_K || 0.76), H, 'smile', 1.0); } catch (e) {}
    x.restore(); window.done = true;
  </script>`); }
  const p = path.join(root, req.url.split('?')[0]);
  if (!fs.existsSync(p)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': p.endsWith('.js') ? 'text/javascript' : 'application/octet-stream' }); fs.createReadStream(p).pipe(res);
});
await new Promise((r) => server.listen(0, r));
const b = await chromium.launch();
for (const size of [192, 512]) {
  const pg = await b.newPage({ viewport: { width: 512, height: 512 }, deviceScaleFactor: size / 512 });
  await pg.addInitScript(`window.FACE_K = ${Number(process.env.FACE_K || 0.76)};`);
  await pg.goto(`http://localhost:${server.address().port}/icon.html`);
  await pg.waitForFunction(() => window.done);
  await pg.screenshot({ path: path.join(root, `icons/icon-${size}.png`), clip: { x: 0, y: 0, width: 512, height: 512 } });
  await pg.close();
}
await b.close(); server.close(); console.log('icons written');
