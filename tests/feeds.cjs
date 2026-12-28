// node --test tests/feeds.cjs after npm run build:electron
const test = require('node:test');
const assert = require('node:assert/strict');
const {parseFeed,readFeed} = require('../dist-electron/services/subscriptions');
const base = 'https://example.org/list';
const m = {id:'a', name:'Demo', type:'m3u', url:base};
test('M3U relative URL, HLS and local path rejection',()=>{
  const parse = body => parseFeed(m, '#EXTM3U\n'+body, base, '');
  assert.equal(parse('#EXTINF:-1,Demo\nclip.mp4')[0].routes[0].episodes[0].url,'https://example.org/clip.mp4');
  assert.equal(parse('#EXT-X-VERSION:3')[0].routes[0].episodes[0].url,base);
  assert.throws(()=>parse('file:///bad'));
});
test('JSON routes, episodes and filtering',()=>{
  const text = JSON.stringify({list:[{vod_name:'示例',vod_play_from:'A$$$B',
    vod_play_url:'第一集$https://example.org/a#第二集$https://example.org/b$$$第一集$https://example.org/c'}]});
  const parse = term => parseFeed({...m,type:'json_api'},text,base,term);
  assert.deepEqual(parse('示例')[0].routes.map(x=>x.episodes.length),[2,1]);
  assert.equal(parse('其他').length,0);
});
test('parallel reads isolate HTTP errors',async t=>{
  const server = require('node:http').createServer((req,res)=>{
    if(req.url==='/bad') res.writeHead(503);
    res.end('#EXTM3U\n#EXTINF:-1,Demo\nvideo.mp4');
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>server.close());
  const url='http://127.0.0.1:'+server.address().port;
  const [ok,bad]=await Promise.all(['','/bad'].map(path=>readFeed({...m,url:url+path},'Demo')));
  assert.equal(ok.films.length,1);
  assert.equal(bad.error,'HTTP 503');
});

test('match alternate titles without merging remakes across years',()=>{
  const body=JSON.stringify([2001,2021].map(year=>({title:'示例',year,originalTitle:'Example',url:'https://example.org/movie'})));
  const rows=parseFeed({...m,type:'json_api'},body,base,'EXAMPLE 2021');
  assert.deepEqual(rows.map(x=>x.year),['2021']);
});

const {nextRoute,episodeIdentity,phoneticKey,routeQuality}=require('../dist-electron/shared/searchPolicy')
const {pinyin}=require('pinyin-pro')
test('Chinese search supports pinyin, initials and sequel digits',()=>{
  const toKey=name=>phoneticKey(name,s=>pinyin(s,{type:'array',toneType:'none'}))
  assert.equal(toKey('流浪地球2'),'liulangdiqiu2 lldq2')
  assert.ok(toKey('星际穿越').includes('xjcy'))
})
test('failover respects season, episode, duplicate addresses and previous attempts',()=>{
  const route=(id,title,quality='')=>({id,routeName:id,quality,episodes:[{title,url:id}]})
  const list=[route('a','S01E02'),route('b','S02E02'),route('c','S01E02','4K'),route('d','S01E02','1080p')]
  list[2].episodes.unshift({title:'S01E01',url:'first'})
  const first=list[0].episodes[0]
  assert.equal(episodeIdentity(first),episodeIdentity({title:'第2集',seasonNumber:1}))
  assert.equal(routeQuality(list[2]),2160)
  const pick=(failed=[],speeds={})=>nextRoute(list,0,first,new Set(failed),speeds)
  assert.equal(pick().j,1)
  assert.equal(pick().i,2)
  assert.equal(pick([],{d:{ok:true,latencyMs:8}}).i,3)
  assert.equal(pick(['c'],{d:{ok:false}}),undefined)
  list[3].episodes[0].url='a'
  assert.equal(pick(['c']),undefined)
})
test('duplicate movie entries are ambiguous and must never auto-switch',()=>{
  const ep={title:'播放',url:'a'}
  const routes=[{id:'one',episodes:[ep]},{id:'two',episodes:[{...ep,url:'b'},{...ep,url:'c'}]}]
  assert.equal(nextRoute(routes,0,ep,new Set(),{}),undefined)
})
