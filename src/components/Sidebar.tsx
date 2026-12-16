import React from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Bookmark, Clock, FolderOpen, Globe, Home, Search, Settings } from 'lucide-react';
import { useApp } from '@/context/AppContext';

const NAV_ITEMS = [
  { path: '/', label: '海报墙', icon: Home },
  { path: '/files', label: '文件', icon: FolderOpen },
  { path: '/search', label: '搜索', icon: Search },
  { path: '/web', label: '网页', icon: Globe },
  { path: '/favorites', label: '收藏', icon: Bookmark },
  { path: '/history', label: '历史', icon: Clock },
  { path: '/settings', label: '设置', icon: Settings },
];

export const Sidebar: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { isMiniMode } = useApp();

  // 进入播放页或迷你窗模式时自动收起左侧固定导航栏
  if (location.pathname === '/player' || isMiniMode) {
    return null;
  }

  return (
    <aside className="w-[72px] shrink-0 flex flex-col items-center py-3 gap-1.5 bg-[#151518]/90 border-r border-white/[0.06] select-none">
      {NAV_ITEMS.map((item) => {
        const Icon = item.icon;
        const active =
          item.path === '/'
            ? location.pathname === '/'
            : location.pathname.startsWith(item.path);

        return (
          <button
            key={item.path}
            onClick={() => navigate(item.path)}
            className={`relative w-14 py-2.5 rounded-xl flex flex-col items-center justify-center gap-1 transition-all duration-150 ${
              active
                ? 'bg-sky-500/15 text-sky-300'
                : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.05]'
            }`}
          >
            {active && (
              <span className="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-5 rounded-r-full bg-sky-400" />
            )}
            <Icon className="w-[18px] h-[18px]" strokeWidth={active ? 2.2 : 1.8} />
            <span className="text-[11px] font-medium leading-none">{item.label}</span>
          </button>
        );
      })}
    </aside>
  );
};
