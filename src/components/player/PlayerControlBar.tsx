import React, { useEffect, useRef, useState } from 'react';
import {
  AudioLines,
  Check,
  FolderOpen,
  ListVideo,
  Loader2,
  Maximize,
  Minimize,
  Minimize2,
  Pause,
  Play,
  Ratio,
  RotateCcw,
  RotateCw,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Subtitles,
  Volume1,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  ExternalSubtitleTrack,
  MediaPreference,
  ProbedAudioTrack,
  ProbedSubtitleTrack,
} from '@/types/media';
import { formatDuration } from '@/utils/format';
import { EmbeddedTrackInfo } from './SubtitleVideoMenu';

const PLAYBACK_RATES = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];

export interface PlayerControlBarProps {
  visible: boolean;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  bufferedSec: number;
  volumePercent: number;
  playbackRate: number;
  isFullscreen: boolean;
  showSidePanel: boolean;
  hasPrevEpisode: boolean;
  hasNextEpisode: boolean;
  aspectRatio: MediaPreference['aspectRatio'];
  // 字幕快捷菜单数据
  subtitleName: string | null;
  subtitleOffsetSec: number;
  subtitleFontSize: number;
  subtitleBottomPx: number;
  subtitleColor: string;
  subtitleBgOpacity: number;
  webDavSubtitles: ExternalSubtitleTrack[];
  activeWebDavSubtitleUrl: string | null;
  embeddedSubtitles: EmbeddedTrackInfo[];
  activeEmbeddedSubtitleId: string | null;
  ffmpegSubtitles: ProbedSubtitleTrack[];
  activeFfmpegSubIndex: number | null;
  extractingSubIndex: number | null;
  // 音轨快捷菜单数据
  embeddedAudioTracks: EmbeddedTrackInfo[];
  activeAudioTrackId: string | null;
  ffmpegAudioTracks: ProbedAudioTrack[];
  activeFfmpegAudioIndex: number;
  // 外部控制菜单是否打开
  activePopover: 'none' | 'speed' | 'subtitle' | 'audio';
  onChangePopover: (next: 'none' | 'speed' | 'subtitle' | 'audio') => void;
  // 回调
  onTogglePlay: () => void;
  onSeek: (targetSec: number) => void;
  onStepSeek: (deltaSec: number) => void;
  onPrevEpisode: () => void;
  onNextEpisode: () => void;
  onVolumeChange: (pct: number) => void;
  onToggleMute: () => void;
  onChangePlaybackRate: (rate: number) => void;
  onCycleAspectRatio: () => void;
  onToggleFullscreen: () => void;
  onToggleMiniMode: () => void;
  onToggleSidePanel: () => void;
  onToggleAdvancedMenu: () => void;
  onSelectWebDavSubtitle: (track: ExternalSubtitleTrack) => void;
  onSelectEmbeddedSubtitle: (id: string | null) => void;
  onSelectFfmpegSubtitle: (track: ProbedSubtitleTrack) => void;
  onPickLocalSubtitle: () => void;
  onClearSubtitle: () => void;
  onAdjustSubtitleOffset: (delta: number) => void;
  onChangeSubtitleStyle: (patch: Partial<MediaPreference>) => void;
  onSelectAudioTrack: (id: string) => void;
  onSelectFfmpegAudio: (idx: number) => void;
}

const ASPECT_LABELS: Record<MediaPreference['aspectRatio'], string> = {
  default: '原始',
  '16:9': '16:9',
  '21:9': '21:9',
  fill: '铺满',
};

export const PlayerControlBar: React.FC<PlayerControlBarProps> = ({
  visible,
  isPlaying,
  currentTime,
  duration,
  bufferedSec,
  volumePercent,
  playbackRate,
  isFullscreen,
  showSidePanel,
  hasPrevEpisode,
  hasNextEpisode,
  aspectRatio,
  subtitleName,
  subtitleOffsetSec,
  subtitleFontSize,
  subtitleBottomPx,
  subtitleColor,
  subtitleBgOpacity,
  webDavSubtitles,
  activeWebDavSubtitleUrl,
  embeddedSubtitles,
  activeEmbeddedSubtitleId,
  ffmpegSubtitles,
  activeFfmpegSubIndex,
  extractingSubIndex,
  embeddedAudioTracks,
  activeAudioTrackId,
  ffmpegAudioTracks,
  activeFfmpegAudioIndex,
  activePopover,
  onChangePopover,
  onTogglePlay,
  onSeek,
  onStepSeek,
  onPrevEpisode,
  onNextEpisode,
  onVolumeChange,
  onToggleMute,
  onChangePlaybackRate,
  onCycleAspectRatio,
  onToggleFullscreen,
  onToggleMiniMode,
  onToggleSidePanel,
  onToggleAdvancedMenu,
  onSelectWebDavSubtitle,
  onSelectEmbeddedSubtitle,
  onSelectFfmpegSubtitle,
  onPickLocalSubtitle,
  onClearSubtitle,
  onAdjustSubtitleOffset,
  onChangeSubtitleStyle,
  onSelectAudioTrack,
  onSelectFfmpegAudio,
}) => {
  const barRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  const [dragSec, setDragSec] = useState(0);
  const [hoverRatio, setHoverRatio] = useState<number | null>(null);
  const [showRemaining, setShowRemaining] = useState(false);

  const safeDuration = Number.isFinite(duration) && duration > 0 ? duration : 0;
  const displayTime = dragging ? dragSec : Math.max(0, currentTime);
  const progressPct =
    safeDuration > 0 ? Math.min(100, Math.max(0, (displayTime / safeDuration) * 100)) : 0;
  const bufferedPct =
    safeDuration > 0 ? Math.min(100, Math.max(0, (bufferedSec / safeDuration) * 100)) : 0;

  const calcSecFromClientX = (clientX: number): { ratio: number; sec: number } => {
    const el = barRef.current;
    if (!el || safeDuration <= 0) return { ratio: 0, sec: 0 };
    const rect = el.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    return { ratio, sec: ratio * safeDuration };
  };

  useEffect(() => {
    if (!dragging) return;
    const onMove = (e: MouseEvent) => {
      const { ratio, sec } = calcSecFromClientX(e.clientX);
      setHoverRatio(ratio);
      setDragSec(sec);
    };
    const onUp = (e: MouseEvent) => {
      const { sec } = calcSecFromClientX(e.clientX);
      setDragging(false);
      onSeek(sec);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [dragging, safeDuration, onSeek]);

  const hasActiveSubtitle = Boolean(
    subtitleName || activeEmbeddedSubtitleId || activeWebDavSubtitleUrl || activeFfmpegSubIndex !== null
  );
  const totalAudioCount =
    ffmpegAudioTracks.length > 0 ? ffmpegAudioTracks.length : embeddedAudioTracks.length;

  const togglePopover = (target: 'speed' | 'subtitle' | 'audio') => {
    onChangePopover(activePopover === target ? 'none' : target);
  };

  return (
    <div
      className={`absolute bottom-0 left-0 right-0 z-[70] px-4 pt-8 pb-3.5 bg-gradient-to-t from-black/95 via-black/75 to-transparent transition-opacity duration-250 select-none ${
        visible ? 'opacity-100' : 'opacity-0 pointer-events-none'
      }`}
      onMouseDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      {/* 快捷浮层：倍速 / 字幕 / 音轨 */}
      {activePopover === 'speed' && (
        <div className="absolute right-28 bottom-20 z-40 w-32 p-1.5 rounded-xl bg-[#141720]/95 backdrop-blur-xl border border-white/15 shadow-2xl space-y-0.5">
          {PLAYBACK_RATES.map((rate) => {
            const active = Math.abs(playbackRate - rate) < 0.01;
            return (
              <button
                key={rate}
                onClick={() => {
                  onChangePlaybackRate(rate);
                  onChangePopover('none');
                }}
                className={`w-full px-2.5 py-1.5 rounded-lg text-xs flex items-center justify-between transition-colors ${
                  active
                    ? 'bg-sky-500/25 text-sky-200 font-semibold'
                    : 'text-zinc-200 hover:bg-white/10'
                }`}
              >
                <span>{rate === 1 ? '1.0x 正常' : `${rate}x`}</span>
                {active && <Check className="w-3.5 h-3.5 text-sky-400" />}
              </button>
            );
          })}
        </div>
      )}

      {activePopover === 'audio' && (
        <div className="absolute right-24 bottom-20 z-40 w-64 p-2 rounded-xl bg-[#141720]/95 backdrop-blur-xl border border-white/15 shadow-2xl space-y-1">
          <div className="px-2 py-1 text-[11px] font-medium text-zinc-400">选择音轨</div>
          {ffmpegAudioTracks.length > 0 ? (
            ffmpegAudioTracks.map((track) => {
              const active = activeFfmpegAudioIndex === track.audioIndex;
              return (
                <button
                  key={track.audioIndex}
                  onClick={() => {
                    onSelectFfmpegAudio(track.audioIndex);
                    onChangePopover('none');
                  }}
                  className={`w-full px-2.5 py-1.5 rounded-lg text-xs text-left flex items-center justify-between gap-2 transition-colors ${
                    active
                      ? 'bg-sky-500/25 text-sky-200 font-medium'
                      : 'text-zinc-200 hover:bg-white/10'
                  }`}
                >
                  <span className="truncate">{track.title}</span>
                  {active && <Check className="w-3.5 h-3.5 text-sky-400 shrink-0" />}
                </button>
              );
            })
          ) : embeddedAudioTracks.length > 0 ? (
            embeddedAudioTracks.map((track) => {
              const active = activeAudioTrackId === track.id;
              return (
                <button
                  key={track.id}
                  onClick={() => {
                    onSelectAudioTrack(track.id);
                    onChangePopover('none');
                  }}
                  className={`w-full px-2.5 py-1.5 rounded-lg text-xs text-left flex items-center justify-between gap-2 transition-colors ${
                    active
                      ? 'bg-sky-500/25 text-sky-200 font-medium'
                      : 'text-zinc-200 hover:bg-white/10'
                  }`}
                >
                  <span className="truncate">{track.label}</span>
                  {active && <Check className="w-3.5 h-3.5 text-sky-400 shrink-0" />}
                </button>
              );
            })
          ) : (
            <div className="px-2.5 py-2 text-xs text-zinc-500">当前影片仅检测到单音轨</div>
          )}
        </div>
      )}

      {activePopover === 'subtitle' && (
        <div className="absolute right-16 bottom-20 z-40 w-80 max-h-96 overflow-y-auto p-3 rounded-xl bg-[#141720]/95 backdrop-blur-xl border border-white/15 shadow-2xl space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-white">字幕快捷切换</span>
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => {
                  onPickLocalSubtitle();
                  onChangePopover('none');
                }}
                className="h-6 px-2 rounded-md bg-white/10 hover:bg-white/15 text-[11px] text-zinc-200 flex items-center gap-1"
              >
                <FolderOpen className="w-3 h-3" />
                本地导入
              </button>
              {hasActiveSubtitle && (
                <button
                  onClick={() => {
                    onClearSubtitle();
                    onChangePopover('none');
                  }}
                  className="h-6 px-2 rounded-md bg-rose-500/20 hover:bg-rose-500/30 text-[11px] text-rose-200"
                >
                  关闭字幕
                </button>
              )}
            </div>
          </div>

          {/* 快捷样式精调：字号 / 底部位置 / 颜色 / 底框 */}
          <div className="p-2.5 rounded-lg bg-white/[0.04] border border-white/[0.06] space-y-2 text-[11px]">
            <div className="flex items-center gap-2">
              <span className="text-zinc-400 w-10 shrink-0">字号</span>
              <input
                type="range"
                min={14}
                max={48}
                value={subtitleFontSize}
                onChange={(e) =>
                  onChangeSubtitleStyle({ subtitleFontSize: Number(e.target.value) })
                }
                className="flex-1 accent-sky-400 cursor-pointer h-1"
              />
              <span className="w-9 text-right font-mono text-zinc-200 tabular-nums">
                {subtitleFontSize}px
              </span>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-zinc-400 w-10 shrink-0">位置</span>
              <input
                type="range"
                min={16}
                max={200}
                value={subtitleBottomPx}
                onChange={(e) =>
                  onChangeSubtitleStyle({ subtitleBottomPx: Number(e.target.value) })
                }
                className="flex-1 accent-sky-400 cursor-pointer h-1"
              />
              <span className="w-9 text-right font-mono text-zinc-200 tabular-nums">
                {subtitleBottomPx}
              </span>
            </div>

            <div className="flex items-center justify-between gap-2 pt-0.5">
              <div className="flex items-center gap-1">
                {[
                  { label: '白', value: '#FFFFFF' },
                  { label: '黄', value: '#FDE047' },
                  { label: '青', value: '#7DD3FC' },
                ].map((c) => (
                  <button
                    key={c.value}
                    onClick={() => onChangeSubtitleStyle({ subtitleColor: c.value })}
                    className={`px-2 py-0.5 rounded border text-[10px] ${
                      subtitleColor === c.value
                        ? 'bg-sky-500/25 border-sky-400/50 text-sky-200'
                        : 'bg-white/[0.04] border-white/[0.08] text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1">
                {[
                  { label: '无底', value: 0 },
                  { label: '柔和', value: 0.52 },
                  { label: '深黑', value: 0.8 },
                ].map((o) => (
                  <button
                    key={o.label}
                    onClick={() => onChangeSubtitleStyle({ subtitleBgOpacity: o.value })}
                    className={`px-2 py-0.5 rounded border text-[10px] ${
                      Math.abs(subtitleBgOpacity - o.value) < 0.05
                        ? 'bg-sky-500/25 border-sky-400/50 text-sky-200'
                        : 'bg-white/[0.04] border-white/[0.08] text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* 快捷时间轴偏移微调 */}
          <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-white/[0.05] text-[11px]">
            <span className="text-zinc-400">时间轴微调 ( [ / ] )</span>
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => onAdjustSubtitleOffset(-0.5)}
                className="px-2 py-0.5 rounded bg-white/10 hover:bg-white/20 text-zinc-100"
              >
                -0.5s
              </button>
              <span className="w-12 text-center font-mono text-sky-300 tabular-nums">
                {subtitleOffsetSec > 0 ? `+${subtitleOffsetSec}s` : `${subtitleOffsetSec}s`}
              </span>
              <button
                onClick={() => onAdjustSubtitleOffset(0.5)}
                className="px-2 py-0.5 rounded bg-white/10 hover:bg-white/20 text-zinc-100"
              >
                +0.5s
              </button>
            </div>
          </div>

          {/* 网盘同目录/子目录外挂字幕 */}
          {webDavSubtitles.length > 0 && (
            <div className="space-y-1">
              <div className="text-[10px] font-medium text-emerald-300/90 px-1">
                云盘外挂字幕（自动发现 {webDavSubtitles.length} 条）
              </div>
              {webDavSubtitles.map((sub) => {
                const active = activeWebDavSubtitleUrl === sub.url;
                return (
                  <button
                    key={sub.url}
                    onClick={() => {
                      onSelectWebDavSubtitle(sub);
                      onChangePopover('none');
                    }}
                    className={`w-full px-2.5 py-1.5 rounded-lg text-xs text-left flex items-center justify-between gap-2 transition-colors ${
                      active
                        ? 'bg-emerald-500/20 border border-emerald-400/35 text-emerald-100 font-medium'
                        : 'bg-white/[0.03] hover:bg-white/10 text-zinc-200'
                    }`}
                  >
                    <span className="truncate">{sub.name}</span>
                    {active && <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />}
                  </button>
                );
              })}
            </div>
          )}

          {/* MKV 内封字幕（FFmpeg 抽取） */}
          {ffmpegSubtitles.filter((s) => s.textBased).length > 0 && (
            <div className="space-y-1">
              <div className="text-[10px] font-medium text-sky-300/90 px-1">
                MKV 内封字幕（点击实时抽取）
              </div>
              {ffmpegSubtitles
                .filter((s) => s.textBased)
                .map((sub) => {
                  const active = activeFfmpegSubIndex === sub.subIndex;
                  const loading = extractingSubIndex === sub.subIndex;
                  return (
                    <button
                      key={sub.subIndex}
                      disabled={loading}
                      onClick={() => onSelectFfmpegSubtitle(sub)}
                      className={`w-full px-2.5 py-1.5 rounded-lg text-xs text-left flex items-center justify-between gap-2 transition-colors ${
                        active
                          ? 'bg-sky-500/25 border border-sky-400/35 text-sky-100 font-medium'
                          : 'bg-white/[0.03] hover:bg-white/10 text-zinc-200'
                      }`}
                    >
                      <span className="truncate">{sub.title}</span>
                      {loading ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-400 shrink-0" />
                      ) : active ? (
                        <Check className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                      ) : null}
                    </button>
                  );
                })}
            </div>
          )}

          {/* 浏览器原生内嵌字幕 */}
          {embeddedSubtitles.length > 0 && (
            <div className="space-y-1">
              <div className="text-[10px] font-medium text-zinc-400 px-1">视频流内嵌字幕</div>
              {embeddedSubtitles.map((sub) => {
                const active = activeEmbeddedSubtitleId === sub.id;
                return (
                  <button
                    key={sub.id}
                    onClick={() => {
                      onSelectEmbeddedSubtitle(sub.id);
                      onChangePopover('none');
                    }}
                    className={`w-full px-2.5 py-1.5 rounded-lg text-xs text-left flex items-center justify-between gap-2 ${
                      active
                        ? 'bg-sky-500/25 text-sky-100 font-medium'
                        : 'bg-white/[0.03] hover:bg-white/10 text-zinc-200'
                    }`}
                  >
                    <span className="truncate">{sub.label}</span>
                    {active && <Check className="w-3.5 h-3.5 text-sky-400 shrink-0" />}
                  </button>
                );
              })}
            </div>
          )}

          {webDavSubtitles.length === 0 &&
            ffmpegSubtitles.filter((s) => s.textBased).length === 0 &&
            embeddedSubtitles.length === 0 && (
              <div className="py-3 text-center text-[11px] text-zinc-400">
                未在网盘同目录检测到外挂字幕，可直接拖入本地 .srt/.ass 字幕或点击上方「本地导入」
              </div>
            )}
        </div>
      )}

      {/* 高亮可拖动发光进度条（支持悬停时间气泡预览 + 自由点击/拖拽） */}
      <div
        ref={barRef}
        className="group relative h-6 flex items-center cursor-pointer mb-1.5"
        onMouseMove={(e) => {
          const { ratio } = calcSecFromClientX(e.clientX);
          setHoverRatio(ratio);
        }}
        onMouseLeave={() => {
          if (!dragging) setHoverRatio(null);
        }}
        onMouseDown={(e) => {
          if (e.button !== 0 || safeDuration <= 0) return;
          const { ratio, sec } = calcSecFromClientX(e.clientX);
          setHoverRatio(ratio);
          setDragSec(sec);
          setDragging(true);
        }}
      >
        {/* 悬停/拖动时间预览气泡 */}
        {hoverRatio !== null && safeDuration > 0 && (
          <div
            className="pointer-events-none absolute -top-8 -translate-x-1/2 px-2.5 py-1 rounded-lg bg-zinc-950/95 border border-white/20 text-[11px] font-mono font-semibold text-white shadow-xl tabular-nums"
            style={{ left: `${Math.min(96, Math.max(4, hoverRatio * 100))}%` }}
          >
            {formatDuration(hoverRatio * safeDuration)}
          </div>
        )}

        {/* 背景高对比轨道 */}
        <div
          className={`w-full rounded-full bg-white/30 relative overflow-visible transition-all duration-150 ${
            dragging ? 'h-2' : 'h-[5px] group-hover:h-2'
          }`}
        >
          {/* 缓冲进度 */}
          <div
            className="absolute left-0 top-0 bottom-0 rounded-full bg-white/45 pointer-events-none"
            style={{ width: `${bufferedPct}%` }}
          />
          {/* 已播放进度（高亮度冰蓝青色发光渐变） */}
          <div
            className="absolute left-0 top-0 bottom-0 rounded-full bg-gradient-to-r from-sky-400 via-cyan-300 to-sky-200 shadow-[0_0_12px_rgba(56,189,248,0.9)] pointer-events-none"
            style={{ width: `${progressPct}%` }}
          />
          {/* 高对比白色发光手柄圆点 */}
          <div
            className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 rounded-full bg-white shadow-[0_0_12px_rgba(255,255,255,0.95),0_0_0_3px_rgba(56,189,248,0.55)] pointer-events-none transition-transform duration-150 ${
              dragging ? 'w-4 h-4 scale-105' : 'w-3.5 h-3.5 scale-90 group-hover:scale-110'
            }`}
            style={{ left: `${progressPct}%` }}
          />
        </div>
      </div>

      {/* 底部左右两区功能按钮 */}
      <div className="flex items-center justify-between gap-2">
        {/* 左侧：播放控制 + 时间戳 + 音量滑块 */}
        <div className="flex items-center gap-1.5 min-w-0">
          <button
            onClick={onTogglePlay}
            title={isPlaying ? '暂停 (Space)' : '播放 (Space)'}
            className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors shrink-0"
          >
            {isPlaying ? (
              <Pause className="w-4 h-4 fill-current" />
            ) : (
              <Play className="w-4 h-4 fill-current ml-0.5" />
            )}
          </button>

          {hasPrevEpisode && (
            <button
              onClick={onPrevEpisode}
              title="上一集"
              className="w-8 h-8 rounded-lg hover:bg-white/15 text-zinc-200 hover:text-white flex items-center justify-center transition-colors shrink-0"
            >
              <SkipBack className="w-4 h-4" />
            </button>
          )}

          {hasNextEpisode && (
            <button
              onClick={onNextEpisode}
              title="下一集"
              className="w-8 h-8 rounded-lg hover:bg-white/15 text-zinc-200 hover:text-white flex items-center justify-center transition-colors shrink-0"
            >
              <SkipForward className="w-4 h-4" />
            </button>
          )}

          <button
            onClick={() => onStepSeek(-10)}
            title="后退 10 秒 (← 为 5 秒)"
            className="w-8 h-8 rounded-lg hover:bg-white/15 text-zinc-200 hover:text-white hidden sm:flex items-center justify-center transition-colors shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>

          <button
            onClick={() => onStepSeek(10)}
            title="快进 10 秒 (→ 为 5 秒)"
            className="w-8 h-8 rounded-lg hover:bg-white/15 text-zinc-200 hover:text-white hidden sm:flex items-center justify-center transition-colors shrink-0"
          >
            <RotateCw className="w-3.5 h-3.5" />
          </button>

          {/* 高对比时间显示（点击可切换总时长 / 剩余时长） */}
          <button
            onClick={() => setShowRemaining((v) => !v)}
            title="点击切换「总时长 / 剩余时间」显示"
            className="px-2 py-1 rounded-lg hover:bg-white/10 text-xs font-mono tabular-nums flex items-center gap-1 shrink-0"
          >
            <span className="text-white font-semibold">{formatDuration(displayTime)}</span>
            <span className="text-zinc-500">/</span>
            <span className="text-zinc-300">
              {showRemaining && safeDuration > 0
                ? `-${formatDuration(Math.max(0, safeDuration - displayTime))}`
                : formatDuration(safeDuration)}
            </span>
          </button>

          {/* 音量静音 + 直观滑块（支持最高 200% 软件增益） */}
          <div className="hidden md:flex items-center gap-1.5 pl-1">
            <button
              onClick={onToggleMute}
              title="静音/取消静音 (M)"
              className="w-8 h-8 rounded-lg hover:bg-white/15 text-zinc-200 hover:text-white flex items-center justify-center transition-colors"
            >
              {volumePercent === 0 ? (
                <VolumeX className="w-4 h-4 text-rose-400" />
              ) : volumePercent < 60 ? (
                <Volume1 className="w-4 h-4" />
              ) : (
                <Volume2 className="w-4 h-4" />
              )}
            </button>
            <input
              type="range"
              min={0}
              max={200}
              value={volumePercent}
              onChange={(e) => onVolumeChange(Number(e.target.value))}
              title={`音量 ${volumePercent}%（支持 200% 软件放大，滚轮或 ↑/↓ 可调）`}
              className={`w-20 h-1 cursor-pointer ${
                volumePercent > 100 ? 'accent-amber-400' : 'accent-sky-400'
              }`}
            />
            <span
              className={`text-[10px] font-mono tabular-nums w-8 ${
                volumePercent > 100 ? 'text-amber-300 font-semibold' : 'text-zinc-400'
              }`}
            >
              {volumePercent}%
            </span>
          </div>
        </div>

        {/* 右侧：倍速 / 字幕 / 音轨 / 比例 / 增强 / 选集 / 迷你窗 / 全屏 */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            onClick={() => togglePopover('speed')}
            title="倍速播放"
            className={`h-8 px-2.5 rounded-lg text-xs font-medium tabular-nums transition-colors ${
              playbackRate !== 1 || activePopover === 'speed'
                ? 'bg-sky-500/25 text-sky-200 border border-sky-400/40'
                : 'text-zinc-200 hover:bg-white/15 hover:text-white'
            }`}
          >
            {playbackRate === 1 ? '倍速' : `${playbackRate}x`}
          </button>

          <button
            onClick={() => togglePopover('subtitle')}
            title="字幕快捷切换 (C)"
            className={`h-8 px-2.5 rounded-lg text-xs flex items-center gap-1 transition-colors ${
              hasActiveSubtitle || activePopover === 'subtitle'
                ? 'bg-sky-500/25 text-sky-200 border border-sky-400/40 font-medium'
                : 'text-zinc-200 hover:bg-white/15 hover:text-white'
            }`}
          >
            <Subtitles className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">字幕</span>
          </button>

          {totalAudioCount > 1 && (
            <button
              onClick={() => togglePopover('audio')}
              title="切换音轨"
              className={`h-8 px-2.5 rounded-lg text-xs flex items-center gap-1 transition-colors ${
                activePopover === 'audio'
                  ? 'bg-sky-500/25 text-sky-200 border border-sky-400/40'
                  : 'text-zinc-200 hover:bg-white/15 hover:text-white'
              }`}
            >
              <AudioLines className="w-3.5 h-3.5" />
              <span className="hidden lg:inline">音轨</span>
            </button>
          )}

          <button
            onClick={onCycleAspectRatio}
            title={`画面比例：${ASPECT_LABELS[aspectRatio]}（点击切换）`}
            className={`h-8 px-2.5 rounded-lg text-xs hidden lg:flex items-center gap-1 transition-colors ${
              aspectRatio !== 'default'
                ? 'bg-sky-500/20 text-sky-200 border border-sky-400/35'
                : 'text-zinc-200 hover:bg-white/15 hover:text-white'
            }`}
          >
            <Ratio className="w-3.5 h-3.5" />
            <span>{ASPECT_LABELS[aspectRatio]}</span>
          </button>

          <button
            onClick={() => {
              onChangePopover('none');
              onToggleAdvancedMenu();
            }}
            title="画质滤镜、字幕样式、音频增强与睡眠定时"
            className="w-8 h-8 rounded-lg text-zinc-200 hover:bg-white/15 hover:text-white flex items-center justify-center transition-colors"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
          </button>

          <button
            onClick={() => {
              onChangePopover('none');
              onToggleSidePanel();
            }}
            title="展开/收起选集与线路"
            className={`h-8 px-2.5 rounded-lg text-xs flex items-center gap-1 transition-colors ${
              showSidePanel
                ? 'bg-sky-500/25 text-sky-200 border border-sky-400/40'
                : 'text-zinc-200 hover:bg-white/15 hover:text-white'
            }`}
          >
            <ListVideo className="w-3.5 h-3.5" />
            <span className="hidden md:inline">选集</span>
          </button>

          <button
            onClick={onToggleMiniMode}
            title="置顶迷你小窗"
            className="w-8 h-8 rounded-lg text-zinc-200 hover:bg-white/15 hover:text-white hidden sm:flex items-center justify-center transition-colors"
          >
            <Minimize2 className="w-3.5 h-3.5" />
          </button>

          <button
            onClick={onToggleFullscreen}
            title={isFullscreen ? '退出全屏 (F / Esc)' : '进入全屏 (F / 双击画面)'}
            className="w-9 h-9 rounded-xl bg-white/10 hover:bg-sky-500/30 text-white flex items-center justify-center transition-colors"
          >
            {isFullscreen ? <Minimize className="w-4 h-4" /> : <Maximize className="w-4 h-4" />}
          </button>
        </div>
      </div>
    </div>
  );
};
