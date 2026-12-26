// Builds a portable, application-local runtime. Nothing is registered system-wide.
const fs=require('node:fs'), path=require('node:path'), crypto=require('node:crypto');
const {execFileSync:run}=require('node:child_process');
const dest='release/player', py=dest+'/ai', packages=py+'/Lib/site-packages';
function fetchAsset(name,url,hash){
  const file='release/'+name;
  fs.mkdirSync(dest,{recursive:true});
  if(!fs.existsSync(file))run('curl.exe',['-fsSL','--retry','3','-o',file,url],{stdio:'inherit'});
  if(crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')!==hash)throw Error('Checksum mismatch: '+name);
  return file;
}
function extract(file,out,items=[]){
  run(require('7zip-bin').path7za,['x',file,...items,'-o'+out,'-y']);
}
extract(fetchAsset('mpv-dev.7z','https://github.com/shinchiro/mpv-winbuild-cmake/releases/download/20261210/mpv-dev-x86_64-20261210-git-afd386480c.7z','9f7cb0c52e4e1297aa5ab2e33fe59273b81646a8d93b9361042d8d4c875d3af5'),dest,['libmpv-2.dll']);
extract(fetchAsset('py.zip','https://www.python.org/ftp/python/3.12.10/python-3.12.10-embed-amd64.zip','4acbed6dd1c744b0376e3b1cf57ce906f9dc9e95e68824584c8099a63025a3c3'),py);
fs.writeFileSync(py+'/python312._pth','python312.zip\n.\nLib/site-packages\n');
extract(fetchAsset('VS.zip','https://github.com/vapoursynth/vapoursynth/releases/download/R82/VapourSynth64-Portable-R82.zip','f97ea50c4c9f778eeac4bc4e3e43f86fb3b71787371d06e584e0c47f396874ca'),'release/vs');
extract('release/vs/wheel/vapoursynth-82-cp312-abi3-win_amd64.whl',packages,['-xr!*.pdb']);
fs.copyFileSync(fetchAsset('rife.dll','https://github.com/styler00dollar/VapourSynth-RIFE-ncnn-Vulkan/releases/download/r9_mod_v33/librife_windows_x86-64.dll','36a25b471be88e6f915320c818022dc8657dd9beac22a8c3158bd7f4260cc410'),py+'/rife.dll');
const model=py+'/models/rife-v4.12_lite_ensembleFalse';
fs.mkdirSync(model,{recursive:true});
for(const [ext,sum] of Object.entries({bin:'8866a83e79676b57686d915f37663e306d1c7f30d1cbbca50d5809bfae42c212',param:'f094827ded42069bc19c4b4241005bccce431a473ecc10da9b224260c5c57053'})){
  fs.copyFileSync(fetchAsset('flownet.'+ext,'https://raw.githubusercontent.com/styler00dollar/VapourSynth-RIFE-ncnn-Vulkan/c3ec6aabc07c8fa37a4f58d7fed9e2ad1fc1b13f/models/rife-v4.12_lite_ensembleFalse/flownet.'+ext,sum),model+'/flownet.'+ext);
}
fs.copyFileSync('electron/player/prism.vpy',py+'/prism.vpy');
fs.writeFileSync(dest+'/RuntimeSources.txt','libmpv https://github.com/shinchiro/mpv-winbuild-cmake/releases/tag/20261210\nVapourSynth https://github.com/vapoursynth/vapoursynth/tree/R82\nRIFE plugin and model https://github.com/styler00dollar/VapourSynth-RIFE-ncnn-Vulkan/tree/r9_mod_v33\nPython https://www.python.org/downloads/release/python-31210/');
