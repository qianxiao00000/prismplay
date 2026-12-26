const {test}=require('node:test');
const assert=require('node:assert/strict');
const {cachePlan,cinemaCommand}=require('../dist-electron/services/cinemaPolicy');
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
test('allow only bounded player controls',()=>{
  assert.deepEqual(cinemaCommand('sid:0'),['set_property','sid','no']);
  assert.deepEqual(cinemaCommand('seek:190'),['seek',100,'absolute-percent+exact']);
  assert.deepEqual(cinemaCommand('brightness:-400'),['set_property','brightness',-100]);
  assert.equal(cinemaCommand('loadfile:test'),undefined);
});
