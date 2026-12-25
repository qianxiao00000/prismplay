import { app, BrowserWindow, Menu } from 'electron';
import { spawn } from 'child_process';
import { connect, Socket } from 'net';
import { randomUUID } from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import type { AppSettings } from '../shared/types';

let current: BrowserWindow | undefined;
export function closeCinema() { current?.close(); }

export function playCinema(parent:BrowserWindow, url:string, title:string, start:number, settings:AppSettings) {
  const file = path.join(app.isPackaged ? process.resourcesPath : path.join(__dirname,'..','..','release'),'player','mpv.exe');
  if (!fs.existsSync(file)) throw Error('未找到 MPV 组件');
  const input = url.startsWith('file:') ? fileURLToPath(url) : url;
  if (!/^https?:\/\//i.test(input) && !path.isAbsolute(input)) throw Error('不支持的地址');
  closeCinema();
  const win = new BrowserWindow({width:1120,height:700,minWidth:480,minHeight:300,
    parent, title, backgroundColor:'#08090c',show:false,webPreferences:{sandbox:true}});
  current = win;
  const pipe = '\\\\.\\pipe\\prism-' + randomUUID();
  const buffer = [64,256,512,1024].find(x=>x===settings.cinemaBuffer) || 256;
  const args = ['--no-config','--vo=gpu-next','--gpu-api=d3d11','--osc=yes',
    '--wid='+win.getNativeWindowHandle().readBigUInt64LE().toString(),
    '--input-ipc-server='+pipe,'--force-media-title='+title,'--cache=yes',
    '--demuxer-max-bytes='+buffer+'MiB','--demuxer-readahead-secs=90','--cache-pause-initial=no',
    '--hwdec='+(settings.hardwareAcceleration && settings.cinemaMotion!=='motion' ? 'auto-safe':'no'),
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
  const full = ()=>send('cycle','fullscreen');
  const action = (label:string,...command:string[])=>({label,click:()=>send(...command)});
  win.setMenu(Menu.buildFromTemplate([
    action('播放 / 暂停','cycle','pause'),action('后退 5 秒','seek','-5'),action('前进 5 秒','seek','5'),
    {label:'字幕',submenu:[action('切换字幕','cycle','sid'),action('第二字幕','cycle','secondary-sid'),
      action('显示 / 隐藏','cycle','sub-visibility'),action('提前 0.1 秒','add','sub-delay','-0.1'),
      action('延后 0.1 秒','add','sub-delay','0.1'),action('上一句','sub-seek','-1'),action('下一句','sub-seek','1')]},
    {label:'音频',submenu:[action('切换音轨','cycle','aid'),action('提前 0.1 秒','add','audio-delay','-0.1'),
      action('延后 0.1 秒','add','audio-delay','0.1'),action('静音','cycle','mute')]},
    action('统计','script-binding','stats/display-stats-toggle'),action('截图','screenshot'),
    {label:'全屏',accelerator:'F11',click:full},{label:'返回',click:()=>win.close()}
  ]));
  win.show();
  return new Promise<{time:number;duration:number;ready:boolean}>(resolve=>{
    const startup=setTimeout(()=>{ if(!ready)win.close(); },45000);
    const finish=()=>{
      if(closed)return;
      closed=true;
      clearTimeout(startup);
      channel?.destroy();
      if(child.exitCode===null && !child.killed) child.kill();
      if(current===win)current=undefined;
      if(!win.isDestroyed())win.destroy();
      resolve({time,duration,ready});
    };
    win.once('closed',finish);
    child.once('error',finish);
    child.once('exit',finish);
    const attach=()=>{
      if(closed)return;
      const socket=connect(pipe,()=>{
        channel=socket;
        send('observe_property',1,'time-pos');
        send('observe_property',2,'duration');
        send('observe_property',3,'fullscreen');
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
            if(event.name==='fullscreen' && typeof event.data==='boolean')win.setFullScreen(event.data);
            if(!Number.isFinite(event.data))continue;
            if(event.name==='time-pos'){time=event.data;ready=true;}
            if(event.name==='duration')duration=event.data;
          }catch{continue;}
        }
      });
    };
    attach();
  });
}
