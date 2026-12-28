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

test('resume a short response from the first missing byte across calls',async t=>{
  const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'prism-resume-'))
  t.after(()=>{fs.unlinkSync(path.join(dir,name));fs.rmdirSync(dir)})
  const run=request=>u.downloadFile(release,dir,[{request,url:release.url}],()=>{})
  await assert.rejects(run(()=>new Response(data.subarray(0,500))))
  await run((_,options)=>{
    assert.equal(options.headers.Range,'bytes=500-')
    return new Response(data.subarray(500),{status:206,headers:{'Content-Range':'bytes 500-'+(data.length-1)+'/'+data.length}})
  })
  assert.deepEqual(fs.readdirSync(dir),[name])
})

test('discard mismatched range and restart from byte zero',async t=>{
  const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'prism-range-'))
  t.after(()=>{fs.unlinkSync(path.join(dir,name));fs.rmdirSync(dir)})
  const routes=[
    ()=>new Response(data.subarray(0,100)),
    ()=>new Response(data,{status:206,headers:{'Content-Range':'bytes 0-99/'+data.length}}),
    (_,opts)=>{assert.equal(opts.headers.Range,undefined);return new Response(data)}
  ].map(request=>({request,url:release.url}))
  await u.downloadFile(release,dir,routes,()=>{})
  assert.deepEqual(fs.readdirSync(dir),[name])
})

const {installerTemp,snapshotConfig,launchInstaller}=require('../dist-electron/services/installer')
test('installer uses a writable fallback, protects current config and keeps the last readable snapshot',t=>{
  const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'pp-setup-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const source=path.join(dir,'prismplay-data.json')
  fs.writeFileSync(source,'{"history":[]}')
  const before=process.env.TEMP
  const temp=installerTemp([source,dir],1)
  assert.equal(temp,path.join(dir,'PrismPlay','InstallerTemp'))
  assert.deepEqual(fs.readdirSync(temp),[])
  assert.equal(process.env.TEMP,before)
  assert.throws(()=>installerTemp([dir],Number.MAX_SAFE_INTEGER),/空间不足/)
  snapshotConfig(dir)
  fs.writeFileSync(source,'{')
  assert.throws(()=>snapshotConfig(dir))
  assert.equal(fs.readFileSync(path.join(dir,'prismplay-before-update.json'),'utf8'),'{"history":[]}')
})
test('failed spawn and early exit both keep the host open',async()=>{
  const dir=require('node:os').tmpdir()
  await assert.rejects(launchInstaller(path.join(dir,'missing-prismplay-xyz.exe'),dir),/ENOENT/)
  await assert.rejects(launchInstaller(process.execPath,dir),/提前退出/)
})

const {recoverConfig,cancelRecovery}=require('../dist-electron/services/installer')
test('portable selects only the matching ZIP, never falls back to the installer manifest',async()=>{
  const archive='PrismPlay-Portable-3.1.1-x64.zip'
  const info={tag_name:'v3.1.1',assets:[name,archive].map(name=>({name,size:data.length,digest:'sha256:'+hash('sha256','hex')}))}
  assert.equal(u.parseRelease(info).name,name)
  const r=await u.latest([async()=>Response.json(info)],true)
  assert.equal(r.name,archive)
  assert.ok(r.url.endsWith('/'+archive))
  info.assets.pop()
  await assert.rejects(u.latest([async url=>{
    assert.ok(!url.endsWith('.yml'))
    return Response.json(info)
  }],true),/ZIP/)
})
test('only damaged or missing target-version configuration is restored once',t=>{
  const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'pp-recovery-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const source=path.join(dir,'prismplay-data.json')
  const backup=path.join(dir,'prismplay-before-update.json')
  fs.writeFileSync(source,'{"history":[1]}')
  snapshotConfig(dir,'3.4.0')
  fs.writeFileSync(source,'{')
  assert.equal(recoverConfig(dir,'3.3.0'),false)
  assert.equal(recoverConfig(dir,'3.4.0'),true)
  assert.equal(fs.readFileSync(source,'utf8'),'{"history":[1]}')
  assert.ok(fs.readdirSync(dir).some(n=>n.startsWith('prismplay-damaged-')))
  assert.equal(recoverConfig(dir,'3.4.0'),false)
  snapshotConfig(dir,'3.4.1')
  fs.writeFileSync(source,'{"history":[2]}')
  assert.equal(recoverConfig(dir,'3.4.1'),false)
  assert.equal(fs.readFileSync(source,'utf8'),'{"history":[2]}')
  snapshotConfig(dir,'3.4.2')
  fs.unlinkSync(source)
  assert.equal(recoverConfig(dir,'3.4.2'),true)
  snapshotConfig(dir,'3.4.3')
  fs.writeFileSync(source,'{')
  fs.writeFileSync(backup,'{}')
  assert.throws(()=>recoverConfig(dir,'3.4.3'),/校验失败/)
  assert.equal(fs.readFileSync(source,'utf8'),'{')
  cancelRecovery(dir)
  assert.equal(recoverConfig(dir,'3.4.3'),false)
})

test('stable release upgrades the matching dev build, never downgrades a newer preview',()=>{
  assert.ok(u.isNewStable('3.4.0','3.4.0-dev.1'))
  assert.ok(u.isNewStable('3.10.0','v3.9.9'))
  assert.equal(u.isNewStable('3.4.0','3.4.0+local'),false)
  assert.equal(u.isNewStable('3.4.0','3.5.0-beta.1'),false)
  assert.equal(u.isNewStable('3.5.0-dev.1','3.4.0'),false)
})

test('rollback keeps only a verified matching installer and offers the original release page offline',async t=>{
  const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'prism-rollback-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const cache=path.join(dir,'installer.exe')
  fs.writeFileSync(cache,data)
  const request=async()=>new Response(['version: 3.1.1','  size: '+data.length,'path: '+name,'sha512: '+hash('sha512','base64')].join('\n'))
  assert.equal(await u.prepareRollback(dir,'3.1.2',cache,[request]),undefined)
  assert.match(fs.readFileSync(path.join(dir,'rollback','v3.1.2','GitHub.url'),'utf8'),/tag\/v3\.1\.2/)
  fs.writeFileSync(cache,Buffer.alloc(data.length))
  assert.equal(await u.prepareRollback(dir,'3.1.1',cache,[request]),undefined)
  fs.writeFileSync(cache,data)
  const saved=await u.prepareRollback(dir,'3.1.1',cache,[request])
  assert.equal(await u.verified(saved,release),true)
})
