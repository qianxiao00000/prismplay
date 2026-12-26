import {sites, type SiteResult,type SiteHit} from '../shared/sites';
import {parseVidHub,vidHubUrl} from './vidhub';
import {loadDirectory} from './siteDirectory';

const links=new Map<string,string>();
const cache=new Map<string,{result:SiteResult;until:number}>();
const origins:Record<string,string>={
  'libvio.host':'https://www.libvio.app/all.html',
  'kanju.ai':'https://kanju.ai/',
  'www.jianoian.tv':'https://www.jianoian.tv/'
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
  if(!res.ok || !res.body)throw Error('HTTP '+res.status);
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
export async function searchSite(host:string,term:string,refresh:boolean,request:typeof fetch):Promise<SiteResult>{
  const site=sites.find(x=>x[0]===host);
  if(!site || typeof term!=='string')throw Error('未知来源');
  const q=term.trim().slice(0,120),id=host+'|'+clean(q);
  const prev=cache.get(id);
  if(!refresh && prev && prev.until>Date.now())return prev.result;
  const start=Date.now();
  const result:SiteResult={host,label:site[1],hits:[],note:'',ms:0};
  try{
    if(host==='iiice.cn'||host==='yinghe.tv'){
      const dir=await loadDirectory(refresh);
      result.note='网站目录';
      result.hits=dir.entries.filter(e=>e.providers.includes(site[1])&&clean(e.title).includes(clean(q)))
        .map(e=>({title:e.title,key:e.url,kind:'directory'}));
      result.error=dir.errors.find(err=>err.startsWith(site[1]));
    }else if(host==='vidhub.tv'){
      const html=await readPage(vidHubUrl(q?'vidhub-search:'+q:'vidhub.tv'),request);
      result.hits=parseVidHub(html).filter(x=>clean(x.title).includes(clean(q))).map(x=>({title:x.title,key:'vidhub:'+x.id,kind:'page'}));
      result.note=q?'站内搜索':'首页片单';
      if(!result.hits.length && !/voddetail|没有找到|未找到/.test(html))result.note='页面未提供可识别片单';
    }else{
      const html=await readPage(origins[host],request);
      result.hits=parseCards(html,origins[host],q);
      result.note=host==='libvio.host'?'官方地址页':result.hits.length?'首页片单':'网页入口 · 未提供可读取的片单';
    }
  }catch(e){
    const msg=String(e);
    result.error=/HTTP \d{3}/.exec(msg)?.[0]||(/timeout|abort/i.test(msg)?'请求超时':/ssl|cert/i.test(msg)?'证书连接失败':'连接失败');
    if(prev?.result.hits.length){result.hits=prev.result.hits;result.note='上次结果'}
  }
  result.ms=Date.now()-start;
  if(cache.size>=96)cache.delete(cache.keys().next().value!);
  cache.set(id,{result,until:Date.now()+(result.error?15000:120000)});
  return result;
}
