import React, { useEffect, useState } from 'react';
import { useApp } from '@/context/AppContext';

export const PlaybackSettingsTab=({section}:{section:'playback'|'buffer'|'desktop'})=>{
  const { settings, updateSettings, showToast } = useApp();
  const [detectedPlayers, setDetectedPlayers] = useState<Array<{ name: string; exePath: string }>>(
    []
  );

  useEffect(() => {
    if(section!=='playback')return;
    void window.prismApi?.externalPlayer.detect().then((list) => setDetectedPlayers(list || []));
  }, [section]);

  return (
    <div className="space-y-5">
      <section className="rounded-2xl cinema-card p-5 space-y-4">
{section==='desktop' && <>
        <div className="flex flex-wrap items-center gap-4 text-sm">
          <strong>界面主题</strong>
          {([['ice','冰蓝'],['night','极夜'],['graphite','石墨'],['oled','OLED 纯黑']] as const).map(([id,name])=>
            <button key={id} aria-pressed={(settings.theme||'ice')===id} onClick={()=>void updateSettings({theme:id})}
              className="rounded-lg px-3 py-2 bg-white/5 aria-pressed:text-sky-200 aria-pressed:bg-sky-400/20">{name}</button>)}
          <label><input type="checkbox" checked={!!settings.reduceMotion} onChange={e=>void updateSettings({reduceMotion:e.target.checked})}/> 减少动画</label>
        </div>
        <div className="divide-y divide-white/[0.06]">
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
</>}
{section==='playback' && <>
        <h2 className="text-base font-semibold text-zinc-100">播放内核与画质</h2>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-sm">
          {([
            ['cinemaEngine','播放内核','auto',[['auto','自动 · 4K / HDR / MKV 用 MPV'],['native','MPV 原画窗口'],['web','网页内核']]],
            ['cinemaRtx','NVIDIA 视频增强 · 实验','off',[['off','关闭'],['super','RTX 视频超分 · 1080p 及以下'],['hdr','RTX True HDR · 需要 HDR 屏幕']]],
            ['cinemaMotion','MPV 补帧','off',[['off','原始帧率'],['rife','RIFE AI · 2 倍帧率'],['display','GPU 显示同步插值'],['motion','运动估计 48 fps · 低分辨率实验']]],
            ['cinemaAudio','MPV 声音','normal',[['normal','原声'],['voice','对白增强'],['night','夜间压缩']]],
            ['cinemaPreset','画面预设','original',[['original','原画'],['cinema','影院'],['bright','鲜艳'],['anime','动漫'],['eco','节能 · 关闭补帧']]],
          ] as const).map(([key,label,fallback,items])=><label key={key} className="grid gap-2 text-zinc-300">{label}
            <select className="rounded-lg bg-zinc-800 p-2" value={settings[key]??fallback}
              onChange={e=>void updateSettings({[key]:e.target.value})}>
              {items.map(([id,name])=><option key={id} value={id}>{name}</option>)}
            </select>
          </label>)}
        </div>
        <div className="flex flex-wrap gap-5 text-xs">
          {settings.cinemaMotion==='rife' && settings.cinemaPreset!=='eco' &&
            <label className="flex flex-wrap gap-3 items-center w-full">RIFE 处理模式
              <select className="rounded-lg bg-zinc-800 p-2" value={settings.cinemaRifeMode??'auto'}
                onChange={e=>void updateSettings({cinemaRifeMode:e.target.value as 'auto'|'light'|'parallel'})}>
                <option value="auto">自动 · 持续掉帧先降低并发</option>
                <option value="light">低占用 · 单帧处理</option>
                <option value="parallel">并行 · 双帧处理</option>
              </select>
              <span className="text-zinc-400">适用于 1080p 及以下、最高 30 fps 的 SDR 片源。下次播放生效。</span>
            </label>}
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={settings.autoFailover!==false} onChange={e=>void updateSettings({autoFailover:e.target.checked})}/>
            播放失败时自动尝试同集备用线路
          </label>
          {([['cinemaStandalone','使用独立 MPV 窗口'],['cinemaBorder','显示系统窗口边框'],['cinemaSdr','HDR 映射到 SDR'],['cinemaDeband','去色带'],['cinemaSharpen','锐化']] as const).map(([key,label])=>
            <label key={key}><input className="mr-2 accent-sky-400" type="checkbox" checked={!!settings[key]} onChange={e=>void updateSettings({[key]:e.target.checked})}/>{label}</label>)}
        </div>
<p className="settings-note">设置在下次播放时生效。RIFE 适用于最高 1080p、30 fps 的 SDR 视频。4K 建议保留原始帧率或使用显示同步。普通屏幕播放 HDR 时可尝试 SDR 映射。</p>
{settings.cinemaRtx && settings.cinemaRtx!=='off' && (!settings.hardwareAcceleration||settings.cinemaMotion==='rife'||settings.cinemaMotion==='motion'||settings.cinemaPreset==='eco'||(settings.cinemaRtx==='hdr'&&settings.cinemaSdr)) &&
  <p className="settings-warning" role="status">当前组合不会启用 RTX 增强。请启用硬解，关闭 RIFE、运动估计和节能预设。使用 True HDR 时还需关闭 SDR 映射。</p>}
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

          <label className="py-3 flex items-center justify-between gap-4 text-xs">
            <span>锁定原画起播<br/><span className="text-zinc-400">不自动切换至夸克极速流，仍可在播放时手动选择。</span></span>
            <input type="checkbox" checked={!!settings.cinemaLockOriginal} onChange={e=>void updateSettings({cinemaLockOriginal:e.target.checked})}/>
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
              disabled={settings.cinemaLockOriginal} checked={!settings.cinemaLockOriginal && settings.quarkStartMode === 'fast'}
              onChange={(e) => void updateSettings({ quarkStartMode: e.target.checked ? 'fast' : 'original' })}
              className="accent-sky-500 w-4 h-4"
            />
          </label>

        </div>
</>}
{section==='buffer' && <><h2>预读策略</h2>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-sm">
          {([
            ['cinemaPlan','预读策略','auto',[['auto','自动 · 根据码率与下载速度调整'],['lite','节省流量 · 30 秒'],['balanced','均衡 · 180 秒'],['smooth','流畅 · 300 秒'],['uhd','4K 原盘 · 600 秒'],['custom','自定义']]],
            ['cinemaBuffer','内存预读上限','512',['64','256','512','1024','2048'].map(x=>[x,x+' MiB'])]
          ] as const).map(([key,label,fallback,items])=><label key={key} className="grid gap-2 text-zinc-300">{label}
            <select className="rounded-lg bg-zinc-800 p-2" value={settings[key]??fallback}
              onChange={e=>void updateSettings({[key]:key==='cinemaBuffer'?Number(e.target.value):e.target.value})}>
              {items.map(([id,name])=><option key={id} value={id}>{name}</option>)}
            </select>
          </label>)}
        </div>
<label className="flex gap-2 items-center text-sm"><input type="checkbox" checked={!!settings.cinemaDisk} onChange={e=>void updateSettings({cinemaDisk:e.target.checked})}/>使用临时磁盘缓存</label>
<p className="settings-note">预读时间受视频码率、可用空间和网络速度限制。磁盘缓存会持续写入视频数据。</p>
        {settings.cinemaDisk && <label className="flex flex-wrap items-center gap-3 text-sm">
          磁盘预读预算
          <select className="rounded-lg bg-zinc-800 p-2" value={settings.cinemaDiskGiB??4}
            onChange={e=>void updateSettings({cinemaDiskGiB:Number(e.target.value)})}>
            {[2,4,8,12,20].map(n=><option key={n} value={n}>{n} GiB</option>)}
          </select>
          <span className="text-xs text-zinc-400">按码率估算预读时长，额外可用空间不足 2 GiB 时回退到内存。</span>
        </label>}
        {settings.cinemaPlan==='custom' && <div className="flex flex-wrap gap-5 text-xs">
          {(['cinemaAhead','cinemaBack'] as const).map((key,i)=><label key={key}>{i?'回看':'向前预读'}目标（秒）
            <input type="number" min={i?0:10} max={i?300:1200} className="ml-3 bg-white/10 p-2 rounded-lg w-24"
              defaultValue={settings[key]??(i?30:180)} onBlur={e=>{const n=Math.min(i?300:1200,Math.max(i?0:10,Number(e.target.value)));e.target.value=String(n);void updateSettings({[key]:n})}}/>
          </label>)}
        </div>}
        <div className="flex flex-wrap gap-5 text-xs">
          <label className="flex items-center gap-2">下一集预热
            <select disabled={settings.cinemaNext===false} className="rounded-lg bg-zinc-800 p-2" value={settings.cinemaPreheat??85}
              onChange={e=>void updateSettings({cinemaPreheat:Number(e.target.value)})}>
              <option value={0}>关闭预热</option>
              {[75,85,95].map(n=><option key={n} value={n}>播放至 {n}%</option>)}
            </select>
          </label>
          <label><input type="checkbox" checked={settings.cinemaNext!==false} onChange={e=>void updateSettings({cinemaNext:e.target.checked})}/> 自动连播下一集</label>
        </div>
        <div className="divide-y divide-white/[0.06]">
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
        </div>
</>}
      </section>
{section==='desktop' && <section className="cinema-card rounded-2xl p-5">
  <h2>原画播放快捷键</h2>
  <dl className="runtime-list">{[['播放或暂停','Space'],['快进或后退 5 秒','← / →'],['跳转 30 秒','Shift + ← / →'],['音量','↑ / ↓'],['静音','M'],['音轨 / 字幕','A / S'],['全屏','F'],['播放统计','I'],['切换已配置的增强','Ctrl + G'],['收起面板或退出','Esc']].map(([name,key])=>
    <div key={name}><dt>{name}</dt><dd><kbd>{key}</kbd></dd></div>)}</dl>
</section>}
{section==='playback' && (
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
)}
    </div>
  );
};
