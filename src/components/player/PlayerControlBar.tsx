import React, { useEffect, useRef, useState } from 'react';
import {
  AudioLines,
  Check,
  Download,
  FolderOpen,
  Globe,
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
  Search,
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
  MediaChapter,
  MediaPreference,
  OnlineSubtitleCandidate,
  ProbedAudioTrack,
  ProbedSubtitleTrack,
} from '@/types/media';
import { formatDuration } from '@/utils/format';
import { EmbeddedTrackInfo } from './SubtitleVideoMenu';

const PLAYBACK_RATES = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];

export interface PlayerControlBarProps {
  visible: boolean;
  isPlaying: boolean;
  videoRef: React.RefObject<{video:HTMLVideoElement}>;
  sourceKey: string;
  timelineOffset: number;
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
  mediaTitle?: string;
  chapters?: MediaChapter[];
  abLoop?: { a: number | null; b: number | null };
  // 字幕快捷菜单数据（含双字幕与云端搜字幕）
  subtitleName: string | null;
  secondarySubtitleName?: string | null;
  subtitlePreset?: MediaPreference['subtitlePreset'];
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
  onSelectSecondaryWebDavSubtitle?: (track: ExternalSubtitleTrack) => void;
  onMountOnlineSubtitle?: (
    candidate: OnlineSubtitleCandidate,
    slot: 'primary' | 'secondary'
  ) => Promise<void>;
  onClearSecondarySubtitle?: () => void;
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
  currentTime, videoRef, sourceKey, timelineOffset,
  duration,
  bufferedSec,
  volumePercent,
  playbackRate,
  isFullscreen,
  showSidePanel,
  hasPrevEpisode,
  hasNextEpisode,
  aspectRatio,
  mediaTitle = '',
  chapters = [],
  abLoop,
  subtitleName,
  secondarySubtitleName,
  subtitlePreset,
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
  onSelectSecondaryWebDavSubtitle,
  onMountOnlineSubtitle,
  onClearSecondarySubtitle,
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
  // Sample frames already decoded by the active player. Never open a second cloud stream.
  const previews=useRef(new Map<number,string>());
  useEffect(()=>{
    const cache=previews.current;
    cache.clear();
    const canvas=document.createElement('canvas');
    canvas.width=176; canvas.height=99;
    const ctx=canvas.getContext('2d');
    const sample=()=>{
      const video=videoRef.current?.video;
      if(!ctx || !video || video.readyState<2 || !video.videoWidth)return;
      const t=Math.floor((timelineOffset+video.currentTime)/5);
      if(cache.has(t))return;
      try{
        ctx.drawImage(video,0,0,176,99);
        cache.set(t,canvas.toDataURL('image/jpeg',.68));
        if(cache.size>360) cache.delete(cache.keys().next().value!);
      }catch{window.clearInterval(timer)}
    };
    const timer=window.setInterval(sample,1800);
    return ()=>{window.clearInterval(timer);cache.clear()};
  },[sourceKey,timelineOffset,videoRef]);
  const barRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  const [dragSec, setDragSec] = useState(0);
  const [hoverRatio, setHoverRatio] = useState<number | null>(null);
  const [showRemaining, setShowRemaining] = useState(false);

  // 云端在线搜字幕弹窗内状态
  const [subSearchMode, setSubSearchMode] = useState(false);
  const [subSearchKw, setSubSearchKw] = useState('');
  const [subSearching, setSubSearching] = useState(false);
  const [subOnlineList, setSubOnlineList] = useState<OnlineSubtitleCandidate[]>([]);
  const [subOnlineMsg, setSubOnlineMsg] = useState('');
  const [subDownloadingId, setSubDownloadingId] = useState<string | null>(null);

  const handleSearchOnlineSubs = async (overrideKw?: string) => {
    const q = (overrideKw ?? subSearchKw ?? mediaTitle).trim();
    if (!q || !window.prismApi) return;
    setSubSearchKw(q);
    setSubSearching(true);
    setSubOnlineMsg('');
    try {
      const res = await window.prismApi.subtitles.searchOnline(q);
      setSubOnlineList(res.items || []);
      if (!res.ok || res.items.length === 0) {
        setSubOnlineMsg(res.message || '未找到匹配字幕，可尝试缩短片名关键词');
      }
    } catch {
      setSubOnlineMsg('云端字幕搜索失败，请检查网络连接');
    } finally {
      setSubSearching(false);
    }
  };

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
      className={`player-glass transition-opacity duration-250 select-none ${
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
        <div className="absolute right-16 bottom-20 z-40 w-[340px] max-h-[430px] overflow-y-auto p-3 rounded-xl bg-[#141720]/95 backdrop-blur-xl border border-white/15 shadow-2xl space-y-3">
          <div className="flex items-center justify-between gap-1">
            <div className="flex items-center gap-1 p-0.5 rounded-lg bg-white/[0.06] text-[11px]">
              <button
                onClick={() => setSubSearchMode(false)}
                className={`px-2 py-0.5 rounded-md transition-colors ${
                  !subSearchMode ? 'bg-sky-500 text-white font-medium' : 'text-zinc-400 hover:text-white'
                }`}
              >
                字幕轨道
              </button>
              <button
                onClick={() => {
                  setSubSearchMode(true);
                  if (subOnlineList.length === 0 && !subSearching && mediaTitle) {
                    void handleSearchOnlineSubs(mediaTitle);
                  }
                }}
                className={`px-2 py-0.5 rounded-md flex items-center gap-1 transition-colors ${
                  subSearchMode ? 'bg-sky-500 text-white font-medium' : 'text-zinc-400 hover:text-white'
                }`}
              >
                <Globe className="w-3 h-3" />
                云端搜字幕
              </button>
            </div>
            <div className="flex items-center gap-1">
              <button
                onClick={() => {
                  onPickLocalSubtitle();
                  onChangePopover('none');
                }}
                className="h-6 px-2 rounded-md bg-white/10 hover:bg-white/15 text-[11px] text-zinc-200 flex items-center gap-1"
              >
                <FolderOpen className="w-3 h-3" />
                本地
              </button>
              {hasActiveSubtitle && (
                <button
                  onClick={() => {
                    onClearSubtitle();
                    onChangePopover('none');
                  }}
                  className="h-6 px-2 rounded-md bg-rose-500/20 hover:bg-rose-500/30 text-[11px] text-rose-200"
                >
                  关闭
                </button>
              )}
            </div>
          </div>

          {subSearchMode ? (
            <div className="space-y-2.5">
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={subSearchKw}
                  onChange={(e) => setSubSearchKw(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleSearchOnlineSubs();
                  }}
                  placeholder="输入片名/英文名搜在线字幕…"
                  className="flex-1 h-7 px-2.5 rounded-lg bg-white/[0.06] border border-white/10 text-[11px] text-zinc-100 focus:outline-none focus:border-sky-400/60"
                />
                <button
                  onClick={() => void handleSearchOnlineSubs()}
                  disabled={subSearching}
                  className="h-7 px-2.5 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-[11px] text-white flex items-center gap-1 shrink-0"
                >
                  {subSearching ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Search className="w-3 h-3" />
                  )}
                  搜索
                </button>
              </div>

              {subSearching ? (
                <div className="py-6 flex items-center justify-center gap-2 text-[11px] text-zinc-400">
                  <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
                  正在云端字幕库匹配…
                </div>
              ) : subOnlineList.length > 0 ? (
                <div className="space-y-1 max-h-60 overflow-y-auto">
                  {subOnlineList.map((cand) => {
                    const busy = subDownloadingId === cand.id;
                    return (
                      <div
                        key={cand.id}
                        className="p-2 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.06] flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="text-[11px] text-zinc-100 truncate">{cand.name}</div>
                          <div className="flex items-center gap-1.5 mt-0.5 text-[10px]">
                            <span className="px-1.5 py-0.2 rounded bg-sky-500/20 text-sky-200">
                              {cand.lang}
                            </span>
                            <span className="uppercase text-zinc-500">{cand.ext}</span>
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            disabled={busy || !onMountOnlineSubtitle}
                            onClick={async () => {
                              if (!onMountOnlineSubtitle) return;
                              setSubDownloadingId(cand.id);
                              try {
                                await onMountOnlineSubtitle(cand, 'primary');
                              } finally {
                                setSubDownloadingId(null);
                              }
                            }}
                            className="h-6 px-2 rounded bg-sky-500/85 hover:bg-sky-400 text-[10px] text-white flex items-center gap-0.5"
                          >
                            {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Download className="w-3 h-3" />}
                            主字幕
                          </button>
                          <button
                            disabled={busy || !onMountOnlineSubtitle}
                            onClick={async () => {
                              if (!onMountOnlineSubtitle) return;
                              setSubDownloadingId(cand.id);
                              try {
                                await onMountOnlineSubtitle(cand, 'secondary');
                              } finally {
                                setSubDownloadingId(null);
                              }
                            }}
                            title="挂载为副字幕，与主字幕双语同屏显示"
                            className="h-6 px-1.5 rounded bg-violet-500/25 hover:bg-violet-500/40 text-[10px] text-violet-200"
                          >
                            +副
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="py-5 text-center text-[11px] text-zinc-500">
                  {subOnlineMsg || '输入片名点击搜索即可免下载挂载中英字幕'}
                </div>
              )}
            </div>
          ) : (
          <>
          {/* 3 套一键字幕视觉预设 */}
          <div className="grid grid-cols-3 gap-1 text-[10px]">
            {(
              [
                {
                  id: 'cinema',
                  label: '影院无框描边',
                  patch: { subtitlePreset: 'cinema' as const, subtitleColor: '#FFFFFF', subtitleBgOpacity: 0 },
                },
                {
                  id: 'glass',
                  label: '毛玻璃胶囊',
                  patch: { subtitlePreset: 'glass' as const, subtitleColor: '#FFFFFF', subtitleBgOpacity: 0.56 },
                },
                {
                  id: 'vintage',
                  label: '暖黄胶片',
                  patch: { subtitlePreset: 'vintage' as const, subtitleColor: '#FDE047', subtitleBgOpacity: 0.35 },
                },
              ]
            ).map((p) => (
              <button
                key={p.id}
                onClick={() => onChangeSubtitleStyle(p.patch)}
                className={`py-1 rounded-lg border transition-colors ${
                  subtitlePreset === p.id
                    ? 'bg-sky-500/25 border-sky-400/50 text-sky-200 font-medium'
                    : 'bg-white/[0.04] border-white/[0.07] text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          {secondarySubtitleName && (
            <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-violet-500/15 border border-violet-400/30 text-[11px]">
              <span className="truncate text-violet-200">双语副字幕：{secondarySubtitleName}</span>
              <button
                onClick={() => onClearSecondarySubtitle?.()}
                className="text-[10px] text-rose-300 hover:text-rose-200 shrink-0 ml-2"
              >
                关闭副轨
              </button>
            </div>
          )}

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
                  <div key={sub.url} className="flex items-center gap-1">
                    <button
                      onClick={() => {
                        onSelectWebDavSubtitle(sub);
                        onChangePopover('none');
                      }}
                      className={`flex-1 min-w-0 px-2.5 py-1.5 rounded-lg text-xs text-left flex items-center justify-between gap-2 transition-colors ${
                        active
                          ? 'bg-emerald-500/20 border border-emerald-400/35 text-emerald-100 font-medium'
                          : 'bg-white/[0.03] hover:bg-white/10 text-zinc-200'
                      }`}
                    >
                      <span className="truncate">{sub.name}</span>
                      {active && <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />}
                    </button>
                    {onSelectSecondaryWebDavSubtitle && (
                      <button
                        onClick={() => onSelectSecondaryWebDavSubtitle(sub)}
                        title="设为副字幕（开启中英双字幕同屏）"
                        className="h-7 px-2 rounded-lg bg-violet-500/15 hover:bg-violet-500/30 text-[10px] text-violet-200 shrink-0"
                      >
                        +副
                      </button>
                    )}
                  </div>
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
                未在同目录检测到外挂字幕，可点击上方「云端搜字幕」一键匹配或直接拖入本地字幕
              </div>
            )}
          </>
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
        {/* 悬停/拖动时间与章节预览气泡 */}
        {hoverRatio !== null && safeDuration > 0 && (() => {
          const hoverSec = hoverRatio * safeDuration;
          const frame=previews.current.get(Math.floor(hoverSec/5));
          const hoverChap = chapters.find((c) => hoverSec >= c.startSec && hoverSec <= c.endSec);
          return (
            <div
              className="pointer-events-none absolute -top-9 -translate-x-1/2 px-2.5 py-1 rounded-lg bg-zinc-950/95 border border-white/20 text-[11px] font-mono font-semibold text-white shadow-xl tabular-nums whitespace-nowrap flex items-center gap-1.5"
              style={{ left: `clamp(98px,${hoverRatio*100}%,calc(100% - 98px))` }}
            >
              {frame && <img src={frame} alt="" className="absolute bottom-full mb-1 left-1/2 -translate-x-1/2 w-44 max-w-none rounded-lg"/>}
              <span>{formatDuration(hoverSec)}</span>
              {hoverChap && (
                <span className="font-sans font-normal text-sky-300 max-w-[140px] truncate">
                  · {hoverChap.title}
                </span>
              )}
            </div>
          );
        })()}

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
          {/* A-B 循环区间高亮 */}
          {abLoop && abLoop.a !== null && safeDuration > 0 && (
            <div
              className="absolute top-0 bottom-0 bg-amber-400/75 pointer-events-none rounded-full"
              style={{
                left: `${Math.min(100, (abLoop.a / safeDuration) * 100)}%`,
                width:
                  abLoop.b !== null && abLoop.b > abLoop.a
                    ? `${Math.min(100, ((abLoop.b - abLoop.a) / safeDuration) * 100)}%`
                    : '3px',
              }}
            />
          )}
          {/* 已播放进度（高亮度冰蓝青色发光渐变） */}
          <div
            className="absolute left-0 top-0 bottom-0 rounded-full bg-gradient-to-r from-sky-400 via-cyan-300 to-sky-200 shadow-[0_0_12px_rgba(56,189,248,0.9)] pointer-events-none"
            style={{ width: `${progressPct}%` }}
          />
          {/* MKV 章节微光刻度点 */}
          {safeDuration > 0 &&
            chapters
              .filter((c) => c.startSec > 2 && c.startSec < safeDuration - 2)
              .slice(0, 40)
              .map((c) => (
                <div
                  key={c.index}
                  title={`${c.title} (${formatDuration(c.startSec)})`}
                  className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-[3px] h-2.5 rounded-full bg-white/80 pointer-events-none"
                  style={{ left: `${(c.startSec / safeDuration) * 100}%` }}
                />
              ))}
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
