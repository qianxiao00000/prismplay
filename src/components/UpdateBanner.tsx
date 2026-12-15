import React from 'react';
import { Download, RefreshCw, Sparkles, X } from 'lucide-react';
import { useApp } from '@/context/AppContext';

export const UpdateBanner: React.FC = () => {
  const { updateState, dismissUpdateBanner, setDismissUpdateBanner, isMiniMode } = useApp();

  if (
    isMiniMode ||
    dismissUpdateBanner ||
    !['available', 'downloading', 'downloaded'].includes(updateState.status)
  ) {
    return null;
  }

  return (
    <div className="shrink-0 px-4 py-2 bg-gradient-to-r from-sky-500/20 via-cyan-500/15 to-indigo-500/20 border-b border-sky-400/25 flex items-center justify-between gap-4 text-xs z-30">
      <div className="flex items-center gap-2.5 min-w-0">
        <Sparkles className="w-4 h-4 text-sky-400 shrink-0" />
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-zinc-100 font-medium">
            <span>发现新版本 v{updateState.version}</span>
            {updateState.status === 'downloading' && (
              <span className="text-sky-300 tabular-nums">
                下载中 {updateState.percent ?? 0}%
              </span>
            )}
            {updateState.status === 'downloaded' && (
              <span className="text-emerald-400">已下载完成</span>
            )}
          </div>
          {updateState.releaseNotes && (
            <p className="text-[11px] text-zinc-300/80 truncate max-w-2xl">
              {updateState.releaseNotes}
            </p>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {updateState.status === 'downloading' && (
          <div className="w-28 h-1.5 rounded-full bg-white/10 overflow-hidden">
            <div
              className="h-full bg-sky-400 transition-all"
              style={{ width: `${updateState.percent ?? 0}%` }}
            />
          </div>
        )}

        {updateState.status === 'downloaded' ? (
          <button
            onClick={() => void window.prismApi?.updater.quitAndInstall()}
            className="px-3 py-1 rounded-full bg-sky-500 hover:bg-sky-400 text-white font-medium flex items-center gap-1 transition-colors"
          >
            <RefreshCw className="w-3 h-3" />
            重启并安装
          </button>
        ) : (
          <span className="text-[11px] text-zinc-300 flex items-center gap-1">
            <Download className="w-3 h-3 animate-bounce" />
            后台静默下载中
          </span>
        )}

        <button
          onClick={() => setDismissUpdateBanner(true)}
          className="p-1 rounded hover:bg-white/10 text-zinc-400 hover:text-white"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
