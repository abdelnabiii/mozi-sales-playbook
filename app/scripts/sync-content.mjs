// Copies ../playbook/NN-*.md into content/. Run after the playbook changes
// and commit the copies: the deployed app reads only content/.
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { appRoot } from './lib/pg-config.mjs';

const source = path.resolve(appRoot, '..', 'playbook');
const target = path.join(appRoot, 'content');
const isChapter = (f) => /^\d{2}-.+\.md$/.test(f);

if (!existsSync(source)) {
  console.error(`Playbook directory not found: ${source}`);
  process.exit(1);
}
mkdirSync(target, { recursive: true });
const files = readdirSync(source).filter(isChapter).sort();
for (const stale of readdirSync(target).filter(isChapter)) {
  if (!files.includes(stale)) rmSync(path.join(target, stale));
}
for (const file of files) copyFileSync(path.join(source, file), path.join(target, file));
console.log(`Synced ${files.length} chapter(s) into content/.`);
