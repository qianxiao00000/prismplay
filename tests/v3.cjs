const {test}=require('node:test');
const assert=require('node:assert/strict');
const {memoryLimit,frameMonitor,cachedRanges,displayOptions,outputWatchdog,cachePlan,cinemaCommand}=require('../dist-electron/services/cinemaPolicy');
test('limit prefetch on low memory and in eco mode without increasing a smaller budget',()=>{
  const gib=1024**3;
  assert.equal(memoryLimit({cinemaBuffer:2048},0.8*gib),64);
  assert.equal(memoryLimit({cinemaBuffer:2048},2*gib),256);
  assert.equal(memoryLimit({cinemaBuffer:2048},5*gib),512);
  assert.equal(memoryLimit({cinemaBuffer:2048},8*gib),2048);
  assert.equal(memoryLimit({cinemaPreset:'eco'},8*gib),256);
  assert.equal(memoryLimit({cinemaBuffer:64},8*gib),64);
});
test('frozen output requires uninterrupted audio progress and valid stationary video',()=>{
  const sample=frameMonitor();
  for(let i=0;i<20;i++)assert.equal(sample(true,i,i),false);
  for(let i=20;i<27;i++)assert.equal(sample(true,19,i),false);
  assert.equal(sample(false,19,27),false);
  assert.equal(sample(true,19,50),false);
  for(let i=51;i<58;i++)assert.equal(sample(true,19,i),false);
  assert.equal(sample(true,19,58),true);
  assert.equal(sample(true,19,58),false);
  assert.equal(sample(true,NaN,59),false);
});
test('recover before first frame and during output loss without retrying while paused or seeking',()=>{
  assert.equal(outputWatchdog(11,false,true,false).retry,true);
  assert.equal(outputWatchdog(5,true,true,false).retry,true);
  assert.equal(outputWatchdog(23,true,true,false).failed,true);
  assert.equal(outputWatchdog(35,false,true,false).failed,true);
  assert.equal(outputWatchdog(11,false,false,false).ticks,0);
  assert.equal(outputWatchdog(23,true,true,true).ticks,0);
});
test('timeline preserves uncached gaps and clips invalid intervals',()=>{
  assert.deepEqual(cachedRanges([{start:-1,end:2},null,{start:7,end:12},{start:5,end:3}],10,8,2),
    [{start:0,end:2},{start:7,end:10}]);
  assert.deepEqual(cachedRanges(undefined,100,85,30),[{start:85,end:100}]);
  assert.deepEqual(cachedRanges([],0,0,10),[]);
});
test('automatic color mode clears all SDR overrides',()=>{
  assert.equal(displayOptions(true)['target-prim'],'bt.709');
  assert.ok(Object.values(displayOptions(false)).every(v=>v==='auto'));
});
test('bound memory for 4K, preserve zero back buffer',()=>{
  const c=cachePlan({cinemaBuffer:64,cinemaPlan:'custom',cinemaBack:0},80000000);
  assert.equal(c.seconds,6);assert.equal(c.back,0);
  assert.equal(cachePlan({cinemaBuffer:0}).cap,512);
});
test('choose a longer target for slow links within available space',()=>{
  assert.equal(cachePlan({},8000000,3000000).seconds,180);
  assert.equal(cachePlan({},8000000,300000).seconds,300);
  assert.equal(cachePlan({cinemaPlan:'uhd',cinemaDisk:true},32000000).seconds,600);
});
test('limit native synchronization and dual subtitle commands',()=>{
  assert.deepEqual(cinemaCommand('secondary-sid:0'),['set_property','secondary-sid','no']);
  assert.deepEqual(cinemaCommand('sub-delay:-18'),['set_property','sub-delay',-10]);
  assert.deepEqual(cinemaCommand('audio-delay:0.15'),['set_property','audio-delay',0.15]);
  assert.deepEqual(cinemaCommand('sub-scale:20'),['set_property','sub-scale',2]);
  assert.deepEqual(cinemaCommand('sub-pos:-10'),['set_property','sub-pos',0]);
  assert.deepEqual(cinemaCommand('deband:1'),['set_property','deband',true]);
  assert.equal(cinemaCommand('vf:1'),undefined);
  assert.equal(cinemaCommand('sound:custom'),undefined);
  assert.deepEqual(cinemaCommand('sound:normal'),['af','set','']);
});
test('allow only bounded player controls',()=>{
  assert.deepEqual(cinemaCommand('sid:0'),['set_property','sid','no']);
  assert.deepEqual(cinemaCommand('seek:190'),['seek',100,'absolute-percent+exact']);
  assert.deepEqual(cinemaCommand('speed:100'),['set_property','speed',3]);
  assert.deepEqual(cinemaCommand('speed:0'),['set_property','speed',0.25]);
  assert.equal(cinemaCommand('speed:NaN'),undefined);
  assert.deepEqual(cinemaCommand('brightness:-400'),['set_property','brightness',-100]);
  assert.equal(cinemaCommand('loadfile:test'),undefined);
});

test('4K prefetch respects disk budget and memory fallback',()=>{
  const settings={cinemaPlan:'uhd',cinemaBuffer:2048,cinemaDisk:true,cinemaDiskGiB:8};
  assert.equal(cachePlan(settings,80000000).seconds,600);
  assert.equal(cachePlan({...settings,cinemaDisk:false},80000000).seconds,214);
});

const {canPreheat,hlsBudget,preferFast}=require('../dist-electron/shared/networkPlayback');
test('preheat only after threshold with enough data to protect playback',()=>{
  assert.equal(canPreheat(849,1000,60),false);
  assert.equal(canPreheat(850,1000,15),true);
  assert.equal(canPreheat(850,1000,2),false);
  assert.equal(canPreheat(750,1000,20,75),true);
  assert.equal(canPreheat(995,1000,5,95),true);
  assert.equal(canPreheat(95,100,10),false);
});
test('fast stream preference only applies to Quark WebDAV',()=>{
  assert.equal(preferFast('fast',true,'NAS','https://example.org/a.mkv'),false);
  assert.equal(preferFast('fast',true,'夸克','https://example.org/a.mkv'),true);
  assert.equal(preferFast('original',true,'夸克','https://example.org/a.mkv'),false);
});
test('HLS buffers follow preset, custom zero rewind and upper bounds',()=>{
  assert.equal(hlsBudget({cinemaPlan:'lite'}).maxMaxBufferLength,30);
  const c=hlsBudget({cinemaPlan:'custom',cinemaAhead:1200,cinemaBack:0,cinemaBuffer:2048});
  assert.equal(c.maxMaxBufferLength,300);
  assert.equal(c.backBufferLength,0);
  assert.equal(c.maxBufferSize,192*1048576);
});

test('next episode warmup bounds reads and follows relative HLS entries',async t=>{
  const scanner=require.resolve('../dist-electron/services/webdavScanner');
  const prior=require.cache[scanner];
  require.cache[scanner]={exports:{}};
  t.after(()=>{if(prior)require.cache[scanner]=prior;else delete require.cache[scanner]});
  const {sourceManager}=require('../dist-electron/services/sourceManager');
  const calls=[];
  let cancelled=false;
  t.mock.method(global,'fetch',async (url,options)=>{
    calls.push(url.pathname);
    assert.equal(options.headers.Range,'bytes=0-262143');
    if(url.pathname==='/bad')return new Response('',{status:403});
    const body=url.pathname==='/master.m3u8'?'#EXTM3U\nvideo/list.m3u8':
      url.pathname==='/video/list.m3u8'?'#EXTM3U\nfirst.ts':
      new ReadableStream({pull(c){c.enqueue(new Uint8Array(65536))},cancel(){cancelled=true}});
    const res=new Response(body);
    Object.defineProperty(res,'url',{value:url.href});
    return res;
  });
  assert.ok((await sourceManager.preloadNextEpisodeSegment('https://example.org/a.mp4')).ok);
  assert.deepEqual(calls,['/a.mp4']);
  assert.ok(cancelled);
  assert.ok((await sourceManager.preloadNextEpisodeSegment('https://example.org/master.m3u8')).ok);
  assert.deepEqual(calls.slice(1),['/master.m3u8','/video/list.m3u8','/video/first.ts']);
  assert.equal((await sourceManager.preloadNextEpisodeSegment('https://example.org/bad')).ok,false);
});

const {viewingPlan}=require('../dist-electron/shared/viewing')
test('resume uses stream identity after reorder and does not carry progress to another version',()=>{
  const first={title:'第一集',seasonNumber:1,episodeNumber:1,url:'a'}
  const second={title:'第二集',seasonNumber:1,episodeNumber:2,url:'b'}
  const h={routeId:'a',streamUrl:'a',currentTime:122,duration:1500,episodeIndex:0,episodeTitle:first.title,watchedEpisodes:[1]}
  const plan=viewingPlan({id:'a',episodes:[second,first]},h)
  assert.equal(plan.index,1)
  assert.equal(plan.resume,122)
  assert.equal(plan.watched.size,0)
  assert.equal(viewingPlan({id:'b',episodes:[second]},h).resume,0)
})
test('completed episode advances to next season, last episode replays, specials retain season zero',()=>{
  const episodes=[{title:'01',seasonNumber:1,url:'1'},{title:'02',seasonNumber:2,url:'2'}]
  const h={routeId:'r',streamUrl:'1',currentTime:96,duration:100,episodeIndex:0,watchedEpisodes:[0]}
  const plan=viewingPlan({id:'r',episodes},h)
  assert.equal(plan.next,true)
  assert.equal(plan.season,2)
  assert.equal(plan.index,1)
  assert.equal(plan.resume,0)
  assert.equal(viewingPlan({id:'r',episodes}, {...h,streamUrl:'2',episodeIndex:1}).next,false)
  assert.equal(viewingPlan({id:'r',episodes:[{seasonNumber:0}]}).season,0)
})

test('MPV subtitle styles and volume match the playback controls',()=>{
  const {subtitleOptions}=require('../dist-electron/services/cinemaPolicy')
  const soft=subtitleOptions('soft'),original=subtitleOptions('original')
  assert.ok(+soft['sub-font-size']<+original['sub-font-size'])
  assert.ok(+soft['sub-outline-size']<+subtitleOptions('contrast')['sub-outline-size'])
  assert.equal(original['sub-ass-override'],'scale')
  assert.deepEqual(subtitleOptions('unknown'),soft)
  assert.deepEqual(cinemaCommand('volume:163'),['set_property','volume',163])
})

test('manual engine overrides take priority and native formats avoid web transcoding',()=>{
  const {preferNative,resumeOffset}=require('../dist-electron/shared/networkPlayback')
  for(const file of ['film.m2ts?token=x','4K','AV1','H.265','film.mkv','DTS']){
    assert.equal(preferNative({},null,false,false,file),true)
    assert.equal(preferNative({cinemaMotion:'rife'},'web',false,true,file),false)
  }
  assert.equal(preferNative({},null,false,false,'1080p.mp4'),false)
  assert.equal(preferNative({},null,true,true,'4K'),false)
  assert.equal(preferNative({cinemaEngine:'web'},'native',true,false,'1080p.mp4'),true)
  assert.equal(resumeOffset(123.45,123.45),0)
  assert.equal(resumeOffset(124.5,120),4.5)
  assert.equal(resumeOffset(124.5,0),124.5)
})
