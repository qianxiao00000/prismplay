import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CheckCircle2,
  CloudDownload,
  Database,
  Film,
  FolderOpen,
  Link2,
  Loader2,
  LogIn,
  LogOut,
  Play,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import { useApp } from '@/context/AppContext';
import {
  CloudAccountStatus,
  CloudProvider,
  LibraryItemWithEpisodes,
  ResourceCatalogData,
  ResourceSyncProgress,
  SheetResourceItem,
} from '@/types/media';
import { normalizeChinese } from '@/utils/chinese';
import { CloudTransferModal } from '@/components/CloudTransferModal';

const PAGE_SIZE = 60;

function formatSyncTime(ts?: number): string {
  if (!ts) return '未同步';
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export const ResourceCatalog: React.FC = () => {
  const navigate = useNavigate();
  const {
    settings,
    updateSettings,
    libraryItems,
    scanProgress,
    startLibraryScan,
    refreshLibrary,
    openLibraryDetail,
    showToast,
  } = useApp();

  const [catalog, setCatalog] = useState<ResourceCatalogData | null>(null);
  const [syncProgress, setSyncProgress] = useState<ResourceSyncProgress | null>(null);
  const [loadingInit, setLoadingInit] = useState(true);

  // 网盘账号状态
  const [accounts, setAccounts] = useState<{
    quark: CloudAccountStatus;
    baidu: CloudAccountStatus;
  }>({
    quark: {
      provider: 'quark',
      loggedIn: false,
      defaultDirId: settings.quarkDefaultDirId || '',
      defaultDirPath: settings.quarkDefaultDirPath || '/PrismPlay',
    },
    baidu: {
      provider: 'baidu',
      loggedIn: false,
      defaultDirId: settings.baiduDefaultDirPath || '/PrismPlay',
      defaultDirPath: settings.baiduDefaultDirPath || '/PrismPlay',
    },
  });
  const [loggingProvider, setLoggingProvider] = useState<CloudProvider | null>(null);

  // 筛选与分页
  const [activeTabId, setActiveTabId] = useState<string>('all');
  const [providerFilter, setProviderFilter] = useState<'all' | CloudProvider>('all');
  const [onlyNotInLibrary, setOnlyNotInLibrary] = useState(false);
  const [keyword, setKeyword] = useState('');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  // 正在一键导入的条目 ID -> 状态文字
  const [quickBusyMap, setQuickBusyMap] = useState<Record<string, string>>({});
  const [importedIds, setImportedIds] = useState<Set<string>>(new Set());

  // 弹窗状态
  const [modalItem, setModalItem] = useState<SheetResourceItem | null>(null);
  const [showSheetUrlEditor, setShowSheetUrlEditor] = useState(false);
  const [sheetUrlDraft, setSheetUrlDraft] = useState(settings.resourceSheetUrl || '');

  const refreshAccounts = useCallback(async () => {
    if (!window.prismApi) return;
    try {
      const res = await window.prismApi.cloud.getAccountStatuses();
      setAccounts(res);
    } catch {
      // ignore
    }
  }, []);

  const handleSyncCatalog = useCallback(
    async (customUrl?: string) => {
      if (!window.prismApi) return;
      try {
        const next = await window.prismApi.resources.sync(customUrl);
        setCatalog(next);
        setVisibleCount(PAGE_SIZE);
        showToast(
          `已同步「${next.title}」：共 ${next.items.length} 部影视资源`,
          'success'
        );
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : '同步腾讯文档资源表失败，请检查网络',
          'warning'
        );
      }
    },
    [showToast]
  );

  // 初始化：优先秒读本地缓存，无缓存时自动原生同步
  useEffect(() => {
    if (!window.prismApi) {
      setLoadingInit(false);
      return;
    }

    const offSync = window.prismApi.resources.onSyncProgress((prog) => {
      setSyncProgress(prog);
    });

    void (async () => {
      try {
        const [cached, prog] = await Promise.all([
          window.prismApi!.resources.getCatalog(),
          window.prismApi!.resources.getSyncProgress(),
          refreshAccounts(),
        ]);
        setSyncProgress(prog);
        if (cached && cached.items.length > 0) {
          setCatalog(cached);
          setLoadingInit(false);
        } else {
          setLoadingInit(false);
          await handleSyncCatalog();
        }
      } finally {
        setLoadingInit(false);
      }
    })();

    return () => {
      offSync();
    };
  }, [handleSyncCatalog, refreshAccounts]);

  // 建立本地媒体库归一化片名索引，用于瞬间判断是否已入库
  const libraryIndex = useMemo(() => {
    const exactMap = new Map<string, LibraryItemWithEpisodes>();
    const list: Array<{ norm: string; item: LibraryItemWithEpisodes }> = [];
    for (const item of libraryItems) {
      const n1 = normalizeChinese(item.title);
      if (n1) {
        exactMap.set(n1, item);
        list.push({ norm: n1, item });
      }
      if (item.originalTitle) {
        const n2 = normalizeChinese(item.originalTitle);
        if (n2 && !exactMap.has(n2)) {
          exactMap.set(n2, item);
        }
      }
    }
    return { exactMap, list };
  }, [libraryItems]);

  const findLibraryMatch = useCallback(
    (resItem: SheetResourceItem): LibraryItemWithEpisodes | null => {
      const norm = normalizeChinese(resItem.title);
      if (!norm || norm.length < 2) return null;
      const exact = libraryIndex.exactMap.get(norm);
      if (exact) return exact;
      // 双向包含兜底（针对片名带副标题或季数）
      for (const entry of libraryIndex.list) {
        if (entry.norm.length >= 2 && (norm.includes(entry.norm) || entry.norm.includes(norm))) {
          return entry.item;
        }
      }
      return null;
    },
    [libraryIndex]
  );

  // 过滤资源列表
  const filteredItems = useMemo(() => {
    const items = catalog?.items || [];
    const normKw = normalizeChinese(keyword);

    return items.filter((item) => {
      if (activeTabId !== 'all' && item.sheetId !== activeTabId) return false;
      if (providerFilter !== 'all' && item.provider !== providerFilter) return false;
      if (onlyNotInLibrary && findLibraryMatch(item)) return false;
      if (normKw) {
        const hay = normalizeChinese(
          `${item.title} ${item.rawTitle} ${item.sheetName} ${item.tags.join(' ')}`
        );
        if (!hay.includes(normKw)) return false;
      }
      return true;
    });
  }, [catalog, activeTabId, providerFilter, onlyNotInLibrary, keyword, findLibraryMatch]);

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [activeTabId, providerFilter, onlyNotInLibrary, keyword]);

  const visibleItems = useMemo(
    () => filteredItems.slice(0, visibleCount),
    [filteredItems, visibleCount]
  );

  const handleLoginProvider = async (provider: CloudProvider): Promise<CloudAccountStatus | null> => {
    if (!window.prismApi || loggingProvider) return null;
    setLoggingProvider(provider);
    try {
      const status = await window.prismApi.cloud.login(provider);
      setAccounts((prev) => ({ ...prev, [provider]: status }));
      if (status.loggedIn) {
        showToast(status.message || '账号绑定成功，现在可以一键导入电影', 'success');
      } else {
        showToast('未完成登录授权', 'info');
      }
      return status;
    } finally {
      setLoggingProvider(null);
    }
  };

  const handleLogoutProvider = async (provider: CloudProvider) => {
    if (!window.prismApi) return;
    const status = await window.prismApi.cloud.logout(provider);
    setAccounts((prev) => ({ ...prev, [provider]: status }));
    showToast(`已解绑${provider === 'quark' ? '夸克' : '百度'}网盘账号`, 'info');
  };

  const handleSaveDefaultDir = async (provider: CloudProvider, dirId: string, dirPath: string) => {
    const cleanPath = dirPath.trim() || '/PrismPlay';
    if (provider === 'quark') {
      await updateSettings({
        quarkDefaultDirId: dirId,
        quarkDefaultDirPath: cleanPath,
      });
    } else {
      await updateSettings({
        baiduDefaultDirPath: cleanPath,
      });
    }
    await refreshAccounts();
    showToast(`已将默认保存目录设为「${cleanPath}」`, 'success');
  };

  // 转存成功后的统一处理：自动触发云盘增量扫描并尝试定位到刚入库的影片
  const handlePostTransfer = useCallback(
    async (item: SheetResourceItem, autoScan: boolean): Promise<LibraryItemWithEpisodes | null> => {
      setImportedIds((prev) => new Set(prev).add(item.id));
      if (!autoScan) return null;

      await startLibraryScan();
      await refreshLibrary();

      // 读取最新媒体库列表匹配刚导入的影片
      const latestItems = (await window.prismApi?.library.getItems()) || [];
      const norm = normalizeChinese(item.title);
      const hit =
        latestItems.find((li) => {
          const n = normalizeChinese(li.title);
          return n === norm || (n.length >= 2 && (norm.includes(n) || n.includes(norm)));
        }) || null;
      return hit;
    },
    [refreshLibrary, startLibraryScan]
  );

  // 卡片级「真·一键导入」：点击即转存到默认目录 + 自动扫描入库
  const handleQuickImport = async (item: SheetResourceItem) => {
    if (!window.prismApi || quickBusyMap[item.id]) return;

    const acc = accounts[item.provider];
    if (!acc.loggedIn) {
      showToast(
        `请先扫码绑定${item.provider === 'quark' ? '夸克' : '百度'}网盘账号（只需登录一次）`,
        'info'
      );
      const logged = await handleLoginProvider(item.provider);
      if (!logged?.loggedIn) return;
    }

    setQuickBusyMap((prev) => ({ ...prev, [item.id]: '正在导入网盘…' }));
    try {
      const res = await window.prismApi.cloud.transfer({
        provider: item.provider,
        shareUrl: item.shareUrl,
        passcode: item.passcode,
        title: item.title,
      });

      if (!res.ok) {
        showToast(res.message, 'warning');
        if (res.needLogin) {
          await refreshAccounts();
        }
        return;
      }

      setQuickBusyMap((prev) => ({ ...prev, [item.id]: '正在扫描入库…' }));
      const matched = await handlePostTransfer(item, true);
      if (matched) {
        showToast(`《${matched.title}》已导入并入库，点击即可观看！`, 'success');
      } else {
        showToast(`${res.message}，扫描已完成`, 'success');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : '导入网盘失败', 'warning');
    } finally {
      setQuickBusyMap((prev) => {
        const next = { ...prev };
        delete next[item.id];
        return next;
      });
    }
  };

  const handleSaveSheetUrl = async () => {
    const trimmed = sheetUrlDraft.trim();
    if (!trimmed) return;
    await updateSettings({ resourceSheetUrl: trimmed });
    setShowSheetUrlEditor(false);
    await handleSyncCatalog(trimmed);
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden bg-[#0C0D11]">
      {/* 顶部控制栏 */}
      <div className="shrink-0 px-6 pt-5 pb-3.5 border-b border-white/[0.06] bg-[#0F1117]/90 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <div className="w-8 h-8 rounded-xl bg-sky-500/15 text-sky-400 flex items-center justify-center shrink-0">
                <Database className="w-4 h-4" />
              </div>
              <h1 className="text-base font-semibold text-white tracking-tight truncate">
                {catalog?.title || '免费分享电影合集资源表'}
              </h1>
              <span className="px-2 py-0.5 rounded-full bg-white/[0.06] text-[11px] text-zinc-300 tabular-nums">
                {catalog ? `${catalog.items.length.toLocaleString()} 部资源` : '本地直连解析'}
              </span>
              <button
                onClick={() => {
                  setSheetUrlDraft(settings.resourceSheetUrl || '');
                  setShowSheetUrlEditor((v) => !v);
                }}
                title="更换腾讯文档资源表链接"
                className="h-6 px-2 rounded-lg bg-white/[0.04] hover:bg-white/[0.1] text-[11px] text-zinc-400 hover:text-zinc-200 flex items-center gap-1"
              >
                <Link2 className="w-3 h-3" />
                数据源
              </button>
            </div>
            <p className="text-[11px] text-zinc-500 mt-1">
              全本地原生渲染 · 选好电影点击「一键导入」直存个人网盘并自动扫描海报墙（上次同步：
              {formatSyncTime(catalog?.updatedAt)}）
            </p>
          </div>

          {/* 右侧：网盘绑定状态 + 同步 & 扫描按钮 */}
          <div className="flex flex-wrap items-center gap-2">
            {/* 夸克网盘绑定状态胶囊 */}
            <div className="h-8 px-2.5 rounded-xl bg-white/[0.04] border border-white/[0.07] flex items-center gap-2 text-xs">
              <span
                className={`w-2 h-2 rounded-full ${
                  accounts.quark.loggedIn ? 'bg-violet-400' : 'bg-zinc-600'
                }`}
              />
              <span className="text-zinc-300">
                夸克：{accounts.quark.loggedIn ? accounts.quark.nickname || '已绑定' : '未绑定'}
              </span>
              {accounts.quark.loggedIn ? (
                <button
                  onClick={() => void handleLogoutProvider('quark')}
                  title="解绑夸克账号"
                  className="text-zinc-500 hover:text-rose-300"
                >
                  <LogOut className="w-3.5 h-3.5" />
                </button>
              ) : (
                <button
                  onClick={() => void handleLoginProvider('quark')}
                  disabled={loggingProvider === 'quark'}
                  className="text-violet-300 hover:text-violet-200 font-medium flex items-center gap-1"
                >
                  {loggingProvider === 'quark' ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <LogIn className="w-3 h-3" />
                  )}
                  绑定
                </button>
              )}
            </div>

            {/* 百度网盘绑定状态胶囊 */}
            <div className="h-8 px-2.5 rounded-xl bg-white/[0.04] border border-white/[0.07] flex items-center gap-2 text-xs">
              <span
                className={`w-2 h-2 rounded-full ${
                  accounts.baidu.loggedIn ? 'bg-blue-400' : 'bg-zinc-600'
                }`}
              />
              <span className="text-zinc-300">
                百度：{accounts.baidu.loggedIn ? accounts.baidu.nickname || '已绑定' : '未绑定'}
              </span>
              {accounts.baidu.loggedIn ? (
                <button
                  onClick={() => void handleLogoutProvider('baidu')}
                  title="解绑百度账号"
                  className="text-zinc-500 hover:text-rose-300"
                >
                  <LogOut className="w-3.5 h-3.5" />
                </button>
              ) : (
                <button
                  onClick={() => void handleLoginProvider('baidu')}
                  disabled={loggingProvider === 'baidu'}
                  className="text-blue-300 hover:text-blue-200 font-medium flex items-center gap-1"
                >
                  {loggingProvider === 'baidu' ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <LogIn className="w-3 h-3" />
                  )}
                  绑定
                </button>
              )}
            </div>

            <button
              onClick={() => void handleSyncCatalog()}
              disabled={syncProgress?.running}
              className="h-8 px-3 rounded-xl bg-white/[0.07] hover:bg-white/[0.13] disabled:opacity-50 text-xs text-zinc-100 flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncProgress?.running ? 'animate-spin' : ''}`} />
              {syncProgress?.running ? '同步中…' : '刷新片单'}
            </button>

            <button
              onClick={() => void startLibraryScan()}
              disabled={scanProgress?.running}
              className="h-8 px-3.5 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-xs font-medium text-white flex items-center gap-1.5"
            >
              {scanProgress?.running ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              {scanProgress?.running ? '扫描中…' : '扫描入库'}
            </button>
          </div>
        </div>

        {/* 可展开的腾讯文档 URL 编辑条 */}
        {showSheetUrlEditor && (
          <div className="p-3 rounded-xl bg-white/[0.04] border border-white/[0.08] flex flex-wrap items-center gap-2">
            <span className="text-xs text-zinc-400 shrink-0">腾讯文档表格地址：</span>
            <input
              type="text"
              value={sheetUrlDraft}
              onChange={(e) => setSheetUrlDraft(e.target.value)}
              placeholder="https://docs.qq.com/sheet/..."
              className="flex-1 min-w-[240px] h-8 px-3 rounded-lg bg-black/30 border border-white/10 text-xs text-zinc-100 focus:outline-none focus:border-sky-400/50"
            />
            <button
              onClick={() => void handleSaveSheetUrl()}
              className="h-8 px-3 rounded-lg bg-sky-500 hover:bg-sky-400 text-xs font-medium text-white"
            >
              保存并同步
            </button>
            <button
              onClick={() => setShowSheetUrlEditor(false)}
              className="h-8 w-8 rounded-lg hover:bg-white/10 text-zinc-400 flex items-center justify-center"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* 同步实时进度条 */}
        {syncProgress?.running && (
          <div className="px-3.5 py-2.5 rounded-xl bg-sky-500/10 border border-sky-400/25 flex items-center justify-between gap-3 text-xs text-sky-200">
            <div className="flex items-center gap-2 min-w-0">
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              <span className="truncate">{syncProgress.message}</span>
            </div>
            <span className="text-[11px] text-sky-300 tabular-nums shrink-0">
              已解析 {syncProgress.discoveredItems} 部
            </span>
          </div>
        )}

        {/* 搜索 + 网盘过滤 + 分类胶囊 */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[220px] max-w-md">
            <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="毫秒级本地搜索片名、年份、4K、蓝光原盘…"
              className="w-full h-8 pl-8 pr-7 rounded-xl bg-white/[0.05] border border-white/[0.08] text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-sky-400/50"
            />
            {keyword && (
              <button
                onClick={() => setKeyword('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-200"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-1 p-0.5 rounded-xl bg-white/[0.04] border border-white/[0.07] text-xs">
            {(
              [
                { id: 'all', label: '全部网盘' },
                { id: 'quark', label: '夸克' },
                { id: 'baidu', label: '百度' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                onClick={() => setProviderFilter(opt.id)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors ${
                  providerFilter === opt.id
                    ? opt.id === 'quark'
                      ? 'bg-violet-500 text-white'
                      : opt.id === 'baidu'
                      ? 'bg-blue-500 text-white'
                      : 'bg-sky-500 text-white'
                    : 'text-zinc-400 hover:text-zinc-100'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <label className="flex items-center gap-1.5 px-2.5 h-8 rounded-xl bg-white/[0.04] border border-white/[0.07] text-[11px] text-zinc-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={onlyNotInLibrary}
              onChange={(e) => setOnlyNotInLibrary(e.target.checked)}
              className="accent-sky-500"
            />
            仅看未入库
          </label>

          <span className="text-[11px] text-zinc-500 ml-auto tabular-nums">
            匹配 {filteredItems.length.toLocaleString()} 条
          </span>
        </div>

        {/* 工作表分类横向胶囊 */}
        {catalog && catalog.tabs.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            <button
              onClick={() => setActiveTabId('all')}
              className={`h-7 px-3 rounded-full text-[11px] font-medium shrink-0 border transition-colors ${
                activeTabId === 'all'
                  ? 'bg-sky-500/20 border-sky-400/45 text-sky-200'
                  : 'bg-white/[0.03] border-white/[0.06] text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.07]'
              }`}
            >
              全部 ({catalog.items.length})
            </button>
            {catalog.tabs.map((tab) => {
              const active = activeTabId === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveTabId(tab.id)}
                  className={`h-7 px-3 rounded-full text-[11px] shrink-0 border transition-colors ${
                    active
                      ? 'bg-sky-500/20 border-sky-400/45 text-sky-200 font-medium'
                      : 'bg-white/[0.03] border-white/[0.06] text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.07]'
                  }`}
                >
                  {tab.name}{' '}
                  <span className="opacity-65 tabular-nums">({tab.count})</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* 资源卡片主区域 */}
      <div className="flex-1 overflow-y-auto px-6 py-5">
        {loadingInit ? (
          <div className="h-64 flex flex-col items-center justify-center gap-3 text-zinc-400 text-xs">
            <Loader2 className="w-6 h-6 animate-spin text-sky-400" />
            正在读取本地资源库…
          </div>
        ) : !catalog || catalog.items.length === 0 ? (
          <div className="h-72 flex flex-col items-center justify-center gap-3 text-center">
            <div className="w-12 h-12 rounded-2xl bg-sky-500/15 text-sky-400 flex items-center justify-center">
              <Film className="w-6 h-6" />
            </div>
            <div className="text-sm font-medium text-zinc-200">
              {syncProgress?.running ? '正在首次解析腾讯文档电影资源表…' : '暂无缓存的资源数据'}
            </div>
            <p className="text-xs text-zinc-500 max-w-md">
              {syncProgress?.message || '点击下方按钮直接从腾讯文档拉取全部影视清单到本地'}
            </p>
            {!syncProgress?.running && (
              <button
                onClick={() => void handleSyncCatalog()}
                className="h-9 px-4 rounded-xl bg-sky-500 hover:bg-sky-400 text-xs font-medium text-white flex items-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                立即同步资源表
              </button>
            )}
          </div>
        ) : visibleItems.length === 0 ? (
          <div className="h-64 flex flex-col items-center justify-center gap-2 text-zinc-500 text-xs">
            <Search className="w-7 h-7 opacity-40" />
            没有匹配「{keyword}」的影视资源，试试缩短关键词或切换分类
          </div>
        ) : (
          <div className="space-y-5 pb-8">
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              {visibleItems.map((item) => {
                const isQuark = item.provider === 'quark';
                const libMatch = findLibraryMatch(item);
                const busyText = quickBusyMap[item.id];
                const justImported = importedIds.has(item.id);

                return (
                  <div
                    key={item.id}
                    className="group rounded-2xl cinema-card p-4 flex flex-col justify-between gap-3 hover:border-white/15 transition-all"
                  >
                    <div className="space-y-2">
                      {/* 第一行：网盘徽章 + 分类 + 已入库状态 */}
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border shrink-0 ${
                              isQuark
                                ? 'bg-violet-500/20 text-violet-200 border-violet-400/35'
                                : 'bg-blue-500/20 text-blue-200 border-blue-400/35'
                            }`}
                          >
                            {isQuark ? '夸克' : '百度'}
                          </span>
                          <span className="text-[11px] text-zinc-500 truncate">
                            {item.sheetName}
                          </span>
                        </div>

                        {libMatch ? (
                          <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-[10px] text-emerald-300 flex items-center gap-1 shrink-0">
                            <CheckCircle2 className="w-3 h-3" />
                            已在海报墙
                          </span>
                        ) : justImported ? (
                          <span className="px-2 py-0.5 rounded-full bg-sky-500/15 border border-sky-400/30 text-[10px] text-sky-300 shrink-0">
                            已导入网盘
                          </span>
                        ) : null}
                      </div>

                      {/* 第二行：片名 */}
                      <div>
                        <h3
                          className="text-sm font-semibold text-zinc-100 leading-snug line-clamp-2 group-hover:text-white"
                          title={item.rawTitle}
                        >
                          {item.title}
                        </h3>
                        {item.note && (
                          <p className="text-[11px] text-amber-300/80 mt-0.5">{item.note}</p>
                        )}
                      </div>

                      {/* 第三行：年份 + 规格标签 + 提取码 */}
                      <div className="flex flex-wrap items-center gap-1.5">
                        {item.year && (
                          <span className="px-1.5 py-0.5 rounded bg-white/[0.06] text-[10px] text-zinc-300 tabular-nums">
                            {item.year}
                          </span>
                        )}
                        {item.tags.map((tag) => (
                          <span
                            key={tag}
                            className="px-1.5 py-0.5 rounded bg-sky-500/12 border border-sky-400/20 text-[10px] text-sky-200"
                          >
                            {tag}
                          </span>
                        ))}
                        {item.passcode && (
                          <span className="px-1.5 py-0.5 rounded bg-amber-500/10 text-[10px] text-amber-200/90 font-mono">
                            码:{item.passcode}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* 底部操作按钮组 */}
                    <div className="flex items-center gap-2 pt-2 border-t border-white/[0.05]">
                      {libMatch ? (
                        <button
                          onClick={() => openLibraryDetail(libMatch)}
                          className="flex-1 h-8 px-3 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/35 text-xs font-medium text-emerald-200 flex items-center justify-center gap-1.5 transition-colors"
                        >
                          <Play className="w-3.5 h-3.5 fill-current" />
                          立即观看
                        </button>
                      ) : (
                        <button
                          onClick={() => void handleQuickImport(item)}
                          disabled={Boolean(busyText)}
                          className="flex-1 h-8 px-3 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-60 text-xs font-medium text-white flex items-center justify-center gap-1.5 transition-colors shadow-sm"
                        >
                          {busyText ? (
                            <>
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              {busyText}
                            </>
                          ) : (
                            <>
                              <CloudDownload className="w-3.5 h-3.5" />
                              一键导入网盘
                            </>
                          )}
                        </button>
                      )}

                      <button
                        onClick={() => setModalItem(item)}
                        title="查看分享文件明细或指定保存目录"
                        className="h-8 px-2.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.11] text-[11px] text-zinc-300 flex items-center gap-1 shrink-0 transition-colors"
                      >
                        <SlidersHorizontal className="w-3.5 h-3.5" />
                        选文件
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* 增量分页加载更多 */}
            {visibleCount < filteredItems.length && (
              <div className="flex items-center justify-center gap-3 pt-2">
                <button
                  onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
                  className="h-9 px-5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-xs text-zinc-200 font-medium"
                >
                  加载更多（已显示 {visibleItems.length} / {filteredItems.length}）
                </button>
                <button
                  onClick={() => navigate('/')}
                  className="h-9 px-4 rounded-xl bg-white/[0.03] hover:bg-white/[0.08] text-xs text-zinc-400 flex items-center gap-1.5"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  返回海报墙
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* 原生文件明细 & 选目录导入弹窗 */}
      {modalItem && (
        <CloudTransferModal
          item={modalItem}
          account={accounts[modalItem.provider]}
          matchedLibraryItem={findLibraryMatch(modalItem)}
          onClose={() => setModalItem(null)}
          onLogin={() => handleLoginProvider(modalItem.provider)}
          onSaveDefaultDir={(dirId, dirPath) =>
            handleSaveDefaultDir(modalItem.provider, dirId, dirPath)
          }
          onTransferComplete={handlePostTransfer}
          onOpenLibraryItem={(lib) => openLibraryDetail(lib)}
        />
      )}
    </div>
  );
};
