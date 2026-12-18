import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  ChevronRight,
  Cloud,
  Film,
  Folder,
  Loader2,
  Play,
  RefreshCw,
  Search,
  Settings,
  Subtitles,
} from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { WebDavEntry } from '@/types/media';

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '-';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export const FileBrowser: React.FC = () => {
  const navigate = useNavigate();
  const { sources, openPlayer, showToast } = useApp();

  const webdavSources = useMemo(
    () => sources.filter((s) => s.type === 'webdav' && s.enabled),
    [sources]
  );

  const [selectedSourceId, setSelectedSourceId] = useState<string>(webdavSources[0]?.id || '');
  const [pathStack, setPathStack] = useState<Array<{ label: string; target?: string }>>([
    { label: '根目录', target: undefined },
  ]);
  const [entries, setEntries] = useState<WebDavEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [filterText, setFilterText] = useState('');
  const [sortBy, setSortBy] = useState<'name' | 'size'>('name');

  useEffect(() => {
    if (!selectedSourceId && webdavSources.length > 0) {
      setSelectedSourceId(webdavSources[0].id);
    }
  }, [webdavSources, selectedSourceId]);

  const activeSource = webdavSources.find((s) => s.id === selectedSourceId) || webdavSources[0];
  const currentTarget = pathStack[pathStack.length - 1]?.target;

  const loadDirectory = async (sourceId: string, target?: string) => {
    if (!sourceId || !window.prismApi) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const list = await window.prismApi.webdav.listDir(sourceId, target);
      setEntries(list || []);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '目录加载失败';
      setErrorMsg(msg);
      setEntries([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (activeSource) {
      void loadDirectory(activeSource.id, currentTarget);
    }
  }, [activeSource?.id, currentTarget]);

  const handleSelectSource = (id: string) => {
    setSelectedSourceId(id);
    setPathStack([{ label: '根目录', target: undefined }]);
    setFilterText('');
  };

  const handleOpenEntry = (entry: WebDavEntry) => {
    if (!activeSource) return;
    if (entry.isDir) {
      setPathStack((prev) => [...prev, { label: entry.name, target: entry.rawUrl }]);
      setFilterText('');
      return;
    }

    if (!entry.isVideo) {
      showToast('该文件不是支持的视频格式', 'warning');
      return;
    }

    const dirVideos = entries.filter((e) => e.isVideo);
    const playIdx = Math.max(
      0,
      dirVideos.findIndex((e) => e.rawUrl === entry.rawUrl)
    );

    const episodes = dirVideos.map((v, idx) => ({
      id: `wd_file_${activeSource.id}_${idx}`,
      title: v.name.replace(/\.[^.]+$/, ''),
      url: v.rawUrl,
      episodeNumber: idx + 1,
      index: idx,
      isWebDav: true,
      sourceId: activeSource.id,
      subtitles: v.subtitles || [],
    }));

    openPlayer({
      mediaKey: `wd_raw_${activeSource.id}_${entry.filePath}`,
      title: entry.name.replace(/\.[^.]+$/, ''),
      sourceId: activeSource.id,
      sourceName: activeSource.name,
      vodId: entry.filePath,
      routes: [
        {
          id: `wd_dir_${activeSource.id}`,
          sourceId: activeSource.id,
          sourceName: activeSource.name,
          routeName: `WebDAV 直链 (${activeSource.name})`,
          episodes,
        },
      ],
      routeIndex: 0,
      episodeIndex: playIdx,
      resumeTime: 0,
    });
  };

  const visibleEntries = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    const list = q
      ? entries.filter((e) => e.name.toLowerCase().includes(q))
      : entries;

    return [...list].sort((a, b) => {
      if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
      if (sortBy === 'size') return (b.size || 0) - (a.size || 0);
      return a.name.localeCompare(b.name, 'zh-CN');
    });
  }, [entries, filterText, sortBy]);

  if (webdavSources.length === 0) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 text-center gap-3 bg-[#0C0D11]">
        <div className="w-14 h-14 rounded-2xl bg-sky-500/15 text-sky-400 flex items-center justify-center">
          <Cloud className="w-7 h-7" />
        </div>
        <h2 className="text-base font-semibold text-white">尚未配置 WebDAV / Alist 云盘</h2>
        <p className="text-xs text-zinc-400 max-w-md leading-relaxed">
          前往设置添加 Alist 或 NAS 的 WebDAV 地址后，即可直接按目录浏览所有文件夹与原画视频。
        </p>
        <button
          onClick={() => navigate('/settings?tab=cloud')}
          className="mt-2 h-9 px-4 rounded-xl bg-sky-500 hover:bg-sky-400 text-xs font-medium text-white flex items-center gap-1.5"
        >
          <Settings className="w-3.5 h-3.5" />
          前往添加云盘
        </button>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden bg-[#0C0D11]">
      {/* 顶部控制栏 */}
      <div className="shrink-0 px-6 py-3.5 border-b border-white/[0.06] bg-[#0F1117]/80 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 flex-wrap">
          <Cloud className="w-4 h-4 text-sky-400" />
          <select
            value={activeSource?.id || ''}
            onChange={(e) => handleSelectSource(e.target.value)}
            className="h-8 px-2.5 rounded-lg bg-white/[0.06] border border-white/[0.09] text-xs text-zinc-100 focus:outline-none focus:border-sky-400/50"
          >
            {webdavSources.map((s) => (
              <option key={s.id} value={s.id} className="bg-zinc-900">
                {s.name}
              </option>
            ))}
          </select>

          <button
            onClick={() => {
              if (pathStack.length > 1) setPathStack((prev) => prev.slice(0, -1));
            }}
            disabled={pathStack.length <= 1}
            className="h-8 px-2.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] disabled:opacity-40 text-xs text-zinc-200 flex items-center gap-1"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            上一级
          </button>

          {/* 面包屑 */}
          <div className="flex items-center gap-1 text-xs text-zinc-400 overflow-x-auto max-w-md no-scrollbar">
            {pathStack.map((node, idx) => (
              <React.Fragment key={`${node.label}_${idx}`}>
                {idx > 0 && <ChevronRight className="w-3 h-3 text-zinc-600 shrink-0" />}
                <button
                  onClick={() => setPathStack((prev) => prev.slice(0, idx + 1))}
                  className={`px-1.5 py-0.5 rounded hover:bg-white/[0.06] truncate max-w-[140px] ${
                    idx === pathStack.length - 1 ? 'text-sky-300 font-medium' : 'text-zinc-400'
                  }`}
                >
                  {node.label}
                </button>
              </React.Fragment>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center h-8 px-2.5 rounded-lg bg-white/[0.05] border border-white/[0.07]">
            <Search className="w-3.5 h-3.5 text-zinc-500 mr-1.5" />
            <input
              type="text"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder="过滤当前目录…"
              className="w-32 bg-transparent text-xs text-zinc-200 placeholder:text-zinc-500 focus:outline-none"
            />
          </div>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'name' | 'size')}
            className="h-8 px-2 rounded-lg bg-white/[0.05] border border-white/[0.07] text-xs text-zinc-300 focus:outline-none"
          >
            <option value="name" className="bg-zinc-900">
              按名称
            </option>
            <option value="size" className="bg-zinc-900">
              按大小
            </option>
          </select>

          <button
            onClick={() => activeSource && void loadDirectory(activeSource.id, currentTarget)}
            className="h-8 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs text-zinc-200 flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            刷新
          </button>
        </div>
      </div>

      {/* 列表主体 */}
      <div className="flex-1 overflow-y-auto px-6 py-4">
        {loading ? (
          <div className="py-20 flex flex-col items-center justify-center gap-2.5 text-zinc-400 text-xs">
            <Loader2 className="w-6 h-6 animate-spin text-sky-400" />
            正在读取 WebDAV 目录…
          </div>
        ) : errorMsg ? (
          <div className="p-5 rounded-2xl bg-rose-500/10 border border-rose-500/25 text-xs text-rose-200">
            读取目录失败：{errorMsg}
          </div>
        ) : visibleEntries.length === 0 ? (
          <div className="py-20 text-center text-xs text-zinc-500">当前目录为空或无匹配文件</div>
        ) : (
          <div className="rounded-2xl cinema-card divide-y divide-white/[0.05] overflow-hidden">
            {visibleEntries.map((entry) => (
              <button
                key={entry.rawUrl}
                onClick={() => handleOpenEntry(entry)}
                className="w-full px-4 py-3 hover:bg-white/[0.04] flex items-center justify-between gap-4 text-left transition-colors group"
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  {entry.isDir ? (
                    <Folder className="w-5 h-5 text-amber-400 shrink-0" />
                  ) : entry.isVideo ? (
                    <Film className="w-5 h-5 text-sky-400 shrink-0" />
                  ) : entry.isSubtitle ? (
                    <Subtitles className="w-5 h-5 text-emerald-400 shrink-0" />
                  ) : (
                    <div className="w-5 h-5 rounded bg-zinc-800 shrink-0" />
                  )}

                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-medium text-zinc-100 truncate group-hover:text-sky-300 transition-colors">
                      {entry.name}
                    </div>
                    <div className="flex items-center gap-2 text-[11px] text-zinc-500 mt-0.5">
                      {entry.isDir ? (
                        <span>文件夹</span>
                      ) : (
                        <>
                          <span className="uppercase">{entry.ext.replace('.', '') || '文件'}</span>
                          <span className="tabular-nums">{formatBytes(entry.size)}</span>
                          {entry.subtitles && entry.subtitles.length > 0 && (
                            <span className="text-emerald-400">
                              含 {entry.subtitles.length} 个外挂字幕
                            </span>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                </div>

                {entry.isVideo && (
                  <span className="px-3 py-1 rounded-full bg-sky-500/15 group-hover:bg-sky-500 text-sky-300 group-hover:text-white text-[11px] font-medium flex items-center gap-1 transition-colors shrink-0">
                    <Play className="w-3 h-3 fill-current" />
                    播放
                  </span>
                )}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
