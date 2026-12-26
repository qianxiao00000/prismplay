const {test}=require('node:test');
const assert=require('node:assert/strict');
const {groupSources}=require('../dist-electron/shared/sourceGroups');
const {searchSite,parseCards,resolveSiteHit}=require('../dist-electron/services/siteSearch');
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
