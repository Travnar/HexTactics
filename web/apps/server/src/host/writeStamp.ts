// Run by `npm run build` after the client is built: writes version.json beside the built page.
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT, STAMP_FILE, buildStamp } from './stamp';

const dist = join(REPO_ROOT, 'web', 'apps', 'client', 'dist');
if (!existsSync(join(dist, 'index.html'))) {
  console.error('No built client in apps/client/dist: run npm run build first.');
  process.exit(1);
}
writeFileSync(join(dist, STAMP_FILE), JSON.stringify(buildStamp(REPO_ROOT)));
