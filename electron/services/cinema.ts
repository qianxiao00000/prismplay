import { createSurface } from './libmpv';
import { subtitleOptions, memoryLimit, frameMonitor, audioFilters, cachedRanges, displayOptions, outputWatchdog, diskBudget, cachePlan, cinemaCommand, presets } from './cinemaPolicy';
import { app, BrowserWindow, nativeImage, screen } from 'electron';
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
export function playCinema(parent:BrowserWindow, url:string, title:string, start:number, settings:AppSettings, volume=100, style='soft') {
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
      if(stat.bavail*stat.bsize>(diskBudget(settings)+2)*1024**3)diskPath=directory.replace(/\\/g,'/')+'/';
    }catch{ /* keep memory limits when storage is unavailable */ }
  }
  const policy={...settings,cinemaBuffer:memoryLimit(settings,os.freemem()),cinemaDisk:!!diskPath};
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
  const rifeMode=settings.cinemaRifeMode==='light'||settings.cinemaRifeMode==='parallel'?settings.cinemaRifeMode:'auto';
  const processing=rife?'rife':motion?'motion':rtx;
  const args = ['--no-config','--vo=gpu-next,gpu,direct3d','--osc=yes','--geometry=80%x80%','--script-opts='+osc+',prism-processing='+processing+',prism-rifemode='+rifeMode,'--title=PrismPlay  ·  ${media-title}',
    '--input-ipc-server='+pipe,'--force-media-title='+title,'--cache=yes',
    '--demuxer-max-bytes='+memory+'MiB','--demuxer-readahead-secs='+plan.seconds,'--cache-secs='+plan.seconds,
    '--brightness='+brightness,'--contrast='+contrast,'--saturation='+saturation,'--sharpen='+sharpen,
    '--keep-open=no','--border='+(settings.cinemaBorder?'yes':'no'),'--window-dragging=yes','--auto-window-resize=no',
    '--hdr-compute-peak=auto',
    '--demuxer-seekable-cache=yes','--demuxer-max-back-bytes='+Math.min(plan.back,memory/2)+'MiB',
    '--cache-pause-initial=no','--cache-pause-wait=1','--hr-seek=yes',
    '--hwdec='+(rtx!=='off'?'d3d11va':settings.hardwareAcceleration && !motion?'auto-copy':'no'),
    '--sub-auto=fuzzy','--slang=zh,chi,zho,chs,cht,en','--secondary-sid=no',
    '--deband='+(settings.cinemaDeband?'yes':'no')];
  if(/^https?:\/\//i.test(input)){
    args.push('--network-timeout=15',
      '--stream-lavf-o=reconnect=1,reconnect_on_network_error=1,reconnect_on_http_error=5xx,reconnect_delay_max=4,reconnect_max_retries=3');
  }
  if(fs.existsSync(script))args.push('--script='+script);
  let subtitleStyle=style==='original'||style==='contrast'?style:'soft';
  for(const [key,value] of Object.entries(subtitleOptions(subtitleStyle)))args.push('--'+key+'='+value);
  if(Number.isFinite(volume))args.push('--volume-max=200','--volume='+Math.min(200,Math.max(0,volume)));
  if(diskPath)args.push('--cache-on-disk=yes','--demuxer-cache-dir='+diskPath);
  if(preset==='eco')args.push('--scale=bilinear','--cscale=bilinear','--deband=no');
  if(preset==='anime')args.push('--deband=yes');
  let sdr=!!settings.cinemaSdr, recovered=false, compat=false;
  for(const [key,value] of Object.entries(displayOptions(sdr)))args.push('--'+key+'='+value);
  if (settings.cinemaSharpen) args.push('--sharpen=0.45');
  if (preset!=='eco' && settings.cinemaMotion==='display') args.push('--video-sync=display-resample','--interpolation=yes','--tscale=oversample');
  if(settings.cinemaAudio==='night'||settings.cinemaAudio==='voice')args.push('--af='+audioFilters[settings.cinemaAudio]);
  if (Number.isFinite(start) && start>0) args.push('--start='+start.toFixed(2));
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
    ['mute',['cycle','mute']],['louder',['add','volume',5]],['quieter',['add','volume',-5]],
    ['back30',['seek',-30,'relative+exact']],['forward30',['seek',30,'relative+exact']],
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
    if(action==='subs:soft'||action==='subs:contrast'||action==='subs:original'){
      subtitleStyle=action.slice(5);
      for(const [key,value] of Object.entries(subtitleOptions(subtitleStyle)))send('set_property',key,value);
      return;
    }
    if(action==='enhancement:toggle'){
      if(processing!=='off' && !(processing==='hdr' && sdr))send('script-message','prism-toggle-fx');
      return;
    }
    if(action==='color:compat'||action==='color:restore'){
      compat=action==='color:compat';
      if(processing!=='off')send('script-message','prism-stop-fx');
      sdr=compat || !!settings.cinemaSdr;
      send('set_property','hwdec',compat?'no':rtx!=='off'?'d3d11va':settings.hardwareAcceleration && !motion?'auto-copy':'no');
      for(const [key,value] of Object.entries(displayOptions(sdr)))send('set_property',key,value);
      return;
    }
    if(action==='color:sdr'||action==='color:auto'){
      compat=false;
      sdr=action==='color:sdr';
      if(sdr && processing==='hdr')send('script-message','prism-stop-fx');
      for(const [key,value] of Object.entries(displayOptions(sdr)))send('set_property',key,value);
      return;
    }
    if(action==='decode:software'||action==='decode:auto'){
      compat=false;
      if(rtx!=='off')send('script-message','prism-stop-fx');
      send('set_property','hwdec',action==='decode:software'?'no':rtx!=='off'?'d3d11va':'auto-copy');
      return;
    }
    const command = commands.get(action) || cinemaCommand(action);
    if(command) send(...command);
  };
  // Bind exact seeks so nearby frames can be served from the demuxer's cache.
  return new Promise<{time:number;duration:number;ready:boolean;ended:boolean;retryable?:boolean;error?:string}>(resolve=>{
    let clockStarted=false;
    let haveOutput=false, haveFrame=false;
    let paused=false, buffering=false, ahead=0;
    let ended=false,retryable=false,error:string|undefined,outputLost=0;
    const frozen=frameMonitor();
    let frameNumber=NaN,audioPts=NaN,pressure=0;
    const recover=()=>{
      const expected=clockStarted && !closed && !ended && !paused && !buffering && !info.seeking;
      const monitor=expected && ready && haveFrame && haveOutput && info['container-fps']>=5;
      const stuck=frozen(monitor,frameNumber,audioPts);
      frameNumber=audioPts=NaN;
      if(monitor && channel?.writable){
        for(const [id,name] of [[801,'estimated-frame-number'],[802,'audio-pts']])
          channel.write(JSON.stringify({command:['get_property',name],request_id:id})+'\n');
      }
      const state=outputWatchdog(outputLost,ready,expected,haveFrame && haveOutput && !stuck);
      outputLost=state.ticks;
      if(state.retry){
        recovered=true;
        if(processing!=='off')send('script-message','prism-stop-fx');
        send('set_property','hwdec','no');
        // video-reload only handles external tracks. Restore the selected internal track.
        send('set_property','vid','no');
        send('set_property','vid',selectedVideo??'auto');
      }
      if(state.failed){error=ready?'视频输出中断':'视频输出异常';finish()}
    };
    const info:Record<string,any>={};
    const observe=['speed','mute','af','sid','secondary-sid','sub-delay','audio-delay','sub-scale','sub-pos','deband','seeking','hwdec','estimated-vf-fps','vf','video-bitrate','audio-bitrate','cache-speed','video-format','hwdec-current','container-fps',
      'frame-drop-count','track-list','brightness','contrast','saturation','sharpen','volume'];
    let ticks=0,lastPausedStatus='';
    // Reuse decoded frames without a second connection or moving the playhead.
    let previewDir='', pendingBucket=-1, lastBucket=-1, previewFailed=false;
    let preview:{bucket:number;url:string}|undefined;
    const captureFrame=()=>{
      if(!embedded||!nativeImage||!channel?.writable||previewFailed||pendingBucket>=0||
         paused||buffering||info.seeking||time<=0||duration<=0||processing==='rife')return;
      const bucket=Math.floor(time/10);
      if(bucket===lastBucket)return;
      try{
        if(!previewDir)previewDir=fs.mkdtempSync(path.join(app.getPath('temp'),'prism-frame-'));
        pendingBucket=bucket;
        channel.write(JSON.stringify({command:['screenshot-to-file',path.join(previewDir,'frame.jpg'),'video'],async:true,request_id:804})+'\n');
      }catch{previewFailed=true}
    };
    const readFrame=async(ok:boolean)=>{
      const file=path.join(previewDir,'frame.jpg');
      try{
        if(!ok){previewFailed=true;return}
        const bytes=await fs.promises.readFile(file);
        if(closed)return;
        const image=nativeImage.createFromBuffer(bytes);
        if(image.isEmpty()){previewFailed=true;return}
        const jpg=image.resize({width:160,quality:'good'}).toJPEG(70);
        lastBucket=pendingBucket;
        preview={bucket:lastBucket,url:'data:image/jpeg;base64,'+jpg.toString('base64')};
      }catch{previewFailed=true}
      finally{
        await fs.promises.rm(file,{force:true}).catch(()=>{});
        pendingBucket=-1;
      }
    };
    let pointerActivity=0, lastPoint:{x:number;y:number}|undefined;
    let selectedVideo:number|undefined;
    const statusTimer=setInterval(()=>{
      recover();
      if(!closed && channel?.writable)
        channel.write(JSON.stringify({command:['get_property','demuxer-cache-state'],request_id:803})+'\n');
      if(!closed && !parent.isDestroyed?.() && !parent.webContents?.isDestroyed() && ready){
        const rate=(info['video-bitrate']||0)+(info['audio-bitrate']||0);
        const speed=info['cache-speed']||0;
        // Keep a larger window for 30 seconds after a stall, even between plan updates.
        if(buffering)pressure=60;
        else if(!paused && pressure>0)pressure--;
        if(++ticks%10===0 && rate>0){
          const next=cachePlan(policy,rate,speed,pressure>0);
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
        // The native child surface receives mouse events instead of Chromium.
        if(embedded && screen && parent.getContentBounds && parent.isFocused()){
          const point=screen.getCursorScreenPoint();
          const box=parent.getContentBounds();
          if(point.x>=box.x && point.x<box.x+box.width && point.y>=box.y && point.y<box.y+box.height){
            if(point.x!==lastPoint?.x || point.y!==lastPoint?.y)pointerActivity++;
            lastPoint=point;
          }else lastPoint=undefined;
        }else lastPoint=undefined;
        if(ticks%4===0)captureFrame();
        const status={preview,subtitleStyle,pointerActivity,embedded,sdr,compat,recovered,memoryLimit:memory,software:info['hwdec-current']==='no' || String(info.hwdec)==='no',
          rate:info.speed??1,muted:!!info.mute,
          audioMode:info.af?.some((f:any)=>f.label==='prismnight')?'night':
            info.af?.some((f:any)=>f.label==='prismvoice')?'voice':'normal',
          primarySub:Number(info.sid)||0,secondarySub:Number(info['secondary-sid'])||0,
          subDelay:info['sub-delay']??0,audioDelay:info['audio-delay']??0,
          subScale:info['sub-scale']??1,subPos:info['sub-pos']??100,deband:info.deband===true,
          enhancement:processing,enhancementActive:!!info.vf?.some((f:any)=>f.label==='prismfx' && f.enabled!==false),
          ranges:cachedRanges(info['demuxer-cache-state']?.['seekable-ranges'],duration,time,ahead),
          outputFps:info['estimated-vf-fps']||0,
          rife:rife && info['estimated-vf-fps']>info['container-fps']*1.65 && !!info.vf?.some((f:any)=>f.name==='vapoursynth'&&f.enabled!==false),time,duration,paused,buffering,ahead,target:plan.seconds,
          disk:diskActive,speed,tracks,decoder:info['hwdec-current'] && info['hwdec-current']!=='no'?info['hwdec-current']:'软件解码',fps:info['container-fps']||0,drops:info['frame-drop-count']||0,
          video:[video?.w && video.w+'×'+video.h,info['video-format'],video?.gamma,video?.primaries].filter(Boolean).join(' · '),
          brightness:info.brightness||0,contrast:info.contrast||0,saturation:info.saturation||0,
          sharpen:info.sharpen||0,volume:info.volume??100};
        const snapshot=paused?JSON.stringify(status):'';
        if(!paused || snapshot!==lastPausedStatus)parent.webContents?.send('cinema:status',status);
        preview=undefined;
        lastPausedStatus=snapshot;
      }
    },500);
    const startup=setTimeout(()=>{if(!ready){error='连接超时';finish()}},45000);
    const finish=()=>{
      if(closed)return;
      closed=true;
      clearInterval(statusTimer);
      clearTimeout(startup);
      parent.off('closed',finish);
      channel?.destroy();
      if(child && child.exitCode===null && !child.killed) child.kill();
      surface?.close();
      if(previewDir)void fs.promises.rm(previewDir,{recursive:true,force:true,maxRetries:3}).catch(()=>{});
      if(current===finish){current=undefined;transport=undefined;resizeHost=undefined;}
      resolve({time,duration,ready,ended,error,...(retryable?{retryable:true}:{})});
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
        send('define-section','prism',
          ['RIGHT seek 5 relative+exact','LEFT seek -5 relative+exact','Shift+RIGHT seek 30 relative+exact',
           'Shift+LEFT seek -30 relative+exact',embedded?'F11 script-message prism-fullscreen':'F11 cycle fullscreen',embedded?'ESC script-message prism-exit':'ESC quit','TAB script-binding prism/diagnostics',
           embedded?'f script-message prism-fullscreen':'f cycle fullscreen','m cycle mute','a cycle aid','s cycle sid',
           'i script-binding prism/diagnostics','UP add volume 5','DOWN add volume -5',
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
            if(event.request_id===804){
              if(pendingBucket>=0 && previewDir)void readFrame(event.error==='success');
              continue;
            }
            if(event.request_id===803){
              event.event='property-change';
              event.name='demuxer-cache-state';
            }
            if(event.request_id===801){frameNumber=Number.isFinite(event.data)?event.data:NaN;continue}
            if(event.request_id===802){audioPts=Number.isFinite(event.data)?event.data:NaN;continue}
            if(embedded && event.event==='client-message' && event.args?.[0]==='prism-exit')transport?.('exit');
            if(event.event==='client-message' && event.args?.[0]==='prism-fullscreen' && embedded){
              parent.setFullScreen(!parent.isFullScreen());
            }
            if(event.event==='end-file'){
              ended=event.reason==='eof';
              if(event.reason==='error'){
                const msg=String(event.file_error||'');
                retryable=ready && time>0 && duration>time+2 && /^https?:\/\//i.test(input)
                  && /network|loading|open|http|timeout/i.test(msg) && !/40[134]|denied/i.test(msg);
                error=/403|401|denied/i.test(msg)?'链接已过期或无权访问':/network|loading|open|http/i.test(msg)?'读取失败，请检查网络或更换线路':'无法解码此视频';
              }
            }
            if(embedded && event.event==='end-file' && event.reason!=='redirect'){finish();return}
            if(event.event!=='property-change')continue;
            if(observe.includes(event.name)||event.name==='video-out-params')info[event.name]=event.data;
            if(event.name==='track-list'){
              const selection=event.data?.find((t:any)=>t.type==='video' && t.selected);
              if(selection)selectedVideo=selection.id;
            }
            if(event.name==='video-out-params')haveOutput=Boolean(event.data?.w && event.data?.h);
            if(event.name==='vo-configured')haveFrame=event.data===true;
            if(haveFrame && haveOutput)ready=true;
            if(event.name==='demuxer-cache-state')info[event.name]=event.data;
            if(diskPath && event.name==='demuxer-cache-state' && event.data?.['total-bytes']>0){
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
              clockStarted=true;
            }
            if(event.name==='duration')duration=event.data;
          }catch{continue;}
        }
      });
    };
    attach();
  });
}
