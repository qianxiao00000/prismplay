import React, { useState } from 'react';
import {
  Check,
  Clock,
  FastForward,
  Moon,
  RotateCcw,
  Sliders,
  Subtitles,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import {
  ExternalSubtitleTrack,
  MediaPreference,
  ProbedAudioTrack,
  ProbedSubtitleTrack,
} from '@/types/media';
import { formatDuration } from '@/utils/format';

export type SleepTimerMode = 'off' | 'episode' | '30m' | '60m';

export interface EmbeddedTrackInfo {
  id: string;
  label: string;
  language?: string;
}

interface SubtitleVideoMenuProps {
  open: boolean;
  onClose: () => void;
  pref: MediaPreference;
  onChangePref: (patch: Partial<MediaPreference>) => void;
  subtitleName: string | null;
  subtitleEncoding?: string | null;
  availableWebDavSubtitles: ExternalSubtitleTrack[];
  activeWebDavSubtitleUrl: string | null;
  onSelectWebDavSubtitle: (track: ExternalSubtitleTrack) => void;
  embeddedSubtitles: EmbeddedTrackInfo[];
  activeEmbeddedSubtitleId: string | null;
  onSelectEmbeddedSubtitle: (id: string | null) => void;
  ffmpegSubtitles?: ProbedSubtitleTrack[];
  activeFfmpegSubIndex?: number | null;
  extractingSubIndex?: number | null;
  onSelectFfmpegSubtitle?: (track: ProbedSubtitleTrack) => void;
  onPickSubtitle: () => void;
  onClearSubtitle: () => void;
  embeddedAudioTracks: EmbeddedTrackInfo[];
  activeAudioTrackId: string | null;
  onSelectAudioTrack: (id: string) => void;
  ffmpegAudioTracks?: ProbedAudioTrack[];
  activeFfmpegAudioIndex?: number;
  onSelectFfmpegAudio?: (audioIndex: number) => void;
  volumePercent: number;
  onVolumeChange: (val: number) => void;
  nightVoiceMode: boolean;
  onToggleNightVoice: (val: boolean) => void;
  sleepMode: SleepTimerMode;
  sleepRemainSec: number | null;
  onChangeSleepMode: (mode: SleepTimerMode) => void;
  currentTime: number;
  duration: number;
  holdSpeed: number;
  onChangeHoldSpeed: (speed: 2 | 3) => void;
  abLoop?: { a: number | null; b: number | null };
  onSetAbLoopA?: () => void;
  onSetAbLoopB?: () => void;
  onClearAbLoop?: () => void;
  onStepFrame?: (dir: -1 | 1) => void;
  onFitWindowAspect?: () => void;
}

export const SubtitleVideoMenu: React.FC<SubtitleVideoMenuProps> = ({
  open,
  onClose,
  pref,
  onChangePref,
  subtitleName,
  subtitleEncoding,
  availableWebDavSubtitles,
  activeWebDavSubtitleUrl,
  onSelectWebDavSubtitle,
  embeddedSubtitles,
  activeEmbeddedSubtitleId,
  onSelectEmbeddedSubtitle,
  ffmpegSubtitles = [],
  activeFfmpegSubIndex = null,
  extractingSubIndex = null,
  onSelectFfmpegSubtitle,
  onPickSubtitle,
  onClearSubtitle,
  embeddedAudioTracks,
  activeAudioTrackId,
  onSelectAudioTrack,
  ffmpegAudioTracks = [],
  activeFfmpegAudioIndex = 0,
  onSelectFfmpegAudio,
  volumePercent,
  onVolumeChange,
  nightVoiceMode,
  onToggleNightVoice,
  sleepMode,
  sleepRemainSec,
  onChangeSleepMode,
  currentTime,
  duration,
  holdSpeed,
  onChangeHoldSpeed,
  abLoop,
  onSetAbLoopA,
  onSetAbLoopB,
  onClearAbLoop,
  onStepFrame,
  onFitWindowAspect,
}) => {
  const [tab, setTab] = useState<'subtitle' | 'video' | 'audio' | 'timer'>('subtitle');

  if (!open) return null;

  return (
    <div className="quality-drawer absolute right-6 bottom-[112px] w-96 max-w-[94%] rounded-2xl glass-panel shadow-glass z-[85] overflow-hidden text-xs">
      <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-white/[0.08]">
        <div className="flex items-center gap-1">
          {[
            { id: 'subtitle', label: '字幕', icon: Subtitles },
            { id: 'video', label: '画面', icon: Sliders },
            { id: 'audio', label: '音频/音轨', icon: Volume2 },
            { id: 'timer', label: '跳过/定时', icon: Clock },
          ].map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setTab(item.id as typeof tab)}
                className={`px-2 py-1 rounded-lg flex items-center gap-1 transition-colors ${
                  active
                    ? 'bg-sky-500/20 text-sky-300 font-medium'
                    : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {item.label}
              </button>
            );
          })}
        </div>
        <button
          onClick={onClose}
          className="p-1 rounded-md text-zinc-400 hover:text-white hover:bg-white/[0.08]"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="p-4 space-y-4 max-h-[400px] overflow-y-auto">
        {tab === 'subtitle' && (
          <>
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-zinc-200 font-medium">外挂 / 内封字幕（自动 GBK→UTF-8）</div>
                <div className="text-[11px] text-zinc-500 truncate mt-0.5">
                  {subtitleName
                    ? `${subtitleName}${subtitleEncoding ? ` (${subtitleEncoding})` : ''}`
                    : activeEmbeddedSubtitleId
                    ? '当前使用内封字幕轨'
                    : '未加载 · 支持本地选择或直接拖入画面'}
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  onClick={onPickSubtitle}
                  className="px-2.5 py-1.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 text-sky-200 flex items-center gap-1"
                >
                  <Upload className="w-3 h-3" />
                  本地挂载
                </button>
                {(subtitleName || activeEmbeddedSubtitleId) && (
                  <button
                    onClick={onClearSubtitle}
                    className="px-2 py-1.5 rounded-lg bg-white/[0.06] hover:bg-rose-500/20 text-zinc-300 hover:text-rose-300"
                  >
                    关闭
                  </button>
                )}
              </div>
            </div>

            {/* 同目录匹配到的 WebDAV 外挂字幕轨 */}
            {availableWebDavSubtitles.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[11px] text-zinc-400">
                  同目录云盘外挂字幕（{availableWebDavSubtitles.length}）
                </div>
                <div className="space-y-1 max-h-28 overflow-y-auto">
                  {availableWebDavSubtitles.map((track) => {
                    const active = activeWebDavSubtitleUrl === track.url;
                    return (
                      <button
                        key={track.url}
                        onClick={() => onSelectWebDavSubtitle(track)}
                        className={`w-full px-2.5 py-1.5 rounded-lg border text-left flex items-center justify-between gap-2 transition-colors ${
                          active
                            ? 'bg-sky-500/20 border-sky-400/50 text-sky-200'
                            : 'bg-white/[0.03] border-white/[0.07] text-zinc-300 hover:bg-white/[0.08]'
                        }`}
                      >
                        <span className="truncate">{track.name}</span>
                        <span className="flex items-center gap-1 shrink-0 text-[10px] uppercase text-zinc-400">
                          {track.ext}
                          {active && <Check className="w-3 h-3 text-sky-400" />}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* 内置 FFmpeg 探测到的 MKV 内封文本字幕轨 */}
            {ffmpegSubtitles.filter((s) => s.textBased).length > 0 && onSelectFfmpegSubtitle && (
              <div className="space-y-1.5">
                <div className="text-[11px] text-zinc-400">
                  MKV 内封字幕轨（内置实时抽取）
                </div>
                <div className="space-y-1 max-h-28 overflow-y-auto">
                  {ffmpegSubtitles
                    .filter((s) => s.textBased)
                    .map((track) => {
                      const active = activeFfmpegSubIndex === track.subIndex;
                      const busy = extractingSubIndex === track.subIndex;
                      return (
                        <button
                          key={track.subIndex}
                          disabled={busy}
                          onClick={() => onSelectFfmpegSubtitle(track)}
                          className={`w-full px-2.5 py-1.5 rounded-lg border text-left flex items-center justify-between gap-2 transition-colors ${
                            active
                              ? 'bg-sky-500/20 border-sky-400/50 text-sky-200'
                              : 'bg-white/[0.03] border-white/[0.07] text-zinc-300 hover:bg-white/[0.08]'
                          }`}
                        >
                          <span className="truncate">{track.title}</span>
                          <span className="text-[10px] text-zinc-400 shrink-0">
                            {busy ? '抽取中…' : active ? '已启用' : track.codec.toUpperCase()}
                          </span>
                        </button>
                      );
                    })}
                </div>
              </div>
            )}

            {/* 视频内封字幕轨 */}
            {embeddedSubtitles.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[11px] text-zinc-400">内封字幕轨</div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    onClick={() => onSelectEmbeddedSubtitle(null)}
                    className={`px-2.5 py-1 rounded-lg border text-[11px] ${
                      !activeEmbeddedSubtitleId
                        ? 'bg-white/[0.1] border-white/20 text-zinc-100'
                        : 'bg-white/[0.03] border-white/[0.07] text-zinc-400'
                    }`}
                  >
                    关闭内封
                  </button>
                  {embeddedSubtitles.map((track) => {
                    const active = activeEmbeddedSubtitleId === track.id;
                    return (
                      <button
                        key={track.id}
                        onClick={() => onSelectEmbeddedSubtitle(track.id)}
                        className={`px-2.5 py-1 rounded-lg border text-[11px] ${
                          active
                            ? 'bg-sky-500/20 border-sky-400/50 text-sky-200'
                            : 'bg-white/[0.03] border-white/[0.07] text-zinc-300 hover:bg-white/[0.08]'
                        }`}
                      >
                        {track.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div>
              <div className="flex items-center justify-between text-zinc-300 mb-1.5">
                <span>时间轴偏移微调（快捷键 [ / ]）</span>
                <span className="font-mono text-sky-300">
                  {pref.subtitleOffsetSec > 0
                    ? `+${pref.subtitleOffsetSec.toFixed(1)}s`
                    : `${pref.subtitleOffsetSec.toFixed(1)}s`}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() =>
                    onChangePref({
                      subtitleOffsetSec: Number((pref.subtitleOffsetSec - 0.5).toFixed(1)),
                    })
                  }
                  className="flex-1 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-zinc-200 font-mono"
                >
                  -0.5s
                </button>
                <button
                  onClick={() => onChangePref({ subtitleOffsetSec: 0 })}
                  className="px-3 py-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.1] text-zinc-400"
                >
                  归零
                </button>
                <button
                  onClick={() =>
                    onChangePref({
                      subtitleOffsetSec: Number((pref.subtitleOffsetSec + 0.5).toFixed(1)),
                    })
                  }
                  className="flex-1 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-zinc-200 font-mono"
                >
                  +0.5s
                </button>
              </div>
            </div>

            <div>
              <div className="flex justify-between text-zinc-300 mb-1">
                <span>字幕字号</span>
                <span className="font-mono text-zinc-400">{pref.subtitleFontSize}px</span>
              </div>
              <input
                type="range"
                min={14}
                max={42}
                value={pref.subtitleFontSize}
                onChange={(e) => onChangePref({ subtitleFontSize: Number(e.target.value) })}
                className="w-full accent-sky-400"
              />
            </div>

            <div>
              <div className="flex justify-between text-zinc-300 mb-1">
                <span>字幕底部边距</span>
                <span className="font-mono text-zinc-400">{pref.subtitleBottomPx}px</span>
              </div>
              <input
                type="range"
                min={16}
                max={180}
                value={pref.subtitleBottomPx}
                onChange={(e) => onChangePref({ subtitleBottomPx: Number(e.target.value) })}
                className="w-full accent-sky-400"
              />
            </div>

            <div className="grid grid-cols-2 gap-3 pt-1">
              <div>
                <div className="text-zinc-300 mb-1.5">字幕颜色</div>
                <div className="flex items-center gap-1.5">
                  {[
                    { label: '纯白', value: '#FFFFFF' },
                    { label: '暖黄', value: '#FDE047' },
                    { label: '天青', value: '#7DD3FC' },
                  ].map((c) => {
                    const active = (pref.subtitleColor || '#FFFFFF') === c.value;
                    return (
                      <button
                        key={c.value}
                        onClick={() => onChangePref({ subtitleColor: c.value })}
                        className={`flex-1 py-1 rounded-lg border text-[11px] transition-colors ${
                          active
                            ? 'bg-sky-500/20 border-sky-400/50 text-sky-200'
                            : 'bg-white/[0.04] border-white/[0.08] text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        {c.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="text-zinc-300 mb-1.5">黑底框</div>
                <div className="flex items-center gap-1.5">
                  {[
                    { label: '无底', value: 0 },
                    { label: '柔和', value: 0.52 },
                    { label: '深黑', value: 0.8 },
                  ].map((o) => {
                    const active = Math.abs((pref.subtitleBgOpacity ?? 0.52) - o.value) < 0.05;
                    return (
                      <button
                        key={o.label}
                        onClick={() => onChangePref({ subtitleBgOpacity: o.value })}
                        className={`flex-1 py-1 rounded-lg border text-[11px] transition-colors ${
                          active
                            ? 'bg-sky-500/20 border-sky-400/50 text-sky-200'
                            : 'bg-white/[0.04] border-white/[0.08] text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        {o.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </>
        )}

        {tab === 'video' && (
          <>
            <div>
              <div className="text-zinc-300 mb-2">画面比例（本剧独立记忆）</div>
              <div className="grid grid-cols-4 gap-1.5">
                {[
                  { id: 'default', label: '原始' },
                  { id: '16:9', label: '16:9' },
                  { id: '21:9', label: '21:9 去黑边' },
                  { id: 'fill', label: '铺满' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    onClick={() =>
                      onChangePref({
                        aspectRatio: opt.id as MediaPreference['aspectRatio'],
                      })
                    }
                    className={`py-1.5 rounded-lg border text-[11px] transition-colors ${
                      pref.aspectRatio === opt.id
                        ? 'bg-sky-500/20 border-sky-400/60 text-sky-200'
                        : 'bg-white/[0.04] border-white/[0.07] text-zinc-300 hover:bg-white/[0.09]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-zinc-300">色彩微调</span>
                <button
                  onClick={() =>
                    onChangePref({
                      brightness: 100,
                      contrast: 100,
                      saturate: 100,
                      hdrBoost: false,
                      rotationDeg: 0,
                      mirrorX: false,
                    })
                  }
                  className="text-[11px] text-sky-400 hover:text-sky-300 flex items-center gap-1"
                >
                  <RotateCcw className="w-3 h-3" />
                  重置
                </button>
              </div>

              {/* HDR 灰蒙色彩补偿 + 画面旋转/镜像 + 窗口比例贴合 */}
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  onClick={() => onChangePref({ hdrBoost: !pref.hdrBoost })}
                  className={`py-1.5 px-2 rounded-lg border text-[11px] transition-colors ${
                    pref.hdrBoost
                      ? 'bg-amber-500/25 border-amber-400/55 text-amber-200 font-medium'
                      : 'bg-white/[0.04] border-white/[0.07] text-zinc-300 hover:bg-white/[0.09]'
                  }`}
                >
                  HDR 色彩鲜艳补偿
                </button>
                <button
                  onClick={() =>
                    onChangePref({
                      rotationDeg: (((pref.rotationDeg || 0) + 90) % 360) as 0 | 90 | 180 | 270,
                    })
                  }
                  className="py-1.5 px-2 rounded-lg border bg-white/[0.04] border-white/[0.07] text-zinc-300 hover:bg-white/[0.09] text-[11px]"
                >
                  旋转画面（{pref.rotationDeg || 0}°）
                </button>
                <button
                  onClick={() => onChangePref({ mirrorX: !pref.mirrorX })}
                  className={`py-1.5 px-2 rounded-lg border text-[11px] transition-colors ${
                    pref.mirrorX
                      ? 'bg-sky-500/20 border-sky-400/50 text-sky-200'
                      : 'bg-white/[0.04] border-white/[0.07] text-zinc-300 hover:bg-white/[0.09]'
                  }`}
                >
                  水平镜像：{pref.mirrorX ? '开' : '关'}
                </button>
                {onFitWindowAspect && (
                  <button
                    onClick={onFitWindowAspect}
                    className="py-1.5 px-2 rounded-lg border bg-white/[0.04] border-white/[0.07] text-zinc-300 hover:bg-sky-500/20 hover:text-sky-200 text-[11px]"
                  >
                    窗口贴合片源比例
                  </button>
                )}
              </div>

              {/* A-B 片段循环与逐帧步进 */}
              <div className="p-2.5 rounded-xl bg-white/[0.04] border border-white/[0.07] space-y-2">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-zinc-300">A-B 片段循环 & 逐帧 (, / .)</span>
                  {abLoop && (abLoop.a !== null || abLoop.b !== null) && (
                    <span className="font-mono text-amber-300 text-[10px]">
                      {abLoop.a !== null ? formatDuration(abLoop.a) : '--'} →{' '}
                      {abLoop.b !== null ? formatDuration(abLoop.b) : '--'}
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-5 gap-1 text-[11px]">
                  <button
                    onClick={() => onSetAbLoopA?.()}
                    className="py-1 rounded bg-white/[0.07] hover:bg-amber-500/25 text-zinc-200"
                  >
                    设 A 点
                  </button>
                  <button
                    onClick={() => onSetAbLoopB?.()}
                    className="py-1 rounded bg-white/[0.07] hover:bg-amber-500/25 text-zinc-200"
                  >
                    设 B 点
                  </button>
                  <button
                    onClick={() => onClearAbLoop?.()}
                    className="py-1 rounded bg-white/[0.07] hover:bg-rose-500/25 text-zinc-300"
                  >
                    清除
                  </button>
                  <button
                    onClick={() => onStepFrame?.(-1)}
                    title="后退一帧 (,)"
                    className="py-1 rounded bg-white/[0.07] hover:bg-sky-500/25 text-zinc-200"
                  >
                    上一帧
                  </button>
                  <button
                    onClick={() => onStepFrame?.(1)}
                    title="前进一帧 (.)"
                    className="py-1 rounded bg-white/[0.07] hover:bg-sky-500/25 text-zinc-200"
                  >
                    下一帧
                  </button>
                </div>
              </div>

              <div>
                <div className="flex justify-between text-zinc-400 mb-1">
                  <span>亮度</span>
                  <span>{pref.brightness}%</span>
                </div>
                <input
                  type="range"
                  min={50}
                  max={160}
                  value={pref.brightness}
                  onChange={(e) => onChangePref({ brightness: Number(e.target.value) })}
                  className="w-full accent-sky-400"
                />
              </div>

              <div>
                <div className="flex justify-between text-zinc-400 mb-1">
                  <span>对比度</span>
                  <span>{pref.contrast}%</span>
                </div>
                <input
                  type="range"
                  min={50}
                  max={160}
                  value={pref.contrast}
                  onChange={(e) => onChangePref({ contrast: Number(e.target.value) })}
                  className="w-full accent-sky-400"
                />
              </div>

              <div>
                <div className="flex justify-between text-zinc-400 mb-1">
                  <span>饱和度</span>
                  <span>{pref.saturate}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={180}
                  value={pref.saturate}
                  onChange={(e) => onChangePref({ saturate: Number(e.target.value) })}
                  className="w-full accent-sky-400"
                />
              </div>
            </div>

            <div className="pt-2 border-t border-white/[0.07] flex items-center justify-between">
              <span className="text-zinc-300 flex items-center gap-1.5">
                <FastForward className="w-3.5 h-3.5 text-sky-400" />
                长按临时倍速档位
              </span>
              <div className="flex gap-1">
                {([2, 3] as const).map((spd) => (
                  <button
                    key={spd}
                    onClick={() => onChangeHoldSpeed(spd)}
                    className={`px-2.5 py-1 rounded-md border ${
                      holdSpeed === spd
                        ? 'bg-sky-500/20 border-sky-400/60 text-sky-200'
                        : 'bg-white/[0.04] border-white/[0.07] text-zinc-400'
                    }`}
                  >
                    {spd}x
                  </button>
                ))}
              </div>
            </div>
          </>
        )}

        {tab === 'audio' && (
          <>
            {ffmpegAudioTracks.length > 0 && onSelectFfmpegAudio && (
              <div className="space-y-1.5 pb-3 border-b border-white/[0.07]">
                <div className="text-zinc-300 font-medium">
                  影片内封多音轨（内置 AAC 实时转码切换）
                </div>
                <div className="space-y-1 max-h-32 overflow-y-auto">
                  {ffmpegAudioTracks.map((track) => {
                    const active = activeFfmpegAudioIndex === track.audioIndex;
                    return (
                      <button
                        key={track.audioIndex}
                        onClick={() => onSelectFfmpegAudio(track.audioIndex)}
                        className={`w-full px-2.5 py-1.5 rounded-lg border text-left flex items-center justify-between gap-2 transition-colors ${
                          active
                            ? 'bg-sky-500/20 border-sky-400/50 text-sky-200'
                            : 'bg-white/[0.03] border-white/[0.07] text-zinc-300 hover:bg-white/[0.08]'
                        }`}
                      >
                        <span className="truncate">{track.title}</span>
                        {active && <Check className="w-3.5 h-3.5 text-sky-400 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {embeddedAudioTracks.length > 0 && (
              <div className="space-y-1.5 pb-3 border-b border-white/[0.07]">
                <div className="text-zinc-300 font-medium">内嵌音轨切换</div>
                <div className="flex flex-wrap gap-1.5">
                  {embeddedAudioTracks.map((track) => {
                    const active = activeAudioTrackId === track.id;
                    return (
                      <button
                        key={track.id}
                        onClick={() => onSelectAudioTrack(track.id)}
                        className={`px-2.5 py-1.5 rounded-lg border text-[11px] ${
                          active
                            ? 'bg-sky-500/20 border-sky-400/50 text-sky-200'
                            : 'bg-white/[0.04] border-white/[0.07] text-zinc-300 hover:bg-white/[0.08]'
                        }`}
                      >
                        {track.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div>
              <div className="flex justify-between text-zinc-300 mb-1">
                <span>软件音量增益（最高 200%）</span>
                <span
                  className={`font-mono ${
                    volumePercent > 100 ? 'text-amber-300 font-semibold' : 'text-sky-300'
                  }`}
                >
                  {volumePercent}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={200}
                value={volumePercent}
                onChange={(e) => onVolumeChange(Number(e.target.value))}
                className="w-full accent-sky-400"
              />
              <div className="flex justify-between text-[10px] text-zinc-500 mt-0.5">
                <span>0%</span>
                <span>100% 原音</span>
                <span>200% 放大</span>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-white/[0.04] border border-white/[0.07] flex items-center justify-between gap-3">
              <div>
                <div className="text-zinc-100 font-medium flex items-center gap-1.5">
                  <Moon className="w-3.5 h-3.5 text-indigo-400" />
                  夜间人声增强
                </div>
                <p className="text-[11px] text-zinc-400 mt-0.5">
                  动态压缩抑制爆炸/背景音，突出清晰对白
                </p>
              </div>
              <button
                onClick={() => onToggleNightVoice(!nightVoiceMode)}
                className={`w-10 h-5 rounded-full transition-colors p-0.5 shrink-0 ${
                  nightVoiceMode ? 'bg-sky-500' : 'bg-zinc-700'
                }`}
              >
                <div
                  className={`w-4 h-4 rounded-full bg-white transition-transform ${
                    nightVoiceMode ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
          </>
        )}

        {tab === 'timer' && (
          <>
            <div className="space-y-2.5">
              <div className="text-zinc-300 font-medium">片头 / 片尾跳过（按本剧记忆）</div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-400">跳过片头（秒）</span>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min={0}
                    max={600}
                    value={pref.skipIntroSec}
                    onChange={(e) =>
                      onChangePref({ skipIntroSec: Math.max(0, Number(e.target.value) || 0) })
                    }
                    className="w-16 px-2 py-1 rounded bg-white/[0.06] border border-white/[0.1] text-right text-zinc-100"
                  />
                  <button
                    onClick={() => onChangePref({ skipIntroSec: Math.round(currentTime) })}
                    className="px-2 py-1 rounded bg-sky-500/20 hover:bg-sky-500/30 text-sky-200 text-[11px]"
                  >
                    设为当前
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-400">跳过片尾（剩秒）</span>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min={0}
                    max={600}
                    value={pref.skipOutroSec}
                    onChange={(e) =>
                      onChangePref({ skipOutroSec: Math.max(0, Number(e.target.value) || 0) })
                    }
                    className="w-16 px-2 py-1 rounded bg-white/[0.06] border border-white/[0.1] text-right text-zinc-100"
                  />
                  <button
                    onClick={() => {
                      if (duration > currentTime) {
                        onChangePref({ skipOutroSec: Math.round(duration - currentTime) });
                      }
                    }}
                    className="px-2 py-1 rounded bg-sky-500/20 hover:bg-sky-500/30 text-sky-200 text-[11px]"
                  >
                    设为当前
                  </button>
                </div>
              </div>
            </div>

            <div className="pt-3 border-t border-white/[0.08]">
              <div className="flex items-center justify-between text-zinc-300 mb-2">
                <span>睡眠定时器（自动暂停）</span>
                {sleepRemainSec !== null && sleepRemainSec > 0 && (
                  <span className="text-sky-300 font-mono">{formatDuration(sleepRemainSec)}</span>
                )}
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {[
                  { id: 'off', label: '关闭' },
                  { id: 'episode', label: '播完本集' },
                  { id: '30m', label: '30 分钟' },
                  { id: '60m', label: '60 分钟' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    onClick={() => onChangeSleepMode(opt.id as SleepTimerMode)}
                    className={`py-1.5 rounded-lg border transition-colors ${
                      sleepMode === opt.id
                        ? 'bg-sky-500/20 border-sky-400/60 text-sky-200'
                        : 'bg-white/[0.04] border-white/[0.07] text-zinc-300 hover:bg-white/[0.09]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
