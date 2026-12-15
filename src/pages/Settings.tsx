import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  CheckCircle2,
  Cloud,
  Cpu,
  Download,
  FolderOpen,
  HardDrive,
  Info,
  Play,
  Plus,
  RefreshCw,
  Server,
  Trash2,
  Upload,
} from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { CachedMediaItem, SourceConfig, SourceType } from '@/types/media';
import { formatBytes } from '@/utils/format';

export const Settings: React.FC = () => {
  const [searchParams] = useSearchParams();
  const initialTab = (searchParams.get('tab') as 'sources' | 'general' | 'storage' | 'about') || 'sources';
  const preset = searchParams.get('preset');

  const {
    sources,
    settings,
    appVersion,
    dataDir,
    updateState,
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
  const [srcType, setSrcType] = useState<SourceType>(preset === 'webdav' ? 'webdav' : 'json_api');
  const [srcUrl, setSrcUrl] = useState('');
  const [srcUser, setSrcUser] = useState('');
  const [srcPass, setSrcPass] = useState('');
  const [testingId, setTestingId] = useState<string | null>(null);

  // 设置草稿
  const [tmdbKey, setTmdbKey] = useState(settings.tmdbApiKey);
  const [bossKey, setBossKey] = useState(settings.bossKey);
  const [maxCacheGB, setMaxCacheGB] = useState(settings.maxCacheSizeGB);

  // 离线缓存列表
  const [cacheInfo, setCacheInfo] = useState<{
    items: CachedMediaItem[];
    totalBytes: number;
    maxBytes: number;
    cacheDir: string;
  }>({ items: [], totalBytes: 0, maxBytes: 10 * 1024 ** 3, cacheDir: '' });

  useEffect(() => {
    setTmdbKey(settings.tmdbApiKey);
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
    setSrcType('json_api');
    setSrcUrl('');
    setSrcUser('');
    setSrcPass('');
  };

  const handleSaveSource = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!srcName.trim() || !srcUrl.trim()) {
      showToast('请填写片源名称和地址', 'warning');
      return;
    }

    const payload: SourceConfig = {
      id: editingId || `src_${Date.now()}`,
      name: srcName.trim(),
      type: srcType,
      url: srcUrl.trim(),
      enabled: true,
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
    setSrcUrl(src.url);
    setSrcUser(src.username || '');
    setSrcPass(src.password || '');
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

  return (
    <div className="flex-1 overflow-y-auto px-6 py-5">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex items-center justify-between">
          <h1 className="text-lg font-semibold text-zinc-100">设置与配置中心</h1>
          <div className="flex items-center gap-1 p-1 rounded-xl bg-white/[0.04] border border-white/[0.07]">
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

        {/* Tab 1: 多片源配置池（零硬编码） */}
        {tab === 'sources' && (
          <div className="space-y-5">
            <form onSubmit={(e) => void handleSaveSource(e)} className="p-5 rounded-2xl glass-panel space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-zinc-100">
                    {editingId ? '编辑片源' : '添加新片源'}
                  </h2>
                  <p className="text-xs text-zinc-500 mt-0.5">
                    支持标准公开 JSON/REST 视频源 API、公开 M3U/M3U8 列表 URL 及个人 WebDAV 目录
                  </p>
                </div>
                <div className="flex items-center gap-2">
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
                  placeholder="片源名称（如：家庭 NAS / 公开 M3U）"
                  className="px-3 h-9 rounded-lg bg-white/[0.05] border border-white/[0.08] text-xs text-zinc-100 focus:outline-none focus:border-sky-400/50"
                />
                <select
                  value={srcType}
                  onChange={(e) => setSrcType(e.target.value as SourceType)}
                  className="px-3 h-9 rounded-lg bg-[#1c1c22] border border-white/[0.08] text-xs text-zinc-100 focus:outline-none focus:border-sky-400/50"
                >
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
                      : 'https://example.com/api.php/provide/vod/'
                  }
                  className="md:col-span-2 px-3 h-9 rounded-lg bg-white/[0.05] border border-white/[0.08] text-xs text-zinc-100 focus:outline-none focus:border-sky-400/50"
                />
              </div>

              {srcType === 'webdav' && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <input
                    type="text"
                    value={srcUser}
                    onChange={(e) => setSrcUser(e.target.value)}
                    placeholder="WebDAV 用户名（可选）"
                    className="px-3 h-9 rounded-lg bg-white/[0.05] border border-white/[0.08] text-xs text-zinc-100 focus:outline-none focus:border-sky-400/50"
                  />
                  <input
                    type="password"
                    value={srcPass}
                    onChange={(e) => setSrcPass(e.target.value)}
                    placeholder="WebDAV 密码 / 应用专用密钥（可选）"
                    className="px-3 h-9 rounded-lg bg-white/[0.05] border border-white/[0.08] text-xs text-zinc-100 focus:outline-none focus:border-sky-400/50"
                  />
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

            {/* 片源列表 */}
            <div className="p-5 rounded-2xl glass-panel space-y-3">
              <div className="text-sm font-semibold text-zinc-100">
                已配置片源（{sources.length}）
              </div>
              {sources.length === 0 ? (
                <div className="py-10 text-center text-xs text-zinc-500">
                  软件内无任何硬编码片源，请在上方手动添加或导入您的 JSON 配置文件。
                </div>
              ) : (
                <div className="space-y-2">
                  {sources.map((src) => (
                    <div
                      key={src.id}
                      className="p-3 rounded-xl glass-surface flex items-center justify-between gap-3"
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
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-medium text-zinc-100 truncate">
                              {src.name}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-white/[0.07] text-[10px] text-sky-300 uppercase">
                              {src.type}
                            </span>
                          </div>
                          <div className="text-[11px] text-zinc-500 truncate mt-0.5">
                            {src.url}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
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
                          编辑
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
                  ))}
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

            <div className="space-y-2">
              <div className="text-sm font-medium text-zinc-100">
                TMDB API Key（可选 · 自动刮削高清海报、剧照、评分与演员表）
              </div>
              <div className="flex items-center gap-2 max-w-xl">
                <input
                  type="password"
                  value={tmdbKey}
                  onChange={(e) => setTmdbKey(e.target.value)}
                  placeholder="输入 TMDB v3 API Key（留空则仅展示片源自带信息）"
                  className="flex-1 px-3 h-9 rounded-lg bg-white/[0.05] border border-white/[0.08] text-zinc-100"
                />
                <button
                  onClick={async () => {
                    await updateSettings({ tmdbApiKey: tmdbKey.trim() });
                    showToast('TMDB API Key 已保存', 'success');
                  }}
                  className="h-9 px-4 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 text-sky-200 font-medium"
                >
                  保存
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Tab 3: 数据目录同步与离线缓存 */}
        {tab === 'storage' && (
          <div className="space-y-5 text-xs">
            <div className="p-5 rounded-2xl glass-panel space-y-4">
              <div className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
                <Cloud className="w-4 h-4 text-sky-400" />
                自定义数据存储目录（支持 OneDrive / 云盘多机自动同步）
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
                  onClick={() => void window.prismApi?.media.openPath(settings.customDataDir || dataDir)}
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

              <div className="flex items-center gap-2">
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
                    disabled={updateState.status === 'checking' || updateState.status === 'downloading'}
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
    </div>
  );
};
