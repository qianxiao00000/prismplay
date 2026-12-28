import React from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { House, PanelLeft, Layers, Bookmark, Clock, FileSpreadsheet, Film, FolderOpen, Search, Settings } from 'lucide-react';
import { useApp } from '@/context/AppContext';

const PRIMARY_ITEMS = [
  { path: '/', label: '首页', icon: House },
  { path: '/library', label: '媒体库', icon: Film },
  { path: '/files', label: '云盘', icon: FolderOpen },
  { path: '/discover', label: '资源库', icon: FileSpreadsheet },
  { path: '/search', label: '搜索', icon: Search },
];

const PERSONAL_ITEMS = [
  { path: '/settings?tab=feeds', label: '片源中心', icon: Layers },
  { path: '/favorites', label: '收藏', icon: Bookmark },
  { path: '/history', label: '历史', icon: Clock },
];

export const Sidebar: React.FC = () => {
  const [compact, setCompact] = React.useState(()=>localStorage.getItem('prism-nav')==='small');
  const location = useLocation();
  const navigate = useNavigate();
  const { isMiniMode, alistStatus } = useApp();

  // 进入播放页或迷你窗模式时自动收起左侧导航栏
  if (location.pathname === '/player' || isMiniMode) {
    return null;
  }

  const renderBtn = (item: { path: string; label: string; icon: React.ElementType }) => {
    const Icon = item.icon;
    const active =
      item.path === '/'
        ? location.pathname === '/'
        : item.path.includes('?') ? location.pathname + location.search === item.path : location.pathname.startsWith(item.path) && !location.search.includes('tab=feeds');

    return (
      <button
        key={item.path}
        title={item.label}
        aria-label={item.label}
        aria-current={active?'page':undefined}
        onClick={() => navigate(item.path)}
        className={`relative w-14 py-2.5 rounded-xl flex flex-col items-center justify-center gap-1 transition-all duration-150 ${
          active
            ? 'bg-sky-500/15 text-sky-300 shadow-[inset_0_0_0_1px_rgba(56,189,248,0.22)]'
            : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.05]'
        }`}
      >
        {active && (
          <span className="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-5 rounded-r-full bg-sky-400" />
        )}
        <Icon className="w-[18px] h-[18px]" strokeWidth={active ? 2.2 : 1.75} />
        <span className="sidebar-label text-[11px] font-medium leading-none">{item.label}</span>
      </button>
    );
  };

  const alistOnline = alistStatus?.state === 'running' || alistStatus?.state === 'external';
  const alistStarting = alistStatus?.state === 'starting';

  return (
    <aside data-compact={compact} className="prism-nav w-[72px] shrink-0 flex flex-col items-center justify-between py-3.5 bg-[#0F1117]/95 border-r border-white/[0.06] select-none">
      <div className="flex flex-col items-center gap-1.5 w-full">
        <button title="折叠或展开导航" aria-label="折叠或展开导航" aria-pressed={compact}
          onClick={()=>{localStorage.setItem('prism-nav',compact?'wide':'small');setCompact(!compact)}}
          className="nav-switch"><PanelLeft size={17}/><span>导航</span></button>
        {PRIMARY_ITEMS.map(renderBtn)}

        <div className="nav-section">我的空间</div>

        {PERSONAL_ITEMS.map(renderBtn)}
      </div>

      {/* 底部：Alist 运行状态微灯 + 设置 */}
      <div className="flex flex-col items-center gap-2 w-full">
        <button aria-label="查看云盘连接状态" data-status
          onClick={() => navigate('/settings')}
          title={alistStatus?.message || '点击配置本机 Alist 服务'}
          className="w-12 py-1.5 rounded-xl bg-white/[0.03] hover:bg-white/[0.07] border border-white/[0.06] flex flex-col items-center gap-1 transition-colors"
        >
          <span
            className={`w-2 h-2 rounded-full ${
              alistOnline
                ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]'
                : alistStarting
                ? 'bg-amber-400 animate-pulse'
                : 'bg-zinc-600'
            }`}
          />
          <span className="text-[9px] text-zinc-400 leading-none">
            {alistOnline ? 'AList 在线' : alistStarting ? '启动中' : 'AList 离线'}
          </span>
        </button>

        {renderBtn({ path: '/settings', label: '设置', icon: Settings })}
      </div>
    </aside>
  );
};
