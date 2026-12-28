// Windows integration check. Run after prepare:player and build:electron.
const fs=require('node:fs'), http=require('node:http'), net=require('node:net');
const cp=require('node:child_process'), assert=require('node:assert/strict');
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const hdr=process.argv.includes('--pq');
const uhd=process.argv.includes('--uhd');
const clip=process.env.PRISM_TEST_CLIP||(hdr?'release/cache-pq.mp4':'release/cache-check.mp4');
if(!process.env.PRISM_TEST_CLIP)cp.execFileSync(require('ffmpeg-static'),['-v','error','-f','lavfi','-i','testsrc2=size=640x360:rate=24','-f','lavfi','-i','sine=frequency=440','-t',uhd?'26':'48',...(hdr?['-vf','format=yuv420p10le','-c:v','libx265','-x265-params','log-level=error:pools=4','-color_trc','smpte2084','-color_primaries','bt2020','-colorspace','bt2020nc']:uhd?['-vf','scale=3840:2160:flags=fast_bilinear,format=yuv420p10le','-c:v','libx265','-x265-params','log-level=error:pools=4']:['-c:v','libx264']),'-preset','ultrafast','-g','48','-movflags','faststart','-y',clip]);
const size=fs.statSync(clip).size;
let requests=0;
const interrupt=process.argv.includes('--interrupt');
let disconnected=false, resumed=false;
const server=http.createServer((req,res)=>{
  requests++;
  const start=+(req.headers.range?.match(/bytes=(\d+)/)?.[1]||0);
  if(disconnected){
    console.log('Reconnect byte offset',start);
    if(start===524288)resumed=true;
  }
  res.writeHead(req.headers.range?206:200,{'Content-Type':'video/mp4','Content-Length':size-start,'Accept-Ranges':'bytes',
    ...(req.headers.range?{'Content-Range':'bytes '+start+'-'+(size-1)+'/'+size}:{})});
  if(interrupt && !disconnected && start===0){
    disconnected=true;
    const partial=fs.createReadStream(clip,{start,end:524287});
    partial.pipe(res,{end:false});
    partial.once('end',()=>setTimeout(()=>res.destroy(),50));
  }else fs.createReadStream(clip,{start}).pipe(res);
});
const soak=Number(process.env.PRISM_SOAK_SECONDS)||0;
let pipe,player;
const spawn=cp.spawn;
cp.spawn=(file,args,opts)=>{
  pipe=args.find(x=>x.startsWith('--input-ipc-server=')).split('=')[1];
  return player=spawn(file,[...args.slice(0,-2),...(soak?['--loop-file=inf','--window-minimized=yes']:[]),'--mute=yes','--log-file=release/'+(soak?'check-soak':'check-mpv')+'.log',...args.slice(-2)],opts);
};
require('electron');
require.cache[require.resolve('electron')].exports={app:{isPackaged:false}};
const cinema=require('../dist-electron/services/cinema');
server.listen(0,'127.0.0.1',async()=>{
  let socket;
  try{
    const parent=new (require('events').EventEmitter)();
    let status;
    parent.webContents={isDestroyed:()=>false,send:(name,data)=>{if(name==='cinema:status')status=data}};
    const playback=cinema.playCinema(parent,'http://127.0.0.1:'+server.address().port+'/video.mp4','PrismPlay test',0,{hardwareAcceleration:true,cinemaRifeMode:process.argv.includes('--light')?'light':'auto',cinemaMotion:hdr||process.argv.includes('--rife')?'rife':'off',cinemaRtx:process.argv.includes('--rtx')?'super':'off',cinemaDisk:process.argv.includes('--disk')});
    await delay(process.argv.includes('--rife')?13500:4500);
    socket=net.connect(pipe);
    let tail='',id=0;
    const pending=new Map();
    socket.on('error',console.error);
    socket.on('data',data=>{
      const lines=(tail+data).split('\n');tail=lines.pop();
      for(const line of lines){const msg=JSON.parse(line);pending.get(msg.request_id)?.(msg)}
    });
    const command=(...command)=>new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('IPC timeout')),3500);
      pending.set(++id,msg=>{clearTimeout(timer);pending.delete(msg.request_id);msg.error==='success'?resolve(msg.data):reject(Error(msg.error))});
      socket.write(JSON.stringify({command,request_id:id})+'\n');
    });
    const get=k=>command('get_property',k);
    if(soak){
      const started=Date.now();
      let last=-1,loops=0;
      const samples=[];
      while(Date.now()-started<soak*1000){
        const position=await get('time-pos');
        if(position<last)loops++;
        assert.ok(position!==last && !status.recovered && await get('vo-configured'));
        last=position;
        if(!samples.length||Date.now()-samples.at(-1).at>=28000){
          const [rss,cpu]=cp.execFileSync('powershell.exe',['-NoProfile','-Command',
            '$p=Get-Process -Id '+player.pid+'; [int]($p.WorkingSet64/1MB); [int]$p.CPU'],{windowsHide:true}).toString().trim().split(/\s+/).map(Number);
          samples.push({at:Date.now(),rss,cpu,drops:status.drops});
          fs.writeFileSync('release/soak-progress.json',JSON.stringify({loops,samples},null,2));
          console.log('Soak',samples.at(-1),loops);
        }
        await delay(3000);
      }
      fs.writeFileSync('release/soak-results.json',JSON.stringify({loops,samples},null,2));
      assert.ok(samples.every(s=>Number.isFinite(s.rss)&&s.rss>0));
      await command('quit');
      await playback;
      return;
    }
    if(process.argv.includes('--rife')){
      if(process.argv.includes('--light')){
        const fx=(await get('vf')).find(f=>f.label==='prismfx');
        assert.equal(fx?.params?.['concurrent-frames'],'1');
        assert.equal(fx?.params?.['buffered-frames'],'2');
      }
      console.log('RIFE',status?.rife,status?.outputFps,'fps; drops',status?.drops,'sync',await get('avsync'));
      if(process.argv.includes('--adaptive')){
        await delay(10500);
        const log=fs.readFileSync('release/check-mpv.log','utf8');
        const two=log.indexOf('using 2 concurrent requests');
        const one=log.indexOf('using 1 concurrent requests');
        console.log('Adaptive',status.rife,status.outputFps,status.enhancementActive,'reduced',one>two,'sync',await get('avsync'));
        assert.ok(two>=0);
        if(status.enhancementActive)assert.ok(status.rife && Math.abs(status.outputFps-48)<1);
        else assert.ok(one>two && await get('vo-configured'));
        assert.ok(Math.abs(await get('avsync'))<0.35);
        const t=await get('time-pos');
        await delay(1200);
        assert.ok((await get('time-pos'))>t+0.6);
        await command('quit');
        await playback;
        return;
      }
      assert.ok(status?.rife && Math.abs(status.outputFps-48)<1);
    }
    if(process.argv.includes('--loss')){
      const before=await get('audio-pts');
      await command('set_property','vid','no');
      await delay(1200);
      assert.ok((await get('audio-pts'))>before && !(await get('vo-configured')));
      for(let i=0;i<20 && !(status?.recovered && status.software && await get('vo-configured'));i++)await delay(500);
      console.log('Output recovery',status.recovered,status.decoder,await get('vo-configured'));
      assert.ok(status.recovered && status.software && await get('vo-configured'));
      assert.ok((await get('video-out-params')).w>0);
    }
    if(hdr){
      const params=await get('video-params');
      console.log('HDR',params.gamma,params.primaries,status.enhancementActive);
      assert.equal(params.gamma,'pq');
      assert.equal(params.primaries,'bt.2020');
      assert.equal(status.enhancementActive,false);
      cinema.controlCinema('color:compat');
      await delay(1500);
      assert.ok(status.compat && status.sdr && status.software);
      assert.equal(await get('target-prim'),'bt.709');
      cinema.controlCinema('color:restore');
      await delay(1500);
      assert.ok(!status.compat && !status.sdr);
      assert.equal(String(await get('hwdec')),'auto-copy');
    }
    if(process.argv.includes('--clocks')){
      const clocks=()=>Promise.all(['estimated-frame-number','audio-pts'].map(get));
      const first=await clocks();
      await delay(1000);
      const second=await clocks();
      console.log('Video/audio clocks',first,second);
      assert.ok(first.every((n,i)=>Number.isFinite(n)&&second[i]>n));
      assert.equal(status.recovered,false);
    }
    await command('set_property','pause',true);
    console.log('VO configured',await get('vo-configured'),(await get('video-out-params')).w);
    assert.equal(await get('border'),false);
    if(process.argv.includes('--disk')){
      assert.ok(status.disk);
      assert.ok(!fs.readFileSync('release/check-mpv.log','utf8').includes('Failed to create file cache'),'disk cache unavailable');
    }
    if(status.disk)assert.ok((await get('demuxer-cache-state'))['file-cache-bytes']>0);
    assert.ok(status.tracks.some(t=>t.type==='audio'));
    cinema.controlCinema('color:sdr');
    await delay(250);
    assert.equal(await get('tone-mapping'),'bt.2390');
    assert.equal(await get('gamut-mapping-mode'),'perceptual');
    cinema.controlCinema('color:auto');
    await delay(250);
    assert.equal(await get('tone-mapping'),'auto');
    assert.equal(await get('gamut-mapping-mode'),'auto');
    cinema.controlCinema('brightness:7');
    await delay(200);
    assert.equal(await get('brightness'),7);
    cinema.controlCinema('brightness:0');
    cinema.controlCinema('speed:1.5');
    cinema.controlCinema('mute');
    await delay(750);
    assert.equal(await get('speed'),1.5);
    assert.equal(status.rate,1.5);
    assert.equal(status.muted,false);
    cinema.controlCinema('mute');
    cinema.controlCinema('speed:1');
    await delay(500);
    assert.equal(await get('mute'),true);
    await command('keypress','TAB');
    const ahead=await get('demuxer-cache-duration');
    const start=await get('time-pos'),before=requests;
    console.log('Renderer',await get('current-vo'),'Buffered',ahead,'Start',start);
    for(let i=1;i<=3;i++){
      await command('keypress','RIGHT');await delay(process.argv.includes('--rife')?2000:500);
      const t=await get('time-pos');
      console.log('After seek',i,t,'new requests',requests-before);
      assert.ok(Math.abs(t-start-i*5)<0.3);
    }
    await command('script-message-to','osc','osc-visibility','always','no');
    await delay(750);
    assert.ok(status?.paused && status.ahead>0 && Math.abs(status.time-start-15)<0.3);
    await command('screenshot-to-file',require('path').resolve('release/cache-frame.png'),'window');
    assert.equal(requests,before);
    if(interrupt)assert.ok(disconnected && resumed,'expected a nonzero byte range after disconnect');
    await command('keypress','LEFT');
    await delay(800);
    assert.ok(Math.abs((await get('time-pos'))-start-10)<0.3);
    assert.equal(requests,before);
    if(process.argv.includes('--end')){
      await command('seek',-1,'absolute+exact');
      await command('set_property','pause',false);
    }else await command('quit');
    const result=await playback;
    console.log(result);
    assert.ok(result.ready);
    assert.equal(result.ended,process.argv.includes('--end'));
  }catch(e){console.error(e);process.exitCode=1}
  finally{socket?.destroy();cinema.closeCinema();server.close()}
});
