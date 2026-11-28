// Static export of the Next app for the Capacitor iOS shell (docs/integrations/IOS.md).
// Reuses Desktop's staging (desktop/scripts/stage.mjs): it copies the app into desktop/.staging/app with a wrapper
// next.config that turns on `output: 'export'` only when PIXEL_LAB_STATIC=1. The repo's next.config.ts, the web build
// and the Electron build are not changed. The export lands in ios-web/ (gitignored), Capacitor's webDir.
import { spawn } from 'node:child_process';
import { access, cp, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { stage } from '../../desktop/scripts/stage.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
process.env.PIXEL_LAB_WEB_ROOT ??= repoRoot;
const root = await stage();
await rm(path.join(root, '.next'), { recursive: true, force: true });
await rm(path.join(root, 'out'), { recursive: true, force: true });
const child = spawn(process.execPath, [path.join(root, 'node_modules/next/dist/bin/next'), 'build'], {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, PIXEL_LAB_STATIC: '1', NEXT_TELEMETRY_DISABLED: '1' },
});
const code = await new Promise((resolve, reject) => { child.once('error', reject); child.once('exit', resolve); });
if (code !== 0) process.exit(code || 1);
await access(path.join(root, 'out/index.html'));
const destination = path.join(repoRoot, 'ios-web');
await rm(destination, { recursive: true, force: true });
await cp(path.join(root, 'out'), destination, { recursive: true });
console.log(`iOS web assets: ${destination}`);
