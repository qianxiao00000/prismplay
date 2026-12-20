import React, { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CheckCircle2,
  Cloud,
  CloudDownload,
  Copy,
  ExternalLink,
  Film,
  FolderOpen,
  Globe,
  LayoutGrid,
  Link2,
  List,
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
  OnlinePanSearchItem,
  OnlinePanSearchResult,
  ResourceCatalogData,
  ResourceSyncProgress,
  SheetResourceItem,
} from '@/types/media';
import { normalizeChinese } from '@/utils/chinese';
import {
  formatVariantBadge,
  groupCatalogItems,
  GroupedResource,
  QualityQuickFilter,
  RESOURCE_CATEGORIES,
  ResourceCategoryKey,
  ResourceSortMode,
  searchGroupedResources,
  splitHighlightParts,
} from '@/utils/resourceSearch';
import { CloudTransferModal } from '@/components/CloudTransferModal';

const PAGE_SIZE = 50;

function formatSyncTime(ts?: number): string {
  if (!ts) return '未同步';
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const HighlightText: React.FC<{ text: string; keyword: string }> = ({ text, keyword }) => {
  const parts = useMemo(() => splitHighlightParts(text, keyword), [text, keyword]);
  return (
    <>
      {parts.map((p, idx) =>
        p.matched ? (
          <mark
            key={idx}
            className="bg-sky-500/30 text-sky-100 rounded px-0.5 font-semibold"
          >
            {p.text}
          </mark>
        ) : (
          <React.Fragment key={idx}>{p.text}</React.Fragment>
        )
      )}
    </>
  );
};

export const ResourceCatalog: React.FC = () => {
  const navigate = useNavigate();
  const {
    settings,
    updateSettings,
    libraryItems,
    scanProgress,
    startLibraryScan,
    scanTargetedImport,
    refreshLibrary,
    openLibraryDetail,
    showToast,
  } = useApp();

  const searchInputRef = useRef<HTMLInputElement>(null);

  const [catalog, setCatalog] = useState<ResourceCatalogData | null>(null);
  const [syncProgress, setSyncProgress] = useState<ResourceSyncProgress | null>(null);
  const [loadingInit, setLoadingInit] = useState(true);

  // 网盘账号状态与精简管理浮窗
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
  const [showAccountModal, setShowAccountModal] = useState(false);

  // 双模式：本地腾讯文档片单 vs 全盘搜（quanpan.xyz 实时在线）
  const [catalogMode, setCatalogMode] = useState<'local' | 'online'>('local');
  const [onlineSearching, setOnlineSearching] = useState(false);
  const [onlineVideoOnly, setOnlineVideoOnly] = useState(true);
  const [onlineProviderTab, setOnlineProviderTab] = useState<'all' | 'quark' | 'baidu' | 'others'>('all');
  const [onlineResult, setOnlineResult] = useState<OnlinePanSearchResult | null>(null);

  // 分类、筛选、搜索、排序与视图模式
  const [category, setCategory] = useState<ResourceCategoryKey>('all');
  const [providerFilter, setProviderFilter] = useState<'all' | CloudProvider>('all');
  const [qualityFilter, setQualityFilter] = useState<QualityQuickFilter>('all');
  const [onlyNotInLibrary, setOnlyNotInLibrary] = useState(false);
  const [scopeSearchToCategory, setScopeSearchToCategory] = useState(false);
  const [sortMode, setSortMode] = useState<ResourceSortMode>('default');
  const [viewMode, setViewMode] = useState<'list' | 'grid'>('list');

  const [keyword, setKeyword] = useState('');
  const deferredKeyword = useDeferredValue(keyword);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  // 每个聚合片目当前选中的版本 ID（默认按画质 + 已绑定网盘智能优选）
  const [selectedVariantMap, setSelectedVariantMap] = useState<Record<string, string>>({});

  // 一键导入状态
  const [quickBusyMap, setQuickBusyMap] = useState<Record<string, string>>({});
  const [importedIds, setImportedIds] = useState<Set<string>>(new Set());

  // 选文件/目录弹窗 & 数据源编辑弹窗
  const [modalItem, setModalItem] = useState<SheetResourceItem | null>(null);
  const [showSheetUrlModal, setShowSheetUrlModal] = useState(false);
  const [sheetUrlDraft, setSheetUrlDraft] = useState(settings.resourceSheetUrl || '');

  // 本页快捷键：按 / 或 Ctrl+F 聚焦搜索框
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      } else if (!inInput && e.key === '/') {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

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
          `已同步「${next.title}」：共 ${next.items.length.toLocaleString()} 条片源`,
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

  // 一次建索引：把几千行原始表格数据聚合成“一片一条 + 多版本/多网盘”
  const groupedResources = useMemo(
    () => groupCatalogItems(catalog?.items || []),
    [catalog?.items]
  );

  // 统计各清爽大类的去重影片数（自动响应网盘筛选）
  const categoryCounts = useMemo(() => {
    const counts: Record<ResourceCategoryKey, number> = {
      all: 0,
      movie: 0,
      tv: 0,
      us_tv: 0,
      asia_tv: 0,
      anime: 0,
      doc: 0,
      variety: 0,
      kids: 0,
      other: 0,
    };
    for (const g of groupedResources) {
      if (providerFilter !== 'all' && !g.providers.includes(providerFilter)) continue;
      counts.all += 1;
      counts[g.category] += 1;
    }
    return counts;
  }, [groupedResources, providerFilter]);

  // 本地海报墙归一化索引（瞬间判断是否已入库）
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
        if (n2 && !exactMap.has(n2)) exactMap.set(n2, item);
      }
    }
    return { exactMap, list };
  }, [libraryItems]);

  const findLibraryMatch = useCallback(
    (title: string): LibraryItemWithEpisodes | null => {
      const norm = normalizeChinese(title);
      if (!norm || norm.length < 2) return null;
      const exact = libraryIndex.exactMap.get(norm);
      if (exact) return exact;
      for (const entry of libraryIndex.list) {
        if (entry.norm.length >= 2 && (norm.includes(entry.norm) || entry.norm.includes(norm))) {
          return entry.item;
        }
      }
      return null;
    },
    [libraryIndex]
  );

  // 毫秒级多关键词相关性搜索 + 过滤 + 排序
  const filteredGroups = useMemo(
    () =>
      searchGroupedResources(groupedResources, {
        category,
        provider: providerFilter,
        quality: qualityFilter,
        onlyNotInLibrary,
        keyword: deferredKeyword,
        scopeSearchToCategory,
        sortMode,
        isInLibrary: (g) => Boolean(findLibraryMatch(g.title)),
      }),
    [
      groupedResources,
      category,
      providerFilter,
      qualityFilter,
      onlyNotInLibrary,
      deferredKeyword,
      scopeSearchToCategory,
      sortMode,
      findLibraryMatch,
    ]
  );

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [category, providerFilter, qualityFilter, onlyNotInLibrary, deferredKeyword, scopeSearchToCategory, sortMode]);

  const visibleGroups = useMemo(
    () => filteredGroups.slice(0, visibleCount),
    [filteredGroups, visibleCount]
  );

  // 智能挑选当前分组展示/导入的默认版本（遵循当前网盘筛选 > 已登录网盘 > 最高画质）
  const resolveActiveVariant = useCallback(
    (group: GroupedResource): SheetResourceItem => {
      const manualId = selectedVariantMap[group.id];
      if (manualId) {
        const hit = group.variants.find((v) => v.id === manualId);
        if (hit && (providerFilter === 'all' || hit.provider === providerFilter)) {
          return hit;
        }
      }
      const candidates =
        providerFilter === 'all'
          ? group.variants
          : group.variants.filter((v) => v.provider === providerFilter);
      const pool = candidates.length > 0 ? candidates : group.variants;
      const loggedPreferred = pool.find((v) => accounts[v.provider]?.loggedIn);
      return loggedPreferred || pool[0];
    },
    [selectedVariantMap, providerFilter, accounts]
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
      await updateSettings({ quarkDefaultDirId: dirId, quarkDefaultDirPath: cleanPath });
    } else {
      await updateSettings({ baiduDefaultDirPath: cleanPath });
    }
    await refreshAccounts();
    showToast(`已将默认保存目录设为「${cleanPath}」`, 'success');
  };

  const handlePostTransfer = useCallback(
    async (
      item: SheetResourceItem,
      autoScan: boolean,
      targetDirPath?: string
    ): Promise<LibraryItemWithEpisodes | null> => {
      setImportedIds((prev) => new Set(prev).add(item.id));
      if (!autoScan) return null;

      // 仅针对本次保存目录强刷 Alist 缓存并增量扫描入库，1~3 秒完成并自动同步更新首页海报墙
      await scanTargetedImport({
        provider: item.provider,
        targetDirPath:
          targetDirPath ||
          (item.provider === 'quark'
            ? accounts.quark.defaultDirPath
            : accounts.baidu.defaultDirPath) ||
          '/PrismPlay',
        expectedTitle: item.title,
      });
      await refreshLibrary();

      const latestItems = (await window.prismApi?.library.getItems()) || [];
      const norm = normalizeChinese(item.title);
      return (
        latestItems.find((li) => {
          const n = normalizeChinese(li.title);
          return n === norm || (n.length >= 2 && (norm.includes(n) || n.includes(norm)));
        }) || null
      );
    },
    [accounts.baidu.defaultDirPath, accounts.quark.defaultDirPath, refreshLibrary, scanTargetedImport]
  );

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

    setQuickBusyMap((prev) => ({ ...prev, [item.id]: '导入中…' }));
    try {
      const res = await window.prismApi.cloud.transfer({
        provider: item.provider,
        shareUrl: item.shareUrl,
        passcode: item.passcode,
        title: item.title,
      });

      if (!res.ok) {
        showToast(res.message, 'warning');
        if (res.needLogin) await refreshAccounts();
        return;
      }

      setQuickBusyMap((prev) => ({ ...prev, [item.id]: '自动入库…' }));
      const matched = await handlePostTransfer(item, true, res.targetDirPath);
      if (matched) {
        showToast(`《${matched.title}》已自动入库并更新至首页海报墙！`, 'success');
      } else {
        showToast(`${res.message}，目标目录已刷新并同步首页`, 'success');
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
    setShowSheetUrlModal(false);
    await handleSyncCatalog(trimmed);
  };

  // 调用全盘搜索（quanpan.xyz）原生在线搜索
  const handleRunOnlineSearch = useCallback(
    async (overrideKw?: string, refresh = false) => {
      const kw = (overrideKw ?? keyword).trim();
      if (!kw || !window.prismApi) {
        if (!kw) showToast('请输入片名后按回车搜索全网盘', 'info');
        return;
      }
      setCatalogMode('online');
      setOnlineSearching(true);
      try {
        const res = await window.prismApi.resources.searchOnline(kw, {
          videoOnly: onlineVideoOnly,
          refresh,
        });
        setOnlineResult(res);
        if (!res.ok) {
          showToast(res.message || '全盘搜索失败，请稍后重试', 'warning');
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : '全盘搜索失败', 'warning');
      } finally {
        setOnlineSearching(false);
      }
    },
    [keyword, onlineVideoOnly, showToast]
  );

  const onlineFilteredItems = useMemo(() => {
    const list = onlineResult?.items || [];
    return list.filter((item) => {
      if (onlineProviderTab === 'quark') return item.provider === 'quark';
      if (onlineProviderTab === 'baidu') return item.provider === 'baidu';
      if (onlineProviderTab === 'others') return item.provider !== 'quark' && item.provider !== 'baidu';
      return true;
    });
  }, [onlineResult, onlineProviderTab]);

  const toSheetResourceItem = (o: OnlinePanSearchItem): SheetResourceItem => ({
    id: o.id,
    sheetId: 'quanpan_online',
    sheetName: `全盘搜 · ${o.providerLabel}`,
    rowIndex: 0,
    rawTitle: o.rawNote || o.title,
    title: o.title,
    year: o.year,
    tags: o.tags,
    provider: o.provider === 'baidu' ? 'baidu' : 'quark',
    shareUrl: o.shareUrl,
    passcode: o.passcode,
  });

  const isSearching = deferredKeyword.trim().length > 0;
  const boundCount = (accounts.quark.loggedIn ? 1 : 0) + (accounts.baidu.loggedIn ? 1 : 0);

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden bg-[#0C0D11]">
      {/* 极简单行顶部搜索与工具栏 */}
      <header className="shrink-0 h-14 px-5 border-b border-white/[0.06] bg-[#0F1117]/95 flex items-center gap-3">
        {/* 模式切换胶囊：本地片单 / 全盘搜（quanpan.xyz） */}
        <div className="flex items-center p-0.5 rounded-xl bg-white/[0.05] border border-white/[0.08] shrink-0">
          <button
            onClick={() => setCatalogMode('local')}
            className={`h-8 px-3 rounded-lg text-xs font-medium transition-colors ${
              catalogMode === 'local'
                ? 'bg-sky-500 text-white shadow-sm'
                : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            本地片单
          </button>
          <button
            onClick={() => {
              setCatalogMode('online');
              if (keyword.trim() && (!onlineResult || onlineResult.keyword !== keyword.trim())) {
                void handleRunOnlineSearch(keyword);
              }
            }}
            className={`h-8 px-3 rounded-lg text-xs font-medium flex items-center gap-1 transition-colors ${
              catalogMode === 'online'
                ? 'bg-sky-500 text-white shadow-sm'
                : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            <Globe className="w-3.5 h-3.5" />
            全盘搜
          </button>
        </div>

        {/* 搜索核心框 */}
        <div className="relative flex-1 max-w-xl flex items-center gap-1.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={searchInputRef}
              type="text"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && catalogMode === 'online') {
                  void handleRunOnlineSearch();
                }
              }}
              placeholder={
                catalogMode === 'online'
                  ? '输入任意影片名按回车，实时聚合搜索全网盘（quanpan.xyz）…'
                  : '搜索本地片单（支持多词如：破地狱 蓝光 / 唐探 4K）…'
              }
              className="w-full h-9 pl-10 pr-12 rounded-xl bg-white/[0.06] border border-white/[0.09] text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-sky-400/60 focus:bg-white/[0.08] transition-colors"
            />
            {keyword ? (
              <button
                onClick={() => {
                  setKeyword('');
                  searchInputRef.current?.focus();
                }}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md hover:bg-white/10 text-zinc-400 hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            ) : (
              <kbd className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 px-1.5 py-0.5 rounded bg-white/[0.06] border border-white/[0.08] text-[10px] text-zinc-500 font-mono">
                /
              </kbd>
            )}
          </div>

          {catalogMode === 'online' && (
            <button
              onClick={() => void handleRunOnlineSearch()}
              disabled={onlineSearching || !keyword.trim()}
              className="h-9 px-3.5 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-xs font-medium text-white flex items-center gap-1.5 shrink-0"
            >
              {onlineSearching ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Search className="w-3.5 h-3.5" />
              )}
              搜全网
            </button>
          )}
        </div>

        {/* 右侧精简动作区 */}
        <div className="flex items-center gap-2 ml-auto shrink-0">
          <button
            onClick={() => setShowAccountModal(true)}
            className="h-9 px-3 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-xs text-zinc-200 flex items-center gap-2 transition-colors"
            title="管理夸克 / 百度网盘绑定账号与默认保存目录"
          >
            <Cloud className="w-3.5 h-3.5 text-sky-400" />
            <span className="hidden sm:inline">
              {boundCount === 2
                ? '夸克 · 百度已绑'
                : accounts.quark.loggedIn
                ? '夸克已绑'
                : accounts.baidu.loggedIn
                ? '百度已绑'
                : '绑定网盘'}
            </span>
            <span className="flex items-center gap-1">
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  accounts.quark.loggedIn ? 'bg-violet-400' : 'bg-zinc-600'
                }`}
              />
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  accounts.baidu.loggedIn ? 'bg-blue-400' : 'bg-zinc-600'
                }`}
              />
            </span>
          </button>

          <button
            onClick={() => void handleSyncCatalog()}
            disabled={syncProgress?.running}
            title={`刷新片单资源表（上次同步：${formatSyncTime(catalog?.updatedAt)}）`}
            className="h-9 px-3 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] disabled:opacity-50 text-xs text-zinc-200 flex items-center gap-1.5 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncProgress?.running ? 'animate-spin text-sky-400' : ''}`} />
            <span className="hidden md:inline">{syncProgress?.running ? '同步中' : '同步'}</span>
          </button>

          <button
            onClick={() => void startLibraryScan()}
            disabled={scanProgress?.running}
            className="h-9 px-3.5 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-xs font-medium text-white flex items-center gap-1.5 transition-colors shadow-sm"
          >
            {scanProgress?.running ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" />
            )}
            <span>{scanProgress?.running ? '扫描中…' : '扫描入库'}</span>
          </button>
        </div>
      </header>

      {/* 同步进度细条 */}
      {syncProgress?.running && (
        <div className="shrink-0 px-5 py-1.5 bg-sky-500/12 border-b border-sky-400/20 flex items-center justify-between text-[11px] text-sky-200">
          <span className="flex items-center gap-2 truncate">
            <Loader2 className="w-3 h-3 animate-spin shrink-0" />
            {syncProgress.message}
          </span>
          <span className="tabular-nums shrink-0">已解析 {syncProgress.discoveredItems} 条</span>
        </div>
      )}

      {/* 主体：全盘搜（在线模式）或 本地片单双栏 */}
      {catalogMode === 'online' ? (
        <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
          {/* 在线全盘搜子筛选条 */}
          <div className="shrink-0 px-5 py-2.5 border-b border-white/[0.06] bg-[#0E1016]/85 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-1.5 flex-wrap">
              {(
                [
                  { id: 'all', label: '全部网盘', count: onlineResult?.items.length || 0 },
                  {
                    id: 'quark',
                    label: '夸克网盘',
                    count: onlineResult?.countsByProvider?.quark || 0,
                  },
                  {
                    id: 'baidu',
                    label: '百度网盘',
                    count: onlineResult?.countsByProvider?.baidu || 0,
                  },
                  {
                    id: 'others',
                    label: '其他网盘',
                    count: Object.entries(onlineResult?.countsByProvider || {})
                      .filter(([k]) => k !== 'quark' && k !== 'baidu')
                      .reduce((s, [, v]) => s + v, 0),
                  },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  onClick={() => setOnlineProviderTab(t.id)}
                  className={`h-7 px-3 rounded-lg text-[11px] font-medium transition-colors flex items-center gap-1.5 ${
                    onlineProviderTab === t.id
                      ? t.id === 'quark'
                        ? 'bg-violet-500 text-white'
                        : t.id === 'baidu'
                        ? 'bg-blue-500 text-white'
                        : 'bg-sky-500 text-white'
                      : 'bg-white/[0.04] text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  <span>{t.label}</span>
                  {onlineResult && (
                    <span className="opacity-75 tabular-nums">{t.count}</span>
                  )}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-3">
              <label className="flex items-center gap-1.5 text-[11px] text-zinc-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={onlineVideoOnly}
                  onChange={(e) => {
                    const next = e.target.checked;
                    setOnlineVideoOnly(next);
                    if (keyword.trim()) {
                      void window.prismApi?.resources
                        .searchOnline(keyword.trim(), { videoOnly: next })
                        .then((r) => setOnlineResult(r));
                    }
                  }}
                  className="accent-sky-500"
                />
                仅看影视（自动过滤电子书/文档）
              </label>

              {onlineResult && (
                <button
                  onClick={() => void handleRunOnlineSearch(onlineResult.keyword, true)}
                  disabled={onlineSearching}
                  className="h-7 px-2.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.11] text-[11px] text-zinc-300 flex items-center gap-1"
                >
                  <RefreshCw className={`w-3 h-3 ${onlineSearching ? 'animate-spin' : ''}`} />
                  强制刷新
                </button>
              )}
            </div>
          </div>

          {/* 全盘搜结果列表 */}
          <div className="flex-1 overflow-y-auto px-5 py-4">
            {onlineSearching ? (
              <div className="h-64 flex flex-col items-center justify-center gap-3 text-xs text-zinc-400">
                <Loader2 className="w-6 h-6 animate-spin text-sky-400" />
                正在聚合检索全网盘资源（quanpan.xyz）…
              </div>
            ) : !onlineResult ? (
              <div className="h-72 flex flex-col items-center justify-center gap-3 text-center">
                <div className="w-12 h-12 rounded-2xl bg-sky-500/15 text-sky-400 flex items-center justify-center">
                  <Globe className="w-6 h-6" />
                </div>
                <div className="text-sm font-semibold text-zinc-100">
                  全盘实时搜片（由 quanpan.xyz 聚合驱动）
                </div>
                <p className="text-xs text-zinc-500 max-w-md leading-relaxed">
                  在上方输入任意电影、剧集或纪录片名称按回车，即可直接搜出夸克、百度等全网盘资源，选中后一键导入你的个人网盘并自动扫描观看。
                </p>
                <div className="flex flex-wrap items-center justify-center gap-1.5 pt-1">
                  {['了不起的盖茨比', '星际穿越 4K', '破地狱', '沙丘2', '奥本海默'].map((sample) => (
                    <button
                      key={sample}
                      onClick={() => {
                        setKeyword(sample);
                        void handleRunOnlineSearch(sample);
                      }}
                      className="px-3 py-1 rounded-full bg-white/[0.05] hover:bg-sky-500/20 border border-white/[0.08] text-[11px] text-zinc-300 hover:text-sky-200 transition-colors"
                    >
                      {sample}
                    </button>
                  ))}
                </div>
              </div>
            ) : !onlineResult.ok ? (
              <div className="h-64 flex flex-col items-center justify-center gap-3 text-center px-6">
                <div className="w-11 h-11 rounded-2xl bg-amber-500/15 text-amber-400 flex items-center justify-center">
                  <Globe className="w-5 h-5" />
                </div>
                <div className="text-sm font-medium text-zinc-200">全盘搜索暂时不可用</div>
                <p className="text-xs text-zinc-400 max-w-md leading-relaxed">
                  {onlineResult.message || '请求失败，请检查网络连接后重试'}
                </p>
                <div className="flex items-center gap-2 pt-1">
                  <button
                    onClick={() => void handleRunOnlineSearch(onlineResult.keyword || keyword, true)}
                    className="h-8 px-3.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-xs font-medium text-white flex items-center gap-1.5"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    重试搜索
                  </button>
                  <button
                    onClick={() =>
                      void window.prismApi?.updater.openReleases('https://quanpan.xyz/')
                    }
                    className="h-8 px-3.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-xs text-zinc-200 flex items-center gap-1.5"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    打开 quanpan.xyz
                  </button>
                </div>
              </div>
            ) : onlineFilteredItems.length === 0 ? (
              <div className="h-64 flex flex-col items-center justify-center gap-2 text-xs text-zinc-400">
                <Search className="w-7 h-7 opacity-35" />
                <div>当前网盘分类下暂无匹配的影视结果</div>
                {onlineVideoOnly && (
                  <button
                    onClick={() => {
                      setOnlineVideoOnly(false);
                      void window.prismApi?.resources
                        .searchOnline(onlineResult.keyword, { videoOnly: false })
                        .then((r) => setOnlineResult(r));
                    }}
                    className="h-7 px-3 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] text-zinc-200 mt-1"
                  >
                    关闭「仅看影视」查看全部结果
                  </button>
                )}
              </div>
            ) : (
              <div className="divide-y divide-white/[0.05] rounded-2xl border border-white/[0.06] bg-white/[0.015] overflow-hidden mb-8">
                {onlineFilteredItems.map((item) => {
                  const isQuark = item.provider === 'quark';
                  const isBaidu = item.provider === 'baidu';
                  const sheetProxy = item.canDirectTransfer ? toSheetResourceItem(item) : null;
                  const busyText = quickBusyMap[item.id];
                  const justImported = importedIds.has(item.id);

                  return (
                    <div
                      key={item.id}
                      className="px-4 py-3 hover:bg-white/[0.035] transition-colors flex flex-col lg:flex-row lg:items-center justify-between gap-2.5"
                    >
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border shrink-0 ${
                              isQuark
                                ? 'bg-violet-500/20 text-violet-200 border-violet-400/35'
                                : isBaidu
                                ? 'bg-blue-500/20 text-blue-200 border-blue-400/35'
                                : 'bg-white/[0.06] text-zinc-300 border-white/10'
                            }`}
                          >
                            {item.providerLabel}
                          </span>
                          <span className="text-[13px] font-medium text-zinc-100 leading-snug break-all">
                            <HighlightText text={item.title} keyword={onlineResult.keyword} />
                          </span>
                          {justImported && (
                            <span className="px-2 py-0.5 rounded-full bg-sky-500/15 border border-sky-400/30 text-[10px] text-sky-300 shrink-0">
                              已导入网盘
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 flex-wrap text-[10px]">
                          {item.year && (
                            <span className="px-1.5 py-0.5 rounded bg-white/[0.06] text-zinc-300 tabular-nums">
                              {item.year}
                            </span>
                          )}
                          {item.tags.map((tag) => (
                            <span
                              key={tag}
                              className="px-1.5 py-0.5 rounded bg-sky-500/12 border border-sky-400/20 text-sky-200"
                            >
                              {tag}
                            </span>
                          ))}
                          {item.passcode && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-200 font-mono">
                              提取码: {item.passcode}
                            </span>
                          )}
                          {item.updatedAt && (
                            <span className="text-zinc-500">
                              更新: {item.updatedAt.slice(0, 10)}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {sheetProxy ? (
                          <>
                            <button
                              onClick={() => void handleQuickImport(sheetProxy)}
                              disabled={Boolean(busyText)}
                              className="h-8 px-3.5 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-60 text-xs font-medium text-white flex items-center gap-1.5 shadow-sm"
                            >
                              {busyText ? (
                                <>
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  {busyText}
                                </>
                              ) : (
                                <>
                                  <CloudDownload className="w-3.5 h-3.5" />
                                  一键导入
                                </>
                              )}
                            </button>
                            <button
                              onClick={() => setModalItem(sheetProxy)}
                              className="h-8 px-2.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.11] text-[11px] text-zinc-300 flex items-center gap-1"
                            >
                              <SlidersHorizontal className="w-3.5 h-3.5" />
                              选文件
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              onClick={() => {
                                const text = item.passcode
                                  ? `${item.shareUrl} 提取码: ${item.passcode}`
                                  : item.shareUrl;
                                void navigator.clipboard.writeText(text);
                                showToast('已复制分享链接到剪贴板', 'success');
                              }}
                              className="h-8 px-3 rounded-xl bg-white/[0.07] hover:bg-white/[0.13] text-xs text-zinc-200 flex items-center gap-1"
                            >
                              <Copy className="w-3.5 h-3.5" />
                              复制链接
                            </button>
                            <button
                              onClick={() =>
                                void window.prismApi?.updater.openReleases(item.shareUrl)
                              }
                              className="h-8 px-2.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.11] text-[11px] text-zinc-300 flex items-center gap-1"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                              打开
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      ) : (
      /* 主双栏主体：左侧清爽分类筛选栏 + 右侧高密度片目列表 */
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* 左侧导航与快速过滤栏 */}
        <aside className="w-44 shrink-0 border-r border-white/[0.06] bg-[#0E1016]/80 flex flex-col justify-between p-3 overflow-y-auto select-none">
          <div className="space-y-4">
            {/* 内容分类 */}
            <div className="space-y-0.5">
              <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                内容分类
              </div>
              {RESOURCE_CATEGORIES.map((cat) => {
                const count = categoryCounts[cat.key];
                if (cat.key !== 'all' && count === 0 && catalog) return null;
                const active = category === cat.key && (!isSearching || scopeSearchToCategory);
                return (
                  <button
                    key={cat.key}
                    onClick={() => setCategory(cat.key)}
                    className={`w-full px-2.5 py-1.5 rounded-lg text-xs flex items-center justify-between transition-colors ${
                      active
                        ? 'bg-sky-500/18 text-sky-200 font-medium'
                        : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.05]'
                    }`}
                  >
                    <span className="truncate">{cat.label}</span>
                    <span className="text-[10px] tabular-nums opacity-65">{count}</span>
                  </button>
                );
              })}
            </div>

            {/* 网盘来源（正交筛选，不再与分类冲突） */}
            <div className="space-y-1.5 pt-2 border-t border-white/[0.06]">
              <div className="px-2 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                网盘来源
              </div>
              <div className="grid grid-cols-3 gap-1">
                {(
                  [
                    { id: 'all', label: '全部' },
                    { id: 'quark', label: '夸克' },
                    { id: 'baidu', label: '百度' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    onClick={() => setProviderFilter(opt.id)}
                    className={`py-1.5 rounded-lg text-[11px] font-medium transition-colors ${
                      providerFilter === opt.id
                        ? opt.id === 'quark'
                          ? 'bg-violet-500/80 text-white'
                          : opt.id === 'baidu'
                          ? 'bg-blue-500/80 text-white'
                          : 'bg-sky-500 text-white'
                        : 'bg-white/[0.04] text-zinc-400 hover:text-zinc-100'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* 画质与入库状态快筛 */}
            <div className="space-y-1.5 pt-2 border-t border-white/[0.06]">
              <div className="px-2 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                快速筛选
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { id: 'all', label: '全部画质' },
                    { id: '4k', label: '4K 超清' },
                    { id: 'bluray', label: '蓝光原盘' },
                    { id: 'recent', label: '2024+' },
                  ] as const
                ).map((q) => (
                  <button
                    key={q.id}
                    onClick={() => setQualityFilter(q.id)}
                    className={`px-2 py-1 rounded-lg text-[11px] border transition-colors ${
                      qualityFilter === q.id
                        ? 'bg-sky-500/20 border-sky-400/45 text-sky-200 font-medium'
                        : 'bg-white/[0.03] border-white/[0.06] text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {q.label}
                  </button>
                ))}
              </div>

              <label className="flex items-center justify-between px-2 py-1.5 rounded-lg hover:bg-white/[0.04] text-[11px] text-zinc-300 cursor-pointer">
                <span>仅看未入库</span>
                <input
                  type="checkbox"
                  checked={onlyNotInLibrary}
                  onChange={(e) => setOnlyNotInLibrary(e.target.checked)}
                  className="accent-sky-500"
                />
              </label>
            </div>
          </div>

          {/* 底部数据源信息小入口 */}
          <div className="pt-3 mt-3 border-t border-white/[0.06] space-y-1.5">
            <button
              onClick={() => {
                setSheetUrlDraft(settings.resourceSheetUrl || '');
                setShowSheetUrlModal(true);
              }}
              className="w-full px-2 py-1.5 rounded-lg hover:bg-white/[0.06] text-[11px] text-zinc-400 hover:text-zinc-200 flex items-center gap-1.5 transition-colors"
            >
              <Link2 className="w-3 h-3 shrink-0" />
              <span className="truncate">{catalog?.title || '更换片单源'}</span>
            </button>
            <div className="px-2 text-[10px] text-zinc-600 tabular-nums">
              已聚合并去重 {groupedResources.length.toLocaleString()} 部
            </div>
          </div>
        </aside>

        {/* 右侧片目主内容区 */}
        <section className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
          {/* 轻量子状态条：结果统计 + 全局搜索范围切换 + 排序 + 视图切换 */}
          <div className="shrink-0 px-5 py-2.5 border-b border-white/[0.05] flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              {isSearching ? (
                <>
                  <span className="text-zinc-200 font-medium truncate">
                    搜索「<span className="text-sky-300">{deferredKeyword.trim()}</span>」共找到{' '}
                    <span className="tabular-nums text-white">{filteredGroups.length}</span> 部
                  </span>
                  {category !== 'all' && (
                    <button
                      onClick={() => setScopeSearchToCategory((v) => !v)}
                      className="px-2 py-0.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-[10px] text-zinc-300 shrink-0"
                    >
                      {scopeSearchToCategory
                        ? `仅限「${RESOURCE_CATEGORIES.find((c) => c.key === category)?.label}」· 点此全局搜`
                        : '已跨全部分类搜索'}
                    </button>
                  )}
                </>
              ) : (
                <span className="text-zinc-300 font-medium">
                  {RESOURCE_CATEGORIES.find((c) => c.key === category)?.label}
                  <span className="text-zinc-500 ml-2 font-normal tabular-nums">
                    {filteredGroups.length.toLocaleString()} 部影片
                  </span>
                </span>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {!isSearching && (
                <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-white/[0.04] border border-white/[0.06] text-[11px]">
                  {(
                    [
                      { id: 'default', label: '推荐' },
                      { id: 'quality', label: '画质优先' },
                      { id: 'year', label: '年份最新' },
                    ] as const
                  ).map((s) => (
                    <button
                      key={s.id}
                      onClick={() => setSortMode(s.id)}
                      className={`px-2 py-1 rounded-md transition-colors ${
                        sortMode === s.id
                          ? 'bg-white/12 text-white font-medium'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              )}

              <div className="flex items-center p-0.5 rounded-lg bg-white/[0.04] border border-white/[0.06]">
                <button
                  onClick={() => setViewMode('list')}
                  title="高密度列表视图"
                  className={`w-7 h-6 rounded-md flex items-center justify-center ${
                    viewMode === 'list' ? 'bg-white/15 text-white' : 'text-zinc-500 hover:text-zinc-200'
                  }`}
                >
                  <List className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => setViewMode('grid')}
                  title="卡片视图"
                  className={`w-7 h-6 rounded-md flex items-center justify-center ${
                    viewMode === 'grid' ? 'bg-white/15 text-white' : 'text-zinc-500 hover:text-zinc-200'
                  }`}
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>

          {/* 列表/卡片滚动区 */}
          <div className="flex-1 overflow-y-auto px-5 py-3.5">
            {loadingInit ? (
              <div className="h-64 flex flex-col items-center justify-center gap-3 text-zinc-400 text-xs">
                <Loader2 className="w-6 h-6 animate-spin text-sky-400" />
                正在加载本地影视资源库…
              </div>
            ) : !catalog || catalog.items.length === 0 ? (
              <div className="h-72 flex flex-col items-center justify-center gap-3 text-center">
                <div className="w-12 h-12 rounded-2xl bg-sky-500/15 text-sky-400 flex items-center justify-center">
                  <Film className="w-6 h-6" />
                </div>
                <div className="text-sm font-medium text-zinc-200">
                  {syncProgress?.running ? '正在首次解析腾讯文档电影资源表…' : '暂无本地资源缓存'}
                </div>
                <p className="text-xs text-zinc-500 max-w-md">
                  {syncProgress?.message || '点击下方按钮原生拉取数千部电影资源到本地'}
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
            ) : visibleGroups.length === 0 ? (
              <div className="h-64 flex flex-col items-center justify-center gap-2.5 text-zinc-400 text-xs">
                <Search className="w-7 h-7 opacity-35" />
                <div>
                  没有找到匹配的资源
                  {keyword ? `（关键词：${keyword}）` : ''}
                </div>
                <div className="flex items-center gap-2 pt-1">
                  {(providerFilter !== 'all' || qualityFilter !== 'all' || onlyNotInLibrary) && (
                    <button
                      onClick={() => {
                        setProviderFilter('all');
                        setQualityFilter('all');
                        setOnlyNotInLibrary(false);
                      }}
                      className="h-7 px-3 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] text-zinc-200"
                    >
                      重置左侧筛选
                    </button>
                  )}
                  {keyword && (
                    <>
                      <button
                        onClick={() => void handleRunOnlineSearch(keyword)}
                        className="h-7 px-3 rounded-lg bg-sky-500 hover:bg-sky-400 text-white font-medium flex items-center gap-1"
                      >
                        <Globe className="w-3 h-3" />
                        去全盘搜搜索「{keyword.trim()}」
                      </button>
                      <button
                        onClick={() => setKeyword('')}
                        className="h-7 px-3 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] text-zinc-200"
                      >
                        清空搜索词
                      </button>
                    </>
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-4 pb-8">
                {viewMode === 'list' ? (
                  /* 高密度影院风紧凑列表（同片多版本聚合，一屏展示 12+ 部电影） */
                  <div className="divide-y divide-white/[0.05] rounded-2xl border border-white/[0.06] bg-white/[0.015] overflow-hidden">
                    {visibleGroups.map((group) => {
                      const activeVar = resolveActiveVariant(group);
                      const libMatch = findLibraryMatch(group.title);
                      const busyText = quickBusyMap[activeVar.id];
                      const justImported = importedIds.has(activeVar.id);
                      const displayVariants =
                        providerFilter === 'all'
                          ? group.variants
                          : group.variants.filter((v) => v.provider === providerFilter);

                      return (
                        <div
                          key={group.id}
                          className="px-4 py-3 hover:bg-white/[0.035] transition-colors flex flex-col lg:flex-row lg:items-center justify-between gap-2.5"
                        >
                          {/* 左侧：片名 + 年份 + 分类 + 已入库标记 + 版本胶囊 */}
                          <div className="min-w-0 flex-1 space-y-1.5">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-[13px] font-semibold text-zinc-100 leading-snug">
                                <HighlightText text={group.title} keyword={deferredKeyword} />
                              </span>
                              {group.year && (
                                <span className="text-[11px] text-zinc-500 tabular-nums">
                                  {group.year}
                                </span>
                              )}
                              <span className="px-1.5 py-0.5 rounded bg-white/[0.05] text-[10px] text-zinc-400">
                                {group.categoryLabel}
                              </span>
                              {libMatch && (
                                <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-[10px] text-emerald-300 flex items-center gap-1">
                                  <CheckCircle2 className="w-2.5 h-2.5" />
                                  已在海报墙
                                </span>
                              )}
                              {!libMatch && justImported && (
                                <span className="px-2 py-0.5 rounded-full bg-sky-500/15 border border-sky-400/30 text-[10px] text-sky-300">
                                  已导入
                                </span>
                              )}
                            </div>

                            {/* 同片多版本/网盘源切换胶囊 */}
                            <div className="flex items-center gap-1.5 flex-wrap">
                              {displayVariants.slice(0, 6).map((variant) => {
                                const isSel = variant.id === activeVar.id;
                                const isQ = variant.provider === 'quark';
                                return (
                                  <button
                                    key={variant.id}
                                    onClick={() =>
                                      setSelectedVariantMap((prev) => ({
                                        ...prev,
                                        [group.id]: variant.id,
                                      }))
                                    }
                                    title={variant.rawTitle}
                                    className={`h-6 px-2 rounded-md text-[10px] border transition-colors flex items-center gap-1 ${
                                      isSel
                                        ? isQ
                                          ? 'bg-violet-500/25 border-violet-400/50 text-violet-100 font-medium'
                                          : 'bg-blue-500/25 border-blue-400/50 text-blue-100 font-medium'
                                        : 'bg-white/[0.03] border-white/[0.07] text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.07]'
                                    }`}
                                  >
                                    <span>{formatVariantBadge(variant)}</span>
                                    {variant.passcode && (
                                      <span className="font-mono opacity-75">
                                        · {variant.passcode}
                                      </span>
                                    )}
                                  </button>
                                );
                              })}
                              {activeVar.note && (
                                <span className="text-[10px] text-amber-300/80 ml-1">
                                  {activeVar.note}
                                </span>
                              )}
                            </div>
                          </div>

                          {/* 右侧：干净利落的操作按钮 */}
                          <div className="flex items-center gap-1.5 shrink-0">
                            {libMatch ? (
                              <button
                                onClick={() => openLibraryDetail(libMatch)}
                                className="h-8 px-3.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/35 text-xs font-medium text-emerald-200 flex items-center gap-1.5 transition-colors"
                              >
                                <Play className="w-3.5 h-3.5 fill-current" />
                                立即观看
                              </button>
                            ) : (
                              <button
                                onClick={() => void handleQuickImport(activeVar)}
                                disabled={Boolean(busyText)}
                                className="h-8 px-3.5 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-60 text-xs font-medium text-white flex items-center gap-1.5 transition-colors shadow-sm"
                              >
                                {busyText ? (
                                  <>
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                    {busyText}
                                  </>
                                ) : (
                                  <>
                                    <CloudDownload className="w-3.5 h-3.5" />
                                    一键导入
                                  </>
                                )}
                              </button>
                            )}

                            <button
                              onClick={() => setModalItem(activeVar)}
                              title="查看分享文件明细或指定保存目录"
                              className="h-8 px-2.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.11] text-[11px] text-zinc-300 flex items-center gap-1 transition-colors"
                            >
                              <SlidersHorizontal className="w-3.5 h-3.5" />
                              选文件
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  /* 双列精致卡片视图 */
                  <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
                    {visibleGroups.map((group) => {
                      const activeVar = resolveActiveVariant(group);
                      const libMatch = findLibraryMatch(group.title);
                      const busyText = quickBusyMap[activeVar.id];
                      const displayVariants =
                        providerFilter === 'all'
                          ? group.variants
                          : group.variants.filter((v) => v.provider === providerFilter);

                      return (
                        <div
                          key={group.id}
                          className="rounded-2xl cinema-card p-4 flex flex-col justify-between gap-3 hover:border-white/15 transition-colors"
                        >
                          <div className="space-y-2">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <h3 className="text-sm font-semibold text-zinc-100 leading-snug">
                                  <HighlightText text={group.title} keyword={deferredKeyword} />
                                </h3>
                                <div className="flex items-center gap-1.5 mt-1 text-[11px] text-zinc-500">
                                  <span>{group.categoryLabel}</span>
                                  {group.year && <span>· {group.year}</span>}
                                  <span>· {displayVariants.length} 个可用源</span>
                                </div>
                              </div>
                              {libMatch && (
                                <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-[10px] text-emerald-300 shrink-0">
                                  已入库
                                </span>
                              )}
                            </div>

                            <div className="flex flex-wrap gap-1.5">
                              {displayVariants.slice(0, 6).map((variant) => {
                                const isSel = variant.id === activeVar.id;
                                const isQ = variant.provider === 'quark';
                                return (
                                  <button
                                    key={variant.id}
                                    onClick={() =>
                                      setSelectedVariantMap((prev) => ({
                                        ...prev,
                                        [group.id]: variant.id,
                                      }))
                                    }
                                    title={variant.rawTitle}
                                    className={`h-6 px-2 rounded-md text-[10px] border transition-colors ${
                                      isSel
                                        ? isQ
                                          ? 'bg-violet-500/25 border-violet-400/50 text-violet-100 font-medium'
                                          : 'bg-blue-500/25 border-blue-400/50 text-blue-100 font-medium'
                                        : 'bg-white/[0.03] border-white/[0.07] text-zinc-400 hover:text-zinc-200'
                                    }`}
                                  >
                                    {formatVariantBadge(variant)}
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          <div className="flex items-center gap-2 pt-2 border-t border-white/[0.05]">
                            {libMatch ? (
                              <button
                                onClick={() => openLibraryDetail(libMatch)}
                                className="flex-1 h-8 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/35 text-xs font-medium text-emerald-200 flex items-center justify-center gap-1.5"
                              >
                                <Play className="w-3.5 h-3.5 fill-current" />
                                立即观看
                              </button>
                            ) : (
                              <button
                                onClick={() => void handleQuickImport(activeVar)}
                                disabled={Boolean(busyText)}
                                className="flex-1 h-8 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-60 text-xs font-medium text-white flex items-center justify-center gap-1.5"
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
                              onClick={() => setModalItem(activeVar)}
                              className="h-8 px-3 rounded-xl bg-white/[0.05] hover:bg-white/[0.11] text-[11px] text-zinc-300 flex items-center gap-1"
                            >
                              <SlidersHorizontal className="w-3.5 h-3.5" />
                              选文件
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {visibleCount < filteredGroups.length && (
                  <div className="flex items-center justify-center gap-3 pt-2">
                    <button
                      onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
                      className="h-9 px-5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-xs text-zinc-200 font-medium"
                    >
                      加载更多（已显示 {visibleGroups.length} / {filteredGroups.length} 部）
                    </button>
                    <button
                      onClick={() => navigate('/')}
                      className="h-9 px-4 rounded-xl bg-white/[0.03] hover:bg-white/[0.08] text-xs text-zinc-400 flex items-center gap-1.5"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      前往海报墙
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </section>
      </div>
      )}

      {/* 网盘账号绑定与默认导入目录管理弹窗 */}
      {showAccountModal && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowAccountModal(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl glass-panel border border-white/10 p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">网盘账号绑定与导入目录</h3>
              <button
                onClick={() => setShowAccountModal(false)}
                className="w-7 h-7 rounded-lg hover:bg-white/10 text-zinc-400 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {(['quark', 'baidu'] as const).map((provider) => {
              const acc = accounts[provider];
              const isQ = provider === 'quark';
              return (
                <div
                  key={provider}
                  className="p-3.5 rounded-xl bg-white/[0.04] border border-white/[0.07] space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className={`w-2 h-2 rounded-full ${
                          acc.loggedIn
                            ? isQ
                              ? 'bg-violet-400'
                              : 'bg-blue-400'
                            : 'bg-zinc-600'
                        }`}
                      />
                      <span className="text-xs font-semibold text-zinc-100">
                        {isQ ? '夸克网盘' : '百度网盘'}
                      </span>
                      <span className="text-[11px] text-zinc-400">
                        {acc.loggedIn ? acc.nickname || '已登录' : '未绑定'}
                      </span>
                    </div>

                    {acc.loggedIn ? (
                      <button
                        onClick={() => void handleLogoutProvider(provider)}
                        className="h-7 px-2.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-[11px] text-rose-200 flex items-center gap-1"
                      >
                        <LogOut className="w-3 h-3" />
                        解绑
                      </button>
                    ) : (
                      <button
                        onClick={() => void handleLoginProvider(provider)}
                        disabled={loggingProvider === provider}
                        className="h-7 px-3 rounded-lg bg-sky-500 hover:bg-sky-400 text-[11px] font-medium text-white flex items-center gap-1 disabled:opacity-50"
                      >
                        {loggingProvider === provider ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <LogIn className="w-3 h-3" />
                        )}
                        扫码绑定
                      </button>
                    )}
                  </div>

                  <div className="text-[11px] text-zinc-500">
                    默认导入目录：
                    <span className="text-zinc-300 font-mono ml-1">{acc.defaultDirPath}</span>
                  </div>
                </div>
              );
            })}

            <p className="text-[11px] text-zinc-500 leading-relaxed">
              提示：首次扫码绑定后自动持久记住登录态，点击任意影片的「一键导入」即可直存上述默认目录并自动扫描海报墙；如需更改目录，可在任意影片点「选文件」中浏览网盘目录并设为默认。
            </p>
          </div>
        </div>
      )}

      {/* 更换腾讯文档数据源弹窗 */}
      {showSheetUrlModal && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowSheetUrlModal(false)}
        >
          <div
            className="w-full max-w-lg rounded-2xl glass-panel border border-white/10 p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">配置腾讯文档资源表地址</h3>
              <button
                onClick={() => setShowSheetUrlModal(false)}
                className="w-7 h-7 rounded-lg hover:bg-white/10 text-zinc-400 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              type="text"
              value={sheetUrlDraft}
              onChange={(e) => setSheetUrlDraft(e.target.value)}
              placeholder="https://docs.qq.com/sheet/..."
              className="w-full h-9 px-3 rounded-xl bg-white/[0.06] border border-white/10 text-xs text-zinc-100 focus:outline-none focus:border-sky-400/60"
            />
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setShowSheetUrlModal(false)}
                className="h-8 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs text-zinc-300"
              >
                取消
              </button>
              <button
                onClick={() => void handleSaveSheetUrl()}
                className="h-8 px-4 rounded-lg bg-sky-500 hover:bg-sky-400 text-xs font-medium text-white"
              >
                保存并重新同步
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 原生文件明细 & 选目录导入弹窗 */}
      {modalItem && (
        <CloudTransferModal
          item={modalItem}
          account={accounts[modalItem.provider]}
          matchedLibraryItem={findLibraryMatch(modalItem.title)}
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
