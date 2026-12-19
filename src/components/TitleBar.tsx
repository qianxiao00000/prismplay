import React, { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Clock,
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
    searchHistory,
    isMaximized,
    isFullScreen,
    isMiniMode,
    setShowShortcuts,
    addSearchHistory,
    clearSearchHistory,
  } = useApp();

  const [query, setQuery] = useState('');
  const [showHistoryDropdown, setShowHistoryDropdown] = useState(false);
  const searchWrapRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (searchWrapRef.current && !searchWrapRef.current.contains(e.target as Node)) {
        setShowHistoryDropdown(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        inputRef.current?.focus();
        setShowHistoryDropdown(true);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const submitSearch = async (rawKeyword?: string) => {
    const kw = (rawKeyword ?? query).trim();
    if (!kw) return;
    setQuery(kw);
    setShowHistoryDropdown(false);
    await addSearchHistory(kw);
    navigate(`/search?q=${encodeURIComponent(kw)}`);
  };

  // 桌面原生全屏播放时自动隐藏标题栏，获得 100% 沉浸无遮挡视口
  if (isFullScreen && location.pathname === '/player') {
    return null;
  }

  // 置顶迷你窗模式下的极简无边框顶部浮条
  if (isMiniMode) {
    return (
      <div className="app-drag fixed top-0 left-0 right-0 z-50 h-8 px-2.5 flex items-center justify-between bg-gradient-to-b from-black/85 to-transparent opacity-0 hover:opacity-100 transition-opacity duration-200">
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
    <header className="app-drag h-12 shrink-0 flex items-center justify-between px-3.5 bg-[#0C0D11]/92 backdrop-blur-2xl border-b border-white/[0.06] z-40">
      {/* 左侧品牌 */}
      <div className="app-no-drag flex items-center gap-2.5 min-w-[164px]">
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
            <span className="text-[11px] text-sky-400/85 font-medium">棱镜</span>
          </div>
        </button>
      </div>

      {/* 中间：极简居中胶囊搜索框（Ctrl+K） */}
      <div className="app-no-drag flex-1 max-w-md mx-4">
        <div ref={searchWrapRef} className="relative">
          <div className="flex items-center h-8 px-3 rounded-full bg-white/[0.045] hover:bg-white/[0.075] focus-within:bg-white/[0.09] border border-white/[0.07] focus-within:border-sky-400/45 transition-all">
            <Search className="w-3.5 h-3.5 text-zinc-400 mr-2 shrink-0" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onFocus={() => setShowHistoryDropdown(true)}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void submitSearch();
                if (e.key === 'Escape') {
                  setShowHistoryDropdown(false);
                  inputRef.current?.blur();
                }
              }}
              placeholder="搜索片库影片、演员，或拖入本地视频播放…"
              className="w-full bg-transparent text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
            />
            {query ? (
              <button
                onClick={() => setQuery('')}
                className="text-zinc-400 hover:text-zinc-200 p-0.5"
              >
                <X className="w-3 h-3" />
              </button>
            ) : (
              <kbd className="hidden sm:inline-flex items-center px-1.5 py-0.5 rounded bg-white/[0.06] text-[10px] text-zinc-500 font-mono whitespace-nowrap shrink-0">
                Ctrl K
              </kbd>
            )}
          </div>

          {/* 最近 5 条搜索历史浮层 */}
          {showHistoryDropdown && searchHistory.length > 0 && (
            <div className="absolute left-0 right-0 top-10 p-3 rounded-2xl glass-panel shadow-2xl z-50">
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
      </div>

      {/* 右侧：快捷键速查 + 窗口控制 */}
      <div className="app-no-drag flex items-center gap-1 min-w-[164px] justify-end">
        {isPlayerPage && (
          <button
            onClick={() => void window.prismApi?.window.toggleMiniMode(true)}
            title="置顶迷你窗模式"
            className="h-7 px-2.5 mr-1 rounded-lg bg-white/[0.06] hover:bg-sky-500/20 text-zinc-200 text-[11px] flex items-center gap-1 transition-colors"
          >
            <Minimize2 className="w-3.5 h-3.5" />
            迷你窗
          </button>
        )}

        <button
          onClick={() => setShowShortcuts(true)}
          title="快捷键速查 (?)"
          className="w-8 h-8 rounded-lg hover:bg-white/[0.08] text-zinc-400 hover:text-zinc-100 flex items-center justify-center transition-colors"
        >
          <HelpCircle className="w-4 h-4" />
        </button>

        <button
          onClick={() => void window.prismApi?.window.minimize()}
          title="最小化"
          className="w-8 h-8 rounded-lg hover:bg-white/[0.08] text-zinc-400 hover:text-zinc-100 flex items-center justify-center transition-colors"
        >
          <Minus className="w-4 h-4" />
        </button>

        <button
          onClick={() => void window.prismApi?.window.toggleMaximize()}
          title={isMaximized ? '还原窗口' : '最大化'}
          className="w-8 h-8 rounded-lg hover:bg-white/[0.08] text-zinc-400 hover:text-zinc-100 flex items-center justify-center transition-colors"
        >
          {isMaximized ? (
            <Minimize2 className="w-3.5 h-3.5" />
          ) : (
            <Square className="w-3.5 h-3.5" />
          )}
        </button>

        <button
          onClick={() => void window.prismApi?.window.close()}
          title="关闭窗口"
          className="w-8 h-8 rounded-lg hover:bg-rose-500/85 text-zinc-400 hover:text-white flex items-center justify-center transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </header>
  );
};
