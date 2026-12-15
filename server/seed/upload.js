// Sends the written facts in data/facts to the Worker. Safe to run again.
import fs from 'node:fs';
import path from 'node:path';
import { validFacts } from '../src/facts.js';

const root = new URL('..', import.meta.url).pathname;
const vars = Object.fromEntries(fs.readFileSync(path.join(root, '.dev.vars'), 'utf8').split('\n').filter(Boolean).map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]));
const url = process.argv[2] || vars.WORKER_URL;
const folder = path.join(root, 'seed/data/facts');

const subjects = [];
let dropped = 0;
for (const name of fs.readdirSync(folder).filter((each) => each.endsWith('.json'))) {
  try {
    const written = JSON.parse(fs.readFileSync(path.join(folder, name), 'utf8'));
    const source = JSON.parse(fs.readFileSync(path.join(root, 'seed/data/sources', name), 'utf8'));
    const facts = validFacts(written.facts);
    dropped += (written.facts?.length || 0) - facts.length;
    // Who it is about comes from the source file, not from what was written.
    subjects.push({ level: source.level, lang: source.lang, artist: source.artist, title: source.title, sourceUrl: source.texts[0].url, bio: written.bio, facts });
  } catch (error) {
    console.error(name, error.message);
  }
}
let saved = 0;
for (let i = 0; i < subjects.length; i += 20) {
  const response = await fetch(`${url}/admin/seed`, { method: 'POST', headers: { Authorization: `Bearer ${vars.ADMIN_CODE}` }, body: JSON.stringify({ subjects: subjects.slice(i, i + 20) }) });
  if (!response.ok) throw new Error(`upload failed: ${response.status}`);
  saved += (await response.json()).saved;
}
console.log(`${saved} subjects, ${subjects.reduce((sum, each) => sum + each.facts.length, 0)} facts, ${dropped} facts dropped`);
