const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const crypto=require('node:crypto')
const u=require('../dist-electron/services/updateFiles')
const data=Buffer.alloc(5242881,5)
const name='PrismPlay-Setup-3.1.1-x64.exe'
const hash=(algo,encoding)=>crypto.createHash(algo).update(data).digest(encoding)
const release=u.parseRelease({tag_name:'v3.1.1',assets:[{name,size:data.length,digest:'sha256:'+hash('sha256','hex')}]})
test('proxy failure and API rate limit fall back to manifest',async()=>{
  const r=await u.latest([async()=>{throw Error('ERR_PROXY_CONNECTION_FAILED')},async url=>url.endsWith('.yml')?
    new Response(['version: 3.1.1','  size: '+data.length,'path: '+name,'sha512: '+hash('sha512','base64')].join('\n')):
    new Response('',{status:403})])
  assert.equal(r.url,release.url)
  assert.equal(r.algorithm,'sha512')
  assert.throws(()=>u.parseManifest('version: 3.1.1'))
})
test('reject corrupt cache, interrupted stream and invalid digest before accepting valid chunks',async t=>{
  const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'prism-update-'))
  const target=path.join(dir,name)
  t.after(()=>{fs.unlinkSync(target);fs.rmdirSync(dir)})
  const bad=Buffer.alloc(data.length)
  fs.writeFileSync(target,bad)
  const seen=[]
  const routes=[()=>new Response(new ReadableStream({start(c){c.error(Error('offline'))}})),()=>new Response(bad),
    ()=>new Response(new Blob([data]))].map(request=>({request,url:release.url}))
  assert.equal(await u.downloadFile(release,dir,routes,(_,__,i)=>seen.push(i)),target)
  assert.deepEqual([...new Set(seen)],[0,1,2])
  assert.deepEqual(fs.readdirSync(dir),[name])
  assert.equal(await u.downloadFile(release,dir,[],()=>{}),target)
})
