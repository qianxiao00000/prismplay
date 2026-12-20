import React, { useState } from 'react';
import {
  FolderOpen,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  Server,
  Square,
  Trash2,
} from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { SourceConfig } from '@/types/media';

export const CloudSettingsTab: React.FC = () => {
  const {
    sources,
    settings,
    scanProgress,
    alistStatus,
    refreshAlistStatus,
    saveSources,
    updateSettings,
    startLibraryScan,
    showToast,
  } = useApp();

  const [newName, setNewName] = useState('');
  const [newUrl, setNewUrl] = useState('http://127.0.0.1:5244/dav/');
  const [newUsername, setNewUsername] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newScanRoots, setNewScanRoots] = useState('/电影, /剧集');
  const [testingId, setTestingId] = useState<string | null>(null);
  const [alistBusy, setAlistBusy] = useState(false);

  const webdavSources = sources.filter((s) => s.type === 'webdav');
  const alistOnline = alistStatus?.state === 'running' || alistStatus?.state === 'external';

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
      const st = alistOnline
        ? await window.prismApi.alist.stop()
        : await window.prismApi.alist.start(settings.alistExePath);
      await refreshAlistStatus();
      showToast(st.message, st.state === 'error' ? 'warning' : 'success');
    } finally {
      setAlistBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* 本机 Alist 静默托管 */}
      <section className="rounded-2xl cinema-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-sky-500/15 text-sky-400 flex items-center justify-center">
              <Server className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-zinc-100">本机 Alist 无黑框静默托管</h2>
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
            placeholder="例如：D:\Tools\alist\alist.exe"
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
        <div>
          <h2 className="text-sm font-semibold text-zinc-100">添加 WebDAV 云盘 / NAS</h2>
          <p className="text-[11px] text-zinc-500 mt-0.5">
            兼容 Alist（百度/夸克/阿里/天翼/123网盘）与群晖/威联通等标准 WebDAV 服务
          </p>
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
              扫描根目录（多个路径用逗号隔开，例如 /夸克网盘/PrismPlay, /百度网盘/PrismPlay）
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
              <RefreshCw className={`w-3.5 h-3.5 ${scanProgress?.running ? 'animate-spin' : ''}`} />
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

      {/* P2：本机硬盘影片目录直挂媒体库（与云盘影片统一刮削入同一面海报墙，零网络延迟秒播） */}
      <section className="rounded-2xl cinema-card p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-zinc-100">
              本机硬盘影片目录（零延迟直播入海报墙）
            </h2>
            <p className="text-[11px] text-zinc-500 mt-0.5">
              直接添加本机电影/剧集文件夹，自动与云盘一起刮削 TMDB 海报，支持同片多版本合并
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={async () => {
                const picked = await window.prismApi?.media.pickDirectory('选择本地影片文件夹');
                if (!picked) return;
                const current = settings.localMediaDirs || [];
                if (current.includes(picked)) {
                  showToast('该文件夹已在列表中', 'info');
                  return;
                }
                await updateSettings({ localMediaDirs: [...current, picked] });
                showToast(`已添加本地目录：${picked}`, 'success');
              }}
              className="h-8 px-3 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/35 text-xs text-emerald-200 flex items-center gap-1.5"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              添加本地文件夹
            </button>
            {(settings.localMediaDirs || []).length > 0 && (
              <button
                onClick={async () => {
                  const res = await window.prismApi?.library.scanLocalFolders();
                  if (res?.message) showToast(res.message, 'success');
                }}
                disabled={scanProgress?.running}
                className="h-8 px-3 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-xs font-medium text-white flex items-center gap-1.5"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${scanProgress?.running ? 'animate-spin' : ''}`} />
                扫描本地目录
              </button>
            )}
          </div>
        </div>

        {(settings.localMediaDirs || []).length === 0 ? (
          <div className="py-5 text-center text-xs text-zinc-500">
            暂未添加本地硬盘目录，点击右上角「添加本地文件夹」即可导入本机 4K 电影
          </div>
        ) : (
          <div className="space-y-2">
            {(settings.localMediaDirs || []).map((dir) => (
              <div
                key={dir}
                className="px-3.5 py-2.5 rounded-xl bg-white/[0.03] border border-white/[0.06] flex items-center justify-between gap-3"
              >
                <span className="text-xs text-zinc-200 truncate">{dir}</span>
                <button
                  onClick={async () => {
                    const next = (settings.localMediaDirs || []).filter((d) => d !== dir);
                    await updateSettings({ localMediaDirs: next });
                    showToast('已移除本地目录', 'info');
                  }}
                  className="h-7 w-7 rounded-lg bg-rose-500/10 hover:bg-rose-500/25 text-rose-300 flex items-center justify-center shrink-0"
                  title="移除目录"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
