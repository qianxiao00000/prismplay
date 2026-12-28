import type {SiteHit} from '../shared/sites';

export function catalogUrl(host:string,query:string){
  const q=encodeURIComponent(query.trim().slice(0,120));
  switch(host){
    case 'search.bilibili.com':return 'https://search.bilibili.com/all?keyword='+q;
    case 'www.1905.com':return 'https://www.1905.com/search/?q='+q;
    case 'search.cctv.com':return 'https://search.cctv.com/search.php?qtext='+q+'&type=video';
    default:return '';
  }
}

export function catalogTarget(key:string){
  const parts=/^catalog:([^:]+):(.{1,120})$/.exec(key);
  return parts?catalogUrl(parts[1],parts[2]):'';
}

export function parsePublicCatalog(html:string,host:string,query:string){
  const hits=new Map<string,SiteHit>();
  const norm=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/\s+/g,'');
  const needle=norm(query);
  if(!needle)return [];
  for(const row of html.matchAll(/<a\s([^>]{1,1400})>([\s\S]{0,1250}?)<\/a>/gi)){
    const href=row[1].match(/(?:^|\s)href\s*=\s*["']([^"']{1,520})["']/i)?.[1];
    if(!href)continue;
    let u:URL;
    try{u=new URL(href,'https://'+host)}catch{continue}
    if(!/^https?:$/.test(u.protocol)||u.username||u.password||u.port)continue;
    const p=u.pathname;
    let category='';
    if(host==='search.bilibili.com'&&u.hostname==='www.bilibili.com'){
      if(/^\/bangumi\/play\/(?:ep|ss)\d+\/?$/.test(p))category='影视条目';
      if(/^\/video\/BV[a-zA-Z0-9]{10}\/?$/.test(p))category='相关视频';
    }else if(host==='www.1905.com'&&u.hostname===host){
      if(/^\/mdb\/film\/\d+\/?$/.test(p))category='电影资料';
      if(/^\/vod\/play\/\d+\.shtml$/.test(p))category='视频页';
    }else if(host==='search.cctv.com'){
      if(/^(tv|jishi|v)\.cctv\.com$/.test(u.hostname)&&/^\/(?:\d{4}\/\d\d\/\d\d\/VID[A-Z]\w+\.shtml|special\/[\w/-]+\/|lm\/[\w/-]+\/)$/.test(p))
        category=p.includes('/VIDE')?'节目视频':'栏目';
    }
    if(!category)continue;
    const visible=row[2].replace(/<[^>]+>/g,'').trim();
    const label=(row[1].match(/(?:^|\s)title=["']([^"']+)["']/i)?.[1]||row[2].match(/(?:title|alt)=["']([^"']+)["']/i)?.[1]||visible);
    const title=(norm(visible).includes(needle)&&visible.length<label.length?visible:label)
      .replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/\s+/g,' ').trim().slice(0,145);
    if(!norm(title).includes(needle))continue;
    const key='page:https://'+u.hostname+p;
    hits.set(key,{key,title,category,kind:'page'});
    if(hits.size>=24)break;
  }
  return [...hits.values()];
}

export function libvioEntries(html:string){
  const block=html.match(/\bmainDomains\s*=\s*\[([^\]]{1,3000})\]/)?.[1]||'';
  return [...new Set([...block.matchAll(/['"](www\.libvio(?:hd)?\.[a-z]{2,10})['"]/gi)].map(m=>m[1]))]
    .slice(0,20).map(host=>({key:'page:https://'+host+'/',title:host,kind:'directory' as const}));
}
