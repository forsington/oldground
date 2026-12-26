#!/usr/bin/env node
// Serves the built site the way a static host does, first under a folder and then at the root of a domain,
// and runs the smoke checks against both. Anything asked for outside the folder is a 404 and fails the run.
//   npm run build && npm run smoke:dist [-- --browser chromium|webkit|firefox]
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';

if (!existsSync('dist/taxon/index.html')) { console.error('Run npm run build first.'); process.exit(1); }
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.webp': 'image/webp', '.avif': 'image/avif', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml' };

async function run(prefix) {
  const missing = new Set();
  const server = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    let file = path.startsWith(prefix) && join('dist', normalize('/' + path.slice(prefix.length)));
    if (file && existsSync(file) && statSync(file).isDirectory()) {
      if (!path.endsWith('/')) return void res.writeHead(301, { location: path + '/' }).end();
      file = join(file, 'index.html');
    }
    if (!file || !existsSync(file)) { missing.add(path); return void res.writeHead(404).end(); }
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const url = `http://127.0.0.1:${server.address().port}${prefix}`;
  console.log(`dist at ${prefix}`);
  const code = await new Promise((done) => spawn(process.execPath, ['scripts/smoke.mjs', ...process.argv.slice(2), '--url', url, '--pages'], { stdio: 'inherit' }).on('exit', done));
  server.closeAllConnections();
  server.close();
  if (missing.size) console.log(`FAIL  not found: ${[...missing].join(', ')}`);
  return code === 0 && !missing.size;
}

const results = [await run('/oldground/'), await run('/')];
process.exit(results.every(Boolean) ? 0 : 1);
