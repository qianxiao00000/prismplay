
const path=require('node:path');
require('electron');
const resources=process.env.PRISM_TEST_RESOURCES;
require.cache[require.resolve('electron')].exports={app:{isPackaged:!!resources}};
if(resources){
  Object.defineProperty(process,'resourcesPath',{value:resources});
  const unpacked=path.join(resources,'app.asar.unpacked/node_modules/koffi');
  require.cache[require.resolve('koffi')]={exports:require(unpacked),loaded:true};
}
const ffi=require('koffi');
const user=ffi.load('user32.dll');
const hwnd=user.func('intptr_t CreateWindowExW(uint32_t,str16,str16,uint32_t,int,int,int,int,intptr_t,intptr_t,intptr_t,intptr_t)')(0,'STATIC','PrismPlay isolated libmpv test',0x10cf0000,100,100,880,580,0,0,0,0);
if(!hwnd)throw Error('Window unavailable');
const peek=user.func('bool PeekMessageW(void *,intptr_t,uint32_t,uint32_t,uint32_t)');
const dispatch=user.func('intptr_t DispatchMessageW(void *)');
const msg=Buffer.alloc(80);
const pump=setInterval(()=>{for(let i=0;i<100 && peek(msg,0,0,0,1);i++)dispatch(msg)},8);
const binding=require('../dist-electron/services/libmpv');
const create=binding.createSurface;
binding.createSurface=(parent,dll,args,ai)=>create(parent,dll,[...args,'--log-file='+path.resolve('release/libmpv-test.log'),'--mute=yes'],ai);
const player=require('../dist-electron/services/cinema');
const win=new (require('events').EventEmitter)();
const buf=Buffer.alloc(8);
buf.writeBigUInt64LE(BigInt(hwnd));
win.getNativeWindowHandle=()=>buf;
let status,sawSoftware=false,sawSdr=false,sawAuto=false;
const sounds=new Set();
const fx=process.env.PRISM_TEST_FX==='1';
const sustained=process.env.PRISM_TEST_SUSTAINED==='1';
let wasActive=false,fellBack=false;
let enabled=false,disabled=false,restored=false,tracks=false;
const compat=process.env.PRISM_TEST_COMPAT==='1';
win.webContents={isDestroyed:()=>false,send:(name,data)=>{
  if(!status)player.controlCinema('volume:0');
  status=data;
  if(data.enhancementActive)wasActive=true;
  if(wasActive&&!data.enhancementActive)fellBack=true;
  if(fx){
    if(data.audioMode!=='normal'||sounds.size>=2)sounds.add(data.audioMode);
    if(data.rife && data.enhancementActive){
      if(disabled)restored=true;
      enabled=true;
    }
    if(enabled && !data.enhancementActive && !data.rife)disabled=true;
    if(data.primarySub===1 && data.secondarySub===2 && data.deband &&
      Math.abs(data.subDelay-0.25)<0.01 && Math.abs(data.audioDelay+0.1)<0.01 &&
      Math.abs(data.subScale-1.25)<0.01 && data.subPos===90)tracks=true;
  }
  if(data.software && data.decoder==='软件解码')sawSoftware=true;
  if(data.sdr)sawSdr=true;
  if(sawSoftware && sawSdr && !data.software && !data.sdr && data.decoder!=='软件解码')sawAuto=true;
  console.log(data.time,data.decoder,data.software,data.embedded,data.video,data.rife,data.outputFps,data.drops);
}};
player.setCinemaBounds([30,30,800,450]);
const run=player.playCinema(win,path.resolve(process.env.PRISM_TEST_CLIP||'release/cache-check.mp4'),'PrismPlay · 画面测试',0,{hardwareAcceleration:true,cinemaMotion:process.env.PRISM_TEST_MOTION||'off'});
if(fx){
  setTimeout(()=>player.controlCinema('sound:voice'),5000).unref();
  setTimeout(()=>player.controlCinema('sound:night'),10500).unref();
  setTimeout(()=>player.controlCinema('sound:normal'),13500).unref();
  setTimeout(()=>['sid:1','secondary-sid:2','sub-delay:0.25','audio-delay:-0.1','sub-pos:90','sub-scale:1.25','deband:1']
    .forEach(cmd=>player.controlCinema(cmd)),4500).unref();
  setTimeout(()=>player.controlCinema('enhancement:toggle'),9000).unref();
  setTimeout(()=>player.controlCinema('enhancement:toggle'),15500).unref();
}
if(compat){
  setTimeout(()=>player.controlCinema('decode:software'),4000).unref();
  setTimeout(()=>player.controlCinema('color:sdr'),6500).unref();
  setTimeout(()=>player.controlCinema('color:auto'),15000).unref();
  setTimeout(()=>player.controlCinema('decode:auto'),17000).unref();
}
setTimeout(()=>player.setCinemaBounds([35,35,620,350]),10500).unref();
setTimeout(()=>player.controlCinema('forward'),13500).unref();
setTimeout(()=>player.setCinemaBounds([30,30,800,450]),19000).unref();
setTimeout(()=>player.closeCinema(),24500).unref();
run.then(r=>{setTimeout(()=>{clearInterval(pump);user.func("bool DestroyWindow(intptr_t)")(hwnd)},1500);console.log(JSON.stringify(r));if(compat){console.log({sawSoftware,sawSdr,sawAuto});if(!sawAuto)process.exitCode=1}
if(fx){
  console.log({enabled,disabled,restored,tracks,sounds:[...sounds].join(',')});
  if(!restored || !tracks || sounds.size!==3)process.exitCode=1;
}
if(sustained){console.log({wasActive,fellBack});if(!wasActive || (fellBack && status.enhancementActive))process.exitCode=1}
if(!status?.embedded||!r.ready||r.time<5||(process.env.PRISM_TEST_MOTION==='rife'&&!status.rife&&!(sustained&&fellBack)))process.exitCode=1});
