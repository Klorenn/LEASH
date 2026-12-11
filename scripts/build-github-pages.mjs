import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';

const source = new URL('../apps/web/', import.meta.url);
const output = new URL('../apps/web/dist/pages/', import.meta.url);
await mkdir(output, { recursive: true });
await Promise.all(['app.js', 'styles.css', 'landing.css', 'landing.js', 'assets'].map(file =>
  cp(new URL(file, source), new URL(file, output), { recursive: true })));
const html = await readFile(new URL('index.html', source), 'utf8');
await writeFile(new URL('dashboard.html', output), html
  .replace('<title>Leash</title>', '<title>Leash</title>\n  <meta name="leash-api" content="https://leash-testnet.onrender.com">')
  .replace('href="/styles.css"', 'href="./styles.css"')
  .replace('src="/app.js"', 'src="./app.js"'));
await cp(new URL('landing.html', source), new URL('index.html', output));
await writeFile(new URL('.nojekyll', output), '');
