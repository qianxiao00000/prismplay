import React, { useEffect, useState } from 'react';
import { useApp } from '@/context/AppContext';

export const PlaybackSettingsTab: React.FC = () => {
  const { settings, updateSettings, showToast } = useApp();
  const [detectedPlayers, setDetectedPlayers] = useState<Array<{ name: string; exePath: string }>>(
    []
  );

  useEffect(() => {
    void window.prismApi?.externalPlayer.detect().then((list) => setDetectedPlayers(list || []));
  }, []);

  return (
    <div className="space-y-5">
      <section className="rounded-2xl cinema-card p-5 space-y-4">
        <h2 className="text-base font-semibold text-zinc-100">播放内核与画质</h2>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-sm">
          {([
            ['cinemaEngine','播放内核','auto',[['auto','自动 · 4K / HDR / MKV 用 MPV'],['native','MPV 原画窗口'],['web','网页内核']]],
            ['cinemaMotion','MPV 补帧','off',[['off','原始帧率'],['display','GPU 显示同步插值'],['motion','运动估计 48 fps · 低分辨率实验']]],
            ['cinemaAudio','MPV 声音','normal',[['normal','原声'],['voice','对白增强'],['night','夜间压缩']]],
            ['cinemaBuffer','MPV 预读上限','512',['64','256','512','1024'].map(x=>[x,x+' MiB'])]
          ] as const).map(([key,label,fallback,items])=><label key={key} className="grid gap-2 text-zinc-300">{label}
            <select className="rounded-lg bg-zinc-800 p-2" value={settings[key]??fallback}
              onChange={e=>void updateSettings({[key]:key==='cinemaBuffer'?Number(e.target.value):e.target.value})}>
              {items.map(([id,name])=><option key={id} value={id}>{name}</option>)}
            </select>
          </label>)}
        </div>
        <div className="flex flex-wrap gap-5 text-xs">
          {([['cinemaSdr','HDR 映射到 SDR'],['cinemaDeband','去色带'],['cinemaSharpen','锐化']] as const).map(([key,label])=>
            <label key={key}><input className="mr-2 accent-sky-400" type="checkbox" checked={!!settings[key]} onChange={e=>void updateSettings({[key]:e.target.checked})}/>{label}</label>)}
        </div>
        <p className="text-xs leading-6 text-zinc-400">MPV 默认向前预读至多 180 秒或 512 MiB，按 B 查看缓存秒数。设置下次播放生效。4K 建议使用原帧率或显示同步。运动估计使用 CPU，缩放到 640 像素宽，仅适合低帧率 SDR。HDR 映射适合普通 SDR 显示器。</p>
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
              onChange={(e) => void updateSettings({ hardwareAcceleration: e.target.checked })}
              className="accent-sky-500 w-4 h-4"
            />
          </label>

          <label className="py-3 flex items-center justify-between cursor-pointer">
            <div>
              <div className="text-xs font-medium text-zinc-200">夸克云盘默认优先极速流秒开</div>
              <div className="text-[11px] text-zinc-500 mt-0.5">
                默认原画。开启后在网页内核中优先使用低码率极速流。
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.quarkStartMode === 'fast'}
              onChange={(e) => void updateSettings({ quarkStartMode: e.target.checked ? 'fast' : 'original' })}
              className="accent-sky-500 w-4 h-4"
            />
          </label>

          <label className="py-3 flex items-center justify-between cursor-pointer">
            <div>
              <div className="text-xs font-medium text-zinc-200">播放页柔和环境流光（Ambient Glow）</div>
              <div className="text-[11px] text-zinc-500 mt-0.5">
                窗口模式下根据影片海报主色调投射影院级暗色呼吸光晕
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.ambientGlowEnabled !== false}
              onChange={(e) => void updateSettings({ ambientGlowEnabled: e.target.checked })}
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
  );
};
