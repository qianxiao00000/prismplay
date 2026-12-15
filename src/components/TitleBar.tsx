import React, { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Clock,
  Filter,
  HelpCircle,
  Maximize2,
  Minimize2,
  Minus,
  Search,
  Square,
  X,
} from 'lucide-react';
import { useApp } from '@/context/AppContext';

export const TitleBar: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const {
    sources,
    searchHistory,
    selectedSourceIds,
    setSelectedSourceIds,
    isMaximized,
    isMiniMode,
    setShowShortcuts,
    addSearchHistory,
    clearSearchHistory,
  } = useApp();

  const [query, setQuery] = useState('');
  const [showHistoryDropdown, setShowHistoryDropdown] = useState(false);
  const [showSourceFilter, setShowSourceFilter] = useState(false);
  const searchWrapRef = useRef<HTMLDivElement>(null);
  const filterWrapRef = useRef<HTMLDivElement>(null);

  const enabledSources = sources.filter((s) => s.enabled);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (searchWrapRef.current && !searchWrapRef.current.contains(e.target as Node)) {
        setShowHistoryDropdown(false);
      }
      if (filterWrapRef.current && !filterWrapRef.current.contains(e.target as Node)) {
        setShowSourceFilter(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const submitSearch = async (rawKeyword?: string) => {
    const kw = (rawKeyword ?? query).trim();
    if (!kw) return;
    setQuery(kw);
    setShowHistoryDropdown(false);
    await addSearchHistory(kw);
    navigate(`/search?q=${encodeURIComponent(kw)}`);
  };

  const toggleSourceChip = (id: string) => {
    setSelectedSourceIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  // 置顶迷你窗模式下的极简无边框顶部浮条
  if (isMiniMode) {
    return (
      <div className="app-drag fixed top-0 left-0 right-0 z-50 h-8 px-2.5 flex items-center justify-between bg-gradient-to-b from-black/80 to-transparent opacity-0 hover:opacity-100 transition-opacity duration-200">
        <div className="flex items-center gap-1.5 text-xs text-zinc-200 font-medium">
          <img src="./icon.png" alt="PrismPlay" className="w-4 h-4 rounded" />
          <span className="truncate max-w-[180px]">PrismPlay 置顶迷你窗</span>
        </div>
        <div className="app-no-drag flex items-center gap-1">
          <button
            onClick={() => void window.prismApi?.window.toggleMiniMode(false)}
            title="还原主窗口"
            className="h-6 px-2 rounded bg-white/10 hover:bg-sky-500/30 text-zinc-100 text-[11px] flex items-center gap-1 transition-colors"
          >
            <Maximize2 className="w-3 h-3" />
            还原
          </button>
          <button
            onClick={() => void window.prismApi?.window.close()}
            title="关闭"
            className="w-6 h-6 rounded hover:bg-rose-500/80 text-zinc-200 flex items-center justify-center transition-colors"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  }

  const isPlayerPage = location.pathname === '/player';

  return (
    <header className="app-drag h-12 shrink-0 flex items-center justify-between px-3 bg-[#121214]/90 backdrop-blur-xl border-b border-white/[0.06] z-40">
      {/* 左侧品牌 */}
      <div className="app-no-drag flex items-center gap-2.5 min-w-[168px]">
        <button
          onClick={() => navigate('/')}
          className="flex items-center gap-2.5 group focus:outline-none"
        >
          <img
            src="./icon.png"
            alt="PrismPlay"
            className="w-6 h-6 rounded-md shadow-sm group-hover:scale-105 transition-transform"
          />
          <div className="flex items-baseline gap-1.5">
            <span className="text-sm font-semibold tracking-wide text-zinc-100">PrismPlay</span>
            <span className="text-[11px] text-sky-400/80 font-medium">棱镜</span>
          </div>
        </button>
      </div>

      {/* 中间：全局搜索框 + 片源筛选胶囊 */}
      <div className="app-no-drag flex items-center gap-2 flex-1 max-w-2xl mx-4">
        <div ref={searchWrapRef} className="relative flex-1">
          <div className="flex items-center h-8 px-3 rounded-full bg-white/[0.05] hover:bg-white/[0.08] focus-within:bg-white/[0.09] border border-white/[0.08] focus-within:border-sky-400/50 transition-all">
            <Search className="w-3.5 h-3.5 text-zinc-400 mr-2 shrink-0" />
            <input
              type="text"
              value={query}
              onFocus={() => setShowHistoryDropdown(true)}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void submitSearch();
                if (e.key === 'Escape') setShowHistoryDropdown(false);
              }}
              placeholder={
                enabledSources.length > 0
                  ? '全源聚合搜索片名（支持简繁体）…'
                  : '搜索影片，或直接拖拽本地视频/流地址播放…'
              }
              className="w-full bg-transparent text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
            />
            {query && (
              <button
                onClick={() => setQuery('')}
                className="text-zinc-400 hover:text-zinc-200 p-0.5"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          {/* 最近 5 条搜索历史标签浮层 */}
          {showHistoryDropdown && searchHistory.length > 0 && (
            <div className="absolute left-0 right-0 top-10 p-3 rounded-xl glass-panel shadow-glass z-50">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] text-zinc-400 flex items-center gap-1">
                  <Clock className="w-3 h-3" />
                  最近搜索
                </span>
                <button
                  onClick={() => void clearSearchHistory()}
                  className="text-[11px] text-zinc-500 hover:text-zinc-300 transition-colors"
                >
                  清空
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {searchHistory.slice(0, 5).map((item) => (
                  <button
                    key={item}
                    onClick={() => void submitSearch(item)}
                    className="px-2.5 py-1 rounded-full text-xs bg-white/[0.06] hover:bg-sky-500/20 hover:text-sky-200 text-zinc-300 border border-white/[0.06] transition-colors"
                  >
                    {item}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* 片源筛选胶囊 */}
        <div ref={filterWrapRef} className="relative">
          <button
            onClick={() => setShowSourceFilter((v) => !v)}
            className={`h-8 px-3 rounded-full text-xs flex items-center gap-1.5 border transition-all ${
              selectedSourceIds.length > 0
                ? 'bg-sky-500/20 border-sky-400/50 text-sky-200'
                : 'bg-white/[0.05] hover:bg-white/[0.09] border-white/[0.08] text-zinc-300'
            }`}
            title="筛选参与搜索的片源"
          >
            <Filter className="w-3 h-3" />
            <span>
              {selectedSourceIds.length === 0
                ? `全部片源 (${enabledSources.length})`
                : `已选 ${selectedSourceIds.length} 源`}
            </span>
          </button>

          {showSourceFilter && (
            <div className="absolute right-0 top-10 w-64 p-3 rounded-xl glass-panel shadow-glass z-50">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-medium text-zinc-200">片源筛选胶囊</span>
                {selectedSourceIds.length > 0 && (
                  <button
                    onClick={() => setSelectedSourceIds([])}
                    className="text-[11px] text-sky-400 hover:text-sky-300"
                  >
                    重置全部
                  </button>
                )}
              </div>
              {enabledSources.length === 0 ? (
                <p className="text-xs text-zinc-500 py-2">
                  暂未启用片源，请前往「设置」导入或添加。
                </p>
              ) : (
                <div className="flex flex-wrap gap-1.5 max-h-48 overflow-y-auto">
                  {enabledSources.map((src) => {
                    const active = selectedSourceIds.includes(src.id);
                    return (
                      <button
                        key={src.id}
                        onClick={() => toggleSourceChip(src.id)}
                        className={`px-2.5 py-1 rounded-full text-[11px] border transition-colors ${
                          active
                            ? 'bg-sky-500/25 border-sky-400/60 text-sky-100'
                            : 'bg-white/[0.05] border-white/[0.08] text-zinc-300 hover:bg-white/[0.1]'
                        }`}
                      >
                        {src.name}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* 右侧：快捷键速查 + 窗口三键 */}
      <div className="app-no-drag flex items-center gap-1">
        {isPlayerPage && (
          <button
            onClick={() => void window.prismApi?.window.toggleMiniMode(true)}
            title="置顶迷你浮窗"
            className="h-8 px-2.5 rounded-lg text-xs text-zinc-300 hover:text-white hover:bg-white/[0.08] flex items-center gap-1 transition-colors"
          >
            <Minimize2 className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">迷你窗</span>
          </button>
        )}

        <button
          onClick={() => setShowShortcuts(true)}
          title="快捷键速查 (?)"
          className="w-8 h-8 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.08] flex items-center justify-center transition-colors"
        >
          <HelpCircle className="w-4 h-4" />
        </button>

        <div className="w-px h-4 bg-white/[0.08] mx-1" />

        <button
          onClick={() => void window.prismApi?.window.minimize()}
          title="最小化"
          className="w-9 h-8 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.08] flex items-center justify-center transition-colors"
        >
          <Minus className="w-4 h-4" />
        </button>
        <button
          onClick={() => void window.prismApi?.window.toggleMaximize()}
          title={isMaximized ? '还原' : '最大化'}
          className="w-9 h-8 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.08] flex items-center justify-center transition-colors"
        >
          {isMaximized ? <Minimize2 className="w-3.5 h-3.5" /> : <Square className="w-3.5 h-3.5" />}
        </button>
        <button
          onClick={() => void window.prismApi?.window.close()}
          title="关闭"
          className="w-9 h-8 rounded-lg text-zinc-400 hover:text-white hover:bg-rose-500/80 flex items-center justify-center transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </header>
  );
};
