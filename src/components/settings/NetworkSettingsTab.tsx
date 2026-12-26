import React, { useState } from 'react';
import { CheckCircle2, Globe, KeyRound, Loader2 } from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { DetectedProxyItem } from '@/types/media';

export const NetworkSettingsTab: React.FC = () => {
  const { settings, updateSettings, showToast } = useApp();
  const [detectedProxies, setDetectedProxies] = useState<DetectedProxyItem[]>([]);
  const [detectingProxy, setDetectingProxy] = useState(false);
  const [checks,setChecks]=useState<Array<{name:string;route:string;ms:number;status:string}>>([]);
  const [testing,setTesting]=useState(false);
  const [testingTmdb, setTestingTmdb] = useState(false);
  const [tmdbTestResult, setTmdbTestResult] = useState<{ ok: boolean; message: string } | null>(
    null
  );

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

  return (
    <div className="space-y-5">
      <section className="border-b border-white/10 pb-4">
        <button className="rounded-lg px-4 py-2 bg-sky-500 text-sm text-white" disabled={testing} onClick={async()=>{
          setTesting(true);
          try {setChecks(await window.prismApi!.app.diagnose())}catch{showToast('诊断失败','warning')}finally{setTesting(false)}
        }}>{testing?'检测中…':'检测搜索、海报与更新服务'}</button>
        {checks.map(row=><div key={row.name} className="grid grid-cols-4 py-2 gap-3 text-xs text-zinc-300">
          <span>{row.name}</span><span>{row.status}</span><span>{row.ms} ms</span><span>{row.route}</span>
        </div>)}
      </section>
      <div className="flex flex-wrap items-center gap-3 text-sm text-zinc-300">
        <button className="bg-sky-500/15 rounded-lg px-3 py-2" onClick={()=>void updateSettings({proxyUrl:''})}>跟随系统</button>
        <button className="bg-white/10 rounded-lg px-3 py-2" onClick={()=>void updateSettings({proxyUrl:'direct'})}>直连</button>
        <span>配置 · {settings.proxyUrl==='direct'?'直连':settings.proxyUrl?'手动代理（本机端口离线时跟随系统）':'跟随系统'}</span>
      </div>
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
      <div className="flex flex-wrap items-center gap-3 text-sm text-zinc-300">
        <button className="bg-sky-500/15 rounded-lg px-3 py-2" onClick={()=>void updateSettings({proxyUrl:''})}>跟随系统</button>
        <button className="bg-white/10 rounded-lg px-3 py-2" onClick={()=>void updateSettings({proxyUrl:'direct'})}>直连</button>
        <span>配置 · {settings.proxyUrl==='direct'?'直连':settings.proxyUrl?'手动代理（本机端口离线时跟随系统）':'跟随系统'}</span>
      </div>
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
  );
};
