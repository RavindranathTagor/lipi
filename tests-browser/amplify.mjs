import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { setTimeout as wait } from 'node:timers/promises'
import { once } from 'node:events'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { Document, HeadingLevel, Packer, Paragraph } from 'docx'

// Exercise the actual deployment manifest and the shipped compute bundle.
// Give the emulator no cloud credentials, provider secret or data connection.
const root = resolve(import.meta.dirname, '..')
const free = createServer()
free.listen(0,'127.0.0.1')
await once(free,'listening')
const port=free.address().port
await new Promise(resolve=>free.close(resolve))
const origin = 'http://127.0.0.1:'+port
const emulator = resolve(root,'node_modules/@aws-amplifygen3/deployment-manifest/dist/cjs/emulator/hosting-emulator.js')
const env = Object.fromEntries(Object.entries(process.env).filter(([k])=>/^(PATH|SystemRoot|temp|tmp|comspec|windir|PATHEXT)$/i.test(k)))
env.LIPI_ORIGIN = origin.replace('http:','https:')
const server = spawn(process.execPath,[emulator,'--output-dir',resolve(root,'.amplify'),'--port',String(port)],
  {env,windowsHide:true,stdio:['ignore','pipe','pipe']})
let log='', browser
server.stdout.on('data',data=>log+=data)
server.stderr.on('data',data=>log+=data)
try {
  for(let i=0;i<150;i++){
    if(server.exitCode!==null) throw Error('Amplify emulator stopped')
    if(log.includes('Hosting emulator listening'))break
    await wait(100)
  }
  let status
  for(let i=0;i<60;i++){
    status = await fetch(origin+'/api/status')
    if(status.status!==502)break
    await wait(100)
  }
  assert.equal(status.status,200)
  assert.deepEqual(await status.json(),{ai:false})
  for(const path of ['/api/headings','/api/reconstruct']){
    const post=await fetch(origin+path,{method:'POST',headers:{'Content-Type':'application/json',origin:env.LIPI_ORIGIN},body:'{}'})
    assert.equal(post.status,503)
    assert.equal(await post.text(),'')
  }
  for(const path of ['/scripts/nvidia.mjs','/compute/default/index.js','/.env','/ai/model.onnx','/deployment-manifest.json']){
    const res=await fetch(origin+path)
    assert([403,404].includes(res.status),path+' returned '+res.status)
  }
  browser = await chromium.launch({channel:process.env.BROWSER_CHANNEL || "chrome",headless:true})
  const p=await browser.newPage()
  const errors=[], models=[]
  p.on('pageerror',e=>errors.push(e.message))
  await p.route('**/*',r=>{
    const req=r.request()
    if(req.method()!=='GET'||(/^https?:/.test(req.url())&&!req.url().startsWith(origin+'/'))||
        req.url().startsWith(origin+'/api/') && req.url()!==origin+'/api/status'){
      errors.push('unexpected request')
      return r.abort()
    }
    if (req.url().endsWith('.onnx')) models.push(req.url())
    return r.continue()
  })
  const ready=p.waitForResponse(origin+'/api/status',{timeout:10000})
  const home=await p.goto(origin)
  assert.equal(home.status(),200)
  assert.equal((await ready).status(),200)
  await p.locator('#aiToggle').waitFor({state:'visible'})
  assert(await p.locator('#aiToggle input').isChecked())
  assert(await p.locator('.demoPrivacy').isVisible())
  assert.equal(await p.locator('.demoPrivacy').innerText(),'Formatted in your browser. Nothing is uploaded.')
  assert(await p.locator('#privacyText').isHidden())
  assert.deepEqual(models,[],'No model download on landing')
  const buffer=await Packer.toBuffer(new Document({sections:[{children:[
    new Paragraph({heading:HeadingLevel.TITLE,text:"Deployment Verification"}),
    new Paragraph("A. Writer"),new Paragraph("Abstract: A private manuscript for testing."),
    new Paragraph("Introduction"),
    new Paragraph("Here we test the packaged editor with a private manuscript."),
    new Paragraph("Concluding observations"),
    new Paragraph("The test document ends here.")
  ]}]}))
  await p.setInputFiles('#file',{name:'example.docx',mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',buffer})
  await p.locator('#pages .paragraph').first().click({timeout:30000})
  assert.equal(await p.locator('#sharing').isVisible(),false)
  assert.deepEqual(models,[origin+'/ai/onnx/model_quantized.onnx'])
  assert.match(await p.locator('#pages').innerText(),/II\. Concluding observations/)
  await p.keyboard.type('Edited ')
  await p.waitForTimeout(450)
  assert.match(await p.locator('#pages').innerText(),/Edited/)
  await p.click('#download')
  const download=p.waitForEvent('download')
  await p.click('#word')
  assert.equal(await (await download).failure(),null)
  const pdf=await p.pdf({preferCSSPageSize:true})
  assert(pdf.length>1000)
  assert.deepEqual(errors,[])
  console.log('Amplify emulator passed root, status, guarded API, private files, browser AI inference, DOCX import, edits, Word and PDF.')
} catch (error) {
  console.error(log.slice(-1200))
  throw error
} finally {
  await browser?.close()
  if(server.exitCode===null) {
    if(process.platform==='win32') {
      const stop=spawn('taskkill.exe',['/pid',String(server.pid),'/T','/F'],{windowsHide:true,stdio:'ignore'})
      await once(stop,'exit')
    } else server.kill()
  }
}
