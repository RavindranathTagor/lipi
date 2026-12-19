import test from 'node:test'
import assert from 'node:assert/strict'
import { createQuota, validLimit } from '../hosting/quota.mjs'
import { available, enabled, POST } from '../hosting/api.mjs'
import { launchCode, evaluationCookie, authorized, startEvaluation } from '../hosting/evaluation.mjs'
import { Readable } from 'node:stream'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { setTimeout as wait } from 'node:timers/promises'

const env = { LIPI_ORIGIN: 'https://example.invalid', LIPI_REQUEST_LIMIT: '7',
  AMPLIFY_ENVIRONMENT_NAME: 'preview', LIPI_PREVIEW_SECRET: 'a'.repeat(64),
  LIPI_ALLOW_FREE_AI: 'yes', NVIDIA_API_KEY: 'testing'.repeat(4) }
test('only configured evaluation sessions can use the server model', async()=>{
  assert.equal(enabled(env), true)
  for (const key of Object.keys(env)) assert.equal(enabled({...env,[key]:undefined}), false)
  assert.equal(enabled({...env,LIPI_MODEL:'nope'}),false)
  assert.equal(available(new Request('https://other.invalid/api/status'),env),false)
  const url = env.LIPI_ORIGIN + '/api/status'
  const headers = { cookie: evaluationCookie(launchCode(env),env).split(';')[0] }
  assert.equal(available(new Request(url),env),false)
  assert.equal(available(new Request(url,{headers}),env),true)
  assert.equal(available(new Request(url,{headers}),{...env,LIPI_REQUEST_LIMIT:'provider'}),true)
  assert.equal(enabled({...env,LIPI_REQUEST_LIMIT:'unlimited'}),false)
  assert.equal(enabled({...env,LIPI_REQUEST_LIMIT:'provider',AMPLIFY_ENVIRONMENT_NAME:'production'}),false)
  const result=await POST({request:new Request('http://localhost/api/headings',{method:'POST'})})
  assert.equal(result.status,503)
  assert.equal(await result.text(),'')
})
test('evaluation sessions expire and are bound to the exact site and secret',async()=>{
  const code = launchCode(env)
  const cookie = evaluationCookie(code,env)
  assert.match(cookie,/; Path=\/; HttpOnly; Secure; SameSite=Strict$/)
  const pair = cookie.split(';')[0]
  assert.equal(authorized('other=x; '+pair,env),true)
  assert.equal(authorized(pair,env,Date.now()+8*3600000),false)
  assert.equal(authorized(pair+'; '+pair,env),false)
  assert.equal(authorized(pair,{...env,LIPI_ORIGIN:'https://other.invalid'}),false)
  assert.equal(authorized(pair,{...env,LIPI_PREVIEW_SECRET:'0'.repeat(64)}),false)
  assert.equal(authorized(pair.slice(0,-2),env),false)
  assert.equal(evaluationCookie(pair.split('.')[1],env),null)
  async function post(body) {
    const req = Readable.from([Buffer.from(body)])
    req.headers = { 'content-type':'application/x-www-form-urlencoded' }
    return startEvaluation(req,env)
  }
  assert.ok(await post('code='+code))
  assert.equal(await post('code='+code+'&foo=x'),null)
  assert.equal(await post('code='+'0'.repeat(64)),null)
})
test('invalid limits and aborted requests do not connect',async()=>{
  let calls=0
  for(const value of ['0','-1','1.5','1e3','01',null,undefined,'1000001','']) {
    assert.equal(validLimit(value),false)
    assert.equal(await createQuota(value,()=>{calls++})({}),false)
  }
  assert.equal(await createQuota('7',()=>{calls++})({signal:AbortSignal.abort()}),false)
  assert.equal(calls,0)
})
test('the compute host can differ from the site but a different browser origin is rejected', async t=>{
  const free = createServer().listen(0,'127.0.0.1')
  await once(free,'listening')
  const address = '127.0.0.1:' + free.address().port
  await new Promise(resolve=>free.close(resolve))
  const child = spawn(process.execPath,['hosting/server.mjs'],{
    env:{...env,AWS_LAMBDA_HTTP_ENDPOINT:address,LIPI_REQUEST_LIMIT:'provider'},
    windowsHide:true,stdio:'ignore',
  })
  t.after(()=>{ child.kill() })
  const url = 'http://' + address + '/api/'
  let status
  for (let i = 0; i < 100 && !status; i++) {
    status = await fetch(url+'status').catch(()=>null)
    if (!status) await wait(100)
  }
  assert.deepEqual(await status.json(),{ai:false})
  const login = await fetch(url+'session',{method:'POST',redirect:'manual',
    headers:{'content-type':'application/x-www-form-urlencoded'},body:'code='+launchCode(env)})
  assert.equal(login.status,303)
  assert.equal(login.headers.get('location'),'/')
  const cookie = login.headers.get('set-cookie').split(';')[0]
  const active = await fetch(url+'status',{headers:{cookie}})
  assert.deepEqual(await active.json(),{ai:true})
  const wrong = await fetch(url+'headings',{method:'POST',headers:{cookie,origin:'https://other.invalid',
    'x-forwarded-host':'example.invalid','x-lipi-consent':'headings','content-type':'application/json'},body:'[]'})
  assert.equal(wrong.status,403)
})
test('a reservation needs a successful atomic update',async()=>{
  for(const rowCount of [1,0]) {
    const check=createQuota('7',()=>({async query(statement,params) {
      assert.match(statement,/on conflict/i)
      assert.deepEqual(params,[7])
      return {rowCount}
    }}))
    assert.equal(await check({}),!!rowCount)
  }
})
