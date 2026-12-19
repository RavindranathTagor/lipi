import { build } from 'esbuild'
import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join, relative, resolve, sep } from 'node:path'
import { createRequire } from 'node:module'
import assert from 'node:assert/strict'

// Generate the AWS Gen 3 deployment spec with a small Node compute function.
// A single static site and three API routes, without an SSR framework.
const require = createRequire(import.meta.url)
const { validateHostingManifest } = require('@aws-amplifygen3/deployment-manifest')
const { assertValidRegex } = require('@aws-amplifygen3/deployment-manifest/regex')
const root = resolve(import.meta.dirname,'..')
const out = join(root,'.amplify')
const web = join(root,'dist-host')
const manifest = {
  version:1,
  routes:[
    {source:'^/api/(status|headings|reconstruct|session)$',target:{kind:'compute',computeName:'default'}},
    {source:'^/$',target:{kind:'static',uri:'/index.html'}},
    {source:'^/.*$',target:{kind:'static'}}
  ],
  compute:{default:{runtime:'NodeJs-24.x',directory:'compute/default',entrypoint:'index.js'}},
  staticAssets:'static'
}
validateHostingManifest(manifest)
for (const rule of manifest.routes) assertValidRegex(rule.source)
const required = new Set([
  'index.html','mark.svg','lipi.svg',
  'ai/config.json','ai/tokenizer.json','ai/tokenizer_config.json','ai/onnx/model_quantized.onnx',
  'ai/LICENSE.txt','ai/NOTICE.txt',
  'runtime/ort-wasm-simd-threaded.mjs','runtime/ort-wasm-simd-threaded.wasm'
])
for (const file of await readdir(web,{recursive:true,withFileTypes:true})) {
  if (file.isDirectory()) continue
  const path = join(file.parentPath,file.name)
  const name = relative(web,path).split(sep).join('/')
  assert(file.isFile() && (required.delete(name) || /^assets\/[a-zA-Z0-9._-]+\.(?:js|mjs|css|woff2)$/.test(name)),
    'Unexpected file in public build: '+name)
  if (/\.(?:onnx|wasm|woff2)$/.test(name)) continue
  const source = await readFile(path,'utf8')
  assert(!/NVIDIA_API_KEY|integrate\.api\.nvidia\.com|LIPI_(?:REQUEST_LIMIT|ALLOW_FREE_AI|ORIGIN|MODEL|SESSION|PREVIEW)|\.env\.local/.test(source),
    'Server configuration found in the frontend')
}
assert(!required.size,'Missing public assets: '+[...required].join(', '))
// Reset only generated directories. Preserve any unrelated Amplify CLI state.
for (const name of ['static','compute']) await rm(join(out,name),{force:true,recursive:true})
await mkdir(join(out,'compute/default'),{recursive:true})
await cp(web,join(out,'static'),{recursive:true})
const result = await build({
  entryPoints:[join(root,'hosting/server.mjs')], platform:'node',target:'node24',
  outfile:join(out,'compute/default/index.js'), format:'cjs', bundle:true,
  external:['pg-native'],metafile:true,
})
assert(Object.keys(result.metafile.inputs).some(f=>f.includes('@aws-sdk/credential-providers/')))
await writeFile(join(out,'compute/default/package.json'),JSON.stringify({type:'commonjs'}))
await writeFile(join(out,'deployment-manifest.json'),JSON.stringify(manifest,null,2)+'\n')
console.log('Validated Amplify Gen 3 manifest, server bundle and static editor.')
