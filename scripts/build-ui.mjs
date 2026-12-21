import esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');

const SURFACES = [
  { name: 'panel', title: 'Vera. Launch Gate', entry: 'static/panel/src/App.jsx', outdir: 'static/panel/build' },
  { name: 'console', title: 'Vera. Console', entry: 'static/console/src/App.jsx', outdir: 'static/console/build' }
];

const htmlTemplate = (title) => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${title}</title>
    <link rel="stylesheet" href="./app.css" />
  </head>
  <body>
    <div id="root"></div>
    <script src="./app.js"></script>
  </body>
</html>
`;

for (const s of SURFACES) {
  const outDir = path.join(ROOT, s.outdir);
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });
  await esbuild.build({
    entryPoints: [path.join(ROOT, s.entry)],
    bundle: true,
    minify: true,
    format: 'iife',
    jsx: 'automatic',
    target: ['es2020'],
    outfile: path.join(outDir, 'app.js'),
    define: { 'process.env.NODE_ENV': '"production"' }
  });
  fs.writeFileSync(path.join(outDir, 'index.html'), htmlTemplate(s.title), 'utf8');
  const jsSize = fs.statSync(path.join(outDir, 'app.js')).size;
  const cssSize = fs.statSync(path.join(outDir, 'app.css')).size;
  console.log(`Built ${s.name} -> ${s.outdir} (app.js ${(jsSize / 1024).toFixed(1)} KB, app.css ${(cssSize / 1024).toFixed(1)} KB)`);
}
