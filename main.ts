// Lantern Hollow — entry point for the make.fun maze bounty.
//
// Copies the static game and its screenshots into the output directory
// (MAKEFUN_OUTPUT_DIR when set, otherwise /output) and writes the dossier
// the judges read, using the kit's vendored builder.

import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';

function copyTree(name: string): void {
  const from = join(here, name);
  if (!existsSync(from)) {
    throw new Error('missing ' + name + '/ next to main.ts — cannot hand in the entry');
  }
  cpSync(from, join(outDir, name), { recursive: true });
}

mkdirSync(outDir, { recursive: true });
copyTree('game');
copyTree('screenshots');

// Caps mirror what the scorer accepts: at most four screenshots, each no
// larger than 256 KiB, and a bounded game tree.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

try {
  // buildDossier returns the dossier JSON as bytes; write them verbatim so
  // the gate's rebuild compares byte for byte.
  const dossierBytes = buildDossier(outDir, caps);
  writeFileSync(join(outDir, 'dossier.json'), dossierBytes);
  console.log('Lantern Hollow handed in: dossier.json written to ' + outDir);
} catch (err) {
  if (err instanceof DossierError) {
    console.error('The entry does not fit the dossier caps: ' + err.message);
    console.error('Fix the named file (screenshot count/size or game tree) and run again.');
    process.exit(1);
  }
  throw err;
}
