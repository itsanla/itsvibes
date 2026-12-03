// Membangun penampil ke folder web itsvibes: node build.mjs <folder web>
// Hasil: <folder>/viewer.html (tanpa cache) dan <folder>/assets/viewer/*-<hash>.js|css (cache permanen).
// Worker pdf.js disalin apa adanya (sudah diperkecil) dengan nama ber-hash, alamatnya ditulis ke viewer.html.
import { build } from 'esbuild'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

const out = process.argv[2]
if (!out) throw new Error('Pakai: node build.mjs <folder web>')
const here = path.dirname(new URL(import.meta.url).pathname)
const dir = path.join(out, 'assets', 'viewer')
fs.rmSync(dir, { recursive: true, force: true })
const r = await build({
  entryPoints: {
    viewer: path.join(here, 'src/main.ts'), style: path.join(here, 'src/viewer.css'),
    terminal: path.join(here, 'src/terminal.ts'), 'terminal-style': path.join(here, 'src/terminal.css'),
    editor: path.join(here, 'src/editor.ts'), 'editor-style': path.join(here, 'src/editor.css'),
  },
  bundle: true,
  splitting: true,
  format: 'esm',
  minify: true,
  target: 'es2022',
  outdir: dir,
  entryNames: '[name]-[hash]',
  chunkNames: '[name]-[hash]',
  metafile: true,
  logLevel: 'warning',
})
const url = entry => '/' + path.relative(out, Object.keys(r.metafile.outputs).find(o => r.metafile.outputs[o].entryPoint?.endsWith(entry))).split(path.sep).join('/')
const worker = fs.readFileSync(path.join(here, 'node_modules/pdfjs-dist/build/pdf.worker.min.mjs'))
const workerName = `pdf.worker-${crypto.createHash('sha256').update(worker).digest('hex').slice(0, 8)}.mjs`
fs.writeFileSync(path.join(dir, workerName), worker)
const html = fs
  .readFileSync(path.join(here, 'viewer.html'), 'utf8')
  .replace('%JS%', url('src/main.ts'))
  .replace('%CSS%', url('src/viewer.css'))
  .replace('%WORKER%', `/assets/viewer/${workerName}`)
fs.writeFileSync(path.join(out, 'viewer.html'), html)
// halaman terminal dan editor memakai dasar yang sama (token di fragmen, dipakai drawer web dan WebView Android)
for (const page of ['terminal', 'editor']) {
  fs.writeFileSync(
    path.join(out, `${page}.html`),
    fs.readFileSync(path.join(here, `${page}.html`), 'utf8').replace('%JS%', url(`src/${page}.ts`)).replace('%CSS%', url(`src/${page}.css`)),
  )
}
for (const [f, o] of Object.entries(r.metafile.outputs)) console.log(`${path.basename(f)} ${(o.bytes / 1024).toFixed(0)} KB`)
