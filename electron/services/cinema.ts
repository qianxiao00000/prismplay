import { createSurface } from './libmpv';
import { cachePlan, cinemaCommand, presets } from './cinemaPolicy';
import { app, BrowserWindow } from 'electron';
import { spawn } from 'child_process';
import { connect, Socket } from 'net';
import { randomUUID } from 'crypto';
import os from 'os';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import type { AppSettings } from '../shared/types';

let current: (()=>void) | undefined;
let transport: ((action:string)=>void) | undefined;
export function controlCinema(action:string){ transport?.(action); }
export function closeCinema(){ current?.(); }

let viewport:number[]|undefined;
let resizeHost:((rect:number[])=>void)|undefined;
export function setCinemaBounds(rect:number[]){
  if(!Array.isArray(rect)||rect.length!==4||!rect.every(n=>Number.isFinite(n)&&n>=0&&n<=32768))return;
  viewport=rect.map(Math.round);
  resizeHost?.(viewport);
}
export function playCinema(parent:BrowserWindow, url:string, title:string, start:number, settings:AppSettings) {
  const file = path.join(app.isPackaged ? process.resourcesPath : path.join(__dirname,'..','..','release'),'player','mpv.exe');
  if (!fs.existsSync(file)) throw Error('未找到 MPV 组件');
  const input = url.startsWith('file:') ? fileURLToPath(url) : url;
  if (!/^https?:\/\//i.test(input) && !path.isAbsolute(input)) throw Error('不支持的地址');
  closeCinema();
  const host=path.join(path.dirname(file),'libmpv-2.dll');
  const useSurface=!!parent.getNativeWindowHandle && !settings.cinemaStandalone && fs.existsSync(host);
  const ai=path.join(path.dirname(file),'ai');
  const rife=settings.cinemaPreset!=='eco' && settings.cinemaMotion==='rife' && fs.existsSync(path.join(ai,'prism.vpy'));
  const pipe = '\\\\.\\pipe\\prism-' + randomUUID();
  let diskPath='';
  if(settings.cinemaDisk){
    try{
      const directory=path.join(app.isPackaged ? (process.env.LOCALAPPDATA||os.tmpdir()) : path.resolve(__dirname,'../../release'),'PrismPlay','VideoCache');
      fs.mkdirSync(directory,{recursive:true});
      const stat=fs.statfsSync(directory);
      if(stat.bavail*stat.bsize>6*1024**3)diskPath=directory.replace(/\\/g,'/')+'/';
    }catch{ /* keep memory limits when storage is unavailable */ }
  }
  const policy={...settings,cinemaDisk:!!diskPath};
  let plan=cachePlan(policy);
  const memory=plan.memory;
  const preset=settings.cinemaPreset||'original';
  const [brightness,contrast,saturation,sharpen]=presets[preset]||presets.original;
  const script=app.isPackaged?path.join(process.resourcesPath,'player','prism.lua'):path.resolve(__dirname,'../../electron/player/prism.lua');
  const motion=preset!=='eco' && settings.cinemaMotion==='motion';
  const rtx=!rife && !motion && preset!=='eco' && settings.hardwareAcceleration &&
    (settings.cinemaRtx==='super'||(settings.cinemaRtx==='hdr'&&!settings.cinemaSdr))?settings.cinemaRtx:'off';
  const osc = [
    'layout=floating','icon_style=fluent','floatingwidth=760','floatingalpha=38',
    'background_color=#101925','timecode_color=#68D4FF','held_element_color=#38BDF8',
    'seekbarstyle=knob','seekrangestyle=line','seekrangealpha=100','timetotal=yes',
    'hidetimeout=2400','fadein=yes','fadeduration=180','sub_margins=yes','greenandgrumpy=yes'
  ].map(option=>'osc-'+option).join(',');
  const processing=rife?'rife':motion?'motion':rtx;
  const args = ['--no-config','--vo=gpu-next,gpu,direct3d','--osc=yes','--geometry=80%x80%','--script-opts='+osc+',prism-processing='+processing,'--title=PrismPlay  ·  ${media-title}',
    '--input-ipc-server='+pipe,'--force-media-title='+title,'--cache=yes',
    '--demuxer-max-bytes='+memory+'MiB','--demuxer-readahead-secs='+plan.seconds,'--cache-secs='+plan.seconds,
    '--brightness='+brightness,'--contrast='+contrast,'--saturation='+saturation,'--sharpen='+sharpen,
    '--keep-open=no','--border='+(settings.cinemaBorder?'yes':'no'),'--window-dragging=yes','--auto-window-resize=no',
    '--target-colorspace-hint=auto','--hdr-compute-peak=auto',
    '--demuxer-seekable-cache=yes','--demuxer-max-back-bytes='+Math.min(plan.back,memory/2)+'MiB',
    '--cache-pause-initial=no','--cache-pause-wait=1','--hr-seek=yes',
    '--hwdec='+(rtx!=='off'?'d3d11va':settings.hardwareAcceleration && !motion?'auto-copy':'no'),
    '--sub-auto=fuzzy','--slang=zh,chi,zho,chs,cht,en','--secondary-sid=no',
    '--tone-mapping=auto','--deband='+(settings.cinemaDeband?'yes':'no')];
  if(fs.existsSync(script))args.push('--script='+script);
  if(diskPath)args.push('--cache-on-disk=yes','--demuxer-cache-dir='+diskPath);
  if(preset==='eco')args.push('--scale=bilinear','--cscale=bilinear','--deband=no');
  if(preset==='anime')args.push('--deband=yes');
  if (settings.cinemaSdr) args.push('--target-colorspace-hint=no','--target-trc=bt.1886','--target-prim=bt.709','--target-peak=100');
  if (settings.cinemaSharpen) args.push('--sharpen=0.45');
  if (preset!=='eco' && settings.cinemaMotion==='display') args.push('--video-sync=display-resample','--interpolation=yes','--tscale=oversample');
  if (settings.cinemaAudio==='night') args.push('--af=lavfi=[acompressor=threshold=0.08:ratio=5:makeup=2]');
  if (settings.cinemaAudio==='voice') args.push('--af=lavfi=[equalizer=f=2000:t=q:w=1:g=4,alimiter=limit=0.95]');
  if (Number.isFinite(start) && start>1) args.push('--start='+start.toFixed(2));
  const launchArgs=[...args,'--',input];
  const env={...process.env};
  if(rife){
    const vs=path.join(ai,'Lib','site-packages','vapoursynth');
    const key=Object.keys(env).find(k=>k.toLowerCase()==='path')||'Path';
    env[key]=[ai,vs,env[key]].join(path.delimiter);
    env.VSSCRIPT_PATH=path.join(vs,'vsscript.dll');
    env.PRISM_AI=ai;
    env.PYTHONDONTWRITEBYTECODE='1';
  }
  let surface:ReturnType<typeof createSurface>|undefined;
  if(useSurface){
    try{
      surface=createSurface(parent.getNativeWindowHandle(),host,args,rife?ai:undefined);
      resizeHost=surface.resize;
      if(viewport)resizeHost(viewport);
    }catch(err){console.warn('原画模式切换到独立播放器',err)}
  }
  const embedded=!!surface;
  const child=surface?undefined:spawn(file,launchArgs,{windowsHide:true,env,stdio:'ignore'});
  let loaded=false;
  let channel:Socket|undefined, closed=false, time=start, duration=0, ready=false;
  let diskActive=false;
  const send = (...command:unknown[]) => {
    if (channel?.writable) channel.write(JSON.stringify({command})+'\n');
  };
  const commands = new Map<string,unknown[]>([
    ['exit',['quit']],['stats',['script-binding','prism/diagnostics']],['toggle',['cycle','pause']], ['back',['seek',-5,'relative+exact']],
    ['forward',['seek',5,'relative+exact']], ['audio',['cycle','aid']],
    ['subtitle',['cycle','sid']], ['fullscreen',['cycle','fullscreen']]
  ]);
  transport = action => {
    if(embedded && action==='exit' && parent.isFullScreen()){
      parent.setFullScreen(false);return;
    }
    if(embedded && action==='fullscreen'){
      parent.setFullScreen(!parent.isFullScreen());
      return;
    }
    const command = commands.get(action) || cinemaCommand(action);
    if(command) send(...command);
  };
  // Bind exact seeks so nearby frames can be served from the demuxer's cache.
  return new Promise<{time:number;duration:number;ready:boolean;ended:boolean;error?:string}>(resolve=>{
    let noVideo: NodeJS.Timeout | undefined;
    let haveOutput=false, haveFrame=false;
    let paused=false, buffering=false, ahead=0;
    let ended=false,error:string|undefined,outputLost=0;
    const recover=()=>{
      if(!ready || closed || ended || paused || buffering || (haveFrame && haveOutput)){
        outputLost=0;return;
      }
      if(++outputLost===6){send('set_property','hwdec','no');send('video-reload')}
      if(outputLost===24){error='视频输出中断';finish()}
    };
    const info:Record<string,any>={};
    const observe=['estimated-vf-fps','vf','video-bitrate','audio-bitrate','cache-speed','video-format','hwdec-current','container-fps',
      'frame-drop-count','track-list','brightness','contrast','saturation','sharpen','volume'];
    let ticks=0;
    const statusTimer=setInterval(()=>{
      recover();
      if(!closed && !parent.isDestroyed?.() && !parent.webContents?.isDestroyed() && ready){
        const rate=(info['video-bitrate']||0)+(info['audio-bitrate']||0);
        const speed=info['cache-speed']||0;
        if(++ticks%10===0 && rate>0){
          const next=cachePlan(policy,rate,speed,buffering);
          if(next.seconds!==plan.seconds){
            send('set_property','cache-secs',next.seconds);
            send('set_property','demuxer-readahead-secs',next.seconds);
          }
          if(Math.abs(next.back-plan.back)>8)send('set_property','demuxer-max-back-bytes',next.back*1048576);
          plan=next;
        }
        const tracks=(info['track-list']||[]).filter((t:any)=>['audio','sub'].includes(t.type))
          .map((t:any)=>({id:t.id,type:t.type,selected:!!t.selected,label:[t.lang,t.title,t.codec].filter(Boolean).join(' · ')||String(t.id)}));
        const video=info['video-out-params'];
        parent.webContents?.send('cinema:status',{embedded,outputFps:info['estimated-vf-fps']||0,
          rife:rife && info['estimated-vf-fps']>info['container-fps']*1.65 && !!info.vf?.some((f:any)=>f.name==='vapoursynth'&&f.enabled!==false),time,duration,paused,buffering,ahead,target:plan.seconds,
          disk:diskActive,speed,tracks,decoder:info['hwdec-current']||'软件解码',fps:info['container-fps']||0,drops:info['frame-drop-count']||0,
          video:[video?.w && video.w+'×'+video.h,info['video-format'],video?.gamma,video?.primaries].filter(Boolean).join(' · '),
          brightness:info.brightness||0,contrast:info.contrast||0,saturation:info.saturation||0,
          sharpen:info.sharpen||0,volume:info.volume??100});
      }
    },500);
    const startup=setTimeout(()=>{if(!ready){error='连接超时';finish()}},45000);
    const finish=()=>{
      if(closed)return;
      closed=true;
      clearInterval(statusTimer);
      clearTimeout(startup);
      clearTimeout(noVideo);
      parent.off('closed',finish);
      channel?.destroy();
      if(child && child.exitCode===null && !child.killed) child.kill();
      surface?.close();
      if(current===finish){current=undefined;transport=undefined;resizeHost=undefined;}
      resolve({time,duration,ready,ended,error});
    };
    current=finish;
    parent.once('closed',finish);
    child?.once('error',()=>{error='播放器启动失败';finish()});
    child?.once('close',code=>{if(code && !error)error='解码或网络异常';finish()});
    const attach=()=>{
      if(closed)return;
      const socket=connect(pipe,()=>{
        if(closed){socket.destroy();return}
        channel=socket;
        observe.forEach((name,i)=>send('observe_property',10+i,name));
        send('observe_property',1,'time-pos');
        send('observe_property',2,'duration');
        send('observe_property',3,'video-out-params');
        send('observe_property',4,'vo-configured');
        send('observe_property',5,'pause');
        send('observe_property',6,'paused-for-cache');
        send('observe_property',7,'demuxer-cache-duration');
        if(diskPath)send('observe_property',8,'demuxer-cache-state');
        send('define-section','prism',
          ['RIGHT seek 5 relative+exact','LEFT seek -5 relative+exact','Shift+RIGHT seek 30 relative+exact',
           'Shift+LEFT seek -30 relative+exact',embedded?'F11 script-message prism-fullscreen':'F11 cycle fullscreen',embedded?'ESC script-message prism-exit':'ESC quit','TAB script-binding prism/diagnostics',
           'b show-text "Cache: ${demuxer-cache-duration} s"','Ctrl+j cycle secondary-sid',
           'Ctrl+LEFT sub-seek -1','Ctrl+RIGHT sub-seek 1'].join('\n'),'force');
        send('enable-section','prism');
        if(embedded&&!loaded){
          loaded=true;
          send('loadfile',input,'replace');
        }
      });
      socket.on('error',()=>{});
      socket.once('close',()=>{
        if(closed)return;
        if(embedded && loaded && channel===socket){finish();return}
        setTimeout(attach,250);
      });
      let tail='';
      socket.setEncoding('utf8');
      socket.on('data',part=>{
        const rows=(tail+part).split('\n');
        tail=rows.pop()||'';
        for(const row of rows){
          if(closed)return;
          try{
            const event=JSON.parse(row);
            if(embedded && event.event==='client-message' && event.args?.[0]==='prism-exit')transport?.('exit');
            if(event.event==='client-message' && event.args?.[0]==='prism-fullscreen' && embedded){
              parent.setFullScreen(!parent.isFullScreen());
            }
            if(event.event==='end-file'){
              ended=event.reason==='eof';
              if(event.reason==='error'){
                const msg=String(event.file_error||'');
                error=/403|401|denied/i.test(msg)?'链接已过期或无权访问':/network|loading|open|http/i.test(msg)?'读取失败，请检查网络或更换线路':'无法解码此视频';
              }
            }
            if(embedded && event.event==='end-file' && event.reason!=='redirect'){finish();return}
            if(event.event!=='property-change')continue;
            if(observe.includes(event.name)||event.name==='video-out-params')info[event.name]=event.data;
            if(event.name==='video-out-params')haveOutput=Boolean(event.data?.w && event.data?.h);
            if(event.name==='vo-configured')haveFrame=event.data===true;
            if(haveFrame && haveOutput)ready=true;
            if(event.name==='demuxer-cache-state' && event.data?.['total-bytes']>0){
              const active=event.data['file-cache-bytes']>0;
              if(diskActive!==active || policy.cinemaDisk!==active){
                diskActive=active;
                policy.cinemaDisk=active;
                plan=cachePlan(policy,info['video-bitrate']||0);
                send('set_property','demuxer-max-back-bytes',plan.back*1048576);
                send('set_property','cache-secs',plan.seconds);
                send('set_property','demuxer-readahead-secs',plan.seconds);
              }
            }
            if(event.name==='pause')paused=event.data===true;
            if(event.name==='paused-for-cache')buffering=event.data===true;
            if(event.name==='demuxer-cache-duration')ahead=Number.isFinite(event.data)?Math.max(0,event.data):0;
            if(!Number.isFinite(event.data))continue;
            if(event.name==='time-pos'){
              time=event.data;
              if(!ready && !noVideo)noVideo=setTimeout(()=>{if(!ready){error='视频输出异常';finish()}},12000);
            }
            if(event.name==='duration')duration=event.data;
          }catch{continue;}
        }
      });
    };
    attach();
  });
}
