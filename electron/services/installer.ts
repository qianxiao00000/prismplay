import {createHash,randomUUID} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {spawn} from 'node:child_process';

export function installerTemp(roots:(string|undefined)[],size:number){
  let full=false;
  for(const root of roots){
    if(!root || !path.isAbsolute(root))continue;
    const dir=path.join(root,'PrismPlay','InstallerTemp');
    if(dir.length>200)continue;
    try{
      fs.mkdirSync(dir,{recursive:true});
      const stat=fs.statfsSync(dir);
      if(stat.bavail*stat.bsize<size){full=true;continue}
      const probe=fs.mkdtempSync(path.join(dir,'check-'));
      try{fs.writeFileSync(path.join(probe,'test.tmp'),'ok',{flag:'wx'})}
      finally{fs.rmSync(probe,{recursive:true,force:true})}
      return dir;
    }catch{continue}
  }
  throw Error(full?'安装临时目录空间不足，请清理磁盘后重试':'无法写入安装临时目录，请检查权限或使用免安装版');
}

// No shell or permanent change to the user's TEMP/TMP.
export function launchInstaller(file:string,temp:string,grace=4000){
  return new Promise<void>((resolve,reject)=>{
    const child=spawn(file,[],{detached:true,stdio:'ignore',cwd:path.dirname(file),
      env:{...process.env,TEMP:temp,TMP:temp}});
    let timer:NodeJS.Timeout;
    child.once('error',err=>{clearTimeout(timer);reject(err)});
    child.once('exit',(code)=>{
      clearTimeout(timer);
      reject(Error('安装器提前退出（'+code+'），已保留当前应用。请重试或下载 MSI 安装包'));
    });
    child.once('spawn',()=>{
      timer=setTimeout(()=>{child.unref();resolve()},grace);
    });
  });
}

function atomicWrite(dest:string,data:string){
  const tmp=dest+'.'+randomUUID()+'.tmp';
  fs.writeFileSync(tmp,data,{flag:'wx',mode:0o600});
  try{fs.renameSync(tmp,dest)}finally{fs.rmSync(tmp,{force:true})}
}
const marker=(dir:string)=>path.join(dir,'prismplay-update-pending.json');
const hash=(data:string)=>createHash('sha256').update(data).digest('hex');
function parseConfig(data:string){
  const obj=JSON.parse(data.replace(/^\uFEFF/,''));
  if(!obj || typeof obj!=='object'||Array.isArray(obj))throw new SyntaxError('配置格式无效');
}
export function snapshotConfig(dir:string,version?:string){
  const source=path.join(dir,'prismplay-data.json');
  if(!fs.existsSync(source))return;
  const data=fs.readFileSync(source,'utf8');
  parseConfig(data);
  atomicWrite(path.join(dir,'prismplay-before-update.json'),data);
  if(version)atomicWrite(marker(dir),JSON.stringify({version,digest:hash(data),created:Date.now()}));
}

export function cancelRecovery(dir:string){
  fs.rmSync(marker(dir),{force:true});
}

// Only the target version gets one recovery attempt. Never replace readable data.
export function recoverConfig(dir:string,version:string){
  if(!fs.existsSync(marker(dir)))return false;
  let pending;
  try{pending=JSON.parse(fs.readFileSync(marker(dir),'utf8'))}catch{return false}
  if(pending?.version!==version || !Number.isFinite(pending.created) ||
    Math.abs(Date.now()-pending.created)>7*86400000)return false;
  const source=path.join(dir,'prismplay-data.json');
  let broken=false;
  try{parseConfig(fs.readFileSync(source,'utf8'))}
  catch(err){
    if(err instanceof SyntaxError)broken=true;
    else if((err as NodeJS.ErrnoException).code!=='ENOENT')throw err;
    const backup=fs.readFileSync(path.join(dir,'prismplay-before-update.json'),'utf8');
    if(hash(backup)!==pending.digest)throw Error('更新备份校验失败，已保留原文件');
    parseConfig(backup);
    if(broken)fs.copyFileSync(source,path.join(dir,'prismplay-damaged-'+randomUUID()+'.json'),fs.constants.COPYFILE_EXCL);
    atomicWrite(source,backup);
    cancelRecovery(dir);
    return true;
  }
  cancelRecovery(dir);
  return false;
}
