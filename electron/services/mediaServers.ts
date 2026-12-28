import {randomUUID} from 'node:crypto';
import type {SubscriptionResult} from './subscriptions';
import type {SourceConfig} from '../shared/types';

type Kind='Jellyfin'|'Emby'|'Plex';
type Server={id:string;name:Kind;base:string;headers:Record<string,string>;user:string};
type Publish=(source:SourceConfig,url:string)=>Promise<string>;

async function json(server:Server,path:string,request:typeof fetch){
  const response=await request(server.base+path,{headers:{...server.headers,Accept:'application/json'},
    redirect:'error',signal:AbortSignal.timeout(10000)});
  if(!response.ok || !response.body){
    await response.body?.cancel();
    throw Error([401,403].includes(response.status)?'令牌无效或权限不足':'HTTP '+response.status);
  }
  const reader=response.body.getReader();
  const parts:Buffer[]=[];
  let size=0;
  try{
    for(;;){
      const {done,value}=await reader.read();
      if(done)break;
      if((size+=value.length)>4194304)throw Error('响应超过 4 MB');
      parts.push(Buffer.from(value));
    }
  }finally{await reader.cancel().catch(()=>{})}
  return JSON.parse(Buffer.concat(parts).toString());
}
function message(err:unknown){
  const text=err instanceof Error?err.message:'';
  if(/^(令牌无效或权限不足|HTTP \d{3}|响应超过 4 MB|服务器未返回有效用户)$/.test(text))return text;
  return /timeout|abort/i.test(text)?'请求超时':'连接失败，请检查地址、证书和服务器类型';
}

export class MediaServers{
  private servers=new Map<string,Server>();
  list(){return [...this.servers.values()].map(({id,name,base})=>({id,name,base}))}
  disconnect(id:string){return this.servers.delete(id)}
  async connect(name:Kind,address:string,token:string,request:typeof fetch){
    try{
      if(!['Jellyfin','Emby','Plex'].includes(name)||!/^\S{1,512}$/.test(token))return '请检查类型和令牌';
      const url=new URL(address);
      if(!/^https?:$/.test(url.protocol)||url.username||url.password||url.search||url.hash)return '请填写不含凭据和参数的服务器地址';
      const server:Server={id:'server:'+randomUUID(),name,base:url.href.replace(/\/+$/,''),user:'',
        headers:name==='Plex'?{'X-Plex-Token':token}:{'X-Emby-Token':token}};
      if(name==='Plex'){
        const root=await json(server,'/library/sections',request);
        if(!root?.MediaContainer)throw Error();
      }else{
        const user=await json(server,'/Users/Me',request);
        if(typeof user?.Id!=='string'||!/^[-\w]+$/.test(user.Id))throw Error('服务器未返回有效用户');
        server.user=user.Id;
      }
      if(this.list().some(s=>s.base===server.base && s.name===name))return '此服务器已连接';
      this.servers.set(server.id,server);
      return '';
    }catch(err){return message(err)}
  }
  async search(id:string,term:string,request:typeof fetch,publish:Publish):Promise<SubscriptionResult>{
    const start=Date.now(),s=this.servers.get(id);
    const result:SubscriptionResult={name:s?.name||'媒体服务器',ms:0,films:[]};
    if(!s)return {...result,error:'请重新连接服务器'};
    try{
      const plex=s.name==='Plex';
      const q=encodeURIComponent(term.trim().slice(0,120));
      const data=await json(s,plex?'/search?query='+q:
        '/Users/'+s.user+'/Items?Recursive=true&IncludeItemTypes=Movie,Episode&Limit=60&SearchTerm='+q,request);
      const items=plex?data?.MediaContainer?.Metadata??[]:data?.Items;
      if(!Array.isArray(items))throw Error();
      const source:SourceConfig={id,name:s.name,type:'webdav',url:s.base,enabled:true,headers:s.headers};
      for(const item of items.slice(0,60)){
        if(this.servers.get(id)!==s)return {...result,films:[],error:'连接已断开'};
        const title=plex?item?.title:item?.Name;
        if(typeof title!=='string'||!title.trim())continue;
        let path:string;
        if(plex){
          path=item.Media?.[0]?.Part?.[0]?.key;
          if(typeof path!=='string'||!/^\/library\/parts\/\d+\/\d+\/file(?:\.[a-z0-9]+)?$/i.test(path))continue;
        }else{
          if(typeof item.Id!=='string'||!/^[-\w]+$/.test(item.Id))continue;
          path='/Videos/'+item.Id+'/stream?static=true';
        }
        const url=await publish(source,s.base+path);
        const series=plex?item.grandparentTitle:item.SeriesName;
        const year=String((plex?item.year:item.ProductionYear)||'');
        const season=plex?item.parentIndex:item.ParentIndexNumber;
        const episode=plex?item.index:item.IndexNumber;
        const number=Number.isInteger(episode)?'S'+(Number.isInteger(season)?season:1)+'E'+episode+' · ':'';
        const label=series?String(series)+' · '+number+title:title;
        const key=id+':'+result.films.length;
        result.films.push({title:label,year,routes:[{id:key,routeName:s.name,sourceName:s.name,sourceId:id,
          episodes:[{id:key,title:'原画',index:0,episodeNumber:1,url}]}]});
      }
    }catch(err){result.error=message(err)}
    result.ms=Date.now()-start;
    return result;
  }
}
export const mediaServers=new MediaServers();
