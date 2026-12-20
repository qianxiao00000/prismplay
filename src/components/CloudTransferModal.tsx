import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ChevronRight,
  CloudDownload,
  ExternalLink,
  FileVideo,
  Folder,
  FolderOpen,
  HardDrive,
  Loader2,
  LogIn,
  Play,
  RefreshCw,
  X,
} from 'lucide-react';
import {
  CloudAccountStatus,
  CloudFolderItem,
  CloudShareFileItem,
  LibraryItemWithEpisodes,
  SheetResourceItem,
} from '@/types/media';
import { formatBytes } from '@/utils/format';

interface CloudTransferModalProps {
  item: SheetResourceItem;
  account: CloudAccountStatus;
  matchedLibraryItem?: LibraryItemWithEpisodes | null;
  onClose: () => void;
  onLogin: () => Promise<CloudAccountStatus | null>;
  onSaveDefaultDir: (dirId: string, dirPath: string) => Promise<void>;
  onTransferComplete: (
    item: SheetResourceItem,
    autoScan: boolean,
    targetDirPath?: string
  ) => Promise<LibraryItemWithEpisodes | null>;
  onOpenLibraryItem: (libItem: LibraryItemWithEpisodes) => void;
}

export const CloudTransferModal: React.FC<CloudTransferModalProps> = ({
  item,
  account,
  matchedLibraryItem,
  onClose,
  onLogin,
  onSaveDefaultDir,
  onTransferComplete,
  onOpenLibraryItem,
}) => {
  const [inspecting, setInspecting] = useState(true);
  const [inspectError, setInspectError] = useState<string | null>(null);
  const [files, setFiles] = useState<CloudShareFileItem[]>([]);
  const [selectedFids, setSelectedFids] = useState<Set<string>>(new Set());

  // 目标目录选择状态
  const [targetDirId, setTargetDirId] = useState<string>(account.defaultDirId || '');
  const [targetDirPath, setTargetDirPath] = useState<string>(
    account.defaultDirPath || '/PrismPlay'
  );
  const [browsingDirs, setBrowsingDirs] = useState(false);
  const [dirLoading, setDirLoading] = useState(false);
  const [dirError, setDirError] = useState<string | null>(null);
  const [folders, setFolders] = useState<CloudFolderItem[]>([]);
  const [dirStack, setDirStack] = useState<Array<{ id: string; name: string; path: string }>>([
    { id: item.provider === 'quark' ? '0' : '/', name: '网盘根目录', path: '/' },
  ]);

  // 执行阶段
  const [phase, setPhase] = useState<'idle' | 'transferring' | 'scanning' | 'done' | 'error'>('idle');
  const [statusMessage, setStatusMessage] = useState('');
  const [readyLibItem, setReadyLibItem] = useState<LibraryItemWithEpisodes | null>(
    matchedLibraryItem || null
  );
  const [loggingIn, setLoggingIn] = useState(false);

  const isQuark = item.provider === 'quark';
  const providerName = isQuark ? '夸克网盘' : '百度网盘';

  const loadShareFiles = useCallback(async () => {
    if (!window.prismApi) return;
    setInspecting(true);
    setInspectError(null);
    try {
      const res = await window.prismApi.cloud.inspectShare(
        item.provider,
        item.shareUrl,
        item.passcode
      );
      if (!res.ok) {
        setInspectError(res.message || '无法读取分享文件列表');
        setFiles([]);
      } else {
        setFiles(res.files);
        setSelectedFids(new Set(res.files.map((f) => f.fid)));
      }
    } catch (err) {
      setInspectError(err instanceof Error ? err.message : '读取分享失败');
    } finally {
      setInspecting(false);
    }
  }, [item.passcode, item.provider, item.shareUrl]);

  useEffect(() => {
    void loadShareFiles();
  }, [loadShareFiles]);

  const loadFolders = async (parentIdOrPath: string) => {
    if (!window.prismApi) return;
    setDirLoading(true);
    setDirError(null);
    try {
      const res = await window.prismApi.cloud.listFolders(item.provider, parentIdOrPath);
      if (!res.ok) {
        setDirError(res.message || '无法读取个人网盘目录');
        setFolders([]);
      } else {
        setFolders(res.folders);
      }
    } catch (err) {
      setDirError(err instanceof Error ? err.message : '读取目录失败');
    } finally {
      setDirLoading(false);
    }
  };

  const handleOpenDirPicker = () => {
    const next = !browsingDirs;
    setBrowsingDirs(next);
    if (next) {
      const rootId = isQuark ? '0' : '/';
      setDirStack([{ id: rootId, name: '网盘根目录', path: '/' }]);
      void loadFolders(rootId);
    }
  };

  const handleEnterFolder = (folder: CloudFolderItem) => {
    const parent = dirStack[dirStack.length - 1];
    const nextPath = isQuark
      ? `${parent.path === '/' ? '' : parent.path}/${folder.name}`
      : folder.path;
    const nextNode = { id: folder.id, name: folder.name, path: nextPath };
    setDirStack((prev) => [...prev, nextNode]);
    setTargetDirId(isQuark ? folder.id : nextPath);
    setTargetDirPath(nextPath);
    void loadFolders(folder.id);
  };

  const handleBackStack = (idx: number) => {
    const target = dirStack[idx];
    setDirStack((prev) => prev.slice(0, idx + 1));
    setTargetDirId(target.id);
    setTargetDirPath(target.path);
    void loadFolders(target.id);
  };

  const toggleSelect = (fid: string) => {
    setSelectedFids((prev) => {
      const next = new Set(prev);
      if (next.has(fid)) next.delete(fid);
      else next.add(fid);
      return next;
    });
  };

  const handleLoginClick = async () => {
    setLoggingIn(true);
    try {
      const nextStatus = await onLogin();
      if (nextStatus?.loggedIn) {
        void loadShareFiles();
      }
    } finally {
      setLoggingIn(false);
    }
  };

  const handleStartTransfer = async (autoScan: boolean) => {
    if (!window.prismApi) return;
    if (!account.loggedIn) {
      await handleLoginClick();
      return;
    }

    setPhase('transferring');
    setStatusMessage(`正在将所选文件导入到${providerName}「${targetDirPath}」…`);

    try {
      const res = await window.prismApi.cloud.transfer({
        provider: item.provider,
        shareUrl: item.shareUrl,
        passcode: item.passcode,
        title: item.title,
        selectedFids: selectedFids.size > 0 ? Array.from(selectedFids) : undefined,
        targetDirId: targetDirId || undefined,
        targetDirPath,
      });

      if (!res.ok) {
        setPhase('error');
        setStatusMessage(res.message);
        return;
      }

      if (autoScan) {
        setPhase('scanning');
        setStatusMessage(`${res.message}，正在自动增量刷新保存目录并更新首页海报墙…`);
        const libMatch = await onTransferComplete(item, true, res.targetDirPath || targetDirPath);
        setReadyLibItem(libMatch);
        setPhase('done');
        setStatusMessage(
          libMatch
            ? `已自动入库《${libMatch.title}》并同步到首页海报墙，现在即可观看！`
            : `${res.message}。目标目录「${res.targetDirPath || targetDirPath}」已自动刷新`
        );
      } else {
        await onTransferComplete(item, false, res.targetDirPath || targetDirPath);
        setPhase('done');
        setStatusMessage(res.message);
      }
    } catch (err) {
      setPhase('error');
      setStatusMessage(err instanceof Error ? err.message : '导入网盘失败');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-2xl glass-panel border border-white/10 overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 头部 */}
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span
                className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border ${
                  isQuark
                    ? 'bg-violet-500/20 text-violet-200 border-violet-400/35'
                    : 'bg-blue-500/20 text-blue-200 border-blue-400/35'
                }`}
              >
                {providerName}
              </span>
              <span className="text-[11px] text-zinc-400">{item.sheetName}</span>
              {item.passcode && (
                <span className="text-[11px] text-amber-300/90 font-mono">
                  提取码：{item.passcode}
                </span>
              )}
            </div>
            <h3 className="text-base font-semibold text-white mt-1.5 leading-snug">
              {item.title}
            </h3>
            {item.rawTitle !== item.title && (
              <p className="text-[11px] text-zinc-500 mt-0.5 truncate">{item.rawTitle}</p>
            )}
          </div>

          <button
            onClick={onClose}
            className="w-8 h-8 rounded-lg hover:bg-white/10 text-zinc-400 hover:text-white flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 主体内容 */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {/* 网盘账号与目标保存目录条 */}
          <div className="p-3.5 rounded-xl bg-white/[0.03] border border-white/[0.07] space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs">
                <span
                  className={`w-2 h-2 rounded-full ${
                    account.loggedIn ? 'bg-emerald-400' : 'bg-amber-400'
                  }`}
                />
                <span className="text-zinc-200 font-medium">
                  {account.loggedIn
                    ? `${providerName}已绑定（${account.nickname || '已登录'}）`
                    : `尚未绑定${providerName}账号`}
                </span>
              </div>
              {!account.loggedIn && (
                <button
                  onClick={() => void handleLoginClick()}
                  disabled={loggingIn}
                  className="h-7 px-3 rounded-lg bg-sky-500 hover:bg-sky-400 text-xs font-medium text-white flex items-center gap-1.5 disabled:opacity-50"
                >
                  {loggingIn ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <LogIn className="w-3.5 h-3.5" />
                  )}
                  扫码绑定{providerName}
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-white/[0.05]">
              <HardDrive className="w-3.5 h-3.5 text-sky-400 shrink-0" />
              <span className="text-[11px] text-zinc-400 shrink-0">导入到网盘目录：</span>
              <input
                type="text"
                value={targetDirPath}
                onChange={(e) => {
                  setTargetDirPath(e.target.value);
                  if (isQuark) setTargetDirId('');
                  else setTargetDirId(e.target.value);
                }}
                className="flex-1 min-w-[140px] h-7 px-2.5 rounded-lg bg-white/[0.05] border border-white/[0.08] text-xs text-zinc-100 focus:outline-none focus:border-sky-400/50"
              />
              {account.loggedIn && (
                <>
                  <button
                    onClick={handleOpenDirPicker}
                    className="h-7 px-2.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-[11px] text-zinc-200 flex items-center gap-1"
                  >
                    <FolderOpen className="w-3 h-3" />
                    {browsingDirs ? '收起目录' : '浏览网盘目录'}
                  </button>
                  <button
                    onClick={() => void onSaveDefaultDir(targetDirId, targetDirPath)}
                    className="h-7 px-2.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/30 text-[11px] text-sky-200"
                  >
                    设为默认
                  </button>
                </>
              )}
            </div>

            {/* 内嵌原生个人网盘目录浏览器 */}
            {browsingDirs && (
              <div className="mt-2 p-2.5 rounded-lg bg-black/30 border border-white/[0.06] space-y-2">
                <div className="flex items-center gap-1 flex-wrap text-[11px] text-zinc-400">
                  {dirStack.map((node, idx) => (
                    <React.Fragment key={`${node.id}_${idx}`}>
                      {idx > 0 && <ChevronRight className="w-3 h-3 text-zinc-600" />}
                      <button
                        onClick={() => handleBackStack(idx)}
                        className="hover:text-sky-300 transition-colors"
                      >
                        {node.name}
                      </button>
                    </React.Fragment>
                  ))}
                </div>

                {dirLoading ? (
                  <div className="py-4 flex items-center justify-center gap-2 text-xs text-zinc-400">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-400" />
                    正在读取个人网盘目录…
                  </div>
                ) : dirError ? (
                  <div className="py-2 text-xs text-amber-300">{dirError}</div>
                ) : folders.length === 0 ? (
                  <div className="py-3 text-center text-[11px] text-zinc-500">
                    当前目录下没有子文件夹，可直接保存到「{targetDirPath}」
                  </div>
                ) : (
                  <div className="max-h-36 overflow-y-auto grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                    {folders.map((folder) => (
                      <button
                        key={folder.id}
                        onClick={() => handleEnterFolder(folder)}
                        className="px-2.5 py-1.5 rounded-lg bg-white/[0.04] hover:bg-sky-500/20 border border-white/[0.06] text-left text-xs text-zinc-200 flex items-center gap-1.5 truncate"
                      >
                        <Folder className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                        <span className="truncate">{folder.name}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 分享文件明细列表 */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-zinc-300">
                分享内容预览（已选 {selectedFids.size}/{files.length}）
              </span>
              <div className="flex items-center gap-2">
                {files.length > 1 && (
                  <button
                    onClick={() => {
                      if (selectedFids.size === files.length) {
                        setSelectedFids(new Set());
                      } else {
                        setSelectedFids(new Set(files.map((f) => f.fid)));
                      }
                    }}
                    className="text-[11px] text-sky-300 hover:text-sky-200"
                  >
                    {selectedFids.size === files.length ? '取消全选' : '全选'}
                  </button>
                )}
                <button
                  onClick={() => void loadShareFiles()}
                  disabled={inspecting}
                  className="text-[11px] text-zinc-400 hover:text-zinc-200 flex items-center gap-1"
                >
                  <RefreshCw className={`w-3 h-3 ${inspecting ? 'animate-spin' : ''}`} />
                  刷新
                </button>
              </div>
            </div>

            {inspecting ? (
              <div className="py-10 rounded-xl bg-white/[0.02] border border-white/[0.05] flex flex-col items-center justify-center gap-2 text-xs text-zinc-400">
                <Loader2 className="w-5 h-5 animate-spin text-sky-400" />
                正在解析网盘分享文件列表…
              </div>
            ) : inspectError ? (
              <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-400/25 text-xs text-amber-200 space-y-2">
                <div>{inspectError}</div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => void window.prismApi?.updater.openReleases(item.shareUrl)}
                    className="h-7 px-3 rounded-lg bg-white/10 hover:bg-white/15 text-[11px] text-zinc-100 flex items-center gap-1"
                  >
                    <ExternalLink className="w-3 h-3" />
                    在浏览器中核对链接
                  </button>
                </div>
              </div>
            ) : (
              <div className="max-h-56 overflow-y-auto space-y-1.5 pr-0.5">
                {files.map((f) => {
                  const checked = selectedFids.has(f.fid);
                  return (
                    <button
                      key={f.fid}
                      onClick={() => toggleSelect(f.fid)}
                      className={`w-full px-3 py-2.5 rounded-xl border text-left flex items-center gap-3 transition-colors ${
                        checked
                          ? 'bg-sky-500/12 border-sky-400/35 text-zinc-100'
                          : 'bg-white/[0.02] border-white/[0.06] text-zinc-400 hover:bg-white/[0.05]'
                      }`}
                    >
                      <span
                        className={`w-4 h-4 rounded flex items-center justify-center shrink-0 border ${
                          checked
                            ? 'bg-sky-500 border-sky-400 text-white'
                            : 'border-white/20 bg-transparent'
                        }`}
                      >
                        {checked && <Check className="w-3 h-3" />}
                      </span>
                      {f.isDir ? (
                        <Folder className="w-4 h-4 text-amber-400 shrink-0" />
                      ) : (
                        <FileVideo className="w-4 h-4 text-sky-400 shrink-0" />
                      )}
                      <span className="flex-1 text-xs truncate">{f.name}</span>
                      {!f.isDir && f.size > 0 && (
                        <span className="text-[11px] text-zinc-500 shrink-0 tabular-nums">
                          {formatBytes(f.size)}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* 进度/结果反馈条 */}
          {phase !== 'idle' && (
            <div
              className={`p-3.5 rounded-xl border text-xs flex items-center justify-between gap-3 ${
                phase === 'done'
                  ? 'bg-emerald-500/10 border-emerald-400/30 text-emerald-200'
                  : phase === 'error'
                  ? 'bg-rose-500/10 border-rose-400/30 text-rose-200'
                  : 'bg-sky-500/10 border-sky-400/30 text-sky-200'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                {(phase === 'transferring' || phase === 'scanning') && (
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                )}
                {phase === 'done' && <CheckCircle2 className="w-4 h-4 shrink-0" />}
                <span className="leading-relaxed">{statusMessage}</span>
              </div>
              {phase === 'done' && readyLibItem && (
                <button
                  onClick={() => {
                    onClose();
                    onOpenLibraryItem(readyLibItem);
                  }}
                  className="h-8 px-3.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-white font-medium flex items-center gap-1.5 shrink-0"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  立即观看
                </button>
              )}
            </div>
          )}
        </div>

        {/* 底部操作区 */}
        <div className="px-5 py-3.5 border-t border-white/[0.08] bg-white/[0.02] flex flex-wrap items-center justify-between gap-2">
          <button
            onClick={() => void window.prismApi?.updater.openReleases(item.shareUrl)}
            className="h-8 px-3 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] text-xs text-zinc-400 hover:text-zinc-200 flex items-center gap-1.5"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            原分享链接
          </button>

          <div className="flex items-center gap-2">
            <button
              onClick={() => void handleStartTransfer(false)}
              disabled={
                inspecting ||
                files.length === 0 ||
                selectedFids.size === 0 ||
                phase === 'transferring' ||
                phase === 'scanning'
              }
              className="h-9 px-3.5 rounded-xl bg-white/[0.07] hover:bg-white/[0.13] disabled:opacity-40 text-xs text-zinc-200 font-medium"
            >
              仅导入网盘
            </button>
            <button
              onClick={() => void handleStartTransfer(true)}
              disabled={
                inspecting ||
                files.length === 0 ||
                selectedFids.size === 0 ||
                phase === 'transferring' ||
                phase === 'scanning'
              }
              className="h-9 px-4 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-40 text-xs text-white font-semibold flex items-center gap-1.5 shadow-sm"
            >
              {phase === 'transferring' || phase === 'scanning' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <CloudDownload className="w-4 h-4" />
              )}
              {account.loggedIn
                ? '一键导入并扫描入库'
                : `绑定${providerName}并导入`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
