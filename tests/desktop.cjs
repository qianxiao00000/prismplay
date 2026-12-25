// Run with electron tests/desktop.cjs after npm run build.
const {app} = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const temp = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'prism-check-'));
app.setPath('userData', temp);
const video = path.join(temp,'sample.mp4');
require('node:child_process').execFileSync(require('ffmpeg-static'), [
  '-loglevel','error','-f','lavfi','-i','testsrc2=size=320x180:rate=24','-t','20','-c:v','libx264','-movflags','faststart',video
]);
const server = require('node:http').createServer((req,res) => {
  res.setHeader('Access-Control-Allow-Origin','*');
  if (req.url === '/a') return res.end('#EXTM3U\n#EXTINF:-1,Demo\n/a.mp4');
  if (req.url === '/b') return res.end(JSON.stringify([{title:'Demo',url:base+'/b.mp4'}]));
  const size = fs.statSync(video).size;
  const start = Number(req.headers.range?.match(/bytes=(\d+)/)?.[1] || 0);
  res.writeHead(req.headers.range ? 206 : 200, {
    'Content-Type':'video/mp4','Content-Length':size-start,'Accept-Ranges':'bytes',
    ...(req.headers.range ? {'Content-Range':'bytes '+start+'-'+(size-1)+'/'+size} : {})
  });
  fs.createReadStream(video,{start}).pipe(res);
});
let base;
server.listen(0,'127.0.0.1',()=>{base='http://127.0.0.1:'+server.address().port});
const delay = ms => new Promise(resolve=>setTimeout(resolve,ms));
setTimeout(()=>app.exit(2),40000);
app.once('browser-window-created',(_,win)=>{
  const run = code => win.webContents.executeJavaScript(code,true);
  win.webContents.once('did-finish-load',async()=>{
    try {
      await delay(1100);
      await run("location.hash='/settings?tab=feeds'");
      await delay(750);
      assert.match(await run('document.body.innerText'),/添加并检测/);
      const sources = ['a','b'].map((id,i)=>({id,name:id,type:i?'json_api':'m3u',enabled:true,url:base+'/'+id}));
      await run('window.prismApi.store.saveSources('+JSON.stringify(sources)+').then(()=>true)');
      await run("location.hash='/search?q=Demo'");
      win.webContents.reload();
      await delay(3500);
      const label = await run("Array.from(document.querySelectorAll('summary')).find(x=>x.textContent.includes('Demo'))?.textContent");
      console.log('Subscription:',label);
      assert.match(label,/2 条线路/);
      await run("const d=Array.from(document.querySelectorAll('details')).find(x=>x.textContent.includes('Demo')); d.open=true; d.querySelector('button').click()");
      await delay(5200);
      const time = await run("document.querySelector('video')?.currentTime");
      console.log('Playback seconds:',time);
      assert.ok(time>0);
      app.exit(0);
    } catch(e) { console.error(e,await run('document.body.innerText.slice(0,220)')); app.exit(1); }
  });
});
require('../dist-electron/main.js');
