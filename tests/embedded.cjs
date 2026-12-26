// Isolated Windows integration test. Run with electron after build:electron.
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'prism-window-'));
app.setPath('userData',dir);
const file=path.resolve('release/embedded-test.txt');
const log=(...args)=>fs.appendFileSync(file,args.join(' ')+'\n');
fs.writeFileSync(file,'Starting\n');
app.whenReady().then(async()=>{
  const c=require('../dist-electron/services/cinema');
  const parent=new BrowserWindow({width:830,height:560,frame:false,backgroundColor:'#111822',webPreferences:{sandbox:true}});
  await parent.loadURL('data:text/html,<body style="color:white;background:%23111822;font:20px Arial">PrismPlay | Native video test</body>');
  const d=require('electron').screen.getPrimaryDisplay().scaleFactor;
  c.setCinemaBounds([40,54,720,405].map(x=>x*d));
  let last;
  const send=parent.webContents.send.bind(parent.webContents);
  parent.webContents.send=(k,data)=>{if(k==='cinema:status'){last=data;log(data.embedded,data.time,data.video,data.outputFps,data.rife,data.drops)}else send(k,data)};
  const result=c.playCinema(parent,path.resolve('release/cache-check.mp4'),'原画测试',0,{hardwareAcceleration:true,cinemaMotion:process.argv.includes('--rife')?'rife':'off'});
  const stop=setTimeout(()=>c.closeCinema(),19500);
  setTimeout(()=>c.controlCinema('forward'),11800);
  const info=await result;
  clearTimeout(stop);
  log(JSON.stringify(info));
  app.exit(last?.embedded && info.ready && info.time>5?0:1);
}).catch(e=>{log(e);app.exit(1)});
