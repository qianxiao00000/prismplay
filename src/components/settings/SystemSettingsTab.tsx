import React, { useEffect, useState } from 'react';
import { Download, ExternalLink, HardDrive, RefreshCw, Upload } from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { CachedMediaItem } from '@/types/media';

function formatSpeed(bps?: number): string {
  if (!bps || bps <= 0) return '';
  if (bps >= 1024 * 1024) return `${(bps / (1024 * 1024)).toFixed(1)} MB/s`;
  return `${Math.round(bps / 1024)} KB/s`;
}

export const SystemSettingsTab: React.FC = () => {
  const { appVersion, dataDir, settings, updateState, updateSettings, refreshStore, showToast } =
    useApp();

  const [sanitizeExport, setSanitizeExport] = useState(true);
  const [cacheInfo, setCacheInfo] = useState<{
    items: CachedMediaItem[];
    totalBytes: number;
    maxBytes: number;
    cacheDir: string;
  } | null>(null);

  const loadCacheInfo = async () => {
    if (!window.prismApi) return;
    const res = await window.prismApi.cache.list();
    setCacheInfo(res);
  };

  useEffect(() => {
    void loadCacheInfo();
  }, []);

  return (
    <div className="space-y-5">
      {/* App 内一键自动更新卡片 */}
      <section className="rounded-2xl cinema-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <img src="./icon.png" alt="PrismPlay" className="w-12 h-12 rounded-2xl shadow-lg" />
            <div>
              <div className="text-sm font-semibold text-white">
                PrismPlay（棱镜）{' '}
                <span className="text-sky-400 font-mono text-xs ml-1">v{appVersion}</span>
              </div>
              <div className="text-[11px] text-zinc-400 mt-0.5">
                个人云盘 WebDAV + TMDB 影院海报墙 · 纯 JS + 内置 FFmpeg 架构
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => void window.prismApi?.updater.check()}
              disabled={updateState.status === 'checking' || updateState.status === 'downloading'}
              className="h-8 px-3.5 rounded-lg bg-white/[0.07] hover:bg-white/[0.13] text-xs text-zinc-100 flex items-center gap-1.5 disabled:opacity-50"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${updateState.status === 'checking' ? 'animate-spin' : ''}`}
              />
              检查更新
            </button>

            {(updateState.status === 'available' || (updateState.status==='error' && updateState.version)) && (
              <button
                onClick={() => void window.prismApi?.updater.download()}
                className="h-8 px-3.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-xs font-medium text-white flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                应用内下载更新
              </button>
            )}

            {updateState.status === 'downloaded' && (
              <button
                onClick={() => void window.prismApi?.updater.quitAndInstall()}
                className="h-8 px-4 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-xs font-medium text-white flex items-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                {updateState.installerPath?.endsWith('.zip')?'定位免安装包':'启动安装器'}
              </button>
            )}

            <button
              onClick={() => void window.prismApi?.updater.openReleases()}
              className="h-8 px-3 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] text-xs text-zinc-300 flex items-center gap-1"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Releases
            </button>
          </div>
        </div>

        {updateState.message && (
          <div
            className={`p-3.5 rounded-xl text-xs border space-y-2 ${
              updateState.status === 'error'
                ? 'bg-amber-500/10 border-amber-400/25 text-amber-200'
                : updateState.status === 'downloaded'
                ? 'bg-emerald-500/10 border-emerald-400/25 text-emerald-200'
                : 'bg-white/[0.03] border-white/[0.07] text-zinc-300'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span>{updateState.message}</span>
              {updateState.status === 'downloading' && (
                <span className="text-sky-300 tabular-nums shrink-0">
                  {updateState.percent ?? 0}%{' '}
                  {updateState.speedBps ? `· ${formatSpeed(updateState.speedBps)}` : ''}
                </span>
              )}
            </div>
            {updateState.status === 'downloading' && (
              <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-sky-400 to-cyan-300 transition-all duration-300"
                  style={{ width: `${updateState.percent ?? 0}%` }}
                />
              </div>
            )}
          </div>
        )}

        <label className="flex items-center justify-between pt-1 text-xs text-zinc-300 cursor-pointer">
          <span>启动软件时自动检查新版本</span>
          <input
            type="checkbox"
            checked={settings.autoCheckUpdate}
            onChange={(e) => void updateSettings({ autoCheckUpdate: e.target.checked })}
            className="accent-sky-500"
          />
        </label>
      </section>

      {/* 数据目录与备份 */}
      <section className="rounded-2xl cinema-card p-5 space-y-4">
        <div className="flex items-center gap-2">
          <HardDrive className="w-4 h-4 text-sky-400" />
          <h2 className="text-sm font-semibold text-zinc-100">数据同步目录与配置备份</h2>
        </div>

        <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-white/[0.03] border border-white/[0.06]">
          <div className="min-w-0">
            <div className="text-[11px] text-zinc-400">当前配置与记录目录</div>
            <div className="text-xs text-zinc-200 truncate mt-0.5">{dataDir}</div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => void window.prismApi?.media.openPath(dataDir)}
              className="h-8 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs text-zinc-200"
            >
              打开目录
            </button>
            <button
              onClick={async () => {
                const dir = await window.prismApi?.media.pickDirectory('选择数据同步目录');
                if (dir) {
                  await updateSettings({ customDataDir: dir });
                  showToast('已切换数据目录（可指向 OneDrive 自动同步）', 'success');
                }
              }}
              className="h-8 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs text-zinc-200"
            >
              更改目录
            </button>
          </div>
        </div>

        <p className="text-xs text-zinc-400">应用内安装更新前，会在当前数据目录保留一份完整配置 prismplay-before-update.json，可通过导入备份恢复。含账号和密钥，请勿分享。安装版回退时，可在 %APPDATA%\prismplay\updates\rollback 下查找对应版本的安装包或 GitHub 下载入口。</p>
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <label className="flex items-center gap-2 text-xs text-zinc-400 cursor-pointer">
            <input
              type="checkbox"
              checked={sanitizeExport}
              onChange={(e) => setSanitizeExport(e.target.checked)}
              className="accent-sky-500"
            />
            导出备份时自动脱敏隐藏 WebDAV 密码与 TMDB 密钥
          </label>

          <div className="flex items-center gap-2">
            <button
              onClick={async () => {
                const res = await window.prismApi?.store.exportBackup({
                  sanitize: sanitizeExport,
                });
                if (res?.ok) showToast('全量配置与观看记录已导出', 'success');
              }}
              className="h-8 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs text-zinc-200 flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              导出备份
            </button>
            <button
              onClick={async () => {
                const res = await window.prismApi?.store.importBackup();
                if (res?.ok) {
                  await refreshStore();
                  showToast('已恢复备份配置', 'success');
                }
              }}
              className="h-8 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs text-zinc-200 flex items-center gap-1.5"
            >
              <Upload className="w-3.5 h-3.5" />
              导入恢复
            </button>
          </div>
        </div>

        {cacheInfo && (
          <div className="pt-3 border-t border-white/[0.06] flex items-center justify-between text-xs">
            <span className="text-zinc-400">
              离线缓存目录：{cacheInfo.cacheDir}（已用{' '}
              {(cacheInfo.totalBytes / (1024 * 1024)).toFixed(1)} MB）
            </span>
            {cacheInfo.items.length > 0 && (
              <button
                onClick={async () => {
                  await window.prismApi?.cache.clear();
                  await loadCacheInfo();
                  showToast('已清空离线缓存', 'info');
                }}
                className="text-rose-300 hover:text-rose-200"
              >
                清空缓存
              </button>
            )}
          </div>
        )}
      </section>
    </div>
  );
};
