// No external services or packages. The CI browser runs in a disposable profile.
import { createServer } from 'node:http';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

const fixture = readFileSync('test/decks.html');
const script = readFileSync('src/edh-multi-deck.js');
let finish;
const outcome = new Promise(resolve => { finish = resolve; });
const server = createServer(async (req, res) => {
  if (req.url === '/') return res.writeHead(200, { 'Content-Type': 'text/html' }).end(fixture);
  if (req.url === '/userscript.js') {
    return res.writeHead(200, { 'Content-Type': 'application/javascript' }).end(script);
  }
  if (req.url === '/result' && req.method === 'POST') {
    let result = '';
    req.setEncoding('utf8');
    for await (const chunk of req) result += chunk;
    res.writeHead(204).end();
    finish(result);
    return;
  }
  res.writeHead(404).end();
});

server.listen(0, '127.0.0.1');
await once(server, 'listening');
const url = 'http://127.0.0.1:' + server.address().port;
const manual = process.argv.includes('--manual');
const timer = setTimeout(() => finish('Browser test timed out'), manual ? 180000 : 45000);
let chrome, profile;
try {
  if (manual) console.log(url);
  else {
    profile = mkdtempSync(join(tmpdir(), 'edh-test-'));
    chrome = spawn('google-chrome', ['--headless', '--no-first-run', '--user-data-dir=' + profile, url],
      { stdio: 'inherit' });
    chrome.on('error', e => finish(e.message));
    chrome.on('exit', code => finish('Chrome exited early: ' + code));
  }
  const result = await outcome;
  if (result !== 'PASS') throw new Error(result);
  console.log('Deck switcher browser tests passed.');
} finally {
  clearTimeout(timer);
  server.close();
  if (chrome?.kill()) await once(chrome, 'exit');
  if (profile) rmSync(profile, { recursive: true, force: true, maxRetries: 3 });
}
