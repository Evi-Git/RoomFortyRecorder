// Bundles validate.ts with esbuild and runs it (dev only).
import { spawnSync } from 'child_process';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import os from 'os';
import { fileURLToPath } from 'url';

// esbuild from the repo, else the copy some sandboxes keep in /opt/npm-tools.
const { build } = await import('esbuild').catch(
  () => import('/opt/npm-tools/node_modules/esbuild/lib/main.js'),
);
const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(os.tmpdir(), `rf-validate-${process.pid}.cjs`);
await build({
  entryPoints: [path.join(here, 'validate.ts')],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  outfile: out,
  logLevel: 'error',
});
const parserHash = crypto
  .createHash('sha1')
  .update(fs.readFileSync(path.join(here, '../../src/renderer/logs/store.ts')))
  .digest('hex')
  .slice(0, 8);
const r = spawnSync(process.execPath, ['--max-old-space-size=6000', out, ...process.argv.slice(2)], {
  stdio: 'inherit',
  env: { ...process.env, RF_PARSER_HASH: parserHash },
});
process.exit(r.status ?? 1);
