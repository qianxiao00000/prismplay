// Run with electron tests/cinema.cjs after prepare:player and build.
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'), path=require('node:path');
const tmp=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'prism-mpv-'));
app.setPath('userData',tmp);
const log=msg=>fs.appendFileSync(path.resolve('release/cinema-check.txt'),msg+'\n');
log('Start');
app.whenReady().then(async()=>{
  const {playCinema}=require('../dist-electron/services/cinema');
  const parent=new BrowserWindow({show:false});
  const video=path.join(tmp,'demo.mp4');
  require('node:child_process').execFileSync(require('ffmpeg-static'),['-loglevel','error','-f','lavfi','-i','testsrc2=size=640x360:rate=24','-t','4','-c:v','libx264',video]);
  const result=await playCinema(parent,video,'PrismPlay · Test',0,{hardwareAcceleration:true,cinemaMotion:'display'});
  log(JSON.stringify(result));
  app.exit(result.ready && result.time>1?0:1);
}).catch(e=>{log(String(e));app.exit(2)});
