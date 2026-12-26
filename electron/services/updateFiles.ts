import {createHash,randomUUID} from 'node:crypto';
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

function metadata(version:string,size:number,name:string){
  if(!/^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(version) ||
    name!=='PrismPlay-Setup-'+version+'-x64.exe' || !Number.isSafeInteger(size) || size<5242880)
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
export function parseRelease(data:{tag_name?:string;body?:string;assets?:{name:string;size:number;digest?:string}[]}):Release{
  const version=(data.tag_name||'').replace(/^v/,'');
  const asset=data.assets?.find(a=>a.name==='PrismPlay-Setup-'+version+'-x64.exe');
  if(!asset?.digest || !/^sha256:[a-f0-9]{64}$/.test(asset.digest))throw Error('版本信息缺少安装包校验值');
  return {...metadata(version,asset.size,asset.name),algorithm:'sha256',digest:asset.digest.slice(7),
    notes:(data.body||'').replace(/[#*\x60]/g,'').trim().slice(0,260)};
}

export async function latest(requests:RequestFile[]):Promise<Release>{
  let last:unknown;
  for(const request of requests){
    for(const url of [api,manifest]){
      try{
        const response=await request(url,{signal:AbortSignal.timeout(8500),headers:{'Cache-Control':'no-cache','User-Agent':'PrismPlay-Updater','Accept':url===api?'application/vnd.github+json':'*/*'}});
        if(!response.ok){await response.body?.cancel();throw Error('GitHub HTTP '+response.status)}
        return url===api?parseRelease(await response.json() as Parameters<typeof parseRelease>[0]):parseManifest(await response.text());
      }catch(err){last=err}
    }
  }
  throw last;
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
  for(const [index,{request,url}] of routes.entries()){
    const part=target+'.'+randomUUID()+'.part';
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),30000);
    try{
      progress(0,0,index);
      const res=await request(url,{signal:controller.signal,redirect:'follow',
        headers:{'User-Agent':'PrismPlay-Updater'}});
      if(res.status!==200||!res.body)throw Error('下载失败，HTTP '+res.status);
      if(res.headers.get('content-type')?.includes('text/html'))throw Error('下载地址返回了网页');
      const reader=res.body.getReader();
      const file=await fs.open(part,'wx');
      let total=0,at=Date.now(),bytes=0;
      try{
        for(;;){
          timer.refresh();
          const {done,value}=await reader.read();
          if(done)break;
          total+=value.byteLength;
          if(total>release.size)throw Error('安装包大小异常');
          await file.writeFile(value);
          const now=Date.now();
          if(now-at>=350){
            progress(total,Math.round((total-bytes)*1000/(now-at)),index);
            at=now;bytes=total;
          }
        }
      }finally{await file.close()}
      clearTimeout(timer);
      if(!await verified(part,release))throw Error('安装包不完整或校验失败，请重新下载');
      await fs.rename(part,target);
      return target;
    }catch(err){
      last=err;
      await fs.unlink(part).catch(()=>{});
      if(['ENOSPC','EACCES','EPERM'].includes((err as NodeJS.ErrnoException).code||''))throw err;
    }finally{clearTimeout(timer);controller.abort()}
  }
  throw last;
}
