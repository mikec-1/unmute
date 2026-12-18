// Build the model separately to keep its MediaPipe version out of Next's bundle.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, copyFile, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const rev = '1491e0f974f99c00c9d0ccb6310de87f4ac14caf';
const dir = join(root, 'node_modules', '.cache', 'asl-' + rev.slice(0, 10));
const web = join(dir, 'web');
const out = join(root, 'public', 'asl');
await mkdir(dir, {recursive: true});
const git = (...args) => execFileSync('git', args, {cwd: dir, encoding: 'utf8'}).trim();
if (!existsSync(join(dir, '.git'))) git('init', '-q');
if (!existsSync(join(web, 'package-lock.json'))) {
  git('fetch', '--depth=1', 'https://github.com/shashank11yadav/GestureSign.git', rev);
  git('checkout', '--detach', rev);
}
if (git('rev-parse', 'HEAD') !== rev || git('status', '--porcelain', '--untracked-files=no')) {
  throw new Error('Unexpected GestureSign revision or modified sources in ' + dir);
}
if (!existsSync(join(web,'node_modules','.package-lock.json'))) {
  execFileSync(process.platform === 'win32' ? 'npm.cmd' : 'npm',
    ['ci', '--ignore-scripts', '--no-audit', '--no-fund'], {
      cwd: web, stdio: 'inherit', shell: process.platform === 'win32'
    });
}
execFileSync(process.execPath, ['scripts/fetch-assets.mjs'], {cwd: web, stdio:'inherit'});
const adapter = await readFile(join(root, 'scripts', 'asl-engine.mjs'));
await writeFile(join(web, 'unmute.mjs'), adapter);
const { build } = await import(pathToFileURL(join(web,'node_modules/vite/dist/node/index.js')).href);
await build({
  configFile: false, root: web, base: '/asl/', publicDir: false,
  worker: {format:'es'},
  build: {
    outDir: out, emptyOutDir: false, target: 'es2022',
    rollupOptions: {input: join(web,'unmute.mjs'), preserveEntrySignatures: 'strict',
      output: {format: 'es', entryFileNames:'engine.mjs'}},
  },
});
const {cp} = await import('node:fs/promises');
for (const name of ['models','vendor']) {
  await cp(join(web,'public',name), join(out,name), {recursive:true});
}
await copyFile(join(dir,'LICENSE'), join(out,'GestureSign-LICENSE.txt'));
console.log('ASL assets available at /asl/engine.mjs');
