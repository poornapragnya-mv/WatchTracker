// Asks for your TMDB key and saves it into .env (creating .env from .env.example if needed).
// Usage:  node scripts/set-key.js
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const envFile = path.join(root, '.env');
if (!fs.existsSync(envFile)) fs.copyFileSync(path.join(root, '.env.example'), envFile);

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const key = (await rl.question('Paste your TMDB key (or the long Read Access Token) and press Enter: ')).trim();
rl.close();
if (!key || /\s/.test(key)) {
  console.log('That did not look like a key. Nothing was changed.');
  process.exit(1);
}
let text = fs.readFileSync(envFile, 'utf8');
text = /^TMDB_API_KEY=.*$/m.test(text) ? text.replace(/^TMDB_API_KEY=.*$/m, `TMDB_API_KEY=${key}`) : `TMDB_API_KEY=${key}\n${text}`;
fs.writeFileSync(envFile, text);
console.log('Saved. Restart the app for it to take effect.');
