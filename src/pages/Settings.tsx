import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  CheckCircle2,
  Cloud,
  Cpu,
  Download,
  FileCode2,
  FolderOpen,
  Globe,
  HardDrive,
  Info,
  Play,
  Plus,
  RefreshCw,
  Server,
  ShieldAlert,
  Trash2,
  Upload,
} from 'lucide-react';
import { useApp } from '@/context/AppContext';
import {
  AlistRuntimeStatus,
  CachedMediaItem,
  CustomParseRules,
  DetectedProxyItem,
  SourceConfig,
  SourceHealthCheckItem,
  SourceRole,
  SourceType,
} from '@/types/media';
import { formatBytes } from '@/utils/format';
import { BatchImportModal } from '@/components/settings/BatchImportModal';
import { SourceRuleEditor } from '@/components/settings/SourceRuleEditor';

const EMPTY_RULES: CustomParseRules = {
  mode: 'auto',
  listSelector: '',
  titleSelector: '',
  coverSelector: '',
  linkSelector: '',
  nextPageSelector: '',
  mediaUrlField: '',
};

export const Settings: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const initialTab =
    (searchParams.get('tab') as 'sources' | 'general' | 'storage' | 'about') || 'sources';
  const preset = searchParams.get('preset');

  const {
    sources,
    settings,
    appVersion,
    dataDir,
    updateState,
    scanProgress,
    startLibraryScan,
    refreshLibrary,
    saveSources,
    updateSettings,
    refreshStore,
    playLocalOrUrl,
    showToast,
  } = useApp();

  const [tab, setTab] = useState<'sources' | 'general' | 'storage' | 'about'>(initialTab);

  // 新增/编辑片源表单
  const [editingId, setEditingId] = useState<string | null>(null);
  const [srcName, setSrcName] = useState('');
  const [srcType, setSrcType] = useState<SourceType>(
    preset === 'webdav' ? 'webdav' : preset === 'custom' ? 'custom_web' : 'custom_web'
  );
  const [srcRole, setSrcRole] = useState<SourceRole>('main');
  const [srcUrl, setSrcUrl] = useState('');
  const [srcSearchTpl, setSrcSearchTpl] = useState('');
  const [srcRules, setSrcRules] = useState<CustomParseRules>(EMPTY_RULES);
  const [rulesExpanded, setRulesExpanded] = useState(false);
  const [srcUser, setSrcUser] = useState('');
  const [srcPass, setSrcPass] = useState('');
  const [srcScanRoots, setSrcScanRoots] = useState('/电影, /剧集');
  const [testingId, setTestingId] = useState<string | null>(null);

  // 批量导入与一键检测清理无效源
  const [showBatchModal, setShowBatchModal] = useState(false);
  const [batchChecking, setBatchChecking] = useState(false);
  const [healthMap, setHealthMap] = useState<Record<string, SourceHealthCheckItem>>({});

  // 设置草稿
  const [tmdbKey, setTmdbKey] = useState(settings.tmdbApiKey);
  const [tmdbApiBase, setTmdbApiBase] = useState(settings.tmdbApiBaseUrl);
  const [tmdbImgBase, setTmdbImgBase] = useState(settings.tmdbImageBaseUrl);
  const [proxyUrl, setProxyUrl] = useState(settings.proxyUrl || '');
  const [detectedProxies, setDetectedProxies] = useState<DetectedProxyItem[]>([]);
  const [detectingProxy, setDetectingProxy] = useState(false);
  const [bossKey, setBossKey] = useState(settings.bossKey);
  const [maxCacheGB, setMaxCacheGB] = useState(settings.maxCacheSizeGB);

  // 本机 Alist 无黑框托管状态
  const [alistStatus, setAlistStatus] = useState<AlistRuntimeStatus | null>(null);
  const [alistBusy, setAlistBusy] = useState(false);

  const refreshAlistStatus = async () => {
    const st = await window.prismApi?.alist.getStatus();
    if (st) setAlistStatus(st);
  };

  useEffect(() => {
    if (tab === 'sources') {
      void refreshAlistStatus();
    }
  }, [tab, settings.alistExePath]);

  const [tmdbTesting, setTmdbTesting] = useState(false);
  const [detectedPlayers, setDetectedPlayers] = useState<Array<{ name: string; exePath: string }>>([]);

  useEffect(() => {
    if (tab === 'general') {
      void window.prismApi?.externalPlayer.detect().then((list) => {
        if (list) setDetectedPlayers(list);
      });
    }
  }, [tab]);

  // 离线缓存列表
  const [cacheInfo, setCacheInfo] = useState<{
    items: CachedMediaItem[];
    totalBytes: number;
    maxBytes: number;
    cacheDir: string;
  }>({ items: [], totalBytes: 0, maxBytes: 10 * 1024 ** 3, cacheDir: '' });

  useEffect(() => {
    setTmdbKey(settings.tmdbApiKey);
    setTmdbApiBase(settings.tmdbApiBaseUrl || 'https://api.themoviedb.org/3');
    setTmdbImgBase(settings.tmdbImageBaseUrl || 'https://image.tmdb.org/t/p');
    setProxyUrl(settings.proxyUrl || '');
    setBossKey(settings.bossKey);
    setMaxCacheGB(settings.maxCacheSizeGB);
  }, [settings]);

  const loadCacheList = async () => {
    const info = await window.prismApi?.cache.list();
    if (info) setCacheInfo(info);
  };

  useEffect(() => {
    if (tab === 'storage') {
      void loadCacheList();
    }
    const unsub = window.prismApi?.cache.onProgress(() => {
      void loadCacheList();
    });
    return () => unsub?.();
  }, [tab]);

  const resetForm = () => {
    setEditingId(null);
    setSrcName('');
    setSrcType('custom_web');
    setSrcRole('main');
    setSrcUrl('');
    setSrcSearchTpl('');
    setSrcRules(EMPTY_RULES);
    setRulesExpanded(false);
    setSrcUser('');
    setSrcPass('');
    setSrcScanRoots('/电影, /剧集');
  };

  const handleSaveSource = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!srcName.trim() || !srcUrl.trim()) {
      showToast('请填写片源名称和入口地址', 'warning');
      return;
    }

    const normalizedUrl = /^https?:\/\//i.test(srcUrl.trim())
      ? srcUrl.trim()
      : `https://${srcUrl.trim()}`;

    const cleanRules: CustomParseRules | undefined =
      srcType === 'custom_web'
        ? {
            mode: srcRules.mode || 'auto',
            listSelector: srcRules.listSelector?.trim() || undefined,
            titleSelector: srcRules.titleSelector?.trim() || undefined,
            coverSelector: srcRules.coverSelector?.trim() || undefined,
            linkSelector: srcRules.linkSelector?.trim() || undefined,
            nextPageSelector: srcRules.nextPageSelector?.trim() || undefined,
            mediaUrlField: srcRules.mediaUrlField?.trim() || undefined,
          }
        : undefined;

    const parsedScanRoots =
      srcType === 'webdav'
        ? srcScanRoots
            .split(/[,，\n]+/)
            .map((s) => s.trim())
            .filter(Boolean)
        : undefined;

    const payload: SourceConfig = {
      id: editingId || `src_${Date.now()}`,
      name: srcName.trim(),
      type: srcType,
      url: normalizedUrl,
      enabled: true,
      role: srcRole,
      scanRoots: parsedScanRoots && parsedScanRoots.length > 0 ? parsedScanRoots : undefined,
      searchUrlTemplate: srcSearchTpl.trim() || undefined,
      parseRules: cleanRules,
      username: srcType === 'webdav' ? srcUser.trim() || undefined : undefined,
      password: srcType === 'webdav' ? srcPass || undefined : undefined,
      createdAt: Date.now(),
    };

    const next = editingId
      ? sources.map((s) => (s.id === editingId ? { ...s, ...payload } : s))
      : [payload, ...sources];

    await saveSources(next);
    showToast(editingId ? '已更新片源配置' : '已添加新片源', 'success');
    resetForm();
  };

  const handleEditSource = (src: SourceConfig) => {
    setEditingId(src.id);
    setSrcName(src.name);
    setSrcType(src.type);
    setSrcRole(src.role || 'main');
    setSrcUrl(src.url);
    setSrcSearchTpl(src.searchUrlTemplate || '');
    setSrcRules({ ...EMPTY_RULES, ...(src.parseRules || {}) });
    setRulesExpanded(
      Boolean(
        src.searchUrlTemplate ||
          src.parseRules?.listSelector ||
          src.parseRules?.titleSelector ||
          (src.parseRules?.mode && src.parseRules.mode !== 'auto')
      )
    );
    setSrcUser(src.username || '');
    setSrcPass(src.password || '');
    setSrcScanRoots(src.scanRoots?.join(', ') || '/');
  };

  const handleTestSource = async (src: SourceConfig) => {
    setTestingId(src.id);
    try {
      const res = await window.prismApi?.sources.test(src);
      if (res?.ok) {
        showToast(`${src.name}：${res.message}（${res.latencyMs}ms）`, 'success');
      } else {
        showToast(`${src.name}：${res?.message || '连接失败'}`, 'warning');
      }
    } finally {
      setTestingId(null);
    }
  };

  const handleBatchImport = async (incoming: SourceConfig[]) => {
    const map = new Map<string, SourceConfig>();
    sources.forEach((s) => map.set(s.url, s));
    incoming.forEach((s) => map.set(s.url, s));
    const merged = Array.from(map.values());
    await saveSources(merged);
    showToast(`已批量导入 ${incoming.length} 条配置源`, 'success');
  };

  const handleBatchHealthCheck = async () => {
    if (sources.length === 0 || !window.prismApi) return;
    setBatchChecking(true);
    try {
      const results = await window.prismApi.sources.batchCheck(sources);
      const nextMap: Record<string, SourceHealthCheckItem> = {};
      results.forEach((r) => {
        nextMap[r.id] = r;
      });
      setHealthMap(nextMap);
      const invalidCount = results.filter((r) => !r.ok).length;
      showToast(
        invalidCount > 0
          ? `检测完成：发现 ${invalidCount} 个无法连通的源，可一键清理`
          : '检测完成：全部片源均可正常连通',
        invalidCount > 0 ? 'warning' : 'success'
      );
    } finally {
      setBatchChecking(false);
    }
  };

  const invalidSourceIds = Object.values(healthMap)
    .filter((item) => !item.ok)
    .map((item) => item.id);

  const handleCleanInvalidSources = async () => {
    if (invalidSourceIds.length === 0) return;
    const invalidSet = new Set(invalidSourceIds);
    const remaining = sources.filter((s) => !invalidSet.has(s.id));
    await saveSources(remaining);
    setHealthMap({});
    showToast(`已一键清理 ${invalidSourceIds.length} 个无效片源`, 'info');
  };

  const typeBadgeLabel = (t: SourceType) => {
    if (t === 'custom_web') return '自定义网页';
    if (t === 'json_api') return 'JSON API';
    if (t === 'm3u') return 'M3U';
    return 'WebDAV';
  };

  return (
    <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-lg font-semibold text-zinc-100">设置与配置中心</h1>
          <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-white/[0.04] border border-white/[0.07]">
            {[
              { id: 'sources', label: '片源池管理', icon: Server },
              { id: 'general', label: '播放与桌面', icon: Cpu },
              { id: 'storage', label: '同步与离线缓存', icon: HardDrive },
              { id: 'about', label: '关于与更新', icon: Info },
            ].map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setTab(item.id as typeof tab)}
                  className={`px-3 py-1.5 rounded-lg text-xs flex items-center gap-1.5 transition-colors ${
                    active
                      ? 'bg-sky-500/20 text-sky-200 font-medium'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Tab 1: 多片源配置池（标准协议 + 通用自定义配置源，零硬编码） */}
        {tab === 'sources' && (
          <div className="space-y-5">
            {/* 本机 Alist 无黑框自动托管卡片 */}
            <div className="p-4 sm:p-5 rounded-2xl glass-panel space-y-3 border border-sky-400/20">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span
                    className={`w-2.5 h-2.5 rounded-full ${
                      alistStatus?.state === 'running'
                        ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.7)]'
                        : alistStatus?.state === 'external'
                        ? 'bg-sky-400'
                        : alistStatus?.state === 'starting'
                        ? 'bg-amber-400 animate-pulse'
                        : alistStatus?.state === 'error'
                        ? 'bg-rose-500'
                        : 'bg-zinc-600'
                    }`}
                  />
                  <div>
                    <div className="text-sm font-semibold text-zinc-100">
                      本机 Alist 自动静默托管（告别黑框命令行）
                    </div>
                    <div className="text-[11px] text-zinc-400 mt-0.5">
                      {alistStatus?.message ||
                        '选择一次 alist.exe 后，以后打开 PrismPlay 自动无窗口后台启动，退出时自动关闭'}
                    </div>
                  </div>
                </div>

                <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                  <span>随软件自动启动</span>
                  <button
                    type="button"
                    onClick={() =>
                      void updateSettings({ alistAutoStart: !settings.alistAutoStart })
                    }
                    className={`w-9 h-5 rounded-full p-0.5 transition-colors ${
                      settings.alistAutoStart ? 'bg-sky-500' : 'bg-zinc-700'
                    }`}
                  >
                    <div
                      className={`w-4 h-4 rounded-full bg-white transition-transform ${
                        settings.alistAutoStart ? 'translate-x-4' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={settings.alistExePath || ''}
                  placeholder="尚未选择本机 alist.exe（例如 D:\文件\antigravity\alist.exe）"
                  className="flex-1 min-w-[220px] px-3 h-9 rounded-lg bg-white/[0.04] border border-white/[0.08] text-xs text-zinc-200"
                />
                <button
                  type="button"
                  disabled={alistBusy}
                  onClick={async () => {
                    const picked = await window.prismApi?.alist.pickExe();
                    if (!picked) return;
                    setAlistBusy(true);
                    try {
                      await updateSettings({ alistExePath: picked, alistAutoStart: true });
                      const st = await window.prismApi?.alist.start(picked);
                      if (st) {
                        setAlistStatus(st);
                        showToast(
                          st.message,
                          st.state === 'error' ? 'warning' : 'success'
                        );
                      }
                    } finally {
                      setAlistBusy(false);
                    }
                  }}
                  className="h-9 px-3.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-white text-xs font-medium flex items-center gap-1.5 shrink-0 disabled:opacity-50"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  选择 alist.exe 并启动
                </button>

                {alistStatus?.state === 'running' ? (
                  <button
                    type="button"
                    disabled={alistBusy}
                    onClick={async () => {
                      setAlistBusy(true);
                      try {
                        const st = await window.prismApi?.alist.stop();
                        if (st) setAlistStatus(st);
                        showToast('已停止后台 Alist 服务', 'info');
                      } finally {
                        setAlistBusy(false);
                      }
                    }}
                    className="h-9 px-3 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 text-xs shrink-0"
                  >
                    停止
                  </button>
                ) : settings.alistExePath ? (
                  <button
                    type="button"
                    disabled={alistBusy}
                    onClick={async () => {
                      setAlistBusy(true);
                      try {
                        const st = await window.prismApi?.alist.start(settings.alistExePath);
                        if (st) {
                          setAlistStatus(st);
                          showToast(st.message, st.state === 'error' ? 'warning' : 'success');
                        }
                      } finally {
                        setAlistBusy(false);
                      }
                    }}
                    className="h-9 px-3 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 text-xs shrink-0"
                  >
                    立即启动
                  </button>
                ) : null}

                {(alistStatus?.state === 'running' || alistStatus?.state === 'external') && (
                  <button
                    type="button"
                    onClick={() =>
                      navigate('/web?url=http%3A%2F%2F127.0.0.1%3A5244&title=Alist%20%E5%90%8E%E5%8F%B0')
                    }
                    className="h-9 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-zinc-200 text-xs flex items-center gap-1 shrink-0"
                  >
                    <Globe className="w-3.5 h-3.5" />
                    管理后台
                  </button>
                )}
              </div>
            </div>

            <form
              onSubmit={(e) => void handleSaveSource(e)}
              className="p-4 sm:p-5 rounded-2xl glass-panel space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-zinc-100">
                    {editingId ? '编辑片源与规则' : '添加片源 / 自定义配置源'}
                  </h2>
                  <p className="text-xs text-zinc-500 mt-0.5">
                    支持通用自定义网页源（可留空启发式解析 + WebView 兜底）、JSON/REST 接口、M3U 与 WebDAV
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowBatchModal(true)}
                    className="h-8 px-3 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/35 text-xs text-sky-200 flex items-center gap-1.5"
                  >
                    <FileCode2 className="w-3.5 h-3.5" />
                    批量导入
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await window.prismApi?.store.importSources();
                      if (res?.ok) {
                        await refreshStore();
                        showToast(`已导入 ${res.addedCount || 0} 个片源`, 'success');
                      } else if (res?.message && res.message !== '取消导入') {
                        showToast(res.message, 'warning');
                      }
                    }}
                    className="h-8 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs text-zinc-200 flex items-center gap-1.5"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    导入 JSON
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await window.prismApi?.store.exportSources();
                      if (res?.ok) showToast(`已导出片源至：${res.filePath}`, 'success');
                    }}
                    className="h-8 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs text-zinc-200 flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" />
                    导出 JSON
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                <input
                  type="text"
                  value={srcName}
                  onChange={(e) => setSrcName(e.target.value)}
                  placeholder="片源名称（如：个人影视站 / 家庭 NAS）"
                  className="px-3 h-9 rounded-lg bg-white/[0.05] border border-white/[0.08] text-xs text-zinc-100 focus:outline-none focus:border-sky-400/50"
                />
                <select
                  value={srcType}
                  onChange={(e) => setSrcType(e.target.value as SourceType)}
                  className="px-3 h-9 rounded-lg bg-[#1c1c22] border border-white/[0.08] text-xs text-zinc-100 focus:outline-none focus:border-sky-400/50"
                >
                  <option value="custom_web">自定义通用网页 / 规则源</option>
                  <option value="json_api">标准 JSON / REST 接口</option>
                  <option value="m3u">公开 M3U / M3U8 列表</option>
                  <option value="webdav">个人 WebDAV 目录</option>
                </select>
                <input
                  type="text"
                  value={srcUrl}
                  onChange={(e) => setSrcUrl(e.target.value)}
                  placeholder={
                    srcType === 'webdav'
                      ? 'https://dav.example.com/movies/'
                      : srcType === 'm3u'
                      ? 'https://example.com/playlist.m3u'
                      : srcType === 'json_api'
                      ? 'https://example.com/api.php/provide/vod/'
                      : 'https://example.com/'
                  }
                  className="md:col-span-2 px-3 h-9 rounded-lg bg-white/[0.05] border border-white/[0.08] text-xs text-zinc-100 focus:outline-none focus:border-sky-400/50"
                />
              </div>

              {srcType === 'webdav' && (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <input
                      type="text"
                      value={srcUser}
                      onChange={(e) => setSrcUser(e.target.value)}
                      placeholder="WebDAV 用户名（如 Alist 账号）"
                      className="px-3 h-9 rounded-lg bg-white/[0.05] border border-white/[0.08] text-xs text-zinc-100 focus:outline-none focus:border-sky-400/50"
                    />
                    <input
                      type="password"
                      value={srcPass}
                      onChange={(e) => setSrcPass(e.target.value)}
                      placeholder="WebDAV 密码 / 应用专用密钥"
                      className="px-3 h-9 rounded-lg bg-white/[0.05] border border-white/[0.08] text-xs text-zinc-100 focus:outline-none focus:border-sky-400/50"
                    />
                  </div>
                  <input
                    type="text"
                    value={srcScanRoots}
                    onChange={(e) => setSrcScanRoots(e.target.value)}
                    placeholder="扫描根目录列表（逗号分隔，例如：/电影, /剧集；留空默认扫描根目录 /）"
                    className="w-full px-3 h-9 rounded-lg bg-white/[0.05] border border-white/[0.08] text-xs text-zinc-100 focus:outline-none focus:border-sky-400/50"
                  />
                </div>
              )}

              {/* 通用源角色、搜索模板与可选解析规则编辑器 */}
              {srcType === 'custom_web' ? (
                <SourceRuleEditor
                  expanded={rulesExpanded}
                  onToggleExpand={() => setRulesExpanded((v) => !v)}
                  role={srcRole}
                  onChangeRole={setSrcRole}
                  searchUrlTemplate={srcSearchTpl}
                  onChangeSearchUrlTemplate={setSrcSearchTpl}
                  rules={srcRules}
                  onChangeRules={(patch) => setSrcRules((prev) => ({ ...prev, ...patch }))}
                />
              ) : (
                <div className="flex items-center gap-2 text-xs text-zinc-400">
                  <span>源角色：</span>
                  <select
                    value={srcRole}
                    onChange={(e) => setSrcRole(e.target.value as SourceRole)}
                    className="h-8 px-2.5 rounded-lg bg-[#1c1c22] border border-white/[0.08] text-zinc-100 text-xs"
                  >
                    <option value="main">展示为主站（首页 + 搜索）</option>
                    <option value="search_only">仅参与搜索</option>
                  </select>
                </div>
              )}

              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  className="h-9 px-4 rounded-lg bg-sky-500 hover:bg-sky-400 text-white text-xs font-medium flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {editingId ? '保存修改' : '添加到片源池'}
                </button>
                {editingId && (
                  <button
                    type="button"
                    onClick={resetForm}
                    className="h-9 px-3 rounded-lg bg-white/[0.06] text-xs text-zinc-300"
                  >
                    取消编辑
                  </button>
                )}
              </div>
            </form>

            {/* 片源列表 + 一键检测与清理无效源 */}
            <div className="p-4 sm:p-5 rounded-2xl glass-panel space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm font-semibold text-zinc-100">
                  已配置片源（{sources.length}）
                </div>
                {sources.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      onClick={() => void handleBatchHealthCheck()}
                      disabled={batchChecking}
                      className="h-8 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs text-zinc-200 flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${batchChecking ? 'animate-spin' : ''}`} />
                      {batchChecking ? '批量检测中…' : '检测全部连通性'}
                    </button>
                    {invalidSourceIds.length > 0 && (
                      <button
                        onClick={() => void handleCleanInvalidSources()}
                        className="h-8 px-3 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/35 text-xs text-rose-200 flex items-center gap-1.5"
                      >
                        <ShieldAlert className="w-3.5 h-3.5" />
                        一键清理无效源 ({invalidSourceIds.length})
                      </button>
                    )}
                  </div>
                )}
              </div>

              {sources.length === 0 ? (
                <div className="py-10 text-center text-xs text-zinc-500">
                  软件内无任何硬编码片源，请在上方手动添加、批量导入，或导入您的 JSON 配置文件。
                </div>
              ) : (
                <div className="space-y-2">
                  {sources.map((src) => {
                    const health = healthMap[src.id];
                    return (
                      <div
                        key={src.id}
                        className={`p-3 rounded-xl glass-surface flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                          health && !health.ok ? 'border-rose-500/35' : ''
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <button
                            onClick={() =>
                              void saveSources(
                                sources.map((s) =>
                                  s.id === src.id ? { ...s, enabled: !s.enabled } : s
                                )
                              )
                            }
                            className={`w-9 h-5 rounded-full p-0.5 transition-colors shrink-0 ${
                              src.enabled ? 'bg-sky-500' : 'bg-zinc-700'
                            }`}
                            title={src.enabled ? '点击禁用' : '点击启用'}
                          >
                            <div
                              className={`w-4 h-4 rounded-full bg-white transition-transform ${
                                src.enabled ? 'translate-x-4' : 'translate-x-0'
                              }`}
                            />
                          </button>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-xs font-medium text-zinc-100 truncate">
                                {src.name}
                              </span>
                              <span className="px-1.5 py-0.5 rounded bg-white/[0.07] text-[10px] text-sky-300">
                                {typeBadgeLabel(src.type)}
                              </span>
                              <span className="px-1.5 py-0.5 rounded bg-white/[0.05] text-[10px] text-zinc-400">
                                {src.role === 'search_only' ? '仅搜索' : '主站'}
                              </span>
                              {health && (
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[10px] ${
                                    health.ok
                                      ? 'bg-emerald-500/15 text-emerald-300'
                                      : 'bg-rose-500/15 text-rose-300'
                                  }`}
                                >
                                  {health.ok ? `${health.latencyMs}ms` : health.message}
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-zinc-500 truncate mt-0.5">
                              {src.url}
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          {src.type === 'webdav' ? (
                            <button
                              onClick={() => void startLibraryScan({ sourceId: src.id })}
                              disabled={scanProgress?.running}
                              title="递归扫描该 WebDAV 源并自动刮削 TMDB"
                              className="px-2.5 py-1.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 text-xs text-sky-200 flex items-center gap-1 disabled:opacity-50"
                            >
                              <RefreshCw
                                className={`w-3.5 h-3.5 ${scanProgress?.running ? 'animate-spin' : ''}`}
                              />
                              扫描入库
                            </button>
                          ) : (
                            <button
                              onClick={() =>
                                navigate(
                                  `/web?url=${encodeURIComponent(src.url)}&title=${encodeURIComponent(
                                    src.name
                                  )}`
                                )
                              }
                              title="在内置 WebView 中打开浏览"
                              className="px-2.5 py-1.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-xs text-sky-200 flex items-center gap-1"
                            >
                              <Globe className="w-3.5 h-3.5" />
                              浏览
                            </button>
                          )}
                          <button
                            onClick={() => void handleTestSource(src)}
                            disabled={testingId === src.id}
                            className="px-2.5 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs text-zinc-200 disabled:opacity-50"
                          >
                            {testingId === src.id ? '测试中…' : '测速'}
                          </button>
                          <button
                            onClick={() => handleEditSource(src)}
                            className="px-2.5 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs text-zinc-200"
                          >
                            编辑规则
                          </button>
                          <button
                            onClick={() =>
                              void saveSources(sources.filter((s) => s.id !== src.id))
                            }
                            className="p-1.5 rounded-lg text-zinc-400 hover:text-rose-400 hover:bg-rose-500/10"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Tab 2: 播放、TMDB 与桌面集成 */}
        {tab === 'general' && (
          <div className="p-5 rounded-2xl glass-panel space-y-5 text-xs">
            <div className="flex items-center justify-between pb-4 border-b border-white/[0.07]">
              <div>
                <div className="text-sm font-medium text-zinc-100">硬件解码加速</div>
                <p className="text-zinc-400 mt-0.5">
                  开启后降低 4K/HEVC 播放 CPU 占用；若遇黑屏或花屏可关闭（重启应用后生效）
                </p>
              </div>
              <button
                onClick={async () => {
                  await updateSettings({ hardwareAcceleration: !settings.hardwareAcceleration });
                  showToast('硬件解码设置已保存，重启 PrismPlay 后生效', 'info');
                }}
                className={`w-10 h-5 rounded-full p-0.5 transition-colors ${
                  settings.hardwareAcceleration ? 'bg-sky-500' : 'bg-zinc-700'
                }`}
              >
                <div
                  className={`w-4 h-4 rounded-full bg-white transition-transform ${
                    settings.hardwareAcceleration ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            <div className="flex items-center justify-between pb-4 border-b border-white/[0.07]">
              <div>
                <div className="text-sm font-medium text-zinc-100">关闭主窗口时最小化到系统托盘</div>
                <p className="text-zinc-400 mt-0.5">
                  避免误关中断后台播放与缓存任务，可通过托盘右键菜单彻底退出
                </p>
              </div>
              <button
                onClick={() =>
                  void updateSettings({ minimizeToTray: !settings.minimizeToTray })
                }
                className={`w-10 h-5 rounded-full p-0.5 transition-colors ${
                  settings.minimizeToTray ? 'bg-sky-500' : 'bg-zinc-700'
                }`}
              >
                <div
                  className={`w-4 h-4 rounded-full bg-white transition-transform ${
                    settings.minimizeToTray ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            <div className="pb-4 border-b border-white/[0.07] space-y-2">
              <div className="text-sm font-medium text-zinc-100">全局老板键（一键静音并隐藏窗口）</div>
              <div className="flex items-center gap-2 max-w-md">
                <input
                  type="text"
                  value={bossKey}
                  onChange={(e) => setBossKey(e.target.value)}
                  placeholder="例如：Alt+B 或 Ctrl+Shift+H"
                  className="flex-1 px-3 h-9 rounded-lg bg-white/[0.05] border border-white/[0.08] text-zinc-100"
                />
                <button
                  onClick={async () => {
                    await updateSettings({ bossKey: bossKey.trim() || 'Alt+B' });
                    showToast(`全局老板键已更新为 ${bossKey.trim() || 'Alt+B'}`, 'success');
                  }}
                  className="h-9 px-4 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 text-sky-200 font-medium"
                >
                  保存热键
                </button>
              </div>
            </div>

            <div className="pb-4 border-b border-white/[0.07] space-y-2.5">
              <div>
                <div className="text-sm font-medium text-zinc-100">
                  网络代理地址（解决国内 TMDB 连接超时与 GitHub 更新超时）
                </div>
                <p className="text-zinc-400 mt-0.5">
                  仅用于 TMDB 刮削、海报加载与软件更新，自动绕过本机 127.0.0.1（不影响 Alist 与本地播放）
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 max-w-2xl">
                <input
                  type="text"
                  value={proxyUrl}
                  onChange={(e) => setProxyUrl(e.target.value)}
                  placeholder="留空则跟随系统代理；例如：http://127.0.0.1:7897 或 http://127.0.0.1:7890"
                  className="flex-1 min-w-[220px] px-3 h-9 rounded-lg bg-white/[0.05] border border-white/[0.08] text-zinc-100"
                />
                <button
                  disabled={detectingProxy}
                  onClick={async () => {
                    setDetectingProxy(true);
                    try {
                      const list = (await window.prismApi?.proxy.detect()) || [];
                      setDetectedProxies(list);
                      if (list.length > 0) {
                        setProxyUrl(list[0].url);
                        await updateSettings({ proxyUrl: list[0].url });
                        showToast(`已自动检测到并启用：${list[0].name}`, 'success');
                      } else {
                        showToast('未检测到常见本机代理端口（7897/7890/10809等），请确认代理软件已开启', 'warning');
                      }
                    } finally {
                      setDetectingProxy(false);
                    }
                  }}
                  className="h-9 px-3.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 font-medium disabled:opacity-50"
                >
                  {detectingProxy ? '探测中…' : '自动探测本机代理'}
                </button>
                <button
                  onClick={async () => {
                    await updateSettings({ proxyUrl: proxyUrl.trim() });
                    showToast(
                      proxyUrl.trim()
                        ? `已应用代理：${proxyUrl.trim()}（即时生效）`
                        : '已恢复跟随系统默认代理',
                      'success'
                    );
                  }}
                  className="h-9 px-3.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 text-sky-200 font-medium"
                >
                  保存代理
                </button>
              </div>
              {detectedProxies.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-zinc-400">
                  <span>检测到的本机代理：</span>
                  {detectedProxies.map((p) => (
                    <button
                      key={p.url}
                      onClick={async () => {
                        setProxyUrl(p.url);
                        await updateSettings({ proxyUrl: p.url });
                        showToast(`已切换至 ${p.name}`, 'success');
                      }}
                      className="px-2.5 py-1 rounded-full bg-white/[0.06] hover:bg-sky-500/25 text-zinc-200"
                    >
                      {p.name}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-3">
              <div className="text-sm font-medium text-zinc-100">
                TMDB 刮削引擎（自动拉取高清海报、背景剧照、中文简介、评分、演员与分集简介）
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-w-3xl">
                <div className="md:col-span-2">
                  <label className="block text-[11px] text-zinc-400 mb-1">TMDB v3 API Key</label>
                  <input
                    type="password"
                    value={tmdbKey}
                    onChange={(e) => setTmdbKey(e.target.value)}
                    placeholder="输入免费的 TMDB v3 API Key"
                    className="w-full px-3 h-9 rounded-lg bg-white/[0.05] border border-white/[0.08] text-zinc-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">
                    TMDB API 接口镜像/代理（可选，解决国内访问慢）
                  </label>
                  <input
                    type="text"
                    value={tmdbApiBase}
                    onChange={(e) => setTmdbApiBase(e.target.value)}
                    placeholder="默认 https://api.themoviedb.org/3"
                    className="w-full px-3 h-9 rounded-lg bg-white/[0.05] border border-white/[0.08] text-zinc-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">
                    TMDB 图片代理地址（可选）
                  </label>
                  <input
                    type="text"
                    value={tmdbImgBase}
                    onChange={(e) => setTmdbImgBase(e.target.value)}
                    placeholder="默认 https://image.tmdb.org/t/p"
                    className="w-full px-3 h-9 rounded-lg bg-white/[0.05] border border-white/[0.08] text-zinc-100"
                  />
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={async () => {
                    await updateSettings({
                      tmdbApiKey: tmdbKey.trim(),
                      tmdbApiBaseUrl: tmdbApiBase.trim() || 'https://api.themoviedb.org/3',
                      tmdbImageBaseUrl: tmdbImgBase.trim() || 'https://image.tmdb.org/t/p',
                    });
                    showToast('TMDB 刮削配置已保存', 'success');
                  }}
                  className="h-9 px-4 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 text-sky-200 font-medium"
                >
                  保存 TMDB 配置
                </button>
                <button
                  disabled={tmdbTesting}
                  onClick={async () => {
                    setTmdbTesting(true);
                    try {
                      await updateSettings({
                        tmdbApiKey: tmdbKey.trim(),
                        tmdbApiBaseUrl: tmdbApiBase.trim() || 'https://api.themoviedb.org/3',
                        tmdbImageBaseUrl: tmdbImgBase.trim() || 'https://image.tmdb.org/t/p',
                      });
                      const res = await window.prismApi?.tmdb.test();
                      if (res) {
                        showToast(res.message, res.ok ? 'success' : 'warning');
                      }
                    } finally {
                      setTmdbTesting(false);
                    }
                  }}
                  className="h-9 px-3.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 font-medium disabled:opacity-50"
                >
                  {tmdbTesting ? '正在测试 TMDB…' : '测试 TMDB 连通性'}
                </button>
                <button
                  onClick={() => {
                    setTmdbApiBase('https://api.themoviedb.org/3');
                    setTmdbImgBase('https://image.tmdb.org/t/p');
                  }}
                  className="h-9 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.1] text-zinc-300"
                >
                  恢复官方默认地址
                </button>
              </div>
            </div>

            <div className="pt-4 border-t border-white/[0.07] space-y-2.5">
              <div>
                <div className="text-sm font-medium text-zinc-100">
                  外部专业播放器（PotPlayer / MPV / VLC · 专治 MKV 无声与内封字幕）
                </div>
                <p className="text-zinc-400 mt-0.5">
                  内置浏览器内核不支持 AC3/DTS 杜比音轨及 MKV 内封字幕；绑定外部播放器后，播放页可一键满速唤起并自动挂载外挂字幕
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 max-w-2xl">
                <input
                  type="text"
                  readOnly
                  value={settings.externalPlayerPath || ''}
                  placeholder="留空将自动探测本机 PotPlayer / MPV / VLC"
                  className="flex-1 min-w-[220px] px-3 h-9 rounded-lg bg-white/[0.04] border border-white/[0.08] text-zinc-200"
                />
                <button
                  onClick={async () => {
                    const picked = await window.prismApi?.externalPlayer.pick();
                    if (picked) {
                      await updateSettings({ externalPlayerPath: picked });
                      showToast(`已设置外部播放器：${picked}`, 'success');
                    }
                  }}
                  className="h-9 px-3.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 text-sky-200 flex items-center gap-1.5"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  选择播放器 .exe
                </button>
                {settings.externalPlayerPath && (
                  <button
                    onClick={() => void updateSettings({ externalPlayerPath: '' })}
                    className="h-9 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.1] text-zinc-300"
                  >
                    清除
                  </button>
                )}
              </div>
              {detectedPlayers.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-zinc-400">
                  <span>已自动检测到：</span>
                  {detectedPlayers.map((p) => (
                    <button
                      key={p.exePath}
                      onClick={() => {
                        void updateSettings({ externalPlayerPath: p.exePath });
                        showToast(`已选用 ${p.name}`, 'success');
                      }}
                      className="px-2.5 py-1 rounded-full bg-white/[0.06] hover:bg-sky-500/25 text-zinc-200"
                    >
                      {p.name}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Tab 3: 数据目录同步与离线缓存 */}
        {tab === 'storage' && (
          <div className="space-y-5 text-xs">
            <div className="p-5 rounded-2xl glass-panel space-y-4">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
                  <Cloud className="w-4 h-4 text-sky-400" />
                  自定义数据存储目录与全量备份（含全部自定义源与规则）
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={async () => {
                      const res = await window.prismApi?.store.exportBackup({ sanitize: true });
                      if (res?.ok)
                        showToast(`已导出脱敏备份（不含明文密码/Key）：${res.filePath}`, 'success');
                    }}
                    className="h-8 px-3 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 text-sky-200 flex items-center gap-1"
                  >
                    <Download className="w-3.5 h-3.5" />
                    脱敏导出（推荐）
                  </button>
                  <button
                    onClick={async () => {
                      const res = await window.prismApi?.store.exportBackup({ sanitize: false });
                      if (res?.ok) showToast(`已导出完整备份：${res.filePath}`, 'success');
                    }}
                    className="h-8 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-zinc-200 flex items-center gap-1"
                  >
                    <Download className="w-3.5 h-3.5" />
                    完整导出
                  </button>
                  <button
                    onClick={async () => {
                      const res = await window.prismApi?.store.importBackup();
                      if (res?.ok) {
                        await refreshStore();
                        showToast('已恢复全量备份数据', 'success');
                      }
                    }}
                    className="h-8 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-zinc-200 flex items-center gap-1"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    导入恢复
                  </button>
                  <button
                    onClick={async () => {
                      await window.prismApi?.library.clear();
                      await refreshLibrary();
                      showToast('已清空本地海报墙缓存，可随时重新扫描', 'info');
                    }}
                    className="h-8 px-3 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 flex items-center gap-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    清空海报墙
                  </button>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={settings.customDataDir || dataDir || '默认应用数据目录'}
                  className="flex-1 px-3 h-9 rounded-lg bg-white/[0.04] border border-white/[0.08] text-zinc-300"
                />
                <button
                  onClick={async () => {
                    const picked = await window.prismApi?.media.pickDirectory('选择数据同步目录');
                    if (picked) {
                      await updateSettings({ customDataDir: picked });
                      showToast('数据目录已迁移并生效', 'success');
                    }
                  }}
                  className="h-9 px-3 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 text-sky-200 flex items-center gap-1.5"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  更改目录
                </button>
                <button
                  onClick={() =>
                    void window.prismApi?.media.openPath(settings.customDataDir || dataDir)
                  }
                  className="h-9 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-zinc-200"
                >
                  打开
                </button>
              </div>
            </div>

            <div className="p-5 rounded-2xl glass-panel space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
                  <HardDrive className="w-4 h-4 text-sky-400" />
                  离线缓存目录与空间上限
                </div>
                <span className="text-zinc-400">
                  已占用 {formatBytes(cacheInfo.totalBytes)} / {formatBytes(cacheInfo.maxBytes)}
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-center">
                <div className="md:col-span-2 flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={settings.cacheDir || cacheInfo.cacheDir}
                    className="flex-1 px-3 h-9 rounded-lg bg-white/[0.04] border border-white/[0.08] text-zinc-300"
                  />
                  <button
                    onClick={async () => {
                      const picked = await window.prismApi?.media.pickDirectory('选择离线缓存目录');
                      if (picked) {
                        await updateSettings({ cacheDir: picked });
                        await loadCacheList();
                        showToast('缓存目录已更新', 'success');
                      }
                    }}
                    className="h-9 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-zinc-200 shrink-0"
                  >
                    选择目录
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-zinc-400 shrink-0">上限 (GB)</span>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={maxCacheGB}
                    onChange={(e) => setMaxCacheGB(Math.max(1, Number(e.target.value) || 10))}
                    onBlur={() => void updateSettings({ maxCacheSizeGB: maxCacheGB })}
                    className="w-20 px-2.5 h-9 rounded-lg bg-white/[0.05] border border-white/[0.08] text-zinc-100"
                  />
                  {cacheInfo.items.length > 0 && (
                    <button
                      onClick={async () => {
                        await window.prismApi?.cache.clear();
                        await loadCacheList();
                        showToast('已清空离线缓存', 'info');
                      }}
                      className="h-9 px-3 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 shrink-0"
                    >
                      清空
                    </button>
                  )}
                </div>
              </div>

              {cacheInfo.items.length === 0 ? (
                <div className="py-8 text-center text-zinc-500">
                  暂无离线缓存任务，可在播放页顶部点击「缓存」按钮下载开放视频流。
                </div>
              ) : (
                <div className="space-y-2">
                  {cacheInfo.items.map((item) => (
                    <div
                      key={item.id}
                      className="p-3 rounded-xl glass-surface flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-zinc-100 font-medium truncate">
                          {item.title} · {item.episodeTitle}
                        </div>
                        <div className="text-[11px] text-zinc-400 mt-0.5 flex items-center gap-3">
                          <span>
                            {item.status === 'downloading'
                              ? `下载中 ${item.progress}%`
                              : item.status === 'completed'
                              ? '已缓存完成'
                              : item.error || '已取消'}
                          </span>
                          <span>{formatBytes(item.sizeBytes)}</span>
                        </div>
                        {item.status === 'downloading' && (
                          <div className="mt-1.5 h-1 rounded-full bg-white/10 overflow-hidden max-w-xs">
                            <div
                              className="h-full bg-sky-400 transition-all"
                              style={{ width: `${item.progress}%` }}
                            />
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {item.status === 'completed' && (
                          <button
                            onClick={() =>
                              playLocalOrUrl(item.filePath, `${item.title} ${item.episodeTitle}`)
                            }
                            className="px-2.5 py-1.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 text-sky-200 flex items-center gap-1"
                          >
                            <Play className="w-3 h-3 fill-current" />
                            离线播放
                          </button>
                        )}
                        <button
                          onClick={async () => {
                            await window.prismApi?.cache.remove(item.id);
                            await loadCacheList();
                          }}
                          className="p-1.5 rounded-lg text-zinc-400 hover:text-rose-400 hover:bg-rose-500/10"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Tab 4: 关于与 App 内更新 */}
        {tab === 'about' && (
          <div className="p-6 rounded-2xl glass-panel space-y-5">
            <div className="flex items-center justify-between flex-wrap gap-4">
              <div className="flex items-center gap-4">
                <img src="./icon.png" alt="PrismPlay" className="w-16 h-16 rounded-2xl shadow-glow" />
                <div>
                  <h2 className="text-lg font-bold text-zinc-100">PrismPlay（棱镜）</h2>
                  <div className="text-xs text-zinc-400 mt-0.5">
                    当前版本：<span className="font-mono text-sky-300">v{appVersion}</span>
                  </div>
                  <div className="text-[11px] text-zinc-500 mt-1">
                    Electron + Vite + React + TypeScript + Artplayer + hls.js · 纯 JS 零原生编译架构
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {updateState.status === 'downloaded' ? (
                  <button
                    onClick={() => void window.prismApi?.updater.quitAndInstall()}
                    className="h-9 px-4 rounded-xl bg-sky-500 hover:bg-sky-400 text-white text-xs font-medium flex items-center gap-1.5"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    重启并安装 v{updateState.version}
                  </button>
                ) : (
                  <button
                    onClick={async () => {
                      const res = await window.prismApi?.updater.check();
                      if (res?.message) {
                        showToast(res.message, res.status === 'error' ? 'warning' : 'info');
                      }
                    }}
                    disabled={
                      updateState.status === 'checking' || updateState.status === 'downloading'
                    }
                    className="h-9 px-4 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-zinc-100 text-xs font-medium flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${
                        updateState.status === 'checking' ? 'animate-spin' : ''
                      }`}
                    />
                    检查更新
                  </button>
                )}
                <button
                  onClick={() =>
                    void window.prismApi?.updater.openReleases(updateState.downloadUrl)
                  }
                  className="h-9 px-3.5 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/30 text-sky-200 text-xs font-medium flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  前往 Releases 手动下载
                </button>
              </div>
            </div>

            {updateState.message && (
              <div className="p-3.5 rounded-xl bg-white/[0.04] border border-white/[0.08] flex items-center gap-2.5 text-xs text-zinc-300">
                <CheckCircle2 className="w-4 h-4 text-sky-400 shrink-0" />
                <span>{updateState.message}</span>
              </div>
            )}

            <div className="flex items-center justify-between pt-3 border-t border-white/[0.07] text-xs">
              <div>
                <div className="text-zinc-200 font-medium">启动时静默检查 GitHub Releases 更新</div>
                <div className="text-zinc-500 mt-0.5">发现新版本时自动在顶部横幅通知并后台下载</div>
              </div>
              <button
                onClick={() =>
                  void updateSettings({ autoCheckUpdate: !settings.autoCheckUpdate })
                }
                className={`w-10 h-5 rounded-full p-0.5 transition-colors ${
                  settings.autoCheckUpdate ? 'bg-sky-500' : 'bg-zinc-700'
                }`}
              >
                <div
                  className={`w-4 h-4 rounded-full bg-white transition-transform ${
                    settings.autoCheckUpdate ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* 批量导入弹窗 */}
      <BatchImportModal
        open={showBatchModal}
        onClose={() => setShowBatchModal(false)}
        onImport={handleBatchImport}
      />
    </div>
  );
};
