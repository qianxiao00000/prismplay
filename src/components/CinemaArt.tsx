import React,{useEffect,useState} from 'react';

export function FeatureArt({src,poster}:{src?:string;poster?:string}){
  const [layers,setLayers]=useState<string[]>([]);
  useEffect(()=>{
    let active=true;
    async function load(){
      for(const url of new Set([src,poster])){
        if(!url||!active)continue;
        const image=new Image();
        image.src=url;
        try{
          await image.decode();
          if(active){
            const still=document.documentElement.dataset.motion==='off'||matchMedia('(prefers-reduced-motion: reduce)').matches;
            setLayers(last=>last.at(-1)===url?last:still?[url]:[...last.slice(-1),url]);
          }
          return;
        }catch{ /* Try the portrait when the backdrop is unavailable. */ }
      }
      if(active)setLayers([]);
    }
    void load();
    return ()=>{active=false};
  },[src,poster]);
  return <div aria-hidden="true" className="feature-art">
    {layers.map(url=><img key={url} src={url} alt="" onAnimationEnd={e=>{
      if(e.animationName==='art-in')setLayers(old=>old.at(-1)===url?[url]:old);
    }}/>)}
  </div>;
}

export function PosterArt({src,title,className}:{src:string;title:string;className?:string}){
  const [failed,setFailed]=useState('');
  if(failed===src)return <span className="poster-missing">{title}</span>;
  return <img className={className} loading="lazy" decoding="async" alt={title} src={src}
    onError={()=>setFailed(src)}/>;
}

export function StartupView({error,retry}:{error:boolean;retry:()=>void}){
  if(error)return <section className="library-failed" role="alert">
    <h2>暂时无法读取媒体库</h2><p>请检查数据目录是否可访问，然后重新加载。</p>
    <button onClick={retry}>重新加载</button>
  </section>;
  return <section className="library-pending" aria-busy="true" role="status">
    <span>正在加载媒体库…</span>
    <div aria-hidden="true"><i/><i/><i/></div>
    <div aria-hidden="true">{Array.from({length:12},(_,i)=><i key={i}/>)}</div>
  </section>;
}
