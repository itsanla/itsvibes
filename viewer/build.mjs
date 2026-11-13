// Membangun penampil ke folder web itsvibes: node build.mjs <folder web>
// Hasil: <folder>/viewer.html (tanpa cache) dan <folder>/assets/viewer/*-<hash>.js|css (cache permanen).
// Library tiap format dipecah ke chunk sendiri, jadi membuka docx tidak ikut mengunduh library pptx.
import { build } from 'esbuild'
import fs from 'node:fs'
import path from 'node:path'

const out = process.argv[2]
if (!out) throw new Error('Pakai: node build.mjs <folder web>')
const here = path.dirname(new URL(import.meta.url).pathname)
const dir = path.join(out, 'assets', 'viewer')
fs.rmSync(dir, { recursive: true, force: true })
const r = await build({
  entryPoints: { viewer: path.join(here, 'src/main.ts'), style: path.join(here, 'src/viewer.css') },
  bundle: true,
  splitting: true,
  format: 'esm',
  minify: true,
  target: 'es2020',
  outdir: dir,
  entryNames: '[name]-[hash]',
  chunkNames: '[name]-[hash]',
  metafile: true,
  logLevel: 'warning',
})
const url = entry => '/' + path.relative(out, Object.keys(r.metafile.outputs).find(o => r.metafile.outputs[o].entryPoint?.endsWith(entry))).split(path.sep).join('/')
const html = fs.readFileSync(path.join(here, 'viewer.html'), 'utf8').replace('%JS%', url('src/main.ts')).replace('%CSS%', url('src/viewer.css'))
fs.writeFileSync(path.join(out, 'viewer.html'), html)
for (const [f, o] of Object.entries(r.metafile.outputs)) console.log(`${path.basename(f)} ${(o.bytes / 1024).toFixed(0)} KB`)
