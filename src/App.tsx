import React, { useEffect, useState } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { Upload } from 'lucide-react';
import { AppProvider, useApp } from '@/context/AppContext';
import { TitleBar } from '@/components/TitleBar';
import { Sidebar } from '@/components/Sidebar';
import { MiniPlayerBar } from '@/components/MiniPlayerBar';
import { UpdateBanner } from '@/components/UpdateBanner';
import { ShortcutOverlay } from '@/components/ShortcutOverlay';
import { SpotlightSearchModal } from '@/components/SpotlightSearchModal';
import { Home } from '@/pages/Home';
import { Search } from '@/pages/Search';
import { Detail } from '@/pages/Detail';
import { Player } from '@/pages/Player';
import { Library } from '@/pages/Library';
import { Settings } from '@/pages/Settings';
import { FileBrowser } from '@/pages/FileBrowser';
import {StartupView} from '@/components/CinemaArt';
import { ResourceCatalog } from '@/pages/ResourceCatalog';

const AppShell: React.FC = () => {
  const {settings,ready,startupError,retryStartup}=useApp();
  useEffect(()=>{
    document.documentElement.dataset.theme=settings.theme||'ice';
    document.documentElement.dataset.motion=settings.reduceMotion?'off':'on';
  },[settings.theme,settings.reduceMotion]);
  const { setShowShortcuts, playLocalOrUrl, toast, showToast } = useApp();
  const [draggingOver, setDraggingOver] = useState(false);
  const [showSpotlight, setShowSpotlight] = useState(false);

  // 全局 ? 键打开快捷键速查浮层，Ctrl+K 唤出 Spotlight 居中全站速查命令面板
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setShowSpotlight((v) => !v);
        return;
      }
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }
      if (e.key === '?' || (e.shiftKey && e.key === '/')) {
        e.preventDefault();
        setShowShortcuts((v) => !v);
      } else if (e.key === 'Escape') {
        setShowShortcuts(false);
        setShowSpotlight(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setShowShortcuts]);

  // 全局拖拽本地视频文件（mp4/webm/mkv/m3u8）或视频流 URL 直播
  const handleGlobalDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDraggingOver(false);

    const file = e.dataTransfer.files?.[0] as (File & { path?: string }) | undefined;
    if (file) {
      const lower = file.name.toLowerCase();
      if (/\.(mp4|webm|mkv|mov|m4v|m3u8|ts)$/i.test(lower)) {
        const localPath = file.path;
        if (localPath) {
          playLocalOrUrl(localPath, file.name.replace(/\.[^.]+$/, ''));
        } else {
          const blobUrl = URL.createObjectURL(file);
          playLocalOrUrl(blobUrl, file.name.replace(/\.[^.]+$/, ''));
        }
        return;
      }
      if (/\.(srt|vtt|ass|ssa)$/i.test(lower)) {
        showToast('请在播放画面内拖入字幕文件以挂载外挂字幕', 'info');
        return;
      }
    }

    const droppedText =
      e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain');
    if (droppedText && /^https?:\/\//i.test(droppedText.trim())) {
      playLocalOrUrl(droppedText.trim());
    }
  };

  return (
    <div
      className="h-screen w-screen flex flex-col bg-[#0C0D11] text-zinc-100 overflow-hidden relative"
      onDragOver={(e) => {
        e.preventDefault();
        if (!draggingOver) setDraggingOver(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDraggingOver(false);
      }}
      onDrop={handleGlobalDrop}
    >
      <TitleBar onOpenSpotlight={() => setShowSpotlight(true)} />
      <UpdateBanner />

      <div className="flex-1 flex min-h-0 overflow-hidden">
        <Sidebar />
        <main data-app-ready={ready} className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
          {!ready?<StartupView error={startupError} retry={retryStartup}/>:<Routes>
            <Route path="/" element={<Home key="home" />} />
            <Route path="/library" element={<Home key="library" library />} />
            <Route path="/search" element={<Search />} />
            <Route path="/detail" element={<Detail />} />
            <Route path="/player" element={<Player />} />
            <Route path="/favorites" element={<Library mode="favorites" />} />
            <Route path="/history" element={<Library mode="history" />} />
            <Route path="/files" element={<FileBrowser />} />
            <Route path="/discover" element={<ResourceCatalog />} />
            <Route path="/resources" element={<ResourceCatalog />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>}
        </main>
      </div>

      <MiniPlayerBar />
      <ShortcutOverlay />
      <SpotlightSearchModal open={showSpotlight} onClose={() => setShowSpotlight(false)} />

      {/* 全局拖入视频/流地址半透明指示层 */}
      {draggingOver && (
        <div
          className="pointer-events-none fixed inset-0 z-[90] bg-sky-950/50 backdrop-blur-sm border-2 border-dashed border-sky-400/70 m-3 rounded-2xl flex flex-col items-center justify-center gap-3"
        >
          <div className="w-14 h-14 rounded-2xl bg-sky-500/20 text-sky-300 flex items-center justify-center">
            <Upload className="w-7 h-7" />
          </div>
          <div className="text-base font-semibold text-white">松开立即播放</div>
          <div className="text-xs text-sky-200/80">
            支持拖入本地视频（MP4 / WebM / MKV / M3U8）或网络视频流 URL
          </div>
        </div>
      )}

      {/* 温和轻提示（绝不弹窗打断） */}
      {toast && (
        <div
          className={`fixed bottom-16 left-1/2 -translate-x-1/2 z-[95] px-4 py-2 rounded-full glass-panel shadow-glass text-xs font-medium border ${
            toast.type === 'success'
              ? 'border-emerald-400/40 text-emerald-200'
              : toast.type === 'warning'
              ? 'border-amber-400/40 text-amber-200'
              : 'border-sky-400/35 text-zinc-100'
          }`}
        >
          {toast.text}
        </div>
      )}
    </div>
  );
};

export const App: React.FC = () => {
  return (
    <AppProvider>
      <AppShell />
    </AppProvider>
  );
};

export default App;
