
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
let status;
win.webContents={isDestroyed:()=>false,send:(name,data)=>{
  if(!status)player.controlCinema('volume:0');
  status=data;
  console.log(data.time,data.embedded,data.video,data.rife,data.outputFps,data.drops);
}};
player.setCinemaBounds([30,30,800,450]);
const run=player.playCinema(win,path.resolve('release/cache-check.mp4'),'PrismPlay · 画面测试',0,{hardwareAcceleration:true,cinemaMotion:process.env.PRISM_TEST_MOTION||'off'});
setTimeout(()=>player.setCinemaBounds([35,35,620,350]),10500).unref();
setTimeout(()=>player.controlCinema('forward'),13500).unref();
setTimeout(()=>player.setCinemaBounds([30,30,800,450]),19000).unref();
setTimeout(()=>player.closeCinema(),24500).unref();
run.then(r=>{setTimeout(()=>{clearInterval(pump);user.func("bool DestroyWindow(intptr_t)")(hwnd)},1500);console.log(JSON.stringify(r));if(!status?.embedded||!r.ready||r.time<5||(process.env.PRISM_TEST_MOTION==='rife'&&!status.rife))process.exitCode=1});
