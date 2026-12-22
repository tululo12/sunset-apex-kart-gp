// SUNSET APEX GP entrypoint: copies game/ + screenshots/ to the output
// directory and writes dossier.json with the kit's buildDossier.
import { cpSync, existsSync, mkdirSync, readdirSync, statSync, chmodSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const here = dirname(fileURLToPath(import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR || process.env.OUTPUT_DIR || process.argv[2] || '/output';

function relax(dir: string): void {
  let names: string[] = [];
  try { names = readdirSync(dir); } catch { return; }
  for (const name of names) {
    const p = join(dir, name);
    try {
      const st = statSync(p);
      if (st.isDirectory()) { try { chmodSync(p, 0o755); } catch { /* keep going */ } relax(p); }
      else { try { chmodSync(p, 0o644); } catch { /* keep going */ } }
    } catch { /* unreadable entry: leave it */ }
  }
}

mkdirSync(out, { recursive: true });
for (const part of ['game', 'screenshots']) {
  const src = join(here, part);
  if (existsSync(src)) cpSync(src, join(out, part), { recursive: true, force: true });
}
const dossier = buildDossier(out, {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
});
writeFileSync(join(out, 'dossier.json'), dossier);
relax(out);
console.log('SUNSET APEX GP: game + screenshots + dossier.json written to ' + out);
