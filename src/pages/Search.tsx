import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { sites, type DirectoryResult } from '../../electron/shared/sites';
import {phoneticKey} from '@shared/searchPolicy';
import {SourceHub} from '@/components/SourceHub';
import { SubscriptionShelf } from '@/components/Subscriptions';

function VidHubShelf({ query }: { query: string }) {
  const [titles, setTitles] = useState<Array<{id:string; title:string; poster:string; category:string}>>([]);
  const [category, setCategory] = useState('');
  const [message, setMessage] = useState('正在读取 VidHub 首页…');
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    let active = true;
    window.prismApi!.app.vidHubTitles().then(rows => {
      if (active) { setTitles(rows); setMessage(''); }
    }).catch(() => { if (active) setMessage('首页片单暂不可用，可在网页完成验证后重试'); });
    return () => { active = false; };
  }, []);
  const matches = titles.filter(row => (!category || category === row.category) && row.title.toLowerCase().includes(query.toLowerCase()));
  const open = async (target: string) => {
    setMessage('');
    if (!await window.prismApi!.app.openSite(target).catch(() => false)) setMessage('VidHub 页面加载失败');
  };
  return <section className="mx-auto mb-4 max-w-6xl rounded-xl bg-white/[0.04] p-4 text-xs text-zinc-300">
    <div className="flex flex-wrap items-center gap-3">
      <strong className="text-white">VidHub 首页片单 · {matches.length}</strong>
      <select aria-label="影片分类" className="bg-zinc-800 rounded-lg p-1" value={category} onChange={e => setCategory(e.target.value)}>
        <option value="">全部分类</option>
        {[...new Set(titles.map(t => t.category))].map(c => <option key={c}>{c}</option>)}
      </select>
      {matches.length > 8 && <button onClick={() => setExpanded(v => !v)}>{expanded ? '收起' : '展开全部'}</button>}
      {query && <button className="text-sky-300" onClick={() => void open('vidhub-search:' + query)}>在 VidHub 搜全站 ↗</button>}
      <span role="status">{message || (!matches.length ? '首页没有匹配影片' : '点击片名查看站点详情')}</span>
    </div>
    <div className="mt-2 grid max-h-64 grid-cols-2 gap-2 overflow-auto md:grid-cols-4">
      {matches.slice(0, expanded ? matches.length : 8).map(({ id, title, poster }) =>
        <button key={id} title={title} className="truncate rounded-lg bg-white/5 p-2 text-left hover:bg-sky-500/20"
          onClick={() => void open('vidhub:' + id)}>
          {poster && <img src={poster} loading="lazy" referrerPolicy="no-referrer" alt="" className="inline-block mr-2 h-14 w-10 rounded object-cover" onError={e => e.currentTarget.hidden = true} />}
          {title}</button>)}
    </div>
  </section>;
}

function Directory({ query }: { query: string }) {
  const [data, setData] = useState<DirectoryResult>();
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState('');
  const [error, setError] = useState('');
  const load = async (refresh: boolean) => {
    if (busy || !window.prismApi?.app.directory) return;
    setBusy(true);
    setError('');
    try { setData(await window.prismApi.app.directory(refresh)); }
    catch { setError('目录读取失败，请重试'); }
    finally { setBusy(false); }
  };
  const items = data?.entries.filter(x =>
    [x.title, x.url, ...x.providers].join(' ').toLowerCase().includes(filter.toLowerCase().trim())
  ) || [];
  return <details className="mx-auto mb-5 max-w-6xl rounded-xl border border-white/10 p-4 text-xs text-zinc-300"
    onToggle={e => { if (e.currentTarget.open && !data) void load(false); }}>
    <summary className="cursor-pointer">影视站点目录 · 下次一定 + 硬核指南 {data && ' · ' + data.entries.length + ' 个入口'}</summary>
    <div className="my-3 flex flex-wrap items-center gap-3">
      <input className="rounded-lg bg-white/10 px-3 py-2" placeholder="筛选站名、域名或来源" value={filter} onChange={e => setFilter(e.target.value)} />
      <button disabled={busy} onClick={() => void load(true)}>{busy ? '更新中…' : '刷新目录'}</button>
      {query && <button onClick={async () => {
        try {
          await navigator.clipboard.writeText(query);
          setError('已复制片名，可在站内搜索框粘贴');
        } catch { setError('复制失败，请手动复制片名'); }
      }}>复制片名「{query}」</button>}
      <span className="text-zinc-400">第三方网站，点击后在独立窗口打开</span>
    </div>
    <p role="status" className="text-amber-300">{error || data?.errors.join(' · ')}</p>
    {data && !items.length && <p>没有匹配的站点</p>}
    <div className="grid max-h-72 grid-cols-2 gap-2 overflow-auto lg:grid-cols-4">
      {items.map(x => <button key={x.url} title={x.url} className="rounded-lg bg-white/5 p-3 text-left hover:bg-sky-500/20"
        onClick={async () => {
          setError('');
          if (!await window.prismApi!.app.openSite(x.url).catch(() => false)) setError(x.title + ' 加载失败');
        }}>
        <span className="block truncate text-white">{x.title}</span>
        <span className="block truncate text-zinc-400">{new URL(x.url).hostname}</span>
        <span className="text-sky-300">{x.providers.join(' / ')}</span>
      </button>)}
    </div>
  </details>;
}
import { useSearchParams } from 'react-router-dom';
import {
  CheckCircle2,
  ClipboardPaste,
  CloudDownload,
  Copy,
  ExternalLink,
  Film,
  Globe,
  Link2,
  Loader2,
  Play,
  RefreshCw,
  Search as SearchIcon,
  Sparkles,
  Star,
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
  SheetResourceItem,
} from '@/types/media';
import { fuzzyMatchChinese, normalizeChinese } from '@/utils/chinese';
import {
  formatVariantBadge,
  groupCatalogItems,
  searchGroupedResources,
  splitHighlightParts,
} from '@/utils/resourceSearch';

type SearchTab = 'feeds' | 'sites' | 'all' | 'library' | 'catalog' | 'online';

function extractShareLinkFromText(raw: string): {
  provider: CloudProvider;
  shareUrl: string;
  passcode?: string;
} | null {
  const text = (raw || '').trim();
  if (!text) return null;
  const quarkMatch = text.match(/https?:\/\/pan\.quark\.cn\/s\/[A-Za-z0-9_-]+(?:\?[^\s'"<>]*)?/i);
  const baiduMatch = text.match(/https?:\/\/pan\.baidu\.com\/s\/[A-Za-z0-9_-]+(?:\?[^\s'"<>]*)?/i);
  const url = quarkMatch?.[0] || baiduMatch?.[0];
  if (!url) return null;

  const provider: CloudProvider = quarkMatch ? 'quark' : 'baidu';
  let passcode: string | undefined;
  try {
    const parsed = new URL(url);
    passcode = parsed.searchParams.get('pwd') || undefined;
  } catch {
    // ignore
  }
  if (!passcode) {
    const pwdMatch = text.match(/(?:提取码|密码|pwd)\s*[:：=]?\s*([A-Za-z0-9]{4})/i);
    if (pwdMatch) passcode = pwdMatch[1];
  }
  return { provider, shareUrl: url, passcode };
}

const HighlightText: React.FC<{ text: string; keyword: string }> = ({ text, keyword }) => {
  const parts = useMemo(() => splitHighlightParts(text, keyword), [text, keyword]);
  return (
    <>
      {parts.map((p, i) =>
        p.matched ? (
          <mark key={i} className="bg-sky-500/28 text-sky-200 rounded px-0.5 font-semibold">
            {p.text}
          </mark>
        ) : (
          <React.Fragment key={i}>{p.text}</React.Fragment>
        )
      )}
    </>
  );
};

export const Search: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const urlQuery = (searchParams.get('q') || '').trim();

  const {
    settings,
    libraryItems,
    searchHistory,
    addSearchHistory,
    openLibraryDetail,
    scanTargetedImport,
    refreshLibrary,
    showToast,
  } = useApp();

  const inputRef = useRef<HTMLInputElement>(null);
  const [input, setInput] = useState(urlQuery);
  const [feeds,setFeeds]=useState<import('../../electron/services/subscriptions').SubscriptionResult[]>([]);
  const [catalogError,setCatalogError]=useState(false);
  const [catalogRetry,retryCatalog]=useState(0);
  const [activeTab, setActiveTab] = useState<SearchTab>('all');

  // 本地资源表（8,000+ 整理片单）
  const [catalog, setCatalog] = useState<ResourceCatalogData | null>(null);
  const [loadingCatalog, setLoadingCatalog] = useState(false);

  // 全盘搜（quanpan.xyz）实时搜索状态
  const [onlineSearching, setOnlineSearching] = useState(false);
  const [onlineResult, setOnlineResult] = useState<OnlinePanSearchResult | null>(null);
  const [onlineVideoOnly, setOnlineVideoOnly] = useState(true);

  // 网盘账号与一键导入状态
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
  const [busyMap, setBusyMap] = useState<Record<string, string>>({});
  const [importedIds, setImportedIds] = useState<Set<string>>(new Set());

  // 粘贴任意夸克/百度分享链接直存工具条
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [pasteImporting, setPasteImporting] = useState(false);

  // 同步外部路由参数 ?q= 到输入框
  useEffect(() => {
    setInput(urlQuery);
  }, [urlQuery]);

  // 初始化加载本地片单缓存与网盘绑定状态
  useEffect(() => {
    if (!window.prismApi) return;
    void (async () => {
      try {
        setCatalogError(false);
        void window.prismApi!.cloud.getAccountStatuses().then(acc=>{if(acc)setAccounts(acc)}).catch(()=>{});
        const cached=await window.prismApi!.resources.getCatalog();
        if (cached && cached.items.length > 0) {
          setCatalog(cached);
        } else {
          setLoadingCatalog(true);
          const synced = await window.prismApi!.resources.sync().catch(() => null);
          if (synced) setCatalog(synced); else setCatalogError(true);
          setLoadingCatalog(false);
        }
      } catch {
        setCatalogError(true);setLoadingCatalog(false);
      }
    })();
  }, [catalogRetry]);

  const query = (urlQuery || input).trim();

  // 触发全盘搜（quanpan.xyz）
  const requestNo = useRef(0);
  const runOnlineSearch = useCallback(
    async (kw: string, refresh = false, videoOnlyOverride?: boolean) => {
      const trimmed = kw.trim();
      if (!trimmed || !window.prismApi) return;
      const ticket = ++requestNo.current;
      setOnlineSearching(true);
      setOnlineResult(null);
      try {
        const res = await window.prismApi.resources.searchOnline(trimmed, {
          videoOnly: videoOnlyOverride ?? onlineVideoOnly,
          refresh,
        });
        if (ticket === requestNo.current) setOnlineResult(res);
      } catch (err) {
        if (ticket !== requestNo.current) return;
        setOnlineResult({
          ok: false,
          keyword: trimmed,
          total: 0,
          items: [],
          countsByProvider: {},
          message: err instanceof Error ? err.message : '全盘搜索请求失败',
        });
      } finally {
        if (ticket === requestNo.current) setOnlineSearching(false);
      }
    },
    [onlineVideoOnly]
  );

  // URL ?q= 变化时自动并行发起全盘搜
  const lastAutoOnlineKwRef = useRef('');
  useEffect(() => {
    if (!urlQuery) {
      requestNo.current++;
      setOnlineSearching(false);
      setOnlineResult(null);
      lastAutoOnlineKwRef.current = '';
    } else if (urlQuery !== lastAutoOnlineKwRef.current) {
      lastAutoOnlineKwRef.current = urlQuery;
      void runOnlineSearch(urlQuery, false);
    }
  }, [urlQuery, runOnlineSearch]);

  const handleSubmit = async (kw?: string) => {
    const target = (kw ?? input).trim();
    setInput(target);
    if (target) {
      setSearchParams({ q: target });
      if (target === urlQuery) void runOnlineSearch(target, false);
      await addSearchHistory(target);
    } else {
      setSearchParams({});
      setOnlineResult(null);
      lastAutoOnlineKwRef.current = '';
    }
  };

  const [phonetics,setPhonetics]=useState<Map<string,string>>(new Map());
  const needLatin=/[a-z]{2}/i.test(input+' '+query);
  useEffect(()=>{
    if(!needLatin)return;
    let stopped=false,timer=0;
    const keys=new Map<string,string>();
    const titles=[...new Set(libraryItems.flatMap(i=>[i.title,...(i.aliases||[])]))];
    void import('pinyin-pro').then(({pinyin})=>{
      let offset=0;
      const index=()=>{
        if(stopped)return;
        const stop=Math.min(offset+100,titles.length);
        for(;offset<stop;offset++){
          const name=titles[offset];
          if(/[\u3400-\u9fff]/.test(name))keys.set(name,phoneticKey(name,s=>pinyin(s,{toneType:'none',type:'array'})));
        }
        if(offset<titles.length)timer=window.setTimeout(index,0);
        else setPhonetics(keys);
      };
      index();
    }).catch(()=>{ /* direct matching remains available */ });
    return ()=>{stopped=true;clearTimeout(timer)};
  },[needLatin,libraryItems]);
  const suggestions=useMemo(()=>{
    const term=input.trim().toLowerCase();
    if(!term)return [];
    const names=new Set<string>();
    for(const name of [...searchHistory,...libraryItems.map(item=>item.title)]){
      if(name.toLowerCase()!==term && (name.toLowerCase().includes(term)||
        (term.length>=2&&phonetics.get(name)?.includes(term))))names.add(name);
      if(names.size===8)break;
    }
    return [...names];
  },[input,searchHistory,libraryItems,phonetics]);

  // 1. 海报墙已入库结果
  const libraryResults = useMemo(() => {
    if (!query) return [];
    return libraryItems.filter((item) => {
      const fields = [
        item.title,
        item.originalTitle || '',item.collection||'',...(item.aliases||[]),...(item.directors||[]),
        item.year || '',
        ...(item.genres || []),
        ...(item.cast || []).map((c) => c.name),
        ...item.episodes.map((ep) => ep.title),
      ];
      const parts=query.split(/\s+/).filter(Boolean);
      return parts.every(part=>/^(19|20)\d{2}$/.test(part)?part===item.year||part===item.title:fields.some(f=>fuzzyMatchChinese(f,part)||(part.length>=2&&phonetics.get(f)?.includes(part.toLowerCase()))));
    });
  }, [libraryItems, query,phonetics]);

  const groupedLibrary = useMemo(()=>{
    const map=new Map<string, typeof libraryResults>();
    for(const item of libraryResults){
      const id=item.tmdbId ? item.mediaType+':'+item.tmdbId : 'single:'+item.id;
      const versions=map.get(id)||[];
      versions.push(item);
      map.set(id,versions);
    }
    return Array.from(map.values());
  },[libraryResults]);
  const libraryNormIndex = useMemo(() => {
    const map = new Map<string, LibraryItemWithEpisodes>();
    for (const item of libraryItems) {
      const n = normalizeChinese(item.title);
      if (n) map.set(n, item);
    }
    return map;
  }, [libraryItems]);

  const findInLibrary = useCallback(
    (title: string): LibraryItemWithEpisodes | null => {
      const norm = normalizeChinese(title);
      if (!norm || norm.length < 2) return null;
      const exact = libraryNormIndex.get(norm);
      if (exact) return exact;
      for (const [k, v] of libraryNormIndex.entries()) {
        if (k.length >= 2 && (norm.includes(k) || k.includes(norm))) return v;
      }
      return null;
    },
    [libraryNormIndex]
  );

  // 2. 本地 8,000+ 整理片单资源库结果
  const groupedCatalog = useMemo(() => groupCatalogItems(catalog?.items || []), [catalog?.items]);

  const catalogResults = useMemo(() => {
    if (!query) return [];
    return searchGroupedResources(groupedCatalog, {
      category: 'all',
      provider: 'all',
      quality: 'all',
      onlyNotInLibrary: false,
      keyword: query,
      scopeSearchToCategory: false,
      sortMode: 'default',
      isInLibrary: (g) => Boolean(findInLibrary(g.title)),
    }).slice(0, 60);
  }, [groupedCatalog, query, findInLibrary]);

  // 3. 全盘搜结果
  const onlineItems = useMemo(() => onlineResult?.items || [], [onlineResult]);

  // 统一一键转存 + 秒级定向增量入库（自动更新首页海报墙）
  const handleQuickImport = async (payload: {
    id: string;
    provider: CloudProvider;
    shareUrl: string;
    passcode?: string;
    title: string;
  }) => {
    if (!window.prismApi || busyMap[payload.id]) return;

    const acc = accounts[payload.provider];
    if (!acc.loggedIn) {
      showToast(
        `请先扫码绑定${payload.provider === 'quark' ? '夸克' : '百度'}网盘账号`,
        'info'
      );
      const logged = await window.prismApi.cloud.login(payload.provider);
      setAccounts((prev) => ({ ...prev, [payload.provider]: logged }));
      if (!logged.loggedIn) return;
    }

    setBusyMap((prev) => ({ ...prev, [payload.id]: '转存中…' }));
    try {
      const res = await window.prismApi.cloud.transfer({
        provider: payload.provider,
        shareUrl: payload.shareUrl,
        passcode: payload.passcode,
        title: payload.title,
      });
      if (!res.ok) {
        showToast(res.message, 'warning');
        if (res.needLogin) {
          const fresh = await window.prismApi.cloud.getAccountStatuses();
          setAccounts(fresh);
        }
        return;
      }

      setImportedIds((prev) => new Set(prev).add(payload.id));
      setBusyMap((prev) => ({ ...prev, [payload.id]: '自动入库…' }));
      await scanTargetedImport({
        provider: payload.provider,
        targetDirPath: res.targetDirPath,
        expectedTitle: payload.title,
      });
      await refreshLibrary();
      showToast(`《${payload.title}》已转存并自动同步至首页海报墙！`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '导入网盘失败', 'warning');
    } finally {
      setBusyMap((prev) => {
        const next = { ...prev };
        delete next[payload.id];
        return next;
      });
    }
  };

  const handlePasteImport = async () => {
    const parsed = extractShareLinkFromText(pasteText);
    if (!parsed) {
      showToast('未识别到有效的夸克或百度网盘分享链接', 'warning');
      return;
    }
    setPasteImporting(true);
    try {
      await handleQuickImport({
        id: `paste_${Date.now()}`,
        provider: parsed.provider,
        shareUrl: parsed.shareUrl,
        passcode: parsed.passcode,
        title: query || '分享影片',
      });
      setPasteText('');
      setShowPasteBox(false);
    } finally {
      setPasteImporting(false);
    }
  };

  const pickBestVariant = (variants: SheetResourceItem[]): SheetResourceItem => {
    return variants.find((v) => accounts[v.provider]?.loggedIn) || variants[0];
  };



  return (
    <div className="search-screen flex-1 flex flex-col min-h-0 overflow-hidden bg-[#0C0D11]">
      {/* 顶部聚合搜索头 */}
      <div className="shrink-0 px-[var(--edge)] pt-6 pb-4 border-b border-white/[0.06] bg-[#0F1117]/90 space-y-3">
        <div className="max-w-6xl mx-auto space-y-4">
          <div className="flex items-center gap-2">
            <div className="flex-1 flex items-center h-11 px-4 rounded-2xl cinema-card focus-within:border-sky-400/60 transition-colors">
              <SearchIcon className="w-4 h-4 text-zinc-400 mr-3 shrink-0" />
              <input
                list="prism-search-suggestions"
                ref={inputRef}
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) void handleSubmit();
                }}
                placeholder="搜片名、拼音首字母、演员或年份，回车查询订阅与网盘"
                className="flex-1 bg-transparent text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
              />
              <datalist id="prism-search-suggestions">{suggestions.map(name=><option value={name} key={name}/>)}</datalist>
              {input && (
                <button
                  onClick={() => {
                    setInput('');
                    setSearchParams({});
                    setOnlineResult(null);
                    lastAutoOnlineKwRef.current = '';
                    inputRef.current?.focus();
                  }}
                  className="p-1 text-zinc-400 hover:text-zinc-200"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <button
              onClick={() => void handleSubmit()}
              disabled={!input.trim()}
              className="h-11 px-5 rounded-2xl bg-sky-500 hover:bg-sky-400 disabled:opacity-45 text-xs font-semibold text-white flex items-center gap-1.5 shrink-0 shadow-sm transition-colors"
            >
              {onlineSearching ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <SearchIcon className="w-4 h-4" />
              )}
              全站搜索
            </button>

            <button
              onClick={() => setShowPasteBox((v) => !v)}
              title="粘贴任意夸克/百度分享链接直接一键导入并自动更新首页"
              className={`h-11 px-3.5 rounded-2xl border text-xs font-medium flex items-center gap-1.5 shrink-0 transition-colors ${
                showPasteBox
                  ? 'bg-violet-500/25 border-violet-400/50 text-violet-100'
                  : 'bg-white/[0.05] hover:bg-white/[0.1] border-white/[0.08] text-zinc-200'
              }`}
            >
              <Link2 className="w-4 h-4 text-violet-300" />
              <span className="hidden md:inline">链接直存</span>
            </button>
          </div>

          {(!query || activeTab==='sites') && <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
            <span>站点浏览</span>
            {sites.map(([host, label]) => {
              return (
                <button key={host} type="button"
                  className="rounded-lg bg-white/5 px-2.5 py-1.5 text-zinc-200 hover:bg-sky-500/20"
                  title={host === 'libvio.host' ? '查看 LIBVIO 地址发布页' : host === 'vidhub.tv' ? '打开 VidHub 当前入口' : '打开 ' + host}
                  onClick={async () => {
                    if (!window.prismApi?.app.openSite) return showToast('请在新版桌面端打开站点', 'warning');
                    const ok = await window.prismApi.app.openSite(host).catch(() => false);
                    if (!ok) showToast(host + ' 无法加载，请稍后重试或核对网址', 'warning');
                  }}>
                  {host === 'libvio.host' ? 'LIBVIO 地址页' : label} ↗
                </button>
              );
            })}
          </div>}

          {/* 粘贴分享链接直存栏 */}
          {showPasteBox && (
            <div className="p-3 rounded-2xl bg-violet-500/10 border border-violet-400/30 flex flex-wrap items-center gap-2">
              <ClipboardPaste className="w-4 h-4 text-violet-300 shrink-0" />
              <input
                type="text"
                value={pasteText}
                onChange={(e) => setPasteText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handlePasteImport();
                }}
                placeholder="粘贴夸克或百度网盘分享链接（含提取码整段文本也可自动识别）…"
                className="flex-1 min-w-[220px] h-8 px-3 rounded-xl bg-black/40 border border-white/10 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-violet-400/60"
              />
              <button
                onClick={async () => {
                  try {
                    const clip = await navigator.clipboard.readText();
                    if (clip) setPasteText(clip);
                  } catch {
                    showToast('请直接使用 Ctrl+V 粘贴链接', 'info');
                  }
                }}
                className="h-8 px-3 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-xs text-zinc-200"
              >
                读取剪贴板
              </button>
              <button
                onClick={() => void handlePasteImport()}
                disabled={pasteImporting || !pasteText.trim()}
                className="h-8 px-4 rounded-xl bg-violet-500 hover:bg-violet-400 disabled:opacity-50 text-xs font-medium text-white flex items-center gap-1.5"
              >
                {pasteImporting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <CloudDownload className="w-3.5 h-3.5" />
                )}
                一键导入并更新首页
              </button>
            </div>
          )}

          {/* 搜索历史 + 分区切换 Tab */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            {query ? (
              <div className="flex flex-wrap items-center gap-1 py-1">
                {(
                  [
                    { id: 'all', label: '综合' }, {id:'feeds',label:'订阅'}, { id:'sites',label:'网站入口 ↗' },
                    { id: 'library', label: `媒体库 ${groupedLibrary.length}` },
                    { id: 'catalog', label: `资源库 ${catalogResults.length}` },
                    {
                      id: 'online',
                      label: onlineSearching
                        ? '全网盘检索中…'
                        : `全网盘 ${onlineItems.length}`,
                    },
                  ] as Array<{ id: SearchTab; label: string }>
                ).map((t) => (
                  <button
                    key={t.id}
                    onClick={() => setActiveTab(t.id)}
                    className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors ${
                      activeTab === t.id
                        ? 'bg-sky-500 text-white shadow-sm'
                        : 'text-zinc-400 hover:text-zinc-100'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <span className="text-zinc-500 mr-1">热门 / 最近：</span>
                {(searchHistory.length > 0
                  ? searchHistory.slice(0, 6)
                  : ['绿皮书', '星际穿越', '了不起的盖茨比', '变形金刚', '漫长的季节', '肖申克的救赎']
                ).map((kw) => (
                  <button
                    key={kw}
                    onClick={() => void handleSubmit(kw)}
                    className="px-2.5 py-1 rounded-full bg-white/[0.04] hover:bg-sky-500/20 hover:text-sky-200 text-zinc-300 border border-white/[0.06] transition-colors"
                  >
                    {kw}
                  </button>
                ))}
              </div>
            )}

            {query && (
              <div className="flex items-center gap-2 text-[11px] text-zinc-400">
                <label className="flex items-center gap-1 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={onlineVideoOnly}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setOnlineVideoOnly(next);
                      void runOnlineSearch(query, false, next);
                    }}
                    className="accent-sky-500"
                  />
                  全网盘仅看影视
                </label>
                <button
                  onClick={() =>
                    void window.prismApi?.updater.openReleases(
                      `https://quanpan.xyz/`
                    )
                  }
                  className="px-2.5 py-1 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] text-zinc-300 flex items-center gap-1"
                >
                  <ExternalLink className="w-3 h-3" />
                  打开 quanpan.xyz
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 结果滚动区 */}
      <div className="flex-1 overflow-y-auto px-[var(--edge)] py-6">
        {catalogError && (activeTab==='all'||activeTab==='catalog') && <button className="block mx-auto text-sm text-amber-300 mb-4" onClick={()=>retryCatalog(x=>x+1)}>资源库读取失败 · 单独重试</button>}
        {(activeTab==='all'||activeTab==='sites') && urlQuery && <SourceHub key={urlQuery} term={urlQuery} onlySites={activeTab==='sites'} library={libraryResults} feeds={feeds} catalog={catalogResults} online={onlineItems}/>}
        <div hidden={activeTab!=='all' && activeTab!=='feeds'}>
          <SubscriptionShelf key={urlQuery} query={urlQuery} onRows={setFeeds}/>
        </div>
        {!query && window.prismApi?.app.vidHubTitles && <VidHubShelf query={query} />}
        {!query && window.prismApi?.app.directory && <Directory query={query} />}
        {!query ? (
          <p className="text-center text-xs text-zinc-400 my-5">本地 {libraryItems.length} 部 · 资源库 {groupedCatalog.length.toLocaleString()} 条 · 网站结果在独立窗口打开</p>
        ) : (
          <div className="max-w-6xl mx-auto space-y-7 pb-10" hidden={activeTab==='sites'||activeTab==='feeds'}>
            {/* 区块 1：我的海报墙（已入库，秒播） */}
            {(activeTab === 'all' || activeTab === 'library') &&
              (libraryResults.length > 0 || activeTab === 'library') && (
                <section className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-zinc-100 flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                      媒体库
                      <span className="text-xs font-normal text-zinc-500">
                        {groupedLibrary.length} 部
                      </span>
                    </h2>
                  </div>

                  {libraryResults.length > 0 ? (
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4">
                      {groupedLibrary.map(([item,...others]) => (
                        <button
                          key={item.id} id={'library-'+item.id}
                          onClick={() => openLibraryDetail(item,[item,...others])}
                          className="group flex flex-col text-left focus:outline-none"
                        >
                          <div className="relative aspect-[2/3] w-full rounded-2xl overflow-hidden cinema-card group-hover:border-emerald-400/50 transition-all group-hover:-translate-y-1">
                            {item.posterUrl ? (
                              <img
                                src={item.posterUrl}
                                alt={item.title}
                                loading="lazy"
                                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                              />
                            ) : (
                              <div className="w-full h-full flex flex-col items-center justify-center gap-2 bg-zinc-900 p-3 text-center">
                                <Film className="w-7 h-7 text-zinc-600" />
                                <span className="text-xs text-zinc-400 line-clamp-2">
                                  {item.title}
                                </span>
                              </div>
                            )}
                            <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity bg-black/35">
                              <div className="w-10 h-10 rounded-full bg-white/95 text-zinc-950 flex items-center justify-center">
                                <Play className="w-4 h-4 fill-zinc-950 ml-0.5" />
                              </div>
                            </div>
                            {others.length>0 && <span className="absolute bottom-2 left-2 rounded bg-black/80 text-xs px-2 py-1">{others.length+1} 个版本</span>}
                            {item.rating && item.rating > 0 ? (
                              <span className="absolute top-2 right-2 px-1.5 py-0.5 rounded-md bg-black/65 text-[10px] font-semibold text-amber-300 flex items-center gap-0.5">
                                <Star className="w-2.5 h-2.5 fill-amber-400 text-amber-400" />
                                {item.rating.toFixed(1)}
                              </span>
                            ) : null}
                          </div>
                          <div className="mt-2 px-0.5">
                            <div className="text-[13px] font-medium text-zinc-100 truncate group-hover:text-emerald-300">
                              <HighlightText text={item.title} keyword={query} />
                            </div>
                            <div className="text-[11px] text-zinc-500 truncate mt-0.5">
                              {[item.year, item.mediaType === 'tv' ? `${item.episodes.length} 集` : '电影']
                                .filter(Boolean)
                                .join(' · ')}
                            </div>
                          </div>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div className="py-10 rounded-2xl cinema-card text-center text-xs text-zinc-500">
                      海报墙中暂未找到「{query}」，可直接从下方免费资源库一键导入
                    </div>
                  )}
                </section>
              )}

            {/* 区块 2：免费资源库（已清洗片名，一键转存并自动入库） */}
            {(activeTab === 'all' || activeTab === 'catalog') && (
              <section className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-zinc-100 flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-sky-400" />
                    免费资源库（一键转存网盘 · 秒同步首页）
                    <span className="text-xs font-normal text-zinc-500">
                      {loadingCatalog ? '加载片单中…' : `${catalogResults.length} 部匹配`}
                    </span>
                  </h2>
                </div>

                {loadingCatalog ? (
                  <div className="py-10 rounded-2xl cinema-card flex items-center justify-center gap-2 text-xs text-zinc-400">
                    <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
                    正在首次同步本地免费片单资源表…
                  </div>
                ) : catalogResults.length > 0 ? (
                  <div className="divide-y divide-white/[0.05] rounded-2xl border border-white/[0.07] bg-white/[0.02] overflow-hidden">
                    {catalogResults
                      .slice(0, activeTab === 'all' ? 18 : 60)
                      .map((group) => {
                        const best = pickBestVariant(group.variants);
                        const libMatch = findInLibrary(group.title);
                        const busyText = busyMap[best.id];
                        const justImported = importedIds.has(best.id);

                        return (
                          <div
                            key={group.id} id={'catalog-'+group.id}
                            className="px-4 py-3 hover:bg-white/[0.035] transition-colors flex flex-col md:flex-row md:items-center justify-between gap-2.5"
                          >
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-[13px] font-semibold text-zinc-100">
                                  <HighlightText text={group.title} keyword={query} />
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
                                  <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-[10px] text-emerald-300">
                                    已在海报墙
                                  </span>
                                )}
                                {!libMatch && justImported && (
                                  <span className="px-2 py-0.5 rounded-full bg-sky-500/15 border border-sky-400/30 text-[10px] text-sky-300">
                                    已导入
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-1.5 flex-wrap text-[10px]">
                                {group.variants.slice(0, 4).map((v) => (
                                  <span
                                    key={v.id}
                                    className={`px-2 py-0.5 rounded-md border ${
                                      v.provider === 'quark'
                                        ? 'bg-violet-500/15 text-violet-200 border-violet-400/30'
                                        : 'bg-blue-500/15 text-blue-200 border-blue-400/30'
                                    }`}
                                  >
                                    {formatVariantBadge(v)}
                                  </span>
                                ))}
                              </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              {libMatch ? (
                                <button
                                  onClick={() => openLibraryDetail(libMatch)}
                                  className="h-8 px-3.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/35 text-xs font-medium text-emerald-200 flex items-center gap-1.5"
                                >
                                  <Play className="w-3.5 h-3.5 fill-current" />
                                  立即观看
                                </button>
                              ) : (
                                <button
                                  onClick={() =>
                                    void handleQuickImport({
                                      id: best.id,
                                      provider: best.provider,
                                      shareUrl: best.shareUrl,
                                      passcode: best.passcode,
                                      title: group.title,
                                    })
                                  }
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
                              )}
                            </div>
                          </div>
                        );
                      })}
                  </div>
                ) : (
                  <div className="py-8 rounded-2xl cinema-card text-center text-xs text-zinc-500">
                    本地免费资源库中未找到「{query}」
                  </div>
                )}
              </section>
            )}

            {/* 区块 3：全网盘实时搜索（quanpan.xyz） */}
            {(activeTab === 'all' || activeTab === 'online') && (
              <section className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-zinc-100 flex items-center gap-2">
                    <Globe className="w-4 h-4 text-violet-400" />
                    全网盘实时搜（PanSou 全网聚合引擎）
                    {onlineResult?.ok && (
                      <span className="text-xs font-normal text-zinc-500">
                        {onlineItems.length} 条结果
                      </span>
                    )}
                  </h2>
                  <button
                    onClick={() => void runOnlineSearch(query, true)}
                    disabled={onlineSearching}
                    className="h-7 px-2.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.11] text-[11px] text-zinc-300 flex items-center gap-1"
                  >
                    <RefreshCw className={`w-3 h-3 ${onlineSearching ? 'animate-spin' : ''}`} />
                    刷新全网盘
                  </button>
                </div>

                {onlineSearching ? (
                  <div className="py-10 rounded-2xl cinema-card flex items-center justify-center gap-2.5 text-xs text-zinc-400">
                    <Loader2 className="w-4 h-4 animate-spin text-violet-400" />
                    正在实时聚合检索全网盘资源…
                  </div>
                ) : onlineResult && !onlineResult.ok ? (
                  <div className="p-5 rounded-2xl cinema-card border border-amber-400/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-1">
                      <div className="text-xs font-medium text-amber-200">
                        全网盘实时搜索暂时不可用
                      </div>
                      <div className="text-[11px] text-zinc-400 leading-relaxed">
                        {onlineResult.message}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        onClick={() => void runOnlineSearch(query, true)}
                        className="h-8 px-3 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-xs text-zinc-200"
                      >
                        重试
                      </button>
                      <button
                        onClick={() => {
                          setShowPasteBox(true);
                          void window.prismApi?.updater.openReleases('https://quanpan.xyz/');
                        }}
                        className="h-8 px-3 rounded-xl bg-violet-500 hover:bg-violet-400 text-xs font-medium text-white flex items-center gap-1"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        去官网找链并粘贴直存
                      </button>
                    </div>
                  </div>
                ) : onlineItems.length > 0 ? (
                  <div className="divide-y divide-white/[0.05] rounded-2xl border border-white/[0.07] bg-white/[0.02] overflow-hidden">
                    {onlineItems
                      .slice(0, activeTab === 'all' ? 20 : 120)
                      .map((item: OnlinePanSearchItem) => {
                        const isQuark = item.provider === 'quark';
                        const isBaidu = item.provider === 'baidu';
                        const busyText = busyMap[item.id];
                        const justImported = importedIds.has(item.id);
                        return (
                          <div
                            key={item.id} id={'online-'+item.id}
                            className="px-4 py-3 hover:bg-white/[0.035] transition-colors flex flex-col md:flex-row md:items-center justify-between gap-2.5"
                          >
                            <div className="min-w-0 flex-1 space-y-1">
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
                                <span className="text-[13px] font-medium text-zinc-100 break-all">
                                  <HighlightText text={item.title} keyword={query} />
                                </span>
                                {justImported && (
                                  <span className="px-2 py-0.5 rounded-full bg-sky-500/15 border border-sky-400/30 text-[10px] text-sky-300">
                                    已导入
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-1.5 flex-wrap text-[10px]">
                                {item.tags.map((tag) => (
                                  <span
                                    key={tag}
                                    className="px-1.5 py-0.5 rounded bg-sky-500/12 text-sky-200"
                                  >
                                    {tag}
                                  </span>
                                ))}
                                {item.passcode && (
                                  <span className="px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-200 font-mono">
                                    提取码: {item.passcode}
                                  </span>
                                )}
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              {item.canDirectTransfer ? (
                                <button
                                  onClick={() =>
                                    void handleQuickImport({
                                      id: item.id,
                                      provider: item.provider === 'baidu' ? 'baidu' : 'quark',
                                      shareUrl: item.shareUrl,
                                      passcode: item.passcode,
                                      title: item.title,
                                    })
                                  }
                                  disabled={Boolean(busyText)}
                                  className="h-8 px-3.5 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-60 text-xs font-medium text-white flex items-center gap-1.5"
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
                              ) : (
                                <>
                                  <button
                                    onClick={() => {
                                      const text = item.passcode
                                        ? `${item.shareUrl} 提取码: ${item.passcode}`
                                        : item.shareUrl;
                                      void navigator.clipboard.writeText(text);
                                      showToast('已复制分享链接', 'success');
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
                ) : (
                  <div className="py-8 rounded-2xl cinema-card text-center text-xs text-zinc-500">
                    全网盘暂未搜到「{query}」的影视结果
                  </div>
                )}
              </section>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
