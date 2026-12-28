import {app,dialog} from 'electron';
import path from 'node:path';
import fs from 'node:fs';

export const smoke=process.argv.includes('--smoke-test');
export const safe=smoke || process.argv.includes('--safe-mode');
const base=path.dirname(process.execPath);
export const portable=app.isPackaged && fs.existsSync(path.join(base,'portable.flag'));
let log='';
export function record(stage:string,error?:unknown){
  const info=error instanceof Error ? error.name+' '+((error as NodeJS.ErrnoException).code||'') : '';
  try{fs.appendFileSync(log,new Date().toISOString()+' '+stage+' '+info+'\n')}catch{}
}
export function failed(error:unknown){
  record('startup failed',error);
  if(!smoke)dialog.showErrorBox('PrismPlay 启动失败','请检查数据目录权限，或尝试安全启动。\n'+log+'\n'+(error instanceof Error?error.message:''));
  app.exit(1);
}
try{
  if(smoke || portable){
    const dir=smoke?fs.mkdtempSync(path.join(app.getPath('temp'),'pp-test-')):path.join(base,'Data');
    fs.mkdirSync(dir,{recursive:true});
    if(portable && !smoke){
      const temp=path.join(base,'Temp');
      fs.mkdirSync(temp,{recursive:true});
      const probe=fs.mkdtempSync(path.join(temp,'check-'));
      fs.rmdirSync(probe);
      app.setPath('temp',temp);
      process.env.TEMP=process.env.TMP=temp;
    }
    app.setPath('userData',dir);
    app.setPath('sessionData',dir);
  }
  const dir=app.getPath('userData');
  fs.mkdirSync(dir,{recursive:true});
  log=path.join(dir,'startup.log');
  if(fs.existsSync(log)&&fs.statSync(log).size>262144)fs.truncateSync(log);
  fs.appendFileSync(log,'');
  record(safe?'safe startup':'startup');
  if(safe)app.disableHardwareAcceleration();
}catch(error){failed(error)}
