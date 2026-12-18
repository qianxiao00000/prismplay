import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  ExternalLink,
  FileSpreadsheet,
  Film,
  Home,
  Loader2,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { SheetBookmark } from '@/types/media';

interface WebviewElement extends HTMLElement {
  src: string;
  getURL?: () => string;
  canGoBack?: () => boolean;
  canGoForward?: () => boolean;
  goBack?: () => void;
  goForward?: () => void;
  reload?: () => void;
  loadURL?: (url: string) => Promise<void> | void;
}

const DESKTOP_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

function normalizeUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

export const Discover: React.FC = () => {
  const navigate = useNavigate();
  const { settings, updateSettings, scanProgress, startLibraryScan, showToast } = useApp();

  const bookmarks = settings.sheetBookmarks || [];
  const [activeId, setActiveId] = useState<string>(bookmarks[0]?.id || '');
  const [currentUrl, setCurrentUrl] = useState<string>(bookmarks[0]?.url || '');
  const [addressInput, setAddressInput] = useState<string>(bookmarks[0]?.url || '');
  const [isLoading, setIsLoading] = useState(false);

  // 添加片单弹窗/内联表单
  const [showAddModal, setShowAddModal] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [draftUrl, setDraftUrl] = useState('');

  const webviewRef = useRef<WebviewElement | null>(null);

  const activeBookmark = bookmarks.find((b) => b.id === activeId) || bookmarks[0] || null;

  useEffect(() => {
    if (!activeId && bookmarks.length > 0) {
      setActiveId(bookmarks[0].id);
      setCurrentUrl(bookmarks[0].url);
      setAddressInput(bookmarks[0].url);
    }
  }, [bookmarks, activeId]);

  useEffect(() => {
    const el = webviewRef.current;
    if (!el) return;

    const onStart = () => setIsLoading(true);
    const onStop = () => {
      setIsLoading(false);
      const latest = el.getURL?.();
      if (latest) setAddressInput(latest);
    };
    const onNav = (e: Event & { url?: string }) => {
      if (e.url) setAddressInput(e.url);
    };

    el.addEventListener('did-start-loading', onStart);
    el.addEventListener('did-stop-loading', onStop);
    el.addEventListener('did-navigate', onNav as EventListener);
    el.addEventListener('did-navigate-in-page', onNav as EventListener);

    return () => {
      el.removeEventListener('did-start-loading', onStart);
      el.removeEventListener('did-stop-loading', onStop);
      el.removeEventListener('did-navigate', onNav as EventListener);
      el.removeEventListener('did-navigate-in-page', onNav as EventListener);
    };
  }, [currentUrl]);

  const handleSelectBookmark = (bm: SheetBookmark) => {
    setActiveId(bm.id);
    setCurrentUrl(bm.url);
    setAddressInput(bm.url);
    if (webviewRef.current?.loadURL) {
      void webviewRef.current.loadURL(bm.url);
    }
  };

  const handleAddBookmark = async () => {
    const url = normalizeUrl(draftUrl);
    if (!url) {
      showToast('请粘贴有效的片单或文档网址', 'warning');
      return;
    }
    let name = draftName.trim();
    if (!name) {
      try {
        name = new URL(url).hostname;
      } catch {
        name = '我的片单';
      }
    }

    const nextBm: SheetBookmark = {
      id: `bm_${Date.now()}`,
      name,
      url,
      addedAt: Date.now(),
    };
    const nextList = [...bookmarks, nextBm];
    await updateSettings({ sheetBookmarks: nextList });
    setDraftName('');
    setDraftUrl('');
    setShowAddModal(false);
    setActiveId(nextBm.id);
    setCurrentUrl(nextBm.url);
    setAddressInput(nextBm.url);
    showToast(`已保存片单「${name}」`, 'success');
  };

  const handleRemoveBookmark = async (bm: SheetBookmark, e: React.MouseEvent) => {
    e.stopPropagation();
    const nextList = bookmarks.filter((b) => b.id !== bm.id);
    await updateSettings({ sheetBookmarks: nextList });
    if (activeId === bm.id) {
      const fallback = nextList[0] || null;
      setActiveId(fallback?.id || '');
      setCurrentUrl(fallback?.url || '');
      setAddressInput(fallback?.url || '');
    }
    showToast(`已移除片单「${bm.name}」`, 'info');
  };

  const handleAddressGo = () => {
    const target = normalizeUrl(addressInput);
    if (!target) return;
    setCurrentUrl(target);
    if (webviewRef.current?.loadURL) {
      void webviewRef.current.loadURL(target);
    }
  };

  const handleScanAfterSave = async () => {
    await startLibraryScan();
    showToast('云盘扫描与 TMDB 海报刮削已完成，可前往海报墙观影！', 'success');
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden bg-[#0C0D11]">
      {/* 顶部片单书签栏 + 转存扫描控制条 */}
      <div className="shrink-0 px-4 py-2.5 border-b border-white/[0.06] bg-[#0F1117]/95 space-y-2">
        {/* 第一行：片单书签胶囊 + 添加片单 + 一键扫描入库 */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5 flex-1 min-w-0">
            <span className="text-[11px] text-zinc-500 flex items-center gap-1 mr-1 shrink-0">
              <FileSpreadsheet className="w-3.5 h-3.5 text-sky-400" />
              我的片单
            </span>
            {bookmarks.map((bm) => {
              const active = activeBookmark?.id === bm.id;
              return (
                <button
                  key={bm.id}
                  onClick={() => handleSelectBookmark(bm)}
                  className={`group h-7 px-2.5 rounded-full text-xs flex items-center gap-1.5 shrink-0 border transition-colors ${
                    active
                      ? 'bg-sky-500/20 border-sky-400/45 text-sky-200 font-medium'
                      : 'bg-white/[0.04] border-white/[0.07] text-zinc-300 hover:bg-white/[0.08]'
                  }`}
                >
                  <span className="max-w-[160px] truncate">{bm.name}</span>
                  <span
                    onClick={(e) => void handleRemoveBookmark(bm, e)}
                    title="移除该片单"
                    className="opacity-50 hover:opacity-100 hover:text-rose-300 transition-opacity"
                  >
                    <X className="w-3 h-3" />
                  </span>
                </button>
              );
            })}
            <button
              onClick={() => setShowAddModal(true)}
              className="h-7 px-2.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-dashed border-white/15 text-xs text-zinc-200 flex items-center gap-1 shrink-0 transition-colors"
            >
              <Plus className="w-3.5 h-3.5 text-sky-400" />
              添加片单
            </button>
          </div>

          {/* 右侧：转存完毕一键扫描入库 & 直达海报墙 */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => void handleScanAfterSave()}
              disabled={scanProgress?.running}
              title="在页面里将电影保存到网盘后，点此立刻扫描入库并刮削海报"
              className="h-8 px-3.5 rounded-full bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-xs font-medium text-white flex items-center gap-1.5 shadow-sm transition-colors"
            >
              {scanProgress?.running ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              {scanProgress?.running ? '正在扫描入库…' : '转存完成 · 扫描入库'}
            </button>
            <button
              onClick={() => navigate('/')}
              className="h-8 px-3 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-xs text-zinc-200 flex items-center gap-1 transition-colors"
            >
              <Film className="w-3.5 h-3.5 text-sky-400" />
              海报墙
            </button>
          </div>
        </div>

        {/* 第二行：浏览器导航控制 + 地址栏 */}
        {currentUrl && (
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => webviewRef.current?.goBack?.()}
              title="后退"
              className="w-7 h-7 rounded-lg bg-white/[0.04] hover:bg-white/[0.1] text-zinc-300 flex items-center justify-center"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => webviewRef.current?.goForward?.()}
              title="前进"
              className="w-7 h-7 rounded-lg bg-white/[0.04] hover:bg-white/[0.1] text-zinc-300 flex items-center justify-center"
            >
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => webviewRef.current?.reload?.()}
              title="刷新"
              className="w-7 h-7 rounded-lg bg-white/[0.04] hover:bg-white/[0.1] text-zinc-300 flex items-center justify-center"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin text-sky-400' : ''}`} />
            </button>
            {activeBookmark && (
              <button
                onClick={() => handleSelectBookmark(activeBookmark)}
                title="回到当前片单首页"
                className="w-7 h-7 rounded-lg bg-white/[0.04] hover:bg-white/[0.1] text-zinc-300 flex items-center justify-center"
              >
                <Home className="w-3.5 h-3.5" />
              </button>
            )}

            <div className="flex-1 flex items-center h-7 px-3 rounded-lg bg-white/[0.04] border border-white/[0.07] focus-within:border-sky-400/50">
              <input
                type="text"
                value={addressInput}
                onChange={(e) => setAddressInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleAddressGo();
                }}
                placeholder="输入片单文档或网盘分享链接，按回车打开…"
                className="w-full bg-transparent text-[11px] text-zinc-200 placeholder:text-zinc-500 focus:outline-none"
              />
            </div>

            <button
              onClick={() => void window.prismApi?.updater.openReleases(addressInput || currentUrl)}
              title="用系统默认浏览器打开当前页"
              className="h-7 px-2.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.1] text-[11px] text-zinc-300 flex items-center gap-1 shrink-0"
            >
              <ExternalLink className="w-3 h-3" />
              外部打开
            </button>
          </div>
        )}
      </div>

      {/* 主浏览区（独立持久登录态：夸克/百度网盘登录一次自动记住） */}
      {currentUrl ? (
        <div className="flex-1 relative min-h-0 bg-white">
          <webview
            ref={webviewRef as React.RefObject<HTMLElement>}
            src={currentUrl}
            partition="persist:prism-discover"
            allowpopups={true}
            useragent={DESKTOP_UA}
            className="w-full h-full"
          />
        </div>
      ) : (
        /* 首次空状态：一键添加自己的片单链接 */
        <div className="flex-1 flex items-center justify-center p-6">
          <div className="w-full max-w-lg rounded-3xl cinema-card p-7 space-y-5">
            <div className="flex items-center gap-3.5">
              <div className="w-12 h-12 rounded-2xl bg-sky-500/15 text-sky-400 flex items-center justify-center shrink-0">
                <FileSpreadsheet className="w-6 h-6" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-white">添加你的个人片单 / 资源表</h2>
                <p className="text-xs text-zinc-400 mt-0.5 leading-relaxed">
                  支持腾讯文档、飞书文档、Notion 或任意网盘分享页。内置持久登录态，登录一次夸克/百度账号后，点开链接即可一键转存并扫描入库。
                </p>
              </div>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-[11px] text-zinc-400 mb-1">片单名称</label>
                <input
                  type="text"
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  placeholder="例如：免费分享电影合集资源表"
                  className="w-full h-9 px-3 rounded-xl bg-white/[0.05] border border-white/[0.08] text-xs text-zinc-100 focus:outline-none focus:border-sky-400/50"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-400 mb-1">网页 / 文档链接</label>
                <input
                  type="text"
                  value={draftUrl}
                  onChange={(e) => setDraftUrl(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleAddBookmark();
                  }}
                  placeholder="粘贴 https://docs.qq.com/... 或其他片单网址"
                  className="w-full h-9 px-3 rounded-xl bg-white/[0.05] border border-white/[0.08] text-xs text-zinc-100 focus:outline-none focus:border-sky-400/50"
                />
              </div>
              <button
                onClick={() => void handleAddBookmark()}
                className="w-full h-10 rounded-xl bg-sky-500 hover:bg-sky-400 text-xs font-semibold text-white flex items-center justify-center gap-1.5 transition-colors"
              >
                <Plus className="w-4 h-4" />
                保存并立即打开
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 添加新片单弹窗 */}
      {showAddModal && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowAddModal(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl glass-panel p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">添加片单书签</h3>
              <button
                onClick={() => setShowAddModal(false)}
                className="p-1 rounded-lg hover:bg-white/10 text-zinc-400"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="block text-[11px] text-zinc-400 mb-1">名称</label>
                <input
                  type="text"
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  placeholder="例如：电影合集资源表"
                  autoFocus
                  className="w-full h-9 px-3 rounded-lg bg-white/[0.06] border border-white/[0.1] text-xs text-zinc-100 focus:outline-none focus:border-sky-400/60"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-400 mb-1">网址</label>
                <input
                  type="text"
                  value={draftUrl}
                  onChange={(e) => setDraftUrl(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleAddBookmark();
                  }}
                  placeholder="https://docs.qq.com/sheet/..."
                  className="w-full h-9 px-3 rounded-lg bg-white/[0.06] border border-white/[0.1] text-xs text-zinc-100 focus:outline-none focus:border-sky-400/60"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setShowAddModal(false)}
                className="h-8 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs text-zinc-300"
              >
                取消
              </button>
              <button
                onClick={() => void handleAddBookmark()}
                className="h-8 px-4 rounded-lg bg-sky-500 hover:bg-sky-400 text-xs text-white font-medium"
              >
                保存并打开
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
