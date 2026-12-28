const {test}=require('node:test');
const assert=require('node:assert/strict');
const {groupSources}=require('../dist-electron/shared/sourceGroups');
const {searchSite,parseCards,resolveSiteHit}=require('../dist-electron/services/siteSearch');
test('public site lookup only retries a failed local proxy, never a 403 or remote proxy',async()=>{
  const {siteTransport}=require('../dist-electron/services/siteSearch');
  const fail=async()=>{throw Error('net::ERR_PROXY_CONNECTION_FAILED')};
  const direct=async()=>new Response('ok');
  const url='https://example.invalid';
  assert.equal((await siteTransport(fail,'http://127.0.0.1:7890',direct)(url)).status,200);
  await assert.rejects(siteTransport(fail,'http://corp.invalid:8080',direct)(url));
  assert.equal((await siteTransport(async()=>new Response('',{status:403}),'localhost:7890',direct)(url)).status,403);
});
const props={library:[],feeds:[],online:[],catalog:[]};
const group=(rows,results={})=>groupSources({...props,...rows},results,x=>x.toLowerCase());
const route={episodes:[{url:'https://example.org/1.mp4'}]};
test('alternate titles and normalized titles merge, duplicate playback routes removed',()=>{
  const library=[{title:'测试',year:'2001',aliases:['TEST']}];
  const feeds=[{films:[{title:'test',year:'2001',routes:[route,route]}]}];
  const rows=group({library,feeds});
  assert.equal(rows.length,1);
  assert.equal(rows[0].routes.length,1);
  assert.equal(rows[0].local[0],library[0]);
});
test('undated site hit does not pick a remake',()=>{
  const matches={demo:{label:'demo',hits:[{title:'Test',kind:'page',key:'demo'}]}};
  const library=[{title:'Test',year:'2001'},{title:'Test',year:'2021'}];
  assert.equal(group({library},matches).length,0);
  assert.equal(group({library:library.slice(0,1)},matches)[0].pages.get('demo'),'demo');
});
test('same-origin detail links only, never infer direct playback',()=>{
  const html='<a title="示例" href="/detail/7"></a><a title="示例" href="https://other.test/movie/9"></a><a href="/download/1">示例</a>';
  const hits=parseCards(html,'https://example.org/','示例');
  assert.equal(hits.length,1);assert.equal(hits[0].kind,'page');
  assert.equal(resolveSiteHit(hits[0].key),'https://example.org/detail/7');
});
test('VidHub isolate 403, explicit retry and cached results',async()=>{
  const query='Demo';
  const first=await searchSite('vidhub.tv',query,true,async()=>new Response('',{status:403}));
  assert.equal(first.error,'HTTP 403');
  const ok=await searchSite('vidhub.tv',query,true,async()=>new Response('<a href="/voddetail/100.html" title="Demo"></a>'));
  assert.equal(ok.hits[0].key,'vidhub:100');
  assert.deepEqual(await searchSite('vidhub.tv',query,false,()=>{throw Error('unexpected request')}),ok);
  await assert.rejects(searchSite('unknown.test',query,true,fetch));
});

test('same year conflicting TMDB identities and title collisions stay separate',()=>{
  const a={title:'Example',year:'2020',tmdbId:1,mediaType:'movie',aliases:['Other']};
  const b={...a,tmdbId:2};
  assert.equal(group({library:[a,b]}).length,0);
  assert.equal(group({library:[a,{...b,title:'Other'}]}).length,0);
  assert.equal(group({library:[a,{...a}]}).length,1);
});
test('duplicate site requests share work and expose actionable network errors',async()=>{
  let count=0;
  const request=async()=>{count++;throw Error('net::ERR_PROXY_CONNECTION_FAILED')};
  const [a,b]=await Promise.all(['Example','example'].map(q=>searchSite('vidhub.tv',q,true,request)));
  assert.equal(count,1);
  assert.equal(a.error,'代理连接失败');
  assert.deepEqual(a,b);
});
const {MediaServers}=require('../dist-electron/services/mediaServers');
for(const kind of ['Jellyfin','Emby','Plex'])test(kind+' credentials stay in main and disconnect revokes lookup',async()=>{
  const servers=new MediaServers();
  const api=async(url,init)=>{
    assert.equal(init.redirect,'error');
    assert.equal(init.headers[kind==='Plex'?'X-Plex-Token':'X-Emby-Token'],'private-test');
    if(url.endsWith('/Users/Me'))return Response.json({Id:'abc'});
    if(url.endsWith('/library/sections'))return Response.json({MediaContainer:{}});
    assert.ok(url.includes('Demo'));
    return Response.json(kind==='Plex'?{MediaContainer:{Metadata:[
      {title:'Demo',Media:[{Part:[{key:'/library/parts/1/2/file.mp4'}]}]},
      {title:'Bad',Media:[{Part:[{key:'https://other.invalid/file.mp4'}]}]}
    ]}}:{Items:[{Name:'Demo',Id:'movie1'},{Name:'Bad',Id:'../evil'}]});
  };
  assert.equal(await servers.connect(kind,'https://server.invalid/base','private-test',api),'');
  const [{id}]=servers.list();
  const result=await servers.search(id,'Demo',api,async(source,url)=>{
    assert.ok(url.startsWith('https://server.invalid/base/'));
    return 'http://127.0.0.1:5555/stream/test';
  });
  assert.equal(result.films.length,1);
  assert.ok(!JSON.stringify([servers.list(),result]).includes('private-test'));
  servers.disconnect(id);
  assert.ok((await servers.search(id,'Demo',api,()=>assert.fail())).error);
});
test('authentication failures are not registered or echoed',async()=>{
  const servers=new MediaServers();
  assert.match(await servers.connect('Emby','https://server.invalid','secret',async()=>new Response('',{status:401})),/令牌/);
  assert.deepEqual(servers.list(),[]);
});

test('loopback media stream forwards the selected byte range and expires on disconnect',async t=>{
  for(const name of ['storeService','mediaService','ffmpegService','posterCacheService']){
    const key=require.resolve('../dist-electron/services/'+name);
    const prior=require.cache[key];
    require.cache[key]={exports:{storeService:{getSources:()=>[]}}};
    t.after(()=>{if(prior)require.cache[key]=prior;else delete require.cache[key]});
  }
  const {webdavProxyService:proxy}=require('../dist-electron/services/webdavProxyService');
  const http=require('node:http');
  let headers;
  const host=http.createServer((req,res)=>{
    headers=req.headers;
    res.writeHead(206,{'Content-Range':'bytes 5-8/20','Content-Length':'4','Content-Type':'video/mp4'});
    res.end('abcd');
  });
  await new Promise(resolve=>host.listen(0,'127.0.0.1',resolve));
  t.after(()=>{proxy.close();host.close();host.closeAllConnections()});
  const url='http://127.0.0.1:'+host.address().port;
  const source={id:'server:local',name:'Emby',url,headers:{'X-Emby-Token':'test-token'}};
  const local=await proxy.publishServerStream(source,url+'/Videos/demo/stream');
  assert.ok(!local.includes('test-token'));
  const request=()=>fetch(local,{headers:{Range:'bytes=5-8'},signal:AbortSignal.timeout(3000)});
  const stream=await request();
  assert.equal(stream.status,206);
  assert.equal(await stream.text(),'abcd');
  assert.equal(headers.range,'bytes=5-8');
  assert.equal(headers['x-emby-token'],'test-token');
  proxy.revokeServer(source.id);
  assert.equal((await request()).status,404);
});

const {parsePublicCatalog,catalogTarget,libvioEntries}=require('../dist-electron/services/publicCatalog')
const {vidHubOrigin,vidHubUrl}=require('../dist-electron/services/vidhub')
test('only VidHub HTTPS homepage redirects are accepted',()=>{
  assert.equal(vidHubOrigin('https://vidhub3.top/'),'https://vidhub3.top')
  for(const s of ['https://vidhub3.top.attacker.org/','https://vidhub3.top@evil.org','http://vidhub3.top/','https://vidhub3.top/a','https://vidhub3.top:88/'])assert.equal(vidHubOrigin(s),'')
  assert.equal(new URL(vidHubUrl('vidhub-search:流浪 & 地球')).searchParams.get('wd'),'流浪 & 地球')
})
test('catalog links are restricted to approved domains, routes and matching titles',()=>{
  const rows=parsePublicCatalog('<a href="//www.bilibili.com/video/BV16XChzJEDN/"><h3 title="流浪地球">流浪地球</h3></a>'+
    '<a href="https://www.bilibili.com.attacker.org/video/BV16XChzJEDN/">流浪地球</a>'+
    '<a href="https://www.bilibili.com/bangumi/play/ep744327?theme=movie"><em>流浪</em>地球2</a>'+
    '<a href="https://www.bilibili.com/bangumi/play/ep42">其他</a>','search.bilibili.com','流浪地球')
  assert.deepEqual(rows.map(x=>x.category),['相关视频','影视条目'])
  assert.equal(parsePublicCatalog('<a href="/mdb/film/2228651/" title="流浪地球 The Wandering Earth"><font>流浪地球</font></a>','www.1905.com','流浪')[0].title,'流浪地球')
  assert.equal(parsePublicCatalog('<a href="http://jishi.cctv.com/special/shejian3PC/shouye/">舌尖上的中国</a>','search.cctv.com','舌尖')[0].category,'栏目')
  assert.equal(catalogTarget('catalog:unknown:a'),'')
  assert.equal(new URL(catalogTarget('catalog:www.1905.com:a&b')).searchParams.get('q'),'a&b')
})
test('LIBVIO directory separates entries from titles without executing page scripts',()=>{
  const entries=libvioEntries('const mainDomains=["www.libviohd.com","www.libviohd.com","www.libvio.app.evil.org","evil.org"]')
  assert.deepEqual(entries.map(x=>x.title),['www.libviohd.com'])
  assert.equal(entries[0].kind,'directory')
})
