// Windows integration check. Run after prepare:player and build:electron.
const fs=require('node:fs'), http=require('node:http'), net=require('node:net');
const cp=require('node:child_process'), assert=require('node:assert/strict');
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const uhd=process.argv.includes('--uhd');
const clip='release/cache-check.mp4';
cp.execFileSync(require('ffmpeg-static'),['-v','error','-f','lavfi','-i','testsrc2=size=640x360:rate=24','-f','lavfi','-i','sine=frequency=440','-t',uhd?'26':'48',...(uhd?['-vf','scale=3840:2160:flags=fast_bilinear,format=yuv420p10le','-c:v','libx265','-x265-params','log-level=error:pools=4']:['-c:v','libx264']),'-preset','ultrafast','-g','48','-movflags','faststart','-y',clip]);
const size=fs.statSync(clip).size;
let requests=0;
const server=http.createServer((req,res)=>{
  requests++;
  const start=+(req.headers.range?.match(/bytes=(\d+)/)?.[1]||0);
  res.writeHead(req.headers.range?206:200,{'Content-Type':'video/mp4','Content-Length':size-start,'Accept-Ranges':'bytes',
    ...(req.headers.range?{'Content-Range':'bytes '+start+'-'+(size-1)+'/'+size}:{})});
  fs.createReadStream(clip,{start}).pipe(res);
});
let pipe;
const spawn=cp.spawn;
cp.spawn=(file,args,opts)=>{
  pipe=args.find(x=>x.startsWith('--input-ipc-server=')).split('=')[1];
  return spawn(file,[...args.slice(0,-2),'--mute=yes','--log-file=release/check-mpv.log',...args.slice(-2)],opts);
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
    const playback=cinema.playCinema(parent,'http://127.0.0.1:'+server.address().port+'/video.mp4','PrismPlay test',0,{hardwareAcceleration:true,cinemaMotion:process.argv.includes('--rife')?'rife':'off',cinemaRtx:process.argv.includes('--rtx')?'super':'off',cinemaDisk:process.argv.includes('--disk')});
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
    if(process.argv.includes('--rife')){
      console.log('RIFE',status?.rife,status?.outputFps,'fps; drops',status?.drops,'sync',await get('avsync'));
      assert.ok(status?.rife && Math.abs(status.outputFps-48)<1);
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
    cinema.controlCinema('brightness:7');
    await delay(200);
    assert.equal(await get('brightness'),7);
    cinema.controlCinema('brightness:0');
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
