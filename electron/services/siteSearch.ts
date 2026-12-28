import {sites, type SiteResult,type SiteHit} from '../shared/sites';
import {catalogUrl,parsePublicCatalog,libvioEntries} from './publicCatalog';
import {refreshVidHub,parseVidHub,vidHubUrl} from './vidhub';
import {loadDirectory} from './siteDirectory';

const links=new Map<string,string>();
const cache=new Map<string,{result:SiteResult;until:number}>();
const origins:Record<string,string>={
  'libvio.host':'https://www.libvio.app/all.html',
  'kanju.ai':'https://kanju.ai/',
  'www.jianpian15.com':'https://www.jianpian15.com/'
};
export function resolveSiteHit(key:string){return links.get(key)}
const clean=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/\s+/g,'');
export function parseCards(body:string,origin:string,term:string){
  const hits=new Map<string,SiteHit>();
  for(const match of body.matchAll(/<a\s([^>]{1,2000})>([^<]{0,140})/gi)){
    const href=match[1].match(/\bhref\s*=\s*["']([^"']{1,500})["']/i)?.[1];
    const title=(match[1].match(/\btitle=["']([^"']{1,150})["']/i)?.[1]||match[2]).trim().replace(/&amp;/g,'&');
    if(!href || !title || !clean(title).includes(clean(term)))continue;
    try{
      const link=new URL(href,origin);
      if(link.origin!==new URL(origin).origin || link.username || link.password ||
        !/^\/(?:voddetail|detail|movie|tv|show|video)\/[\w./-]+$/i.test(link.pathname))continue;
      const key='page:'+link.origin+link.pathname;
      hits.set(key,{title,key,kind:'page'});
      links.set(key,link.origin+link.pathname);
      if(links.size>1200)links.delete(links.keys().next().value!);
      if(hits.size>=60)break;
    }catch{continue}
  }
  return [...hits.values()];
}
async function readPage(url:string,request:typeof fetch){
  const res=await request(url,{signal:AbortSignal.timeout(10000),redirect:'error'});
  if(!res.ok || !res.body){await res.body?.cancel();throw Error('HTTP '+res.status)}
  const reader=res.body.getReader(),decoder=new TextDecoder();
  let html='';
  try{
    while(html.length<2_000_000){
      const {done,value}=await reader.read();
      if(done)break;
      html+=decoder.decode(value,{stream:true});
    }
  }finally{await reader.cancel().catch(()=>{})}
  return html;
}
export function siteTransport(request:typeof fetch,proxy:string|undefined,direct:typeof fetch=fetch):typeof fetch{
  return async (url,opts)=>{
    try{return await request(url,opts)}
    catch(err){
      const local=/^(?:https?:\/\/|socks5:\/\/)?(?:localhost|127\.0\.0\.1):\d+\/?$/i.test(proxy?.trim()||'');
      if(!local || !/ERR_PROXY_CONNECTION_FAILED|ERR_TUNNEL_CONNECTION_FAILED/i.test(String(err)) || opts?.signal?.aborted)throw err;
      return direct(url,opts);
    }
  };
}

const running=new Map<string,Promise<SiteResult>>();
export function searchSite(host:string,term:string,refresh:boolean,request:typeof fetch):Promise<SiteResult>{
  if(typeof term!=='string')return Promise.reject(Error('未知来源'));
  const key=host+'|'+clean(term.trim().slice(0,120));
  const pending=running.get(key);
  if(pending)return pending;
  const task=querySite(host,term,refresh,request).finally(()=>running.delete(key));
  running.set(key,task);
  return task;
}
async function querySite(host:string,term:string,refresh:boolean,request:typeof fetch):Promise<SiteResult>{
  const site=sites.find(x=>x[0]===host);
  if(!site || typeof term!=='string')throw Error('未知来源');
  const q=term.trim().slice(0,120),id=host+'|'+clean(q);
  const prev=cache.get(id);
  if(!refresh && prev && prev.until>Date.now())return prev.result;
  const start=Date.now();
  const result:SiteResult={host,label:site[1],hits:[],note:'',ms:0};
  const search=catalogUrl(host,q);
  if(search && q)result.searchKey='catalog:'+host+':'+q;
  try{
    if(search){
      const html=await readPage(search,request);
      result.hits=parsePublicCatalog(html,host,q);
      result.note=result.hits.length?'站内检索':'未匹配到公开条目';
    }else if(host==='iiice.cn'||host==='yinghe.tv'){
      const dir=await loadDirectory(refresh,request);
      result.note='网站目录';
      result.hits=dir.entries.filter(e=>e.providers.includes(site[1])&&clean(e.title).includes(clean(q)))
        .map(e=>({title:e.title,key:e.url,kind:'directory'}));
      result.error=dir.errors.find(err=>err.startsWith(site[1]));
    }else if(host==='vidhub.tv'){
      await refreshVidHub(request);
      const html=await readPage(vidHubUrl(q?'vidhub-search:'+q:'vidhub.tv'),request);
      result.hits=parseVidHub(html).filter(x=>clean(x.title).includes(clean(q))).map(x=>({title:x.title,key:'vidhub:'+x.id,kind:'page'}));
      result.note=q?'站内搜索':'首页片单';
      if(!result.hits.length && !/voddetail|没有找到|未找到/.test(html))result.note='页面未提供可识别片单';
    }else{
      const html=await readPage(origins[host],request);
      result.hits=parseCards(html,origins[host],q);
      if(host==='libvio.host')result.entries=libvioEntries(html);
      result.note=host==='libvio.host'?'官方地址页':result.hits.length?'首页片单':'动态网页 · 请进入站点搜索';
    }
  }catch(e){
    const cause=(e as {cause?:{code?:string;message?:string}})?.cause;
    const msg=[String(e),cause?.code,cause?.message].join(' ');
    result.error=/HTTP \d{3}/.exec(msg)?.[0]||(/timeout|abort|timed_out/i.test(msg)?'请求超时':/ssl|cert/i.test(msg)?'证书连接失败':/proxy|tunnel/i.test(msg)?'代理连接失败':/ENOTFOUND|EAI_AGAIN|NAME_NOT_RESOLVED/i.test(msg)?'域名解析失败':/redirect/i.test(msg)?'网站要求跳转':/ECONNRESET|CONNECTION_RESET/i.test(msg)?'连接被重置':/ECONNREFUSED|CONNECTION_REFUSED/i.test(msg)?'连接被拒绝':'连接失败');
    if(prev?.result.hits.length){result.hits=prev.result.hits;result.note='上次结果'}
  }
  for(const x of [...result.hits,...(result.entries||[])]){
    if(x.key.startsWith('page:https://')){
      links.set(x.key,x.key.slice(5));
      if(links.size>5000)links.delete(links.keys().next().value!);
    }
  }
  result.ms=Date.now()-start;
  if(cache.size>=96)cache.delete(cache.keys().next().value!);
  cache.set(id,{result,until:Date.now()+(result.error?15000:120000)});
  return result;
}
