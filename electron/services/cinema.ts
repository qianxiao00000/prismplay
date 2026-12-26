import { app, BrowserWindow } from 'electron';
import { spawn } from 'child_process';
import { connect, Socket } from 'net';
import { randomUUID } from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import type { AppSettings } from '../shared/types';

let current: (()=>void) | undefined;
let transport: ((action:string)=>void) | undefined;
export function controlCinema(action:string){ transport?.(action); }
export function closeCinema(){ current?.(); }

export function playCinema(parent:BrowserWindow, url:string, title:string, start:number, settings:AppSettings) {
  const file = path.join(app.isPackaged ? process.resourcesPath : path.join(__dirname,'..','..','release'),'player','mpv.exe');
  if (!fs.existsSync(file)) throw Error('未找到 MPV 组件');
  const input = url.startsWith('file:') ? fileURLToPath(url) : url;
  if (!/^https?:\/\//i.test(input) && !path.isAbsolute(input)) throw Error('不支持的地址');
  closeCinema();
  // Let MPV own its swap chain. Chromium can cover a child HWND even when audio plays.
  const pipe = '\\\\.\\pipe\\prism-' + randomUUID();
  const buffer = [64,256,512,1024].find(x=>x===settings.cinemaBuffer) || 512;
  const args = ['--no-config','--vo=gpu-next,gpu,direct3d','--osc=yes','--geometry=80%x80%',
    '--input-ipc-server='+pipe,'--force-media-title='+title,'--cache=yes',
    '--demuxer-max-bytes='+buffer+'MiB','--demuxer-readahead-secs=180','--cache-secs=180',
    '--demuxer-seekable-cache=yes','--demuxer-max-back-bytes='+Math.min(128,buffer/4)+'MiB',
    '--cache-pause-initial=no','--cache-pause-wait=1','--hr-seek=yes',
    '--hwdec='+(settings.hardwareAcceleration && settings.cinemaMotion!=='motion' ? 'auto-copy':'no'),
    '--sub-auto=fuzzy','--slang=zh,chi,zho,chs,cht,en','--secondary-sid=no',
    '--tone-mapping=auto','--deband='+(settings.cinemaDeband?'yes':'no')];
  if (settings.cinemaSdr) args.push('--target-trc=bt.1886','--target-prim=bt.709','--target-peak=100');
  if (settings.cinemaSharpen) args.push('--sharpen=0.45');
  if (settings.cinemaMotion==='display') args.push('--video-sync=display-resample','--interpolation=yes','--tscale=oversample');
  if (settings.cinemaMotion==='motion') args.push('--vf=lavfi=[scale=640:-2,format=yuv420p,minterpolate=fps=48:mi_mode=mci:me=ds:search_param=8]');
  if (settings.cinemaAudio==='night') args.push('--af=lavfi=[acompressor=threshold=0.08:ratio=5:makeup=2]');
  if (settings.cinemaAudio==='voice') args.push('--af=lavfi=[equalizer=f=2000:t=q:w=1:g=4,alimiter=limit=0.95]');
  if (Number.isFinite(start) && start>1) args.push('--start='+start.toFixed(2));
  const child = spawn(file,[...args,'--',input],{windowsHide:true,stdio:'ignore'});
  let channel:Socket|undefined, closed=false, time=start, duration=0, ready=false;
  const send = (...command:unknown[]) => {
    if (channel?.writable) channel.write(JSON.stringify({command})+'\n');
  };
  const commands = new Map<string,unknown[]>([
    ['toggle',['cycle','pause']], ['back',['seek',-5,'relative+exact']],
    ['forward',['seek',5,'relative+exact']], ['audio',['cycle','aid']],
    ['subtitle',['cycle','sid']], ['fullscreen',['cycle','fullscreen']]
  ]);
  transport = action => {
    const command = commands.get(action);
    if(command) send(...command);
  };
  // Bind exact seeks so nearby frames can be served from the demuxer's cache.
  return new Promise<{time:number;duration:number;ready:boolean}>(resolve=>{
    let noVideo: NodeJS.Timeout | undefined;
    let haveOutput=false, haveFrame=false;
    const startup=setTimeout(()=>{if(!ready)finish()},45000);
    const finish=()=>{
      if(closed)return;
      closed=true;
      clearTimeout(startup);
      clearTimeout(noVideo);
      parent.off('closed',finish);
      channel?.destroy();
      if(child.exitCode===null && !child.killed) child.kill();
      if(current===finish){current=undefined;transport=undefined;}
      resolve({time,duration,ready});
    };
    current=finish;
    parent.once('closed',finish);
    child.once('error',finish);
    child.once('exit',finish);
    const attach=()=>{
      if(closed)return;
      const socket=connect(pipe,()=>{
        channel=socket;
        send('observe_property',1,'time-pos');
        send('observe_property',2,'duration');
        send('observe_property',3,'video-out-params');
        send('observe_property',4,'vo-configured');
        send('define-section','prism',
          ['RIGHT seek 5 relative+exact','LEFT seek -5 relative+exact','Shift+RIGHT seek 30 relative+exact',
           'Shift+LEFT seek -30 relative+exact','F11 cycle fullscreen','ESC quit','TAB script-binding stats/display-stats-toggle',
           'b show-text "Cache: ${demuxer-cache-duration} s"','Ctrl+j cycle secondary-sid',
           'Ctrl+LEFT sub-seek -1','Ctrl+RIGHT sub-seek 1'].join('\n'),'force');
        send('enable-section','prism');
      });
      socket.on('error',()=>{});
      socket.once('close',()=>{if(!closed)setTimeout(attach,250)});
      let tail='';
      socket.setEncoding('utf8');
      socket.on('data',part=>{
        const rows=(tail+part).split('\n');
        tail=rows.pop()||'';
        for(const row of rows){
          try{
            const event=JSON.parse(row);
            if(event.event!=='property-change')continue;
            if(event.name==='video-out-params')haveOutput=Boolean(event.data?.w && event.data?.h);
            if(event.name==='vo-configured' && event.data===true)haveFrame=true;
            if(haveFrame && haveOutput)ready=true;
            if(!Number.isFinite(event.data))continue;
            if(event.name==='time-pos'){
              time=event.data;
              if(!ready && !noVideo)noVideo=setTimeout(()=>{if(!ready)finish()},12000);
            }
            if(event.name==='duration')duration=event.data;
          }catch{continue;}
        }
      });
    };
    attach();
  });
}
