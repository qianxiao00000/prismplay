import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Film,
  Folder,
  FolderOpen,
  HardDrive,
  Loader2,
  Play,
  RefreshCw,
  Subtitles,
} from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { WebDavEntry } from '@/types/media';
import { formatBytes } from '@/utils/format';

export const FileBrowser: React.FC = () => {
  const navigate = useNavigate();
  const { sources, openPlayer, startLibraryScan, scanProgress, showToast } = useApp();

  const webdavSources = useMemo(
    () => sources.filter((s) => s.type === 'webdav' && s.enabled),
    [sources]
  );

  const [selectedSourceId, setSelectedSourceId] = useState<string>(webdavSources[0]?.id || '');
  const [pathStack, setPathStack] = useState<Array<{ label: string; url?: string }>>([
    { label: '根目录', url: undefined },
  ]);
  const [entries, setEntries] = useState<WebDavEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const currentSource = webdavSources.find((s) => s.id === selectedSourceId) || webdavSources[0];
  const currentLocation = pathStack[pathStack.length - 1];

  useEffect(() => {
    if (!selectedSourceId && webdavSources[0]) {
      setSelectedSourceId(webdavSources[0].id);
    }
  }, [webdavSources, selectedSourceId]);

  const loadDirectory = async (sourceId: string, dirUrl?: string) => {
    if (!sourceId || !window.prismApi) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const list = await window.prismApi.webdav.listDir(sourceId, dirUrl);
      setEntries(list || []);
    } catch (err) {
      setEntries([]);
      setErrorMsg(err instanceof Error ? err.message : '读取 WebDAV 目录失败');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (currentSource) {
      void loadDirectory(currentSource.id, currentLocation?.url);
    }
  }, [currentSource?.id, currentLocation?.url]);

  const handleSelectSource = (id: string) => {
    setSelectedSourceId(id);
    setPathStack([{ label: '根目录', url: undefined }]);
  };

  const handleEnterFolder = (entry: WebDavEntry) => {
    setPathStack((prev) => [...prev, { label: entry.name, url: entry.rawUrl }]);
  };

  const handlePlayFile = (entry: WebDavEntry) => {
    if (!currentSource) return;
    const siblingVideos = entries.filter((e) => e.isVideo);
    const clickedIdx = Math.max(
      0,
      siblingVideos.findIndex((e) => e.rawUrl === entry.rawUrl)
    );

    openPlayer({
      mediaKey: `webdav_file_${currentSource.id}_${entry.filePath}`,
      title: entry.name.replace(/\.[^.]+$/, ''),
      sourceId: currentSource.id,
      sourceName: currentSource.name,
      vodId: entry.filePath,
      routes: [
        {
          id: `${currentSource.id}__folder`,
          sourceId: currentSource.id,
          sourceName: currentSource.name,
          routeName: `WebDAV 原画 (${currentSource.name})`,
          episodes: siblingVideos.map((v, idx) => ({
            id: `${currentSource.id}_${v.filePath}`,
            title: v.name.replace(/\.[^.]+$/, ''),
            url: v.rawUrl,
            episodeNumber: idx + 1,
            index: idx,
            isWebDav: true,
            sourceId: currentSource.id,
            subtitles: v.subtitles || [],
          })),
        },
      ],
      routeIndex: 0,
      episodeIndex: clickedIdx,
      resumeTime: 0,
    });
  };

  return (
    <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <FolderOpen className="w-5 h-5 text-sky-400" />
          <h1 className="text-lg font-semibold text-zinc-100">云盘文件浏览（WebDAV）</h1>
          <span className="text-xs text-zinc-500">未刮削文件也可原画直链秒播，自动匹配外挂字幕</span>
        </div>

        <div className="flex items-center gap-2">
          {currentSource && (
            <button
              onClick={() => void startLibraryScan({ sourceId: currentSource.id })}
              disabled={scanProgress?.running}
              className="h-8 px-3 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/35 text-xs text-sky-200 flex items-center gap-1.5 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${scanProgress?.running ? 'animate-spin' : ''}`} />
              {scanProgress?.running ? '后台扫描刮削中…' : '扫描入库海报墙'}
            </button>
          )}
          <button
            onClick={() => navigate('/settings?tab=sources&preset=webdav')}
            className="h-8 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs text-zinc-200"
          >
            管理 WebDAV 源
          </button>
        </div>
      </div>

      {webdavSources.length === 0 ? (
        <div className="py-16 rounded-2xl glass-panel text-center space-y-3">
          <HardDrive className="w-10 h-10 text-zinc-600 mx-auto" />
          <div className="text-sm font-medium text-zinc-200">尚未添加 WebDAV / Alist 数据源</div>
          <p className="text-xs text-zinc-500">
            兼容 Alist 挂载的百度网盘、夸克、阿里云盘、天翼、123 云盘以及家庭 NAS
          </p>
          <button
            onClick={() => navigate('/settings?tab=sources&preset=webdav')}
            className="px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-white text-xs font-medium"
          >
            立即添加 WebDAV 源
          </button>
        </div>
      ) : (
        <>
          {/* WebDAV 源切换胶囊 */}
          <div className="flex flex-wrap items-center gap-2">
            {webdavSources.map((src) => {
              const active = currentSource?.id === src.id;
              return (
                <button
                  key={src.id}
                  onClick={() => handleSelectSource(src.id)}
                  className={`px-3.5 py-1.5 rounded-xl text-xs border flex items-center gap-2 transition-all ${
                    active
                      ? 'bg-sky-500/20 border-sky-400/50 text-sky-200 font-medium'
                      : 'bg-white/[0.04] border-white/[0.07] text-zinc-300 hover:bg-white/[0.08]'
                  }`}
                >
                  <HardDrive className="w-3.5 h-3.5" />
                  <span>{src.name}</span>
                </button>
              );
            })}
          </div>

          {/* 面包屑路径栏 */}
          <div className="p-3 rounded-xl glass-surface flex items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-1.5 flex-wrap min-w-0">
              {pathStack.length > 1 && (
                <button
                  onClick={() => setPathStack((prev) => prev.slice(0, -1))}
                  className="p-1 rounded-md hover:bg-white/[0.08] text-zinc-300 mr-1"
                  title="返回上一级"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                </button>
              )}
              {pathStack.map((node, idx) => (
                <React.Fragment key={`${node.label}_${idx}`}>
                  {idx > 0 && <span className="text-zinc-600">/</span>}
                  <button
                    onClick={() => setPathStack((prev) => prev.slice(0, idx + 1))}
                    className={`px-1.5 py-0.5 rounded hover:bg-white/[0.08] ${
                      idx === pathStack.length - 1
                        ? 'text-sky-300 font-medium'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {node.label}
                  </button>
                </React.Fragment>
              ))}
            </div>

            <button
              onClick={() =>
                currentSource && void loadDirectory(currentSource.id, currentLocation?.url)
              }
              disabled={loading}
              className="px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-zinc-300 flex items-center gap-1 shrink-0"
            >
              <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
              刷新
            </button>
          </div>

          {/* 目录列表 */}
          {loading ? (
            <div className="py-16 flex items-center justify-center gap-2 text-xs text-zinc-400">
              <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
              正在通过 PROPFIND 读取目录内容…
            </div>
          ) : errorMsg ? (
            <div className="py-12 px-4 rounded-2xl glass-surface text-center text-xs text-rose-300">
              {errorMsg}
            </div>
          ) : entries.length === 0 ? (
            <div className="py-12 rounded-2xl glass-surface text-center text-xs text-zinc-500">
              当前目录为空
            </div>
          ) : (
            <div className="space-y-1.5">
              {entries.map((entry) => (
                <div
                  key={entry.filePath}
                  onClick={() => {
                    if (entry.isDir) {
                      handleEnterFolder(entry);
                    } else if (entry.isVideo) {
                      handlePlayFile(entry);
                    } else {
                      showToast('该文件不是视频格式（外挂字幕在播放视频时会自动挂载）', 'info');
                    }
                  }}
                  className="px-4 py-3 rounded-xl glass-surface hover:bg-white/[0.06] hover:border-sky-400/35 flex items-center justify-between gap-4 cursor-pointer transition-all group"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {entry.isDir ? (
                      <Folder className="w-4 h-4 text-amber-400 shrink-0" />
                    ) : entry.isVideo ? (
                      <Film className="w-4 h-4 text-sky-400 shrink-0" />
                    ) : entry.isSubtitle ? (
                      <Subtitles className="w-4 h-4 text-emerald-400 shrink-0" />
                    ) : (
                      <HardDrive className="w-4 h-4 text-zinc-500 shrink-0" />
                    )}
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-zinc-100 truncate group-hover:text-sky-200">
                        {entry.name}
                      </div>
                      <div className="flex items-center gap-2 mt-0.5 text-[11px] text-zinc-500">
                        {!entry.isDir && entry.size > 0 && <span>{formatBytes(entry.size)}</span>}
                        {entry.isVideo && entry.subtitles && entry.subtitles.length > 0 && (
                          <span className="text-emerald-400 flex items-center gap-1">
                            <Subtitles className="w-3 h-3" />
                            已匹配 {entry.subtitles.length} 条外挂字幕
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {entry.isVideo && (
                    <span className="px-3 py-1 rounded-lg bg-sky-500/15 group-hover:bg-sky-500/30 text-sky-300 text-xs flex items-center gap-1 shrink-0">
                      <Play className="w-3 h-3 fill-current" />
                      原画播放
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
};
