// Copies the free (CC0) models and textures, the OFL fonts and the project's own UI art from godot/assets into
// public/assets, which is git-ignored. Run by `predev` and `prebuild`. Godot's *.import files are skipped, and
// godot/assets/generated (the Hunyuan models) is never copied: the web build doesn't use it.
import { cpSync, existsSync, rmSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const source = join(here, '..', '..', '..', '..', 'godot', 'assets');
const target = join(here, '..', 'public', 'assets');
const FOLDERS = ['free', 'fonts', 'ui'];

if (!existsSync(source)) {
  console.error(`copy-assets: ${source} not found`);
  process.exit(1);
}

rmSync(target, { recursive: true, force: true });
let files = 0;
let bytes = 0;
for (const folder of FOLDERS) {
  cpSync(join(source, folder), join(target, folder), {
    recursive: true,
    filter: (from) => {
      const rel = relative(source, from).split(/[\\/]/);
      if (rel.includes('generated') || from.endsWith('.import')) return false;
      const stat = statSync(from);
      if (stat.isFile()) { files++; bytes += stat.size; }
      return true;
    },
  });
}
console.log(`copy-assets: ${files} files (${(bytes / 1048576).toFixed(1)} MB) into ${relative(process.cwd(), target) || '.'}`);
