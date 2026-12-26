import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Cloud, FolderOpen, Play, Plus } from 'lucide-react';
import { useApp } from '@/context/AppContext';

export const EmptyOnboarding = () => {
  const navigate=useNavigate();
  const {playLocalOrUrl}=useApp();
  const openFile=async()=>{
    const path=await window.prismApi?.media.pickLocalVideo();
    if(path)playLocalOrUrl(path);
  };
  return <section className="welcome-stage">
    <div className="prism-emblem" aria-hidden="true"><img src="./icon.png" alt=""/></div>
    <div className="relative">
      <p className="text-sky-200 font-medium mb-4 tracking-widest text-xs">PRISMPLAY　 /　 棱镜</p>
      <h1>你的私人影院</h1>
      <p className="mt-4 mb-7 text-sm leading-7 text-slate-300">打开本地影片，或连接云盘，让收藏的电影和剧集在这里相遇。</p>
      <div className="flex flex-wrap gap-3">
        <button onClick={()=>void openFile()}><FolderOpen size={17}/>打开影片</button>
        <button onClick={()=>navigate('/settings?tab=cloud')}><Cloud size={17}/>连接云盘</button>
        <button onClick={()=>navigate('/settings?tab=feeds')}><Plus size={17}/>添加订阅</button>
      </div>
      <button className="mt-6 flex gap-2 items-center text-sky-200 text-xs hover:underline"
        onClick={()=>playLocalOrUrl('https://media.w3.org/2010/05/bunny/movie.mp4','大雄兔 Big Buck Bunny')}>
        <Play size={13} fill="currentColor"/>试播《大雄兔》 · Blender Foundation · CC BY 3.0
      </button>
    </div>
  </section>;
};
