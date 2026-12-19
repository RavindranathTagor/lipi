// A clean source tree for an Amplify build. Do not serve this archive as a website.
import { lstat, mkdir, readdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import JSZip from 'jszip'

const args = process.argv.slice(2)
if (args.length && (args.length !== 2 || args[0] !== '--out-dir' || !args[1])) {
  throw Error('Usage: node scripts/package-source.mjs [--out-dir <directory>]')
}
const root = resolve(import.meta.dirname, '..')
const out = args.length ? resolve(args[1]) : join(root, 'output', 'deploy')
const name = 'lipi-amplify-source.zip'
const sources = []

// Enumerate only known source locations. Never walk the local paper or model caches.
const manifests = new Set([
  '.amplifyignore', '.gitignore', '.gitattributes', 'README.md', 'DEPLOYMENT.md', 'Start-Lipi.cmd',
  'amplify.jsonc', 'package.json', 'package-lock.json', 'vite.config.js',
  'formatter/index.html', 'formatter/public/lipi.svg', 'formatter/public/mark.svg',
  'hosting/package.json', 'hosting/package-lock.json', 'hosting/tsconfig.json',
])
const folders = new Set(['formatter','formatter/public','formatter/exports','formatter/readers',
  'scripts','tests-browser','hosting','migrations'])
const excluded = /^(?:node_modules|build|dist|output|runtime|coverage)$|(?:^|[._-])(?:keys?|pem|secrets?|credentials?|private|env)(?:[._-]|$)/i
function allowed(path) {
  return manifests.has(path) || /^formatter\/[^/]+\.(?:css|js)$/.test(path) ||
    /^formatter\/(?:readers|exports)\/[^/]+\.js$/.test(path) ||
    /^(?:scripts|tests-browser)\/[^/]+\.mjs$/.test(path) ||
    /^migrations\/[^/]+\.sql$/.test(path) || /^hosting\/.+\.(?:js|mjs|ts|astro)$/.test(path)
}
async function collect(folder = '') {
  for (const item of await readdir(join(root, folder), { withFileTypes: true })) {
    const path = folder ? folder + '/' + item.name : item.name
    if (!manifests.has(path) && (item.name.startsWith('.') || excluded.test(item.name))) continue
    const descend = folders.has(path) || path.startsWith('hosting/')
    if (!descend && !allowed(path)) continue
    if (item.isSymbolicLink() || /[\\:\x00-\x1f]/.test(item.name)) throw Error('Unsafe source path: ' + path)
    if (item.isDirectory() && descend) await collect(path)
    else if (item.isFile() && allowed(path)) sources.push(path)
  }
}
await collect()
for (const required of ['amplify.jsonc','package.json','package-lock.json','vite.config.js','DEPLOYMENT.md',
  'hosting/server.mjs','hosting/api.mjs','hosting/quota.mjs','scripts/build-amplify.mjs',
  'scripts/hosted.mjs','scripts/nvidia.mjs','migrations/20261219183843_ai_quota.sql',
  'formatter/index.html','formatter/main.js','formatter/public/lipi.svg','formatter/public/mark.svg']) {
  if (!sources.includes(required)) throw Error('Missing source file: ' + required)
}

const zip = new JSZip()
const date = new Date('1980-01-01T00:00:00Z')
// Catch obvious hardcoded secrets as an additional check. Never report the value.
const credential = /-----BEGIN [A-Z ]*PRIVATE KEY-----|(?:AKIA|ASIA)[A-Z0-9]{16}\b|(?:api[_-]?key|secret|password|token)["']?\s*[:=]\s*["'][A-Za-z0-9_+/.=-]{18,}["']|Bearer\s+[A-Za-z0-9_+/.=-]{18,}|https?:\/\/[^/\s"']+:[^/\s"']+@/i
for (const path of sources.sort()) {
  const file = join(root,path)
  const info = await lstat(file)
  if (!info.isFile() || info.nlink !== 1) throw Error('Refusing linked source: ' + path)
  const data = await readFile(file)
  if (data.includes(0) || credential.test(data.toString('utf8'))) throw Error('Review source before packaging: ' + path)
  zip.file(path,data,{ date, createFolders:false, unixPermissions:0o100644 })
}
const bytes = await zip.generateAsync({ type:'nodebuffer', platform:'UNIX', compression:'DEFLATE', compressionOptions:{ level:9 } })
await mkdir(out,{ recursive:true })
const temp = join(out,'.'+randomUUID()+'.tmp')
await writeFile(temp,bytes,{flag:'wx',mode:0o600})
try {
  await rename(temp,join(out,name))
} catch (error) {
  await unlink(temp)
  throw error
}
console.log('Amplify source archive ('+sources.length+' files): '+join(out,name))
