import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  CheckCircle2,
  Cloud,
  Download,
  ExternalLink,
  FolderOpen,
  Globe,
  HardDrive,
  Info,
  KeyRound,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  Server,
  Sliders,
  Square,
  Trash2,
  Upload,
} from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { CachedMediaItem, DetectedProxyItem, SourceConfig } from '@/types/media';

type SettingsTab = 'cloud' | 'playback' | 'network' | 'system';

function formatSpeed(bps?: number): string {
  if (!bps || bps <= 0) return '';
  if (bps >= 1024 * 1024) return `${(bps / (1024 * 1024)).toFixed(1)} MB/s`;
  return `${Math.round(bps / 1024)} KB/s`;
}

export const Settings: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab = (searchParams.get('tab') as SettingsTab) || 'cloud';
  const [tab, setTab] = useState<SettingsTab>(
    ['cloud', 'playback', 'network', 'system'].includes(initialTab) ? initialTab : 'cloud'
  );

  const {
    appVersion,
    dataDir,
    sources,
    settings,
    updateState,
    scanProgress,
    alistStatus,
    refreshAlistStatus,
    saveSources,
    updateSettings,
    refreshStore,
    startLibraryScan,
    showToast,
  } = useApp();

  // 添加 WebDAV 表单
  const [newName, setNewName] = useState('');
  const [newUrl, setNewUrl] = useState('http://127.0.0.1:5244/dav/');
  const [newUsername, setNewUsername] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newScanRoots, setNewScanRoots] = useState('/电影, /剧集');
  const [testingId, setTestingId] = useState<string | null>(null);

  // 本地服务状态
  const [alistBusy, setAlistBusy] = useState(false);
  const [detectedProxies, setDetectedProxies] = useState<DetectedProxyItem[]>([]);
  const [detectingProxy, setDetectingProxy] = useState(false);
  const [testingTmdb, setTestingTmdb] = useState(false);
  const [tmdbTestResult, setTmdbTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [detectedPlayers, setDetectedPlayers] = useState<
    Array<{ name: string; exePath: string }>
  >([]);

  // 缓存与备份
  const [sanitizeExport, setSanitizeExport] = useState(true);
  const [cacheInfo, setCacheInfo] = useState<{
    items: CachedMediaItem[];
    totalBytes: number;
    maxBytes: number;
    cacheDir: string;
  } | null>(null);

  const webdavSources = sources.filter((s) => s.type === 'webdav');

  const switchTab = (next: SettingsTab) => {
    setTab(next);
    setSearchParams({ tab: next });
  };

  const loadCacheInfo = async () => {
    if (!window.prismApi) return;
    const res = await window.prismApi.cache.list();
    setCacheInfo(res);
  };

  useEffect(() => {
    void refreshAlistStatus();
    void window.prismApi?.externalPlayer.detect().then((list) => setDetectedPlayers(list || []));
  }, [refreshAlistStatus]);

  useEffect(() => {
    if (tab === 'system') {
      void loadCacheInfo();
    }
  }, [tab]);

  const handleAddWebDav = async () => {
    const name = newName.trim();
    const url = newUrl.trim();
    if (!name || !url) {
      showToast('请填写云盘名称与 WebDAV 地址', 'warning');
      return;
    }

    const parsedRoots = newScanRoots
      .split(/[,，\n]/)
      .map((s) => s.trim())
      .filter(Boolean);

    const nextSource: SourceConfig = {
      id: `wd_${Date.now()}`,
      name,
      type: 'webdav',
      url,
      enabled: true,
      role: 'main',
      scanRoots: parsedRoots.length > 0 ? parsedRoots : undefined,
      username: newUsername.trim() || undefined,
      password: newPassword.trim() || undefined,
      createdAt: Date.now(),
    };

    await saveSources([...sources, nextSource]);
    setNewName('');
    setNewUsername('');
    setNewPassword('');
    showToast(`已添加 WebDAV 云盘「${name}」`, 'success');
  };

  const handleTestSource = async (src: SourceConfig) => {
    if (!window.prismApi) return;
    setTestingId(src.id);
    try {
      const res = await window.prismApi.sources.test(src);
      showToast(
        `${src.name}：${res.message}${res.ok ? ` (${res.latencyMs}ms)` : ''}`,
        res.ok ? 'success' : 'warning'
      );
    } finally {
      setTestingId(null);
    }
  };

  const handleRemoveSource = async (src: SourceConfig) => {
    await saveSources(sources.filter((s) => s.id !== src.id));
    await window.prismApi?.library.removeSource(src.id);
    showToast(`已删除「${src.name}」并清理关联海报`, 'info');
  };

  const handleToggleAlist = async () => {
    if (!window.prismApi || alistBusy) return;
    setAlistBusy(true);
    try {
      const running = alistStatus?.state === 'running' || alistStatus?.state === 'external';
      const st = running
        ? await window.prismApi.alist.stop()
        : await window.prismApi.alist.start(settings.alistExePath);
      await refreshAlistStatus();
      showToast(st.message, st.state === 'error' ? 'warning' : 'success');
    } finally {
      setAlistBusy(false);
    }
  };

  const handleDetectProxies = async () => {
    if (!window.prismApi) return;
    setDetectingProxy(true);
    try {
      const list = await window.prismApi.proxy.detect();
      setDetectedProxies(list || []);
      if (!list || list.length === 0) {
        showToast('未检测到本机常见代理端口（请先打开代理客户端）', 'warning');
      } else {
        showToast(`探测到 ${list.length} 个本机代理，点击即可填入`, 'success');
      }
    } finally {
      setDetectingProxy(false);
    }
  };

  const handleTestTmdb = async () => {
    if (!window.prismApi) return;
    setTestingTmdb(true);
    setTmdbTestResult(null);
    try {
      const res = await window.prismApi.tmdb.test();
      setTmdbTestResult({ ok: res.ok, message: res.message });
      showToast(res.message, res.ok ? 'success' : 'warning');
    } finally {
      setTestingTmdb(false);
    }
  };

  const alistOnline = alistStatus?.state === 'running' || alistStatus?.state === 'external';

  return (
    <div className="flex-1 overflow-y-auto px-7 py-6 bg-[#0C0D11]">
      <div className="max-w-5xl mx-auto space-y-6 pb-10">
        {/* 顶部标题 */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-semibold text-white tracking-tight">设置与控制中心</h1>
            <p className="text-xs text-zinc-500 mt-0.5">
              管理你的个人云盘 Alist、TMDB 海报墙刮削、播放器偏好与自动更新
            </p>
          </div>

          <div className="flex items-center gap-1 p-1 rounded-xl bg-white/[0.04] border border-white/[0.07]">
            {(
              [
                { id: 'cloud', label: '云盘与媒体库', icon: Cloud },
                { id: 'playback', label: '播放与桌面', icon: Sliders },
                { id: 'network', label: '网络与 TMDB', icon: Globe },
                { id: 'system', label: '系统与更新', icon: Info },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  onClick={() => switchTab(item.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-all ${
                    tab === item.id
                      ? 'bg-sky-500 text-white shadow-sm'
                      : 'text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* 顶部 4 格系统健康总览卡 */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <button
            onClick={() => switchTab('cloud')}
            className="p-3.5 rounded-2xl cinema-card hover:border-white/15 text-left transition-colors"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] text-zinc-400">本机 Alist</span>
              <span
                className={`w-2 h-2 rounded-full ${
                  alistOnline ? 'bg-emerald-400' : 'bg-zinc-600'
                }`}
              />
            </div>
            <div className="text-xs font-semibold text-zinc-100 mt-1.5 truncate">
              {alistOnline ? '运行中 · 5244' : '未运行'}
            </div>
            <div className="text-[10px] text-zinc-500 mt-0.5 truncate">
              已配置 {webdavSources.length} 个云盘源
            </div>
          </button>

          <button
            onClick={() => switchTab('network')}
            className="p-3.5 rounded-2xl cinema-card hover:border-white/15 text-left transition-colors"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] text-zinc-400">网络代理</span>
              <span
                className={`w-2 h-2 rounded-full ${
                  settings.proxyUrl ? 'bg-sky-400' : 'bg-zinc-600'
                }`}
              />
            </div>
            <div className="text-xs font-semibold text-zinc-100 mt-1.5 truncate">
              {settings.proxyUrl || '系统直连'}
            </div>
            <div className="text-[10px] text-zinc-500 mt-0.5 truncate">
              用于 TMDB 刮削与更新加速
            </div>
          </button>

          <button
            onClick={() => switchTab('network')}
            className="p-3.5 rounded-2xl cinema-card hover:border-white/15 text-left transition-colors"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] text-zinc-400">TMDB 海报墙</span>
              <span
                className={`w-2 h-2 rounded-full ${
                  settings.tmdbApiKey ? 'bg-emerald-400' : 'bg-amber-400'
                }`}
              />
            </div>
            <div className="text-xs font-semibold text-zinc-100 mt-1.5 truncate">
              {settings.tmdbApiKey ? '已配置 API Key' : '待填写 API Key'}
            </div>
            <div className="text-[10px] text-zinc-500 mt-0.5 truncate">
              海报与剧照自动本地缓存
            </div>
          </button>

          <button
            onClick={() => switchTab('system')}
            className="p-3.5 rounded-2xl cinema-card hover:border-white/15 text-left transition-colors"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] text-zinc-400">当前版本</span>
              <span
                className={`w-2 h-2 rounded-full ${
                  updateState.status === 'available' || updateState.status === 'downloaded'
                    ? 'bg-sky-400 animate-pulse'
                    : 'bg-emerald-400'
                }`}
              />
            </div>
            <div className="text-xs font-semibold text-zinc-100 mt-1.5 tabular-nums">
              v{appVersion}
            </div>
            <div className="text-[10px] text-zinc-500 mt-0.5 truncate">
              {updateState.status === 'available'
                ? `发现新版本 v${updateState.version}`
                : updateState.status === 'downloaded'
                ? `v${updateState.version} 已就绪`
                : '支持应用内一键更新'}
            </div>
          </button>
        </div>

        {/* ================= Tab 1: 云盘与媒体库 ================= */}
        {tab === 'cloud' && (
          <div className="space-y-5">
            {/* 本机 Alist 静默托管 */}
            <section className="rounded-2xl cinema-card p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-sky-500/15 text-sky-400 flex items-center justify-center">
                    <Server className="w-4 h-4" />
                  </div>
                  <div>
                    <h2 className="text-sm font-semibold text-zinc-100">
                      本机 Alist 无黑框静默托管
                    </h2>
                    <p className="text-[11px] text-zinc-400 mt-0.5">
                      {alistStatus?.message || '指定本机 alist.exe，打开软件自动后台启动，关闭自动退出'}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={async () => {
                      const picked = await window.prismApi?.alist.pickExe();
                      if (picked) {
                        await updateSettings({ alistExePath: picked });
                        showToast('已保存 alist.exe 路径', 'success');
                      }
                    }}
                    className="h-8 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs text-zinc-200 flex items-center gap-1.5"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    选择 alist.exe
                  </button>
                  <button
                    onClick={() => void handleToggleAlist()}
                    disabled={alistBusy}
                    className={`h-8 px-3.5 rounded-lg text-xs font-medium flex items-center gap-1.5 disabled:opacity-50 ${
                      alistOnline
                        ? 'bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 border border-rose-500/30'
                        : 'bg-emerald-500 hover:bg-emerald-400 text-white'
                    }`}
                  >
                    {alistBusy ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : alistOnline ? (
                      <Square className="w-3 h-3 fill-current" />
                    ) : (
                      <Play className="w-3 h-3 fill-current" />
                    )}
                    {alistOnline ? '停止服务' : '启动 Alist'}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-center pt-1">
                <input
                  type="text"
                  value={settings.alistExePath}
                  onChange={(e) => void updateSettings({ alistExePath: e.target.value })}
                  placeholder="例如：D:\文件\antigravity\alist.exe"
                  className="md:col-span-2 h-9 px-3 rounded-lg bg-white/[0.05] border border-white/[0.08] text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-sky-400/50"
                />
                <label className="flex items-center justify-between px-3 h-9 rounded-lg bg-white/[0.03] border border-white/[0.06] text-xs text-zinc-300 cursor-pointer">
                  <span>随软件启动自动运行</span>
                  <input
                    type="checkbox"
                    checked={settings.alistAutoStart}
                    onChange={(e) => void updateSettings({ alistAutoStart: e.target.checked })}
                    className="accent-sky-500"
                  />
                </label>
              </div>
            </section>

            {/* 添加 WebDAV 云盘 */}
            <section className="rounded-2xl cinema-card p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-zinc-100">添加 WebDAV 云盘 / NAS</h2>
                  <p className="text-[11px] text-zinc-500 mt-0.5">
                    兼容 Alist（百度/夸克/阿里/天翼/123网盘）与群晖/威联通等标准 WebDAV 服务
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">云盘名称</label>
                  <input
                    type="text"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="例如：百度网盘影视"
                    className="w-full h-9 px-3 rounded-lg bg-white/[0.05] border border-white/[0.08] text-xs text-zinc-100 focus:outline-none focus:border-sky-400/50"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">WebDAV 地址</label>
                  <input
                    type="text"
                    value={newUrl}
                    onChange={(e) => setNewUrl(e.target.value)}
                    placeholder="http://127.0.0.1:5244/dav/"
                    className="w-full h-9 px-3 rounded-lg bg-white/[0.05] border border-white/[0.08] text-xs text-zinc-100 focus:outline-none focus:border-sky-400/50"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">账号（如 admin）</label>
                  <input
                    type="text"
                    value={newUsername}
                    onChange={(e) => setNewUsername(e.target.value)}
                    placeholder="WebDAV 用户名"
                    className="w-full h-9 px-3 rounded-lg bg-white/[0.05] border border-white/[0.08] text-xs text-zinc-100 focus:outline-none focus:border-sky-400/50"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">密码</label>
                  <input
                    type="password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="WebDAV 密码"
                    className="w-full h-9 px-3 rounded-lg bg-white/[0.05] border border-white/[0.08] text-xs text-zinc-100 focus:outline-none focus:border-sky-400/50"
                  />
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-3 items-end">
                <div className="flex-1 w-full">
                  <label className="block text-[11px] text-zinc-400 mb-1">
                    扫描根目录（多个路径用逗号隔开，例如 /百度网盘/电影, /百度网盘/剧集）
                  </label>
                  <input
                    type="text"
                    value={newScanRoots}
                    onChange={(e) => setNewScanRoots(e.target.value)}
                    className="w-full h-9 px-3 rounded-lg bg-white/[0.05] border border-white/[0.08] text-xs text-zinc-100 focus:outline-none focus:border-sky-400/50"
                  />
                </div>
                <button
                  onClick={() => void handleAddWebDav()}
                  className="h-9 px-4 rounded-lg bg-sky-500 hover:bg-sky-400 text-xs font-medium text-white flex items-center gap-1.5 shrink-0"
                >
                  <Plus className="w-4 h-4" />
                  添加云盘
                </button>
              </div>
            </section>

            {/* 已配置云盘列表 */}
            <section className="rounded-2xl cinema-card p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-zinc-100">
                  已配置云盘（{webdavSources.length}）
                </h2>
                {webdavSources.length > 0 && (
                  <button
                    onClick={() => void startLibraryScan()}
                    disabled={scanProgress?.running}
                    className="h-8 px-3 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/30 text-xs text-sky-200 flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${scanProgress?.running ? 'animate-spin' : ''}`}
                    />
                    全部扫描入库
                  </button>
                )}
              </div>

              {webdavSources.length === 0 ? (
                <div className="py-8 text-center text-xs text-zinc-500">
                  尚未添加任何 WebDAV 云盘，请在上方填入 Alist 地址后添加
                </div>
              ) : (
                <div className="space-y-2.5">
                  {webdavSources.map((src) => (
                    <div
                      key={src.id}
                      className="p-3.5 rounded-xl bg-white/[0.03] border border-white/[0.06] flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-semibold text-zinc-100">{src.name}</span>
                          <span className="px-1.5 py-0.5 rounded bg-sky-500/15 text-[10px] text-sky-300">
                            WebDAV
                          </span>
                          {src.scanRoots && src.scanRoots.length > 0 && (
                            <span className="text-[11px] text-zinc-500 truncate">
                              目录：{src.scanRoots.join(', ')}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-zinc-500 truncate mt-0.5">{src.url}</div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          onClick={() => void startLibraryScan({ sourceId: src.id })}
                          disabled={scanProgress?.running}
                          className="h-7 px-2.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 text-[11px] text-sky-200 flex items-center gap-1 disabled:opacity-50"
                        >
                          <RefreshCw className="w-3 h-3" />
                          扫描
                        </button>
                        <button
                          onClick={() => void handleTestSource(src)}
                          disabled={testingId === src.id}
                          className="h-7 px-2.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-[11px] text-zinc-200"
                        >
                          {testingId === src.id ? '检测中…' : '测试连接'}
                        </button>
                        <button
                          onClick={() => void handleRemoveSource(src)}
                          className="h-7 w-7 rounded-lg bg-rose-500/10 hover:bg-rose-500/25 text-rose-300 flex items-center justify-center"
                          title="删除该云盘"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}

        {/* ================= Tab 2: 播放与桌面 ================= */}
        {tab === 'playback' && (
          <div className="space-y-5">
            <section className="rounded-2xl cinema-card p-5 space-y-4">
              <h2 className="text-sm font-semibold text-zinc-100">播放与硬件解码</h2>
              <div className="divide-y divide-white/[0.06]">
                <label className="py-3 flex items-center justify-between cursor-pointer">
                  <div>
                    <div className="text-xs font-medium text-zinc-200">开启 GPU 硬件加速解码</div>
                    <div className="text-[11px] text-zinc-500 mt-0.5">
                      4K / HEVC 播放更流畅（修改后下次重启生效）
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.hardwareAcceleration}
                    onChange={(e) =>
                      void updateSettings({ hardwareAcceleration: e.target.checked })
                    }
                    className="accent-sky-500 w-4 h-4"
                  />
                </label>

                <label className="py-3 flex items-center justify-between cursor-pointer">
                  <div>
                    <div className="text-xs font-medium text-zinc-200">自动跳过片头与片尾</div>
                    <div className="text-[11px] text-zinc-500 mt-0.5">
                      按每部剧集记忆的跳过秒数自动衔接下一集
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.autoSkipIntroOutro}
                    onChange={(e) => void updateSettings({ autoSkipIntroOutro: e.target.checked })}
                    className="accent-sky-500 w-4 h-4"
                  />
                </label>

                <label className="py-3 flex items-center justify-between cursor-pointer">
                  <div>
                    <div className="text-xs font-medium text-zinc-200">关闭窗口时最小化到托盘</div>
                    <div className="text-[11px] text-zinc-500 mt-0.5">
                      保持 Alist 后台托管运行，点击托盘图标随时唤出
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.minimizeToTray}
                    onChange={(e) => void updateSettings({ minimizeToTray: e.target.checked })}
                    className="accent-sky-500 w-4 h-4"
                  />
                </label>

                <div className="py-3 flex items-center justify-between gap-4">
                  <div>
                    <div className="text-xs font-medium text-zinc-200">全局老板键</div>
                    <div className="text-[11px] text-zinc-500 mt-0.5">
                      一键静音并隐藏主窗口（例如 Alt+B）
                    </div>
                  </div>
                  <input
                    type="text"
                    value={settings.bossKey}
                    onChange={(e) => void updateSettings({ bossKey: e.target.value })}
                    className="w-32 h-8 px-3 rounded-lg bg-white/[0.06] border border-white/[0.08] text-xs text-zinc-100 text-center focus:outline-none focus:border-sky-400/50"
                  />
                </div>
              </div>
            </section>

            {/* 外置播放器备选 */}
            <section className="rounded-2xl cinema-card p-5 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-zinc-100">
                    外置播放器备选（PotPlayer / MPV / VLC）
                  </h2>
                  <p className="text-[11px] text-zinc-500 mt-0.5">
                    内置 FFmpeg 已支持 MKV 无损画面 + AC3/DTS 自动转码；如需调用外置播放器可在此指定路径
                  </p>
                </div>
                <button
                  onClick={async () => {
                    const picked = await window.prismApi?.externalPlayer.pick();
                    if (picked) {
                      await updateSettings({ externalPlayerPath: picked });
                      showToast('已保存外置播放器路径', 'success');
                    }
                  }}
                  className="h-8 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs text-zinc-200"
                >
                  选择程序
                </button>
              </div>

              <input
                type="text"
                value={settings.externalPlayerPath}
                onChange={(e) => void updateSettings({ externalPlayerPath: e.target.value })}
                placeholder="例如：C:\Program Files\DAUM\PotPlayer\PotPlayerMini64.exe"
                className="w-full h-9 px-3 rounded-lg bg-white/[0.05] border border-white/[0.08] text-xs text-zinc-100 focus:outline-none focus:border-sky-400/50"
              />

              {detectedPlayers.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <span className="text-[11px] text-zinc-500">已探测到本机播放器：</span>
                  {detectedPlayers.map((p) => (
                    <button
                      key={p.exePath}
                      onClick={() => void updateSettings({ externalPlayerPath: p.exePath })}
                      className="px-2.5 py-1 rounded-full bg-white/[0.05] hover:bg-sky-500/20 text-[11px] text-zinc-300 hover:text-sky-200 border border-white/[0.07]"
                    >
                      {p.name}
                    </button>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}

        {/* ================= Tab 3: 网络与 TMDB ================= */}
        {tab === 'network' && (
          <div className="space-y-5">
            {/* 本机网络代理 + GitHub 加速 */}
            <section className="rounded-2xl cinema-card p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-zinc-100">本机网络代理与更新加速</h2>
                  <p className="text-[11px] text-zinc-500 mt-0.5">
                    用于 TMDB 刮削、海报拉取与 GitHub 自动更新（本机 Alist 127.0.0.1 始终直连不受影响）
                  </p>
                </div>
                <button
                  onClick={() => void handleDetectProxies()}
                  disabled={detectingProxy}
                  className="h-8 px-3 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/30 text-xs text-sky-200 flex items-center gap-1.5"
                >
                  {detectingProxy ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Globe className="w-3.5 h-3.5" />
                  )}
                  自动探测本机代理
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">
                    本机代理地址（HTTP / SOCKS5）
                  </label>
                  <input
                    type="text"
                    value={settings.proxyUrl}
                    onChange={(e) => void updateSettings({ proxyUrl: e.target.value })}
                    placeholder="例如：http://127.0.0.1:7897（留空则直连）"
                    className="w-full h-9 px-3 rounded-lg bg-white/[0.05] border border-white/[0.08] text-xs text-zinc-100 focus:outline-none focus:border-sky-400/50"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">
                    GitHub 更新下载加速前缀（可选）
                  </label>
                  <input
                    type="text"
                    value={settings.githubProxyUrl}
                    onChange={(e) => void updateSettings({ githubProxyUrl: e.target.value })}
                    placeholder="例如：https://gh-proxy.com/（无代理时可提速）"
                    className="w-full h-9 px-3 rounded-lg bg-white/[0.05] border border-white/[0.08] text-xs text-zinc-100 focus:outline-none focus:border-sky-400/50"
                  />
                </div>
              </div>

              {detectedProxies.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] text-zinc-500">点选立即填入：</span>
                  {detectedProxies.map((p) => (
                    <button
                      key={p.url}
                      onClick={async () => {
                        await updateSettings({ proxyUrl: p.url });
                        showToast(`已启用代理 ${p.url}`, 'success');
                      }}
                      className="px-2.5 py-1 rounded-full bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/30 text-[11px] text-emerald-200"
                    >
                      {p.name} ({p.url})
                    </button>
                  ))}
                </div>
              )}
            </section>

            {/* TMDB 配置 */}
            <section className="rounded-2xl cinema-card p-5 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-indigo-500/15 text-indigo-400 flex items-center justify-center">
                    <KeyRound className="w-4 h-4" />
                  </div>
                  <div>
                    <h2 className="text-sm font-semibold text-zinc-100">TMDB 影院海报刮削配置</h2>
                    <p className="text-[11px] text-zinc-500 mt-0.5">
                      所有刮削到的海报与剧照均自动缓存在本地磁盘，下次启动秒加载
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => void handleTestTmdb()}
                  disabled={testingTmdb}
                  className="h-8 px-3.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-xs font-medium text-white flex items-center gap-1.5 disabled:opacity-50"
                >
                  {testingTmdb ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  )}
                  测试 TMDB 连通性
                </button>
              </div>

              <div className="space-y-3">
                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">
                    TMDB API Key（v3 密钥或 v4 Read Access Token）
                  </label>
                  <input
                    type="password"
                    value={settings.tmdbApiKey}
                    onChange={(e) => void updateSettings({ tmdbApiKey: e.target.value })}
                    placeholder="粘贴你的免费 TMDB API Key"
                    className="w-full h-9 px-3 rounded-lg bg-white/[0.05] border border-white/[0.08] text-xs text-zinc-100 focus:outline-none focus:border-sky-400/50"
                  />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1">
                      TMDB 接口地址（默认官方，可改镜像）
                    </label>
                    <input
                      type="text"
                      value={settings.tmdbApiBaseUrl}
                      onChange={(e) => void updateSettings({ tmdbApiBaseUrl: e.target.value })}
                      className="w-full h-9 px-3 rounded-lg bg-white/[0.05] border border-white/[0.08] text-xs text-zinc-100 focus:outline-none focus:border-sky-400/50"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1">
                      TMDB 图片域名（默认官方，可改镜像）
                    </label>
                    <input
                      type="text"
                      value={settings.tmdbImageBaseUrl}
                      onChange={(e) => void updateSettings({ tmdbImageBaseUrl: e.target.value })}
                      className="w-full h-9 px-3 rounded-lg bg-white/[0.05] border border-white/[0.08] text-xs text-zinc-100 focus:outline-none focus:border-sky-400/50"
                    />
                  </div>
                </div>

                {tmdbTestResult && (
                  <div
                    className={`p-3 rounded-xl text-xs border ${
                      tmdbTestResult.ok
                        ? 'bg-emerald-500/10 border-emerald-400/30 text-emerald-200'
                        : 'bg-rose-500/10 border-rose-400/30 text-rose-200'
                    }`}
                  >
                    {tmdbTestResult.message}
                  </div>
                )}
              </div>
            </section>
          </div>
        )}

        {/* ================= Tab 4: 系统与更新 ================= */}
        {tab === 'system' && (
          <div className="space-y-5">
            {/* App 内一键自动更新卡片 */}
            <section className="rounded-2xl cinema-card p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3.5">
                  <img
                    src="./icon.png"
                    alt="PrismPlay"
                    className="w-12 h-12 rounded-2xl shadow-lg"
                  />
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
                    disabled={
                      updateState.status === 'checking' || updateState.status === 'downloading'
                    }
                    className="h-8 px-3.5 rounded-lg bg-white/[0.07] hover:bg-white/[0.13] text-xs text-zinc-100 flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${
                        updateState.status === 'checking' ? 'animate-spin' : ''
                      }`}
                    />
                    检查更新
                  </button>

                  {updateState.status === 'available' && (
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
                      安装并重启
                    </button>
                  )}

                  <button
                    onClick={() =>
                      void window.prismApi?.updater.openReleases(updateState.downloadUrl)
                    }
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
        )}
      </div>
    </div>
  );
};
