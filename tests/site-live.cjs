// Optional Electron integration check. Uses public sample terms and a temporary profile.
const {app,net}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {sites}=require('../dist-electron/shared/sites');
const {searchSite,resolveSiteHit}=require('../dist-electron/services/siteSearch');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'pp-sites-'));
app.setPath('userData',profile);
app.setPath('sessionData',profile);
app.disableHardwareAcceleration();
app.whenReady().then(async()=>{
  const rows=await Promise.all(sites.map(async ([host,label])=>{
    const q=host==='search.cctv.com'?'舌尖上的中国':host==='iiice.cn'?'荐片':host==='yinghe.tv'?'LIBVIO':'流浪地球';
    const result=await searchSite(host,q,true,(url,opts)=>net.fetch(String(url),opts));
    for(const x of [...result.hits,...result.entries||[]]){
      if(x.key.startsWith('page:')&&!resolveSiteHit(x.key))throw Error('Unregistered detail link');
    }
    return {host,label,q,ms:result.ms,status:result.error||result.note,count:result.hits.length,entries:result.entries?.length};
  }));
  fs.writeFileSync(path.resolve('release/site-live.json'),JSON.stringify(rows,null,2));
  app.exit(0);
}).catch(e=>{console.error(e);app.exit(1)});
