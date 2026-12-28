import React from 'react';
import { Download, ExternalLink, RefreshCw, Sparkles, X } from 'lucide-react';
import { useApp } from '@/context/AppContext';

function formatSpeed(bps?: number): string {
  if (!bps || bps <= 0) return '';
  if (bps >= 1024 * 1024) return `${(bps / (1024 * 1024)).toFixed(1)} MB/s`;
  return `${Math.round(bps / 1024)} KB/s`;
}

export const UpdateBanner: React.FC = () => {
  const { updateState, dismissUpdateBanner, setDismissUpdateBanner, isMiniMode } = useApp();

  if (
    isMiniMode ||
    dismissUpdateBanner ||
    !['available', 'downloading', 'downloaded','error'].includes(updateState.status) || !updateState.version
  ) {
    return null;
  }

  return (
    <div className="shrink-0 px-4 py-2 bg-gradient-to-r from-sky-500/18 via-cyan-500/12 to-indigo-500/18 border-b border-sky-400/25 flex items-center justify-between gap-4 text-xs z-30">
      <div className="flex items-center gap-2.5 min-w-0">
        <Sparkles className="w-4 h-4 text-sky-400 shrink-0" />
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-zinc-100 font-medium">
            <span>{updateState.status==='error'?updateState.message:'发现新版本 v'+updateState.version}</span>
            {updateState.status === 'downloading' && (
              <span className="text-sky-300 tabular-nums">
                下载中 {updateState.percent ?? 0}%{' '}
                {updateState.speedBps ? `· ${formatSpeed(updateState.speedBps)}` : ''}
              </span>
            )}
            {updateState.status === 'downloaded' && (
              <span className="text-emerald-400">{updateState.installerPath?.endsWith('.zip')?'免安装 ZIP 已校验':'安装包已下载就绪'}</span>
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
          <div className="w-32 h-1.5 rounded-full bg-white/10 overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-sky-400 to-cyan-300 transition-all duration-300"
              style={{ width: `${updateState.percent ?? 0}%` }}
            />
          </div>
        )}

        {(updateState.status === 'available'||updateState.status==='error') && (
          <>
            <button
              onClick={() => void window.prismApi?.updater.download()}
              className="px-3 py-1 rounded-full bg-sky-500 hover:bg-sky-400 text-white font-medium flex items-center gap-1.5 transition-colors shadow-sm"
            >
              <Download className="w-3 h-3" />
              {updateState.status==='error'?'重试下载':'立即更新'}
            </button>
            {updateState.downloadUrl && (
              <button
                onClick={() => void window.prismApi?.updater.openReleases(updateState.downloadUrl)}
                title="在浏览器中打开"
                className="p-1.5 rounded-full bg-white/[0.07] hover:bg-white/[0.14] text-zinc-300"
              >
                <ExternalLink className="w-3 h-3" />
              </button>
            )}
          </>
        )}

        {updateState.status === 'downloaded' && (
          <button
            onClick={() => void window.prismApi?.updater.quitAndInstall()}
            className="px-3.5 py-1 rounded-full bg-emerald-500 hover:bg-emerald-400 text-white font-medium flex items-center gap-1.5 transition-colors shadow-sm"
          >
            <RefreshCw className="w-3 h-3" />
            {updateState.installerPath?.endsWith('.zip')?'定位免安装包':'启动安装器'}
          </button>
        )}

        <button
          onClick={() => setDismissUpdateBanner(true)}
          className="p-1 rounded-lg hover:bg-white/10 text-zinc-400 hover:text-white"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
