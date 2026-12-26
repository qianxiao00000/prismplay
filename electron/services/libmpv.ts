import path from 'node:path';

// Only called by the desktop main process. The window ID never comes from a renderer.
export function createSurface(parent:Buffer, dll:string, args:string[], ai?:string){
  const ffi= require('koffi') as typeof import('koffi');
  const user=ffi.load('user32.dll');
  const create=user.func('intptr_t CreateWindowExW(uint32_t,str16,str16,uint32_t,int,int,int,int,intptr_t,intptr_t,intptr_t,intptr_t)');
  const position=user.func('bool SetWindowPos(intptr_t,intptr_t,int,int,int,int,uint32_t)');
  const destroy=user.func('bool DestroyWindow(intptr_t)');
  const lib=ffi.load(dll);
  const init=lib.func('int mpv_initialize(void *)');
  const option=lib.func('int mpv_set_option_string(void *, str, str)');
  const terminate=lib.func('void mpv_terminate_destroy(void *)');
  const window=create(4,'STATIC','PrismPlay Video',0x46000000,0,0,2,2,parent.readBigUInt64LE(),0,0,0);
  if(!window)throw Error('无法创建视频区域');
  const ctx=lib.func('void *mpv_create()')();
  let done=false;
  function close(){
    if(done)return;
    done=true;
    position(window,0,0,0,1,1,0x90);
    if(ctx)terminate.async(ctx,()=>destroy(window));
    else destroy(window);
  }
  try {
    if(!ctx)throw Error('无法创建 libmpv 上下文');
    if(ai){
      process.env.PRISM_AI=ai;
      const vs=path.join(ai,'Lib','site-packages','vapoursynth');
      process.env.VSSCRIPT_PATH=path.join(vs,'vsscript.dll');
      const parts=(process.env.PATH||'').split(path.delimiter);
      if(!parts.includes(ai))process.env.PATH=[...parts,ai,vs].join(path.delimiter);
    }
    const set=(key:string,value:string)=>{
      if(option(ctx,key,value)<0)throw Error('libmpv: '+key);
    };
    set('config','no');
    set('load-scripts','no');
    set('idle','yes');
    set('input-default-bindings','yes');
    set('input-vo-keyboard','yes');
    set('wid',String(window));
    for(const arg of args){
      const i=arg.indexOf('=');
      if(i>2)set(arg.startsWith('--script=')?'scripts':arg.slice(2,i),arg.slice(i+1));
    }
    set('osc','no');
    set('window-dragging','no');
    if(init(ctx)<0)throw Error('libmpv 初始化失败');
    return {close,resize:([x,y,w,h]:number[])=>{
      if(!done)position(window,0,x,y,Math.max(w,1),Math.max(h,1),w&&h?0x50:0x90);
    }};
  }catch(e){close();throw e}
}
