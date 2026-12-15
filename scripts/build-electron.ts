import { build as buildEsbuild } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { build as buildVite } from 'vite';

async function compileElectronApp() {
  const rootDir = process.cwd();
  const outDir = path.join(rootDir, 'dist-electron');

  console.log('1/3 Building Vite frontend bundle...');
  await buildVite({
    root: rootDir,
    build: {
      emptyOutDir: true,
    },
  });

  fs.mkdirSync(outDir, { recursive: true });

  console.log('2/3 Bundling Electron main process (dist-electron/main.cjs)...');
  await buildEsbuild({
    entryPoints: [path.join(rootDir, 'electron', 'main.ts')],
    outfile: path.join(outDir, 'main.cjs'),
    bundle: true,
    platform: 'node',
    target: 'node20',
    format: 'cjs',
    external: ['electron', 'vite'],
    sourcemap: true,
    logLevel: 'info',
  });

  console.log('3/3 Bundling Electron preload script (dist-electron/preload.cjs)...');
  await buildEsbuild({
    entryPoints: [path.join(rootDir, 'electron', 'preload.ts')],
    outfile: path.join(outDir, 'preload.cjs'),
    bundle: true,
    platform: 'node',
    target: 'node20',
    format: 'cjs',
    external: ['electron'],
    sourcemap: true,
    logLevel: 'info',
  });

  console.log('Electron compilation complete.');
}

compileElectronApp().catch((err) => {
  console.error('Electron build failed:', err);
  process.exit(1);
});
