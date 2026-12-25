import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Cloud, Film, FolderOpen, KeyRound, Sparkles } from 'lucide-react';
import { useApp } from '@/context/AppContext';

export const EmptyOnboarding: React.FC = () => {
  const navigate = useNavigate();
  const { playLocalOrUrl } = useApp();

  const handlePickLocal = async () => {
    const filePath = await window.prismApi?.media.pickLocalVideo();
    if (filePath) {
      playLocalOrUrl(filePath);
    }
  };

  return (
    <div className="max-w-3xl mx-auto my-10 p-8 rounded-3xl cinema-card relative overflow-hidden">
      <div className="pointer-events-none absolute -top-28 -right-24 w-72 h-72 rounded-full bg-sky-500/12 blur-3xl" />

      <div className="flex items-center gap-4 mb-5 relative">
        <img src="./icon.png" alt="PrismPlay" className="w-14 h-14 rounded-2xl shadow-lg" />
        <div>
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-sky-500/15 border border-sky-400/25 text-[11px] text-sky-300 mb-1.5">
            <Sparkles className="w-3 h-3" />
            个人云盘影院 · 纯净无广告
          </div>
          <h1 className="text-xl font-semibold text-white tracking-tight">
            欢迎使用 PrismPlay（棱镜）
          </h1>
          <p className="text-xs text-zinc-400 mt-1">
            连接 Alist / 个人云盘 WebDAV，自动刮削 TMDB 高清海报墙，畅享 4K 原画直连与无损音轨解码
          </p>
        </div>
      </div>

      <button
        type="button"
        onClick={() => playLocalOrUrl('https://media.w3.org/2010/05/bunny/movie.mp4', '大雄兔 Big Buck Bunny')}
        className="relative mt-6 flex w-full items-center gap-3 rounded-2xl border border-sky-400/25 bg-sky-500/10 p-4 text-left hover:bg-sky-500/20"
      >
        <Film className="h-5 w-5 shrink-0 text-sky-300" />
        <span className="flex-1">
          <span className="block text-sm font-medium text-white">大雄兔 · Big Buck Bunny</span>
          <span className="block mt-1 text-xs text-zinc-400">开放动画短片 · © Blender Foundation · CC BY 3.0 · W3C 片源</span>
        </span>
        <span className="text-sm text-sky-300">直接播放</span>
      </button>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 mt-7 relative">
        <button
          onClick={() => navigate('/settings?tab=cloud')}
          className="group p-4 rounded-2xl bg-white/[0.03] hover:bg-sky-500/10 border border-white/[0.07] hover:border-sky-400/40 text-left transition-all"
        >
          <div className="w-10 h-10 rounded-xl bg-sky-500/15 text-sky-400 flex items-center justify-center mb-3 group-hover:scale-105 transition-transform">
            <Cloud className="w-5 h-5" />
          </div>
          <div className="text-sm font-medium text-zinc-100">连接 Alist / WebDAV</div>
          <p className="text-xs text-zinc-400 mt-1 leading-relaxed">
            托管本机 Alist 并挂载百度/夸克/阿里网盘或 NAS，自动扫描入库
          </p>
        </button>

        <button
          onClick={() => navigate('/settings?tab=network')}
          className="group p-4 rounded-2xl bg-white/[0.03] hover:bg-indigo-500/10 border border-white/[0.07] hover:border-indigo-400/40 text-left transition-all"
        >
          <div className="w-10 h-10 rounded-xl bg-indigo-500/15 text-indigo-400 flex items-center justify-center mb-3 group-hover:scale-105 transition-transform">
            <KeyRound className="w-5 h-5" />
          </div>
          <div className="text-sm font-medium text-zinc-100">配置 TMDB 海报墙</div>
          <p className="text-xs text-zinc-400 mt-1 leading-relaxed">
            填写免费 TMDB Key 与本机代理，自动匹配高清封面、剧照与演职员表
          </p>
        </button>

        <button
          onClick={() => void handlePickLocal()}
          className="group p-4 rounded-2xl bg-white/[0.03] hover:bg-emerald-500/10 border border-white/[0.07] hover:border-emerald-400/40 text-left transition-all"
        >
          <div className="w-10 h-10 rounded-xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center mb-3 group-hover:scale-105 transition-transform">
            <Film className="w-5 h-5" />
          </div>
          <div className="text-sm font-medium text-zinc-100">试播本地视频</div>
          <p className="text-xs text-zinc-400 mt-1 leading-relaxed">
            选择或直接拖入本地 MKV / MP4 / WebM，自动解码 AC3/DTS 与内封字幕
          </p>
        </button>
      </div>

      <div className="mt-5 pt-4 border-t border-white/[0.06] flex items-center justify-between text-[11px] text-zinc-500">
        <span className="flex items-center gap-1.5">
          <FolderOpen className="w-3.5 h-3.5 text-zinc-400" />
          随时可将本地视频文件拖进窗口立即播放
        </span>
        <span>按 ? 查看全部播放器快捷键</span>
      </div>
    </div>
  );
};
