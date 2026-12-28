import {createHash} from 'node:crypto';
import {createReadStream,promises as fs} from 'node:fs';
import path from 'node:path';

export const releases='https://github.com/qianxiao00000/prismplay/releases';
const api='https://api.github.com/repos/qianxiao00000/prismplay/releases/latest';
const manifest=releases+'/latest/download/latest.yml';
export type RequestFile=(url:string,opts:RequestInit)=>Promise<Response>;
export interface Release {
  version:string; name:string; url:string; size:number; notes:string;
  algorithm:'sha256'|'sha512'; digest:string;
}

// Release metadata accepts only stable x.y.z versions. A matching preview can upgrade.
export function isNewStable(version:string,current:string){
  const remote=/^v?(\d+)\.(\d+)\.(\d+)$/.exec(version);
  const local=/^v?(\d+)\.(\d+)\.(\d+)(-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.exec(current);
  if(!remote || !local)return false;
  for(let i=1;i<=3;i++){
    const diff=Number(remote[i])-Number(local[i]);
    if(diff)return diff>0;
  }
  return Boolean(local[4]);
}

function assetName(version:string,portable:boolean){
  return portable?'PrismPlay-Portable-'+version+'-x64.zip':'PrismPlay-Setup-'+version+'-x64.exe';
}
function metadata(version:string,size:number,name:string,portable=false){
  if(!/^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(version) ||
    name!==assetName(version,portable) || !Number.isSafeInteger(size) || size<5242880)
    throw Error('发布文件尚未就绪，请稍后重试');
  return {version,size,name,url:releases+'/download/v'+version+'/'+name};
}

// Only consume the fields in our single-architecture electron-builder manifest.
export function parseManifest(text:string):Release {
  const value=(key:string)=>text.match(new RegExp('^'+key+':[ \\t]*([^\\s]+)','m'))?.[1]||'';
  const digest=value('sha512');
  if(!/^[A-Za-z0-9+/]{86}==$/.test(digest))throw Error('更新清单缺少有效校验值');
  const size=Number(text.match(/^[ \t]+size:[ \t]*(\d+)\s*$/m)?.[1]);
  return {...metadata(value('version'),size,value('path')),algorithm:'sha512',digest,notes:''};
}
export function parseRelease(data:{tag_name?:string;body?:string;assets?:{name:string;size:number;digest?:string}[]},portable=false):Release{
  const version=(data.tag_name||'').replace(/^v/,'');
  const asset=data.assets?.find(a=>a.name===assetName(version,portable));
  if(portable && !asset)throw Error('本次发布尚未提供 x64 免安装 ZIP，请稍后重试');
  if(!asset?.digest || !/^sha256:[a-f0-9]{64}$/.test(asset.digest))throw Error('版本信息缺少安装包校验值');
  return {...metadata(version,asset.size,asset.name,portable),algorithm:'sha256',digest:asset.digest.slice(7),
    notes:(data.body||'').replace(/[#*\x60]/g,'').trim().slice(0,260)};
}

export async function latest(requests:RequestFile[],portable=false):Promise<Release>{
  let last:unknown;
  for(const request of requests){
    for(const url of portable?[api]:[api,manifest]){
      try{
        const response=await request(url,{signal:AbortSignal.timeout(8500),headers:{'Cache-Control':'no-cache','User-Agent':'PrismPlay-Updater','Accept':url===api?'application/vnd.github+json':'*/*'}});
        if(!response.ok){await response.body?.cancel();throw Error('GitHub HTTP '+response.status)}
        return url===api?parseRelease(await response.json() as Parameters<typeof parseRelease>[0],portable):parseManifest(await response.text());
      }catch(err){last=err}
    }
  }
  throw last;
}

// Keep recovery usable even if the next version cannot start.
export async function prepareRollback(dir:string,version:string,cache:string,requests:RequestFile[]){
  if(!/^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(version))return;
  const dest=path.join(dir,'rollback','v'+version);
  await fs.mkdir(dest,{recursive:true});
  await fs.writeFile(path.join(dest,'GitHub.url'),'[InternetShortcut]\r\nURL='+releases+'/tag/v'+version+'\r\n');
  const name=assetName(version,false);
  const candidates=[path.join(dir,name),cache];
  if(!(await Promise.all(candidates.map(f=>fs.stat(f).catch(()=>null)))).some(s=>s?.isFile()))return;
  for(const request of requests){
    try{
      const response=await request(releases+'/download/v'+version+'/latest.yml',{signal:AbortSignal.timeout(5000)});
      if(!response.ok){await response.body?.cancel();continue}
      const release=parseManifest(await response.text());
      if(release.version!==version)continue;
      const target=path.join(dest,name);
      if(await verified(target,release))return target;
      for(const file of candidates){
        if(!await verified(file,release))continue;
        const tmp=target+'.part';
        try{
          await fs.copyFile(file,tmp);
          if(!await verified(tmp,release))continue;
          await fs.rename(tmp,target);
          return target;
        }finally{await fs.rm(tmp,{force:true})}
      }
      return;
    }catch{continue}
  }
}

export async function verified(file:string,release:Release){
  try{
    const st=await fs.lstat(file);
    if(!st.isFile() || st.size!==release.size)return false;
    const hash=createHash(release.algorithm);
    for await(const chunk of createReadStream(file))hash.update(chunk);
    return hash.digest(release.algorithm==='sha512'?'base64':'hex')===release.digest;
  }catch{return false}
}

export async function downloadFile(release:Release,dir:string,routes:{request:RequestFile;url:string}[],
  progress:(received:number,speed:number,index:number)=>void){
  await fs.mkdir(dir,{recursive:true});
  const target=path.join(dir,release.name);
  if(await verified(target,release))return target;
  let last:unknown;
  const part=target+'.'+createHash('sha256').update(release.digest).digest('hex').slice(0,16)+'.part';
  for(const [index,{request,url}] of routes.entries()){
    const previous=await fs.lstat(part).catch(()=>undefined);
    if(previous && (!previous.isFile() || previous.nlink!==1))throw Error('临时文件无效');
    if(previous && previous.size>=release.size){
      if(await verified(part,release)){await fs.rename(part,target);return target}
      await fs.unlink(part);
    }
    const offset=previous && previous.size<release.size?previous.size:0;
    let discard=false;
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),30000);
    try{
      progress(offset,0,index);
      const res=await request(url,{signal:controller.signal,redirect:'follow',
        headers:{'User-Agent':'PrismPlay-Updater',...(offset?{Range:'bytes='+offset+'-'}:{})}});
      const resumed=res.status===206;
      if(resumed && (!offset || res.headers.get('content-range')!=='bytes '+offset+'-'+(release.size-1)+'/'+release.size)){
        discard=true;
        throw Error('服务器返回了错误的续传范围');
      }
      if(res.status===416)discard=true;
      if((res.status!==200&&!resumed)||!res.body)throw Error('下载失败，HTTP '+res.status);
      if(res.headers.get('content-type')?.includes('text/html'))throw Error('下载地址返回了网页');
      const reader=res.body.getReader();
      const file=await fs.open(part,resumed?'a':previous && previous.size<release.size?'w':'wx');
      let total=resumed?offset:0,at=Date.now(),bytes=total;
      try{
        for(;;){
          timer.refresh();
          const {done,value}=await reader.read();
          if(done)break;
          total+=value.byteLength;
          if(total>release.size){discard=true;throw Error('安装包大小异常')}
          await file.writeFile(value);
          const now=Date.now();
          if(now-at>=350){
            progress(total,Math.round((total-bytes)*1000/(now-at)),index);
            at=now;bytes=total;
          }
        }
      }finally{await file.close()}
      clearTimeout(timer);
      discard=total===release.size;
      if(!await verified(part,release))throw Error('安装包不完整或校验失败，请重新下载');
      await fs.rename(part,target);
      return target;
    }catch(err){
      last=err;
      if(discard)await fs.unlink(part).catch(()=>{});
      if(['ENOSPC','EACCES','EPERM'].includes((err as NodeJS.ErrnoException).code||''))throw err;
    }finally{clearTimeout(timer);controller.abort()}
  }
  throw last;
}
