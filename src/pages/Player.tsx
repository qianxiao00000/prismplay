import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Artplayer from 'artplayer';
import Hls from 'hls.js';
import {canPreheat,preferFast,hlsBudget,controlsIdleMs,preferNative,resumeOffset} from '@shared/networkPlayback';
import {
  Activity,
  ArrowLeft,
  Camera,
  Cast,
  Download,
  ExternalLink,
  FastForward,
  Heart,
  ListVideo,
  Loader2,
  Minimize2,
  Moon,
  Play,
  SkipForward,
  SlidersHorizontal,
  Volume2,
  Zap,
} from 'lucide-react';
import { useApp } from '@/context/AppContext';
import {
  ExternalSubtitleTrack,
  MediaChapter,
  MediaPreference,
  OnlineSubtitleCandidate,
  ProbedAudioTrack,
  ProbedSubtitleTrack,
  QuarkPlayVariant,
  RouteSpeedResult,
} from '@/types/media';
import {NativeControls} from '@/components/player/NativeControls';
import { formatDuration } from '@/utils/format';
import {episodeIdentity,nextRoute} from '@shared/searchPolicy';
import { alignEpisodeIndex } from '@/utils/episodeAlign';
import { extractAmbientColor } from '@/utils/colorExtract';
import {
  getActiveSubtitleText,
  parseSubtitleText,
  SubtitleCue,
} from '@/utils/subtitleParser';
import { AudioEnhancer } from '@/components/player/AudioEnhancer';
import { SourceEpisodePanel } from '@/components/player/SourceEpisodePanel';
import {
  EmbeddedTrackInfo,
  SubtitleVideoMenu,
} from '@/components/player/SubtitleVideoMenu';
import { DlnaModal } from '@/components/DlnaModal';
import { PlayerControlBar } from '@/components/player/PlayerControlBar';
import { PlayerStatsOverlay } from '@/components/player/PlayerStatsOverlay';
import { usePlayerTimers } from '@/hooks/player/usePlayerTimers';

const DEFAULT_PREF: MediaPreference = {
  mediaKey: '',
  skipIntroSec: 0,
  skipOutroSec: 0,
  subtitleOffsetSec: 0,
  subtitleFontSize: 22,
  subtitleBottomPx: 54,
  aspectRatio: 'default',
  brightness: 100,
  contrast: 100,
  saturate: 100,
};

export const Player: React.FC = () => {
  const navigate = useNavigate();
  const {
    activePlayback,
    setActivePlayback,
    settings,
    sources,
    history,
    favorites,
    isFullScreen,
    isMiniMode,
    upsertHistory,
    toggleFavorite,
    showToast,
  } = useApp();

  const containerRef = useRef<HTMLDivElement>(null);
  const artRef = useRef<Artplayer | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const enhancerRef = useRef<AudioEnhancer>(new AudioEnhancer());

  const [routeIndex, setRouteIndex] = useState(activePlayback?.routeIndex ?? 0);
  const [episodeIndex, setEpisodeIndex] = useState(activePlayback?.episodeIndex ?? 0);
  const [showSidePanel, setShowSidePanel] = useState(false);
  const [showControlMenu, setShowControlMenu] = useState(false);
  const [activePopover, setActivePopover] = useState<'none' | 'speed' | 'subtitle' | 'audio'>('none');
  const [showDlnaModal, setShowDlnaModal] = useState(false);
  const [isPlaying, setIsPlaying] = useState(true);
  const [isBuffering, setIsBuffering] = useState(true);
  const [bufferingText, setBufferingText] = useState('正在缓冲视频流…');
  const [bufferedSec, setBufferedSec] = useState(0);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [clockText, setClockText] = useState('');
  const [discoveredWebDavSubs, setDiscoveredWebDavSubs] = useState<ExternalSubtitleTrack[]>([]);
  const [showStatsOverlay, setShowStatsOverlay] = useState(false);
  // 方案 A：夸克云端极速播放流 (m3u8) 状态
  const [quarkFastVariants, setQuarkFastVariants] = useState<QuarkPlayVariant[]>([]);
  const [activeQuarkVariant, setActiveQuarkVariant] = useState<QuarkPlayVariant | null>(null);
  const [loadingQuarkFast, setLoadingQuarkFast] = useState(false);
  const [showQuarkQualityMenu, setShowQuarkQualityMenu] = useState(false);
  const lastNonZeroVolumeRef = useRef(100);
  const clickTimerRef = useRef<number | null>(null);

  const [speedMap, setSpeedMap] = useState<Record<string, RouteSpeedResult>>({});
  const [testingSpeed, setTestingSpeed] = useState(false);

  // 卡顿超过 4 秒主动推线提示
  const [slowRouteTip, setSlowRouteTip] = useState<{
    targetRouteIdx: number;
    routeLabel: string;
    latencyMs: number;
  } | null>(null);
  const stallTimerRef = useRef<number | null>(null);

  // 独立剧集记忆与多字幕/内嵌音轨状态
  const [pref, setPref] = useState<MediaPreference>(DEFAULT_PREF);
  const [subtitleName, setSubtitleName] = useState<string | null>(null);
  const [subtitleEncoding, setSubtitleEncoding] = useState<string | null>(null);
  const [activeWebDavSubUrl, setActiveWebDavSubUrl] = useState<string | null>(null);
  const [subtitleCues, setSubtitleCues] = useState<SubtitleCue[]>([]);
  const [currentSubtitle, setCurrentSubtitle] = useState('');
  // P1 双语双字幕副轨状态
  const [secondarySubtitleName, setSecondarySubtitleName] = useState<string | null>(null);
  const [secondarySubtitleCues, setSecondarySubtitleCues] = useState<SubtitleCue[]>([]);
  const [currentSecondarySubtitle, setCurrentSecondarySubtitle] = useState('');
  // P1 MKV 章节与 A-B 片段循环状态
  const [mediaChapters, setMediaChapters] = useState<MediaChapter[]>([]);
  const [abLoop, setAbLoop] = useState<{ a: number | null; b: number | null }>({
    a: null,
    b: null,
  });
  // P3 播放页柔和环境流光主色调
  const [ambientRgb, setAmbientRgb] = useState('56, 130, 185');
  const autoWatchedMarkedRef = useRef<string | null>(null);
  const secondarySubtitleCuesRef = useRef<SubtitleCue[]>([]);
  const abLoopRef = useRef<{ a: number | null; b: number | null }>({ a: null, b: null });
  const [embeddedSubtitles, setEmbeddedSubtitles] = useState<EmbeddedTrackInfo[]>([]);
  const [activeEmbeddedSubId, setActiveEmbeddedSubId] = useState<string | null>(null);
  const [embeddedAudioTracks, setEmbeddedAudioTracks] = useState<EmbeddedTrackInfo[]>([]);
  const [activeAudioTrackId, setActiveAudioTrackId] = useState<string | null>(null);
  const [resolvedPlayUrl, setResolvedPlayUrl] = useState<string>('');
  const [activeSubLocalPath, setActiveSubLocalPath] = useState<string | undefined>(undefined);

  // 内置 FFmpeg 实时有声转码（视频无损直通 + 音频实时转 AAC）与 MKV 多音轨/内封字幕状态
  const [useTranscode, setUseTranscode] = useState(false);
  const [transcodeStartSec, setTranscodeStartSec] = useState(0);
  const [probedDuration, setProbedDuration] = useState(0);
  const [ffmpegAudioTracks, setFfmpegAudioTracks] = useState<ProbedAudioTrack[]>([]);
  const [activeFfmpegAudioIdx, setActiveFfmpegAudioIdx] = useState(0);
  const [ffmpegSubtitles, setFfmpegSubtitles] = useState<ProbedSubtitleTrack[]>([]);
  const [activeFfmpegSubIdx, setActiveFfmpegSubIdx] = useState<number | null>(null);
  const [extractingSubIdx, setExtractingSubIdx] = useState<number | null>(null);
  const transcodeStartRef = useRef(0);
  const useTranscodeRef = useRef(false);
  const probedDurationRef = useRef(0);
  const subtitleCuesRef = useRef<SubtitleCue[]>([]);
  const subtitleOffsetRef = useRef(0);

  useEffect(() => {
    transcodeStartRef.current = transcodeStartSec;
  }, [transcodeStartSec]);
  useEffect(() => {
    useTranscodeRef.current = useTranscode;
  }, [useTranscode]);
  useEffect(() => {
    probedDurationRef.current = probedDuration;
  }, [probedDuration]);
  useEffect(() => {
    subtitleCuesRef.current = subtitleCues;
  }, [subtitleCues]);
  useEffect(() => {
    secondarySubtitleCuesRef.current = secondarySubtitleCues;
  }, [secondarySubtitleCues]);
  useEffect(() => {
    abLoopRef.current = abLoop;
  }, [abLoop]);
  useEffect(() => {
    subtitleOffsetRef.current = pref.subtitleOffsetSec;
  }, [pref.subtitleOffsetSec]);

  // 提取当前影片海报氛围色（用于窗口模式柔和环境流光）
  useEffect(() => {
    if (!activePlayback) return;
    void extractAmbientColor(activePlayback.poster, activePlayback.title).then((rgb) =>
      setAmbientRgb(rgb)
    );
  }, [activePlayback?.poster, activePlayback?.title]);

  // 音频增强
  const [volumePercent, setVolumePercent] = useState(100);
  const [nightVoiceMode, setNightVoiceMode] = useState(false);

  // 窗口级原生全屏状态（主进程原子切换 + leave-full-screen 精准恢复尺寸，彻底杜绝与 DOM 全屏打架）
  const isFullscreen = isFullScreen;
  const lastFullscreenTriggerRef = useRef(0);
  const toggleFullscreen = useCallback(async (target?: boolean) => {
    const now = Date.now();
    if (typeof target !== 'boolean' && now - lastFullscreenTriggerRef.current < 260) {
      return;
    }
    lastFullscreenTriggerRef.current = now;

    // 若浏览器层意外存在 DOM 全屏，先清理避免双全屏叠层
    if (document.fullscreenElement) {
      await document.exitFullscreen?.().catch(() => {});
    }

    let nextState = false;
    if (window.prismApi) {
      nextState =
        typeof target === 'boolean'
          ? await window.prismApi.window.setFullScreen(target)
          : await window.prismApi.window.toggleFullScreen();
    } else if (typeof target === 'boolean' ? target : !document.fullscreenElement) {
      await document.documentElement.requestFullscreen?.().catch(() => {});
      nextState = true;
    } else if (document.fullscreenElement) {
      await document.exitFullscreen?.().catch(() => {});
      nextState = false;
    }
    if (nextState) {
      setShowSidePanel(false);
    }
  }, []);

  // 离开播放页时若仍处于全屏则自动还原窗口
  useEffect(() => {
    return () => {
      void window.prismApi?.window.setFullScreen(false);
    };
  }, []);

  // 全屏右上角低调系统时钟（每 30 秒刷新）
  useEffect(() => {
    const updateClock = () => {
      const d = new Date();
      setClockText(
        `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
      );
    };
    updateClock();
    const timer = window.setInterval(updateClock, 30000);
    return () => window.clearInterval(timer);
  }, []);

  const pauseForSleep = useCallback(() => {
    artRef.current?.video?.pause();
  }, []);
  const {
    hudText,
    flashHud,
    uiIdleHidden,
    setUiIdleHidden,
    resetFullscreenIdle,
    sleepMode,
    setSleepMode,
    sleepRemainSec,
    setSleepRemainSec,
    handleChangeSleepMode,
  } = usePlayerTimers({
    isFullscreen,
    onSleepPause: pauseForSleep,
    showToast,
  });

  // 长按临时倍速
  const [holdSpeed, setHoldSpeed] = useState<2 | 3>(2);
  const [isHoldBoosting, setIsHoldBoosting] = useState(false);
  const savedRateRef = useRef<number>(1);
  const rightKeyHoldTimerRef = useRef<number | null>(null);
  const rightKeyBoostedRef = useRef(false);
  const mouseHoldTimerRef = useRef<number | null>(null);
  const mouseBoostedRef = useRef(false);

  // 跳过片头浮层 & 5 秒连播倒计时
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);

  // 字幕轨切换、时间轴偏移微调或暂停状态下，立即刷新主/副双字幕画面
  useEffect(() => {
    if (subtitleCues.length > 0) {
      setCurrentSubtitle(getActiveSubtitleText(subtitleCues, currentTime, pref.subtitleOffsetSec));
    } else {
      setCurrentSubtitle('');
    }
    if (secondarySubtitleCues.length > 0) {
      setCurrentSecondarySubtitle(
        getActiveSubtitleText(secondarySubtitleCues, currentTime, pref.subtitleOffsetSec)
      );
    } else {
      setCurrentSecondarySubtitle('');
    }
  }, [subtitleCues, secondarySubtitleCues, currentTime, pref.subtitleOffsetSec]);
  const [nextCountdown, setNextCountdown] = useState<number | null>(null);
  const nextCountdownCancelledRef = useRef(false);
  const preloadedNextUrlRef = useRef<string | null>(null);

  const nativePosition=useRef<number|null>(null);
  const resumeTimeRef = useRef<number>(activePlayback?.resumeTime || 0);
  const hasAutoPickedFastestRef = useRef(false);

  const routes = activePlayback?.routes || [];
  const currentRoute = routes[routeIndex] || routes[0];
  const currentEpisode = currentRoute?.episodes[episodeIndex] || currentRoute?.episodes[0];
  const nextEpisode = currentRoute?.episodes[episodeIndex + 1];

  const isFavorited = useMemo(
    () => Boolean(activePlayback && favorites.some((f) => f.mediaKey === activePlayback.mediaKey)),
    [activePlayback, favorites]
  );

  const watchedEpisodes = useMemo(() => {
    if (!activePlayback) return [];
    const found = history.find((h) => h.mediaKey === activePlayback.mediaKey);
    return found?.watchedEpisodes || [];
  }, [activePlayback, history]);

  // 如果直接进入播放页但无任务，返回首页
  useEffect(() => {
    if (!activePlayback) {
      navigate('/');
    }
  }, [activePlayback, navigate]);

  // 切换新片时同步初始路由、剧集与独立偏好记忆
  useEffect(() => {
    if (!activePlayback) return;
    setRouteIndex(activePlayback.routeIndex ?? 0);
    setEpisodeIndex(activePlayback.episodeIndex ?? 0);
    resumeTimeRef.current = activePlayback.resumeTime || 0;
    hasAutoPickedFastestRef.current = false;
    preloadedNextUrlRef.current = null;
    nextCountdownCancelledRef.current = false;
    setNextCountdown(null);
    setSlowRouteTip(null);

    void (async () => {
      const saved = await window.prismApi?.store.getMediaPref(activePlayback.mediaKey);
      if (saved) {
        setPref(saved);
      } else {
        setPref({ ...DEFAULT_PREF, mediaKey: activePlayback.mediaKey });
      }
    })();
  }, [activePlayback?.mediaKey]);

  const updatePref = useCallback(
    (patch: Partial<MediaPreference>) => {
      setPref((prev) => {
        const next = {
          ...prev,
          ...patch,
          mediaKey: activePlayback?.mediaKey || prev.mediaKey,
        };
        if (next.mediaKey) {
          void window.prismApi?.store.saveMediaPref(next);
        }
        return next;
      });
    },
    [activePlayback?.mediaKey]
  );

  // 保存断点续播进度（自动兼容 FFmpeg 转码模式下的真实时间轴）
  const saveProgressNow = useCallback(
    (overrideTime?: number, overrideDuration?: number) => {
      if (!activePlayback || !currentRoute || !currentEpisode) return;
      const art = artRef.current;
      const rawT = overrideTime ?? art?.currentTime ?? currentTime;
      const t =
        overrideTime !== undefined
          ? overrideTime
          : useTranscodeRef.current
          ? transcodeStartRef.current + (art?.currentTime ?? 0)
          : rawT;
      const d =
        overrideDuration !== undefined
          ? overrideDuration
          : useTranscodeRef.current && probedDurationRef.current > 0
          ? probedDurationRef.current
          : art?.duration ?? duration;
      if (!Number.isFinite(t) || t < 0) return;

      const watched = new Set(watchedEpisodes);
      if (d > 0 && t / d >= 0.85) {
        watched.add(episodeIndex);
      }

      void upsertHistory({
        mediaKey: activePlayback.mediaKey,
        title: activePlayback.title,
        poster: activePlayback.poster,
        backdropUrl: activePlayback.backdropUrl,
        sourceId: currentRoute.sourceId,
        sourceName: currentRoute.sourceName,
        vodId: activePlayback.vodId,
        routeId: currentRoute.id,
        routeName: currentRoute.routeName,
        episodeIndex,
        episodeNumber: currentEpisode.episodeNumber,
        episodeTitle: currentEpisode.title,
        streamUrl: currentEpisode.url,
        currentTime: t,
        duration: Number.isFinite(d) ? d : 0,
        updatedAt: Date.now(),
        watchedEpisodes: Array.from(watched),
        routes: activePlayback.routes,
        type: activePlayback.type,
        year: activePlayback.year,
        remark: activePlayback.remark,
      });

      setActivePlayback((prev) =>
        prev
          ? {
              ...prev,
              routeIndex,
              episodeIndex,
              currentTime: t,
              duration: Number.isFinite(d) ? d : prev.duration,
              resumeTime: t,
            }
          : prev
      );
    },
    [
      activePlayback,
      currentRoute,
      currentEpisode,
      currentTime,
      duration,
      episodeIndex,
      routeIndex,
      watchedEpisodes,
      upsertHistory,
      setActivePlayback,
    ]
  );

  // 并发测速所有关联线路，首次进播放页自动选择最快线路起播
  const runSpeedTests = useCallback(
    async (autoPickFastest = false) => {
      if (!routes.length || !window.prismApi) return;
      const targets = routes
        .map((r) => {
          const alignedIdx = alignEpisodeIndex(currentEpisode, episodeIndex, r);
          const ep = r.episodes[alignedIdx] || r.episodes[0];
          return ep ? { routeId: r.id, url: ep.url } : null;
        })
        .filter((t): t is { routeId: string; url: string } => Boolean(t));

      if (targets.length === 0) return;
      setTestingSpeed(true);
      try {
        const results = await window.prismApi.speed.testRoutes(targets);
        const map: Record<string, RouteSpeedResult> = {};
        results.forEach((r) => {
          map[r.routeId] = r;
        });
        setSpeedMap(map);

        if (autoPickFastest && !hasAutoPickedFastestRef.current && results.length > 1) {
          hasAutoPickedFastestRef.current = true;
          const fastest = results.find((r) => r.ok && r.latencyMs != null);
          if (fastest) {
            const bestIdx = routes.findIndex((r) => r.id === fastest.routeId);
            if (bestIdx >= 0 && bestIdx !== routeIndex) {
              const targetRoute = routes[bestIdx];
              const alignedIdx = alignEpisodeIndex(currentEpisode, episodeIndex, targetRoute);
              setRouteIndex(bestIdx);
              setEpisodeIndex(alignedIdx);
              showToast(
                `已自动优选最快线路：${targetRoute.sourceName} (${fastest.latencyMs}ms)`,
                'info'
              );
            }
          }
        }
      } finally {
        setTestingSpeed(false);
      }
    },
    [routes, currentEpisode, episodeIndex, routeIndex, showToast]
  );

  // 用户选定的线路保持不变，测速只由手动触发。
  // 切换线路：跨源序号对齐 + 自动继承播放进度
  const failures=useRef(new Set<string>());
  const currentKey=activePlayback?.mediaKey+'|'+(currentEpisode?episodeIdentity(currentEpisode):'');
  useEffect(()=>{failures.current.clear()},[currentKey,activePlayback]);
  const speedRef=useRef(speedMap);
  speedRef.current=speedMap;
  const canFailover=useRef(true);
  canFailover.current=settings.autoFailover!==false;
  const tryBackup=(position:number)=>{
    if(!canFailover.current||!currentRoute||!currentEpisode||routes.length<2)return false;
    const tried=failures.current;
    if(tried.has(currentRoute.id))return true;
    if(tried.size>=3)return false;
    const next=nextRoute(routes,routeIndex,currentEpisode,tried,speedRef.current);
    if(!next)return false;
    tried.add(currentRoute.id);
    resumeTimeRef.current=Number.isFinite(position)&&position>0?position:resumeTimeRef.current;
    setSlowRouteTip(null);
    setRouteIndex(next.i);
    setEpisodeIndex(next.j);
    showToast('当前线路无法播放，尝试 '+routes[next.i].routeName,'warning');
    return true;
  };

  const handleSelectRoute = useCallback(
    (targetRouteIdx: number) => {
      const targetRoute = routes[targetRouteIdx];
      if (!targetRoute) return;
      failures.current.clear();
      const nowTime = nativePosition.current ?? (useTranscodeRef.current
        ? transcodeStartRef.current+(artRef.current?.video.currentTime??0)
        : artRef.current?.currentTime ?? currentTime ?? 0);
      const alignedEpIdx = alignEpisodeIndex(currentEpisode, episodeIndex, targetRoute);
      resumeTimeRef.current = nowTime;
      setSlowRouteTip(null);
      setRouteIndex(targetRouteIdx);
      setEpisodeIndex(alignedEpIdx);
      updatePref({ preferredRouteId: targetRoute.id });
      showToast(
        `已切换至 ${targetRoute.sourceName} · ${targetRoute.routeName}（进度已续接）`,
        'info'
      );
    },
    [routes, currentEpisode, episodeIndex, currentTime, updatePref, showToast]
  );

  const handleSelectEpisode = useCallback(
    (targetEpIdx: number) => {
      if (!currentRoute || !currentRoute.episodes[targetEpIdx]) return;
      saveProgressNow();
      failures.current.clear();
      resumeTimeRef.current = 0;
      preloadedNextUrlRef.current = null;
      nextCountdownCancelledRef.current = false;
      setNextCountdown(null);
      setSlowRouteTip(null);
      setEpisodeIndex(targetEpIdx);
    },
    [currentRoute, saveProgressNow]
  );

  const handlePlayNextEpisode = useCallback(() => {
    if (!currentRoute) return;
    if (episodeIndex + 1 < currentRoute.episodes.length) {
      handleSelectEpisode(episodeIndex + 1);
    }
  }, [currentRoute, episodeIndex, handleSelectEpisode]);

  const handlePlayPrevEpisode = useCallback(() => {
    if (!currentRoute) return;
    if (episodeIndex > 0) {
      handleSelectEpisode(episodeIndex - 1);
    }
  }, [currentRoute, episodeIndex, handleSelectEpisode]);

  // 寻找最快的备用线路（用于连续缓冲超过 4 秒时主动推线）
  const findFastestBackupRoute = useCallback(() => {
    let bestIdx = -1;
    let bestLatency = Number.POSITIVE_INFINITY;
    routes.forEach((route, idx) => {
      if (idx === routeIndex) return;
      const sp = speedMap[route.id];
      if (sp?.ok && sp.latencyMs != null && sp.latencyMs < bestLatency) {
        bestLatency = sp.latencyMs;
        bestIdx = idx;
      }
    });
    if (bestIdx >= 0) {
      const r = routes[bestIdx];
      return {
        targetRouteIdx: bestIdx,
        routeLabel: `${r.sourceName} · ${r.routeName}`,
        latencyMs: bestLatency,
      };
    }
    // 若尚未测出有效延迟但仍有其他线路，推荐第一条备用线
    const fallbackIdx = routes.findIndex((_, idx) => idx !== routeIndex);
    if (fallbackIdx >= 0) {
      const r = routes[fallbackIdx];
      return {
        targetRouteIdx: fallbackIdx,
        routeLabel: `${r.sourceName} · ${r.routeName}`,
        latencyMs: 0,
      };
    }
    return null;
  }, [routes, routeIndex, speedMap]);

  // 无损截图保存（S 键或工具栏按钮）
  const captureScreenshot = useCallback(async () => {
    const video = artRef.current?.video;
    if (!video || !video.videoWidth || !video.videoHeight) {
      showToast('画面尚未就绪，暂无法截图', 'warning');
      return;
    }
    try {
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL('image/png');
      const res = await window.prismApi?.media.saveScreenshot(
        activePlayback?.title || 'PrismPlay',
        dataUrl
      );
      if (res?.ok) {
        flashHud('截图已无损保存');
        showToast(`无损截图已保存：${res.filePath}`, 'success');
      } else {
        showToast(res?.message || '截图保存失败', 'warning');
      }
    } catch {
      showToast('当前流受跨域策略限制，未能导出像素截图', 'warning');
    }
  }, [activePlayback?.title, flashHud, showToast]);

  // 离线缓存当前集
  const handleStartOfflineCache = useCallback(async () => {
    if (!currentEpisode || !activePlayback) return;
    if (!/^https?:\/\//i.test(currentEpisode.url)) {
      showToast('本地视频无需重复离线缓存', 'info');
      return;
    }
    await window.prismApi?.cache.start({
      title: activePlayback.title,
      episodeTitle: currentEpisode.title,
      url: currentEpisode.url,
    });
    showToast(`已加入后台离线缓存：${activePlayback.title} ${currentEpisode.title}`, 'success');
  }, [activePlayback, currentEpisode, showToast]);

  // 抽取并挂载 MKV 内封文本字幕（通过内置 FFmpeg 实时转为 UTF-8 SRT 并缓存）
  const handleSelectFfmpegSubtitle = useCallback(
    async (track: ProbedSubtitleTrack, silent = false) => {
      if (!window.prismApi || !currentEpisode?.url) return;
      const sourceId = currentEpisode.sourceId || currentRoute?.sourceId || '';
      setExtractingSubIdx(track.subIndex);
      try {
        const res = await window.prismApi.ffmpeg.extractSubtitle(
          sourceId,
          currentEpisode.url,
          track.subIndex
        );
        if (res.ok && res.content) {
          const cues = parseSubtitleText(res.content, 'srt');
          setSubtitleName(`内封 · ${track.title}`);
          setSubtitleEncoding('UTF-8 (内封抽取)');
          setActiveWebDavSubUrl(null);
          setActiveEmbeddedSubId(null);
          setActiveFfmpegSubIdx(track.subIndex);
          setActiveSubLocalPath(res.cachedPath);
          setSubtitleCues(cues);
          if (!silent) {
            showToast(`已加载内封字幕：${track.title}（${cues.length} 条）`, 'success');
          }
        } else if (!silent) {
          showToast(res.message || '抽取内封字幕失败', 'warning');
        }
      } finally {
        setExtractingSubIdx(null);
      }
    },
    [currentEpisode?.url, currentEpisode?.sourceId, currentRoute?.sourceId, showToast]
  );

  // 转码模式下精准跳转秒数或切换国语/原声多音轨（无缝继承当前进度，绝不退出全屏）
  const seekTranscodeTo = useCallback(
    async (targetSec: number, audioIdx = activeFfmpegAudioIdx) => {
      if (!window.prismApi || !currentEpisode?.url) return;
      const sourceId = currentEpisode.sourceId || currentRoute?.sourceId || '';
      const safeSec = Math.max(
        0,
        probedDurationRef.current > 0
          ? Math.min(probedDurationRef.current - 2, targetSec)
          : targetSec
      );
      const video=artRef.current?.video;
      const local=safeSec-transcodeStartRef.current;
      if(video && useTranscodeRef.current && audioIdx===activeFfmpegAudioIdx && local>=0){
        for(let i=0;i<video.buffered.length;i++){
          if(local>=video.buffered.start(i) && local<video.buffered.end(i)){
            try {
              video.currentTime=local;
              setCurrentTime(safeSec);
              return;
            } catch { break; }
          }
        }
      }
      setIsBuffering(true);
      setBufferingText(`正在跳转至 ${formatDuration(safeSec)}…`);
      setCurrentTime(safeSec);
      setTranscodeStartSec(safeSec);
      setActiveFfmpegAudioIdx(audioIdx);
      setUseTranscode(true);
      const url = await window.prismApi.ffmpeg.getTranscodeUrl(
        sourceId,
        currentEpisode.url,
        safeSec,
        audioIdx
      );
      setResolvedPlayUrl(url);
    },
    [activeFfmpegAudioIdx, currentEpisode?.url, currentEpisode?.sourceId, currentRoute?.sourceId]
  );

  // 统一跳转接口：兼容直通播放与 FFmpeg 实时转码
  const seekToAbsolute = useCallback(
    (targetSec: number) => {
      const video = artRef.current?.video;
      const maxDur =
        useTranscodeRef.current && probedDurationRef.current > 0
          ? probedDurationRef.current
          : video?.duration || duration || 0;
      const clamped = Math.max(0, maxDur > 2 ? Math.min(maxDur - 1, targetSec) : targetSec);

      if (useTranscodeRef.current) {
        void seekTranscodeTo(clamped);
      } else if (video) {
        video.currentTime = clamped;
        setCurrentTime(clamped);
      }
      resetFullscreenIdle();
    },
    [duration, resetFullscreenIdle, seekTranscodeTo]
  );

  const stepSeek = useCallback(
    (deltaSec: number) => {
      const video = artRef.current?.video;
      const nowSec = useTranscodeRef.current
        ? transcodeStartRef.current + (video?.currentTime || 0)
        : video?.currentTime ?? currentTime;
      seekToAbsolute(nowSec + deltaSec);
      flashHud(deltaSec > 0 ? `快进 ${deltaSec} 秒` : `后退 ${Math.abs(deltaSec)} 秒`);
    },
    [currentTime, flashHud, seekToAbsolute]
  );

  const handleTogglePlay = useCallback(() => {
    const video = artRef.current?.video;
    if (!video) return;
    if (video.paused) {
      void video.play();
      flashHud('继续播放');
    } else {
      video.pause();
      flashHud('已暂停');
    }
    resetFullscreenIdle();
  }, [flashHud, resetFullscreenIdle]);

  const handleChangePlaybackRate = useCallback(
    (rate: number) => {
      const video = artRef.current?.video;
      setPlaybackRate(rate);
      if (video) {
        video.playbackRate = rate;
      }
      flashHud(`倍速 ${rate}x`);
    },
    [flashHud]
  );

  const handleCycleAspectRatio = useCallback(() => {
    const order: MediaPreference['aspectRatio'][] = ['default', 'fill', '21:9', '16:9'];
    const labels: Record<MediaPreference['aspectRatio'], string> = {
      default: '原始比例',
      fill: '铺满屏幕',
      '21:9': '21:9 去黑边',
      '16:9': '16:9 拉伸',
    };
    const next = order[(order.indexOf(pref.aspectRatio) + 1) % order.length];
    updatePref({ aspectRatio: next });
    flashHud(`画面比例：${labels[next]}`);
  }, [pref.aspectRatio, updatePref, flashHud]);

  const handleSelectFfmpegAudio = useCallback(
    async (audioIdx: number) => {
      const nowSec = useTranscodeRef.current
        ? transcodeStartRef.current + (artRef.current?.video?.currentTime || 0)
        : artRef.current?.video?.currentTime || currentTime || 0;
      await seekTranscodeTo(nowSec, audioIdx);
      const label = ffmpegAudioTracks.find((t) => t.audioIndex === audioIdx)?.title || `音轨 ${audioIdx + 1}`;
      flashHud(`已切换音轨：${label}`);
      showToast(`已切换至 ${label}（内置 AAC 有声转码）`, 'success');
    },
    [seekTranscodeTo, currentTime, ffmpegAudioTracks, flashHud, showToast]
  );

  const [transcript,setTranscript] = useState(false);
  const [lineFilter,setLineFilter] = useState('');
  const [nativeStatus,setNativeStatus]=useState<import('@shared/types').CinemaStatus | null>(null);
  const latestVolume=useRef(volumePercent);
  useEffect(()=>{latestVolume.current=volumePercent},[volumePercent]);
  const checkpoint=useRef(0);
  const lastPaused=useRef(false);
  const allowNext=useRef(false);
  allowNext.current=settings.cinemaNext!==false && sleepMode!=='episode';
  useEffect(()=>window.prismApi?.cinema?.onStatus?.(status=>{
    if(status.time>0 && (Date.now()-checkpoint.current>=15000 || (status.paused && !lastPaused.current))){
      checkpoint.current=Date.now();
      progressWriter.current(status.time,status.duration);
    }
    latestVolume.current=status.muted?0:status.volume;
    lastPaused.current=status.paused;
    resumeTimeRef.current=status.time;
    nativePosition.current=status.time;
    setNativeStatus(status);
  }),[]);
  const [nativeOpen,setNativeOpen] = useState(false);
  const [nativePanel,setNativePanel]=useState<'episodes'|'picture'|null>(null);
  useEffect(()=>{if(!nativeOpen)setNativePanel(null)},[nativeOpen]);
  const videoArea=useRef<HTMLDivElement>(null);
  const bar=useRef<HTMLDivElement>(null);
  const [nativeIdle,setNativeIdle]=useState(false);
  const [webHover,setWebHover]=useState(false);
  const [overBar,setOverBar]=useState(false);
  const canHideBar=nativeOpen && !!nativeStatus?.embedded && !nativeStatus.paused &&
    !nativeStatus.buffering && !nativePanel && !overBar;
  const hideBar=canHideBar && nativeIdle;
  useEffect(()=>{
    if(!nativeOpen)setOverBar(false);
    let timer:number|undefined;
    const wake=()=>{
      setNativeIdle(false);
      window.clearTimeout(timer);
      if(canHideBar)timer=window.setTimeout(()=>setNativeIdle(true),controlsIdleMs);
    };
    wake();
    if(!canHideBar)return;
    window.addEventListener('keydown',wake);
    window.addEventListener('pointermove',wake);
    return ()=>{
      window.clearTimeout(timer);
      window.removeEventListener('keydown',wake);
      window.removeEventListener('pointermove',wake);
    };
  },[nativeOpen,canHideBar,nativeStatus?.pointerActivity,isFullscreen]);
  React.useLayoutEffect(()=>{
    const area=videoArea.current, controls=bar.current;
    if(!nativeOpen||!area||!controls)return;
    const sync=()=>{
      const bounds=area.getBoundingClientRect();
      const bottom=hideBar?bounds.bottom:controls.getBoundingClientRect().top-10;
      const drawer=controls.querySelector('.native-drawer');
      const right=drawer?drawer.getBoundingClientRect().left-10:bounds.right;
      const rect=[bounds.left,bounds.top,right-bounds.left,bottom-bounds.top];
      window.prismApi?.cinema.bounds(rect.map(x=>Math.max(0,Math.round(x*devicePixelRatio))));
    };
    const observer=new ResizeObserver(sync);
    observer.observe(area);observer.observe(controls);
    window.addEventListener('resize',sync);
    sync();
    return ()=>{observer.disconnect();window.removeEventListener('resize',sync)};
  },[nativeOpen,nativePanel,!!nativeStatus,hideBar]);
  const [override,setOverride] = useState<'web'|'native'|null>(null);
  const [engineAttempt,retryNative]=React.useReducer((i:number)=>i+1,0);
  const [hdrUrl,setHdrUrl]=useState('');
  const fastStart=!settings.cinemaLockOriginal && preferFast(settings.quarkStartMode,!!currentEpisode?.isWebDav,currentRoute?.sourceName||'',currentEpisode?.url||'');
  const nativeWanted=preferNative(settings,override,fastStart,!!hdrUrl && hdrUrl===currentEpisode?.url,
    [activePlayback?.title,currentEpisode?.url,currentEpisode?.specs?.join(' ')].join(' '));
  const progressWriter = useRef(saveProgressNow);
  progressWriter.current = saveProgressNow;
  const warmRetry=useRef({key:'',attempts:0,after:0});
  const preheat=useRef<(time:number,duration:number,ahead:number)=>void>(()=>{});
  preheat.current=(time,duration,ahead)=>{
    if(!allowNext.current || !nextEpisode || settings.cinemaPreheat===0 || nextCountdownCancelledRef.current ||
      !canPreheat(time,duration,ahead,settings.cinemaPreheat) || !window.prismApi)return;
    const sid=nextEpisode.sourceId||currentRoute?.sourceId;
    const url=nextEpisode.url;
    if(!/^https?:/i.test(url))return;
    const key=JSON.stringify([sid,url]);
    if(preloadedNextUrlRef.current===key)return;
    if(warmRetry.current.key!==key)warmRetry.current={key,attempts:0,after:0};
    const retry=warmRetry.current;
    if(retry.attempts>=2 || Date.now()<retry.after)return;
    preloadedNextUrlRef.current=key;
    retry.attempts++;
    const request=nextEpisode.isWebDav && sid ? window.prismApi.webdav.warmUp(sid,url) :
      window.prismApi.sources.preloadSegment(url);
    void request.catch(()=>({ok:false})).then(result=>{
      if(!result.ok && preloadedNextUrlRef.current===key && retry===warmRetry.current){
        retry.after=Date.now()+15000;
        preloadedNextUrlRef.current=null;
      }
    });
  };
  useEffect(()=>{
    if(nativeOpen && nativeStatus && !nativeStatus.buffering && !nativeStatus.paused)
      preheat.current(nativeStatus.time,nativeStatus.duration,nativeStatus.ahead);
  },[nativeStatus,nativeOpen]);
  // 智能解析播放地址：WebDAV / MKV 自动探测音轨与内封字幕，非浏览器音频自动走内置 FFmpeg 无损直通+AAC有声转码
  useEffect(() => {
    const rawUrl = currentEpisode?.url || '';
    if (!rawUrl) {
      setResolvedPlayUrl('');
      return;
    }

    const sourceId = currentEpisode?.sourceId || currentRoute?.sourceId || '';
    const matchedSource = sources.find((s) => s.id === sourceId);
    const isWebDav = Boolean(currentEpisode?.isWebDav || matchedSource?.type === 'webdav');
    const isM3u8 = /\.m3u8(\?|$)/i.test(rawUrl) || rawUrl.includes('m3u8');
    // 仅对浏览器原生不支持的旧封装（avi/flv/ts）默认走转码；MKV/MP4/MOV 全部优先原画直通秒开，仅检测到 AC3/DTS/TrueHD 再自动切转码
    const isLegacyContainer = /\.(avi|flv|ts)(\?|$)/i.test(rawUrl);

    setFfmpegAudioTracks([]);
    setFfmpegSubtitles([]);
    setMediaChapters([]);
    setAbLoop({ a: null, b: null });
    setActiveFfmpegAudioIdx(0);
    setActiveFfmpegSubIdx(null);
    setProbedDuration(0);
    setQuarkFastVariants([]);
    setActiveQuarkVariant(null);
    setShowQuarkQualityMenu(false);

    let cancelled = false;

    const initStream = async () => {
      if (nativeWanted && window.prismApi?.cinema) {
        let issue='MPV 未能起播';
        checkpoint.current=Date.now();
        nativePosition.current=null;
        setNativeStatus(null);
        setWebHover(false);
        setShowSidePanel(false);
        setShowControlMenu(false);
        setNativeOpen(true);
        setResolvedPlayUrl('');
        try {
          const target = isWebDav ? await window.prismApi.webdav.getPlayUrl(sourceId,rawUrl) : rawUrl;
          if (cancelled) return;
          const title=activePlayback?.title || 'PrismPlay';
          let result=await window.prismApi.cinema.play(target,title,resumeTimeRef.current,latestVolume.current,localStorage.getItem('prism.subStyle')||'soft');
          if(cancelled)return;
          if(result.retryable){
            resumeTimeRef.current=result.time;
            nativePosition.current=result.time;
            setNativeStatus(null);
            showToast('读取中断，正在从上次位置恢复原画播放','warning');
            const renewed=isWebDav ? await window.prismApi.webdav.getPlayUrl(sourceId,rawUrl) : target;
            if(cancelled)return;
            result=await window.prismApi.cinema.play(renewed,title,result.time,latestVolume.current,localStorage.getItem('prism.subStyle')||'soft');
            if(cancelled)return;
          }
          if(result.ready && !result.error){
            progressWriter.current(result.ended && result.duration>0?result.duration:result.time,result.duration);
            if(result.ended && nextEpisode && allowNext.current){
              resumeTimeRef.current=0;
              preloadedNextUrlRef.current=null;
              setNativeOpen(false);
              setEpisodeIndex(i=>i+1);
              return;
            }
            navigate(-1);
            return;
          }
          if(result.error)issue=result.error;
          if(result.time>0)resumeTimeRef.current=result.time;
        } catch { /* retain web playback */ }
        if(cancelled)return;
        nativePosition.current=null;
        setNativeOpen(false);
        showToast(issue+'，正在使用网页内核','warning');
      }
      if (isM3u8 || !window.prismApi) {
        setUseTranscode(false);
        setTranscodeStartSec(0);
        setResolvedPlayUrl(rawUrl);
        return;
      }

      const startAt = resumeTimeRef.current > 0 ? resumeTimeRef.current : 0;

      if (fastStart) {
        try {
          setLoadingQuarkFast(true);
          const fastRes = await window.prismApi.cloud.getQuarkFastStream(rawUrl);
          if (!cancelled && fastRes.ok && fastRes.variants.length > 0) {
            setQuarkFastVariants(fastRes.variants);
            // 优先选 1080P 超清 / 720P 高清（非 SVIP 夸克账号 100% 稳定起播，SVIP 用户可在右上角一键切 4K）
            const preferred =
              fastRes.variants.find((v) => v.resolution === 'super') ||
              fastRes.variants.find((v) => v.resolution === 'high') ||
              fastRes.variants.find((v) => v.resolution === 'normal') ||
              fastRes.variants[0];
            if (preferred) {
              setUseTranscode(false);
              setTranscodeStartSec(0);
              setActiveQuarkVariant(preferred);
              setResolvedPlayUrl(preferred.proxyUrl);
              setLoadingQuarkFast(false);
              return;
            }
          }
        } catch {
          // 自动无感回退 WebDAV 原盘
        } finally {
          if (!cancelled) setLoadingQuarkFast(false);
        }
      }

      // P0 优先毫秒级读取详情页已预热/磁盘缓存的探测结果，避免起播 2 秒后二次黑屏重载
      const cachedProbe = await window.prismApi.ffmpeg
        .getCachedProbe(sourceId, rawUrl)
        .catch(() => null);
      if (cancelled) return;

      if (cachedProbe?.available) {
        if (cachedProbe.dynamicRange && !nativeWanted && !override && settings.cinemaEngine !== 'web' && !fastStart) {
          setHdrUrl(rawUrl);
          return;
        }
        if (cachedProbe.durationSec > 0) setProbedDuration(cachedProbe.durationSec);
        setFfmpegAudioTracks(cachedProbe.audioTracks || []);
        setFfmpegSubtitles(cachedProbe.subtitleTracks || []);
        setMediaChapters(cachedProbe.chapters || []);
      }

      const shouldStartTranscodeDirectly = Boolean(
        isLegacyContainer || (cachedProbe?.available && cachedProbe.needsAudioTranscode)
      );

      if (shouldStartTranscodeDirectly) {
        const transStart = startAt < 8 ? 0 : startAt;
        setUseTranscode(true);
        setTranscodeStartSec(transStart);
        const transcodeUrl = await window.prismApi.ffmpeg.getTranscodeUrl(
          sourceId,
          rawUrl,
          transStart,
          0
        );
        if (!cancelled) setResolvedPlayUrl(transcodeUrl);
      } else if (isWebDav && /^https?:\/\//i.test(rawUrl)) {
        setUseTranscode(false);
        setTranscodeStartSec(0);
        const proxyUrl = await window.prismApi.webdav.getPlayUrl(sourceId, rawUrl);
        if (!cancelled) setResolvedPlayUrl(proxyUrl);
      } else {
        setUseTranscode(false);
        setTranscodeStartSec(0);
        setResolvedPlayUrl(rawUrl);
      }

      // 若已命中持久化探测缓存，直接结束，不再额外消耗一条网盘连接
      if (cachedProbe?.available) {
        return;
      }

      try {
        // 未命中缓存时先让主视频流独占带宽出首帧，2.2 秒后再轻量探测并持久化缓存
        // Give slow first frames priority over a second WebDAV connection.
        for (let i=0; i<32 && !cancelled; i++) {
          await new Promise(r=>setTimeout(r,300));
          if ((artRef.current?.video?.readyState || 0) >= 2) break;
        }
        if (cancelled) return;
        const probe = await window.prismApi.ffmpeg.probe(sourceId, rawUrl);
        if (cancelled || !probe.available) return;
        if(probe.dynamicRange && !nativeWanted && !override && settings.cinemaEngine !== 'web' && !fastStart){
          resumeTimeRef.current=artRef.current?.video?.currentTime || startAt;
          setHdrUrl(rawUrl);
          return;
        }

        if (probe.durationSec > 0) setProbedDuration(probe.durationSec);
        setFfmpegAudioTracks(probe.audioTracks || []);
        setFfmpegSubtitles(probe.subtitleTracks || []);
        setMediaChapters(probe.chapters || []);

        if (!isLegacyContainer && probe.needsAudioTranscode) {
          const rawCurT = artRef.current?.video?.currentTime || startAt;
          const curT = rawCurT < 8 ? 0 : rawCurT;
          setUseTranscode(true);
          setTranscodeStartSec(curT);
          const transUrl = await window.prismApi.ffmpeg.getTranscodeUrl(
            sourceId,
            rawUrl,
            curT,
            0
          );
          if (!cancelled) {
            setResolvedPlayUrl(transUrl);
            showToast('检测到杜比/DTS 音轨，已自动开启内置 AAC 有声转码', 'info');
          }
        }

        const hasExternalSubs = Boolean(currentEpisode?.subtitles?.length);
        const textSubs = (probe.subtitleTracks || []).filter((s) => s.textBased);
        const isRemoteStream = /^https?:\/\//i.test(rawUrl);
        if (!hasExternalSubs && !isRemoteStream && textSubs.length > 0) {
          const preferred =
            textSubs.find((s) => /(chi|zho|zh|chs|cht|简|繁|中)/i.test(`${s.language} ${s.title}`)) ||
            textSubs[0];
          if (preferred && !cancelled) {
            void handleSelectFfmpegSubtitle(preferred, true);
          }
        }
      } catch {
        // 探测失败不影响正常播放
      }
    };

    const launch = window.setTimeout(()=>void initStream().catch(()=>{if(!cancelled&&!tryBackup(resumeTimeRef.current))showToast('原画加载失败，请检查网络或手动切换线路','warning')}),0);
    return () => {
      window.clearTimeout(launch);
      if(nativeWanted) void window.prismApi?.cinema?.close();
      cancelled = true;
    };
  }, [currentEpisode?.url, currentEpisode?.isWebDav, currentEpisode?.sourceId, currentRoute?.sourceId, currentRoute?.sourceName, fastStart, sources, nativeWanted,engineAttempt]);

  // 方案 A：切换夸克官方云端极速流畅流 (m3u8) 或切回原盘直连
  const isQuarkSource = useMemo(() => {
    const combined = `${currentRoute?.sourceName || ''} ${currentEpisode?.url || ''}`.toLowerCase();
    return combined.includes('夸克') || combined.includes('quark');
  }, [currentRoute?.sourceName, currentEpisode?.url]);

  const switchToQuarkVariant = useCallback(
    (variant: QuarkPlayVariant) => {
      const curT = useTranscodeRef.current
        ? transcodeStartRef.current + (artRef.current?.video?.currentTime || 0)
        : artRef.current?.video?.currentTime || currentTime || 0;
      resumeTimeRef.current = curT;
      setUseTranscode(false);
      setTranscodeStartSec(0);
      setActiveQuarkVariant(variant);
      setShowQuarkQualityMenu(false);
      setResolvedPlayUrl(variant.proxyUrl);
      flashHud(`夸克极速流 · ${variant.label}`);
    },
    [currentTime, flashHud]
  );

  const handleToggleQuarkFastStream = useCallback(async () => {
    if (!window.prismApi || !currentEpisode?.url || loadingQuarkFast) return;
    if (quarkFastVariants.length > 0) {
      setShowQuarkQualityMenu((v) => !v);
      return;
    }

    setLoadingQuarkFast(true);
    try {
      const res = await window.prismApi.cloud.getQuarkFastStream(currentEpisode.url);
      if (!res.ok || res.variants.length === 0) {
        showToast(res.message || '未能获取夸克极速流畅流', 'warning');
        return;
      }
      setQuarkFastVariants(res.variants);
      // 默认优先选「超清 1080P」或最高可用清晰度（1080P 在速度与清晰度之间最均衡，且随时可切 4K）
      const preferred =
        res.variants.find((v) => v.resolution === 'super') ||
        res.variants.find((v) => v.resolution === 'high') ||
        res.variants[0];
      if (preferred) {
        switchToQuarkVariant(preferred);
        showToast(`已切换夸克极速流（${preferred.label}），可随时切 4K/高清或原盘`, 'success');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : '获取夸克极速流失败', 'warning');
    } finally {
      setLoadingQuarkFast(false);
    }
  }, [currentEpisode?.url, loadingQuarkFast, quarkFastVariants.length, showToast, switchToQuarkVariant]);

  const handleRestoreOriginalStream = useCallback(async () => {
    if (!window.prismApi || !currentEpisode?.url) return;
    const rawUrl = currentEpisode.url;
    const curT = artRef.current?.video?.currentTime || currentTime || 0;
    resumeTimeRef.current = curT;
    setActiveQuarkVariant(null);
    setShowQuarkQualityMenu(false);
    const sourceId = currentEpisode.sourceId || currentRoute?.sourceId || '';

    const cachedProbe = await window.prismApi.ffmpeg
      .getCachedProbe(sourceId, rawUrl)
      .catch(() => null);
    if (cachedProbe?.available) {
      if (cachedProbe.durationSec > 0) setProbedDuration(cachedProbe.durationSec);
      setFfmpegAudioTracks(cachedProbe.audioTracks || []);
      setFfmpegSubtitles(cachedProbe.subtitleTracks || []);
      setMediaChapters(cachedProbe.chapters || []);
      if (cachedProbe.needsAudioTranscode) {
        const transStart = curT < 8 ? 0 : curT;
        setUseTranscode(true);
        setTranscodeStartSec(transStart);
        const transUrl = await window.prismApi.ffmpeg.getTranscodeUrl(sourceId, rawUrl, transStart, 0);
        setResolvedPlayUrl(transUrl);
        flashHud('已切回原盘（自动开启 AAC 有声转码）');
        return;
      }
    }

    setUseTranscode(false);
    setTranscodeStartSec(0);
    const proxyUrl = await window.prismApi.webdav.getPlayUrl(sourceId, rawUrl);
    setResolvedPlayUrl(proxyUrl);
    flashHud('已切回 WebDAV 原盘直连');

    if (!cachedProbe?.available) {
      window.setTimeout(() => {
        void window.prismApi?.ffmpeg
          .probe(sourceId, rawUrl)
          .then(async (probe) => {
            if (!probe?.available) return;
            if (probe.durationSec > 0) setProbedDuration(probe.durationSec);
            setFfmpegAudioTracks(probe.audioTracks || []);
            setFfmpegSubtitles(probe.subtitleTracks || []);
            setMediaChapters(probe.chapters || []);
            if (probe.needsAudioTranscode) {
              const nowT = artRef.current?.video?.currentTime || 0;
              const startSec = nowT < 8 ? 0 : nowT;
              setUseTranscode(true);
              setTranscodeStartSec(startSec);
              const transUrl = await window.prismApi!.ffmpeg.getTranscodeUrl(
                sourceId,
                rawUrl,
                startSec,
                0
              );
              setResolvedPlayUrl(transUrl);
              showToast('检测到杜比/DTS 音轨，已自动开启内置 AAC 有声转码', 'info');
            }
          })
          .catch(() => {});
      }, 2200);
    }
  }, [currentEpisode?.url, currentEpisode?.sourceId, currentRoute?.sourceId, currentTime, flashHud, showToast]);

  // 挂载 WebDAV 外挂字幕（自动检测编码并转 UTF-8；若解析出 0 条自动清缓存重下一次并明确报错）
  const handleSelectWebDavSubtitle = useCallback(
    async (track: ExternalSubtitleTrack, silent = false) => {
      if (!window.prismApi) return;
      let res = await window.prismApi.webdav.fetchSubtitle(
        track.sourceId,
        track.url,
        track.name,
        track.ext,
        false
      );
      let cues = res.ok && res.content ? parseSubtitleText(res.content, res.ext) : [];

      // 若命中旧坏缓存导致解析出 0 条字幕，自动清缓存强制重新拉取一次
      if (res.ok && cues.length === 0) {
        res = await window.prismApi.webdav.fetchSubtitle(
          track.sourceId,
          track.url,
          track.name,
          track.ext,
          true
        );
        cues = res.ok && res.content ? parseSubtitleText(res.content, res.ext) : [];
      }

      if (res.ok && cues.length > 0) {
        setSubtitleName(res.name);
        setSubtitleEncoding(res.encoding || 'utf-8');
        setActiveWebDavSubUrl(track.url);
        setActiveSubLocalPath(res.cachedPath);
        setSubtitleCues(cues);
        const video = artRef.current?.video;
        if (video) {
          Array.from(video.textTracks || []).forEach((t) => {
            t.mode = 'disabled';
          });
        }
        setActiveEmbeddedSubId(null);
        updatePref({ preferredSubtitleName: res.name });
        if (!silent) {
          showToast(
            `已挂载云盘字幕：${res.name}（${res.encoding || 'UTF-8'}，${cues.length} 条）`,
            'success'
          );
        }
      } else {
        const reason = !res.ok
          ? res.message || '加载云盘字幕失败'
          : `字幕「${track.name}」解析出 0 条对白（文件为空或格式异常）`;
        showToast(reason, 'warning');
      }
    },
    [updatePref, showToast]
  );

  // 一键唤起外部专业播放器（PotPlayer / MPV / VLC）播放当前本地 302 代理流 + 字幕
  const handleLaunchExternalPlayer = useCallback(async () => {
    if (!currentEpisode?.url || !window.prismApi) return;
    artRef.current?.video?.pause();
    const sourceId = currentEpisode.sourceId || currentRoute?.sourceId || '';
    const matchedSource = sources.find((s) => s.id === sourceId);
    const isWebDav = Boolean(currentEpisode.isWebDav || matchedSource?.type === 'webdav');
    const urlToPlay =
      isWebDav && /^https?:\/\//i.test(currentEpisode.url)
        ? await window.prismApi.webdav.getPlayUrl(sourceId, currentEpisode.url)
        : currentEpisode.url;
    const res = await window.prismApi.externalPlayer.launch({
      streamUrl: urlToPlay,
      title: `${activePlayback?.title || 'PrismPlay'} ${currentEpisode?.title || ''}`,
      subtitlePath: activeSubLocalPath,
    });
    showToast(res.message, res.ok ? 'success' : 'warning');
  }, [currentEpisode?.url, currentEpisode?.isWebDav, currentEpisode?.sourceId, currentEpisode?.title, currentRoute?.sourceId, sources, activePlayback?.title, activeSubLocalPath, showToast]);

  // 合并扫描记录字幕 + 实时目录探测字幕（去重）
  const allWebDavSubtitles = useMemo(() => {
    const map = new Map<string, ExternalSubtitleTrack>();
    (currentEpisode?.subtitles || []).forEach((s) => map.set(s.url, s));
    discoveredWebDavSubs.forEach((s) => {
      if (!map.has(s.url)) map.set(s.url, s);
    });
    return Array.from(map.values());
  }, [currentEpisode?.subtitles, discoveredWebDavSubs]);

  // 切换剧集时：既立即加载已扫描的同目录字幕，也实时探测网盘当前目录与 Subs/字幕 子目录的新字幕
  useEffect(() => {
    let cancelled = false;
    setDiscoveredWebDavSubs([]);
    setSubtitleName(null);
    setSubtitleEncoding(null);
    setActiveWebDavSubUrl(null);
    setActiveFfmpegSubIdx(null);
    setSubtitleCues([]);
    setCurrentSubtitle('');

    const pickPreferred = (list: ExternalSubtitleTrack[]) =>
      list.find((s) => /(zh|chs|cht|sc|tc|cn|简|繁|中)/i.test(s.name)) || list[0];

    const presetSubs = currentEpisode?.subtitles || [];
    let autoLoaded = false;
    if (presetSubs.length > 0) {
      const preferred = pickPreferred(presetSubs);
      if (preferred) {
        autoLoaded = true;
        void handleSelectWebDavSubtitle(preferred, true);
      }
    }

    const rawUrl = currentEpisode?.url || '';
    const sourceId = currentEpisode?.sourceId || currentRoute?.sourceId || '';
    const matchedSource = sources.find((s) => s.id === sourceId);
    const isWebDav = Boolean(currentEpisode?.isWebDav || matchedSource?.type === 'webdav');

    if (window.prismApi && isWebDav && sourceId && /^https?:\/\//i.test(rawUrl)) {
      void window.prismApi.webdav
        .discoverSubtitles(sourceId, rawUrl)
        .then((found) => {
          if (cancelled || !found || found.length === 0) return;
          setDiscoveredWebDavSubs(found);
          if (!autoLoaded) {
            const preferred = pickPreferred(found);
            if (preferred) {
              void handleSelectWebDavSubtitle(preferred, false);
            }
          }
        })
        .catch(() => {
          // ignore realtime subtitle discovery error
        });
    }

    return () => {
      cancelled = true;
    };
  }, [currentEpisode?.id, currentEpisode?.url]);

  // 切换视频内封字幕轨
  const handleSelectEmbeddedSubtitle = useCallback((trackId: string | null) => {
    const video = artRef.current?.video;
    if (!video) return;
    Array.from(video.textTracks || []).forEach((t, idx) => {
      const id = t.id || `sub_${idx}`;
      t.mode = trackId && id === trackId ? 'showing' : 'disabled';
    });
    setActiveEmbeddedSubId(trackId);
    if (trackId) {
      setSubtitleName(null);
      setSubtitleEncoding(null);
      setActiveWebDavSubUrl(null);
      setSubtitleCues([]);
      setCurrentSubtitle('');
    }
  }, []);

  // 切换内嵌音轨
  const handleSelectAudioTrack = useCallback((trackId: string) => {
    const video = artRef.current?.video as
      | (HTMLVideoElement & {
          audioTracks?: ArrayLike<{ id?: string; enabled: boolean }>;
        })
      | undefined;
    if (!video?.audioTracks) return;
    for (let i = 0; i < video.audioTracks.length; i += 1) {
      const t = video.audioTracks[i];
      const id = t.id || `audio_${i}`;
      t.enabled = id === trackId;
    }
    setActiveAudioTrackId(trackId);
  }, []);

  // 外挂字幕选择（本地文件，主进程自动检测 GBK/GB18030 转 UTF-8）
  const handlePickSubtitle = useCallback(async () => {
    const res = await window.prismApi?.media.pickLocalSubtitle();
    if (!res) return;
    const cues = parseSubtitleText(res.content, res.ext);
    setSubtitleName(res.name);
    setSubtitleEncoding((res as { encoding?: string }).encoding || 'utf-8');
    setActiveWebDavSubUrl(null);
    setActiveEmbeddedSubId(null);
    setSubtitleCues(cues);
    updatePref({ preferredSubtitleName: res.name });
    showToast(`已加载外挂字幕：${res.name}（共 ${cues.length} 条）`, 'success');
  }, [updatePref, showToast]);

  // 应用画面比例、HDR 鲜艳补偿、旋转/镜像与画质滤镜到 video 元素
  const applyVideoStyle = useCallback(
    (video?: HTMLVideoElement | null) => {
      const el = video || artRef.current?.video;
      if (!el) return;
      const b = pref.hdrBoost ? Math.min(180, Math.round(pref.brightness * 1.06)) : pref.brightness;
      const c = pref.hdrBoost ? Math.min(180, Math.round(pref.contrast * 1.18)) : pref.contrast;
      const s = pref.hdrBoost ? Math.min(200, Math.round(pref.saturate * 1.28)) : pref.saturate;
      el.style.filter = b === 100 && c === 100 && s === 100 ? "none" : `brightness(${b}%) contrast(${c}%) saturate(${s}%)`;

      const transforms: string[] = [];
      if (pref.aspectRatio === '21:9') {
        el.style.objectFit = 'cover';
        transforms.push('scale(1.32)');
      } else if (pref.aspectRatio === 'fill') {
        el.style.objectFit = 'cover';
      } else if (pref.aspectRatio === '16:9') {
        el.style.objectFit = 'fill';
      } else {
        el.style.objectFit = 'contain';
      }
      if (pref.rotationDeg) {
        transforms.push(`rotate(${pref.rotationDeg}deg)`);
      }
      if (pref.mirrorX) {
        transforms.push('scaleX(-1)');
      }
      el.style.transform = transforms.length > 0 ? transforms.join(' ') : 'none';
    },
    [
      pref.aspectRatio,
      pref.brightness,
      pref.contrast,
      pref.saturate,
      pref.hdrBoost,
      pref.rotationDeg,
      pref.mirrorX,
    ]
  );

  // 挂载云盘外挂字幕为双语副字幕（主副同屏）
  const handleSelectSecondaryWebDavSubtitle = useCallback(
    async (track: ExternalSubtitleTrack) => {
      if (!window.prismApi) return;
      const res = await window.prismApi.webdav.fetchSubtitle(
        track.sourceId,
        track.url,
        track.name,
        track.ext,
        false
      );
      if (res.ok && res.content) {
        const cues = parseSubtitleText(res.content, res.ext);
        if (cues.length > 0) {
          setSecondarySubtitleName(res.name);
          setSecondarySubtitleCues(cues);
          showToast(`已开启双语副字幕：${res.name}`, 'success');
          return;
        }
      }
      showToast('副字幕加载失败或为空', 'warning');
    },
    [showToast]
  );

  // P1 挂载云端在线搜索到的字幕（主字幕或双语副字幕）
  const handleMountOnlineSubtitle = useCallback(
    async (candidate: OnlineSubtitleCandidate, slot: 'primary' | 'secondary') => {
      if (!window.prismApi) return;
      const res = await window.prismApi.subtitles.downloadOnline(
        candidate.downloadUrl,
        candidate.name,
        candidate.ext
      );
      if (!res.ok || !res.content) {
        showToast(res.message || '下载云端字幕失败', 'warning');
        return;
      }
      const cues = parseSubtitleText(res.content, res.ext);
      if (cues.length === 0) {
        showToast('该云端字幕文件解析为空，请尝试下一条', 'warning');
        return;
      }
      if (slot === 'secondary') {
        setSecondarySubtitleName(res.name);
        setSecondarySubtitleCues(cues);
        showToast(`已挂载云端副字幕：${res.name}（${cues.length} 条）`, 'success');
      } else {
        setSubtitleName(`云端 · ${res.name}`);
        setSubtitleEncoding(res.encoding || 'utf-8');
        setActiveWebDavSubUrl(null);
        setActiveEmbeddedSubId(null);
        setActiveFfmpegSubIdx(null);
        setActiveSubLocalPath(res.cachedPath);
        setSubtitleCues(cues);
        showToast(`已挂载云端字幕：${res.name}（${cues.length} 条）`, 'success');
      }
    },
    [showToast]
  );

  // 逐帧步进（, 上一帧 / . 下一帧）
  const handleStepFrame = useCallback(
    (dir: -1 | 1) => {
      const video = artRef.current?.video;
      if (!video) return;
      video.pause();
      const frameSec = 1 / 24;
      const nextT = Math.max(0, (video.currentTime || 0) + dir * frameSec);
      video.currentTime = nextT;
      setCurrentTime(useTranscodeRef.current ? transcodeStartRef.current + nextT : nextT);
      flashHud(dir > 0 ? '前进 1 帧 (.)' : '后退 1 帧 (,)');
    },
    [flashHud]
  );

  // P3 窗口自适应视频原生比例（消除上下黑边）
  const handleFitWindowAspect = useCallback(() => {
    const video = artRef.current?.video;
    if (!video || !video.videoWidth || !video.videoHeight) {
      showToast('画面尚未就绪，暂无法计算片源比例', 'info');
      return;
    }
    const ratio = video.videoWidth / video.videoHeight;
    void window.prismApi?.window.fitVideoAspect(ratio);
    flashHud(`窗口已贴合 ${video.videoWidth}×${video.videoHeight} 比例`);
  }, [flashHud, showToast]);

  useEffect(() => {
    applyVideoStyle();
  }, [applyVideoStyle]);

  // 初始化与重建 Artplayer + hls.js（纯净播放，绝不加载外部广告脚本）
  useEffect(() => {
    if (!containerRef.current || !resolvedPlayUrl) return;

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }
    if (artRef.current) {
      artRef.current.destroy(false);
      artRef.current = null;
    }

    const streamUrl = resolvedPlayUrl;
    const isM3u8 = /\.m3u8(\?|$)/i.test(streamUrl) || streamUrl.includes('m3u8');
    const isQuarkFastUrl = streamUrl.includes('/quark-hls/');
    let hlsRetryTimer:number|undefined;
    let quarkFallbackTriggered = false;

    const triggerQuarkFallbackToOriginal = (reason: string) => {
      if (quarkFallbackTriggered || !isQuarkFastUrl) return;
      quarkFallbackTriggered = true;
      showToast(`${reason}，正在自动切换回 WebDAV 原盘直连…`, 'warning');
      void handleRestoreOriginalStream();
    };

    // 夸克极速流 8 秒兜底保险：若 8 秒内未能出画（例如非 SVIP 档位受限或分片 403），自动无感切回 WebDAV 原盘
    const quarkLoadGuardTimer = isQuarkFastUrl
      ? window.setTimeout(() => {
          const v = artRef.current?.video;
          if (!v || v.readyState < 2) {
            triggerQuarkFallbackToOriginal('夸克极速流响应超时');
          }
        }, 8000)
      : null;

    // 彻底关闭 Artplayer 内置双击 DOM 全屏，由外层舞台独占 Electron 原生窗口全屏切换
    Artplayer.DBCLICK_FULLSCREEN = false;
    const art = new Artplayer({
      container: containerRef.current,
      url: streamUrl,
      type: isM3u8 ? 'm3u8' : '',
      autoplay: true,
      autoSize: false,
      autoMini: false,
      screenshot: false,
      setting: false,
      playbackRate: false,
      aspectRatio: false,
      fullscreen: false,
      fullscreenWeb: false,
      pip: false,
      mutex: true,
      theme: '#38bdf8',
      lang: 'zh-cn',
      hotkey: false, // 由 PrismPlay 统一接管分级快捷键与原生窗口全屏
      customType: {
        m3u8: (video: HTMLVideoElement, url: string) => {
          if (Hls.isSupported()) {
            let networkRetryCount = 0;
            let mediaRetryCount = 0;
            const hls = new Hls({
              // 调大缓冲上限 + 快速起播 + 指数退避重试
              ...hlsBudget(settings),
              startLevel: -1,
              enableWorker: true,
              lowLatencyMode: false,
              fragLoadingTimeOut: 12000,
              fragLoadingMaxRetry: 3,
              fragLoadingRetryDelay: 800,
              manifestLoadingMaxRetry: 2,
              levelLoadingMaxRetry: 2,
            });
            hls.loadSource(url);
            hls.attachMedia(video);
            hls.on(Hls.Events.FRAG_BUFFERED,()=>{networkRetryCount=0;mediaRetryCount=0;window.clearTimeout(hlsRetryTimer)});
            hls.on(Hls.Events.ERROR, (_event, data) => {
              if (!data.fatal) return;
              if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
                networkRetryCount += 1;
                const httpCode = data.response?.code || 0;
                // 夸克极速流遇到 403/404/502 或重试 2 次失败，立即自动回退 WebDAV 原盘，绝不永久卡死
                if (isQuarkFastUrl && (httpCode === 403 || httpCode === 404 || httpCode >= 500 || networkRetryCount >= 2)) {
                  hls.destroy();
                  triggerQuarkFallbackToOriginal(`夸克极速流不可用 (${httpCode || '网络异常'})`);
                  return;
                }
                if (networkRetryCount <= 4) {
                  const backoff = Math.min(6000, 600 * Math.pow(2, networkRetryCount - 1));
                  window.clearTimeout(hlsRetryTimer);
                  setBufferingText('连接中断，正在重试 '+networkRetryCount+'/4…');
                  hlsRetryTimer=window.setTimeout(() => {
                    if(hlsRef.current===hls)hls.startLoad(video.currentTime||-1);
                  }, backoff);
                }else{
                  setIsBuffering(false);
                  if(tryBackup(video.currentTime))return;
                  showToast('连续重连失败，请重新播放或手动切换线路','warning');
                }
              } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
                mediaRetryCount += 1;
                if (isQuarkFastUrl && mediaRetryCount >= 2) {
                  hls.destroy();
                  triggerQuarkFallbackToOriginal('夸克极速流解码不兼容');
                  return;
                }
                if(mediaRetryCount>2){
                  if(!tryBackup(video.currentTime))showToast('解码失败，请手动切换线路','warning');
                  return;
                }
                hls.recoverMediaError();
              } else if (isQuarkFastUrl) {
                hls.destroy();
                triggerQuarkFallbackToOriginal('夸克极速流加载异常');
              }
            });
            hlsRef.current = hls;
          } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
            video.src = url;
          }
        },
      },
    });

    artRef.current = art;

    const video = art.video;
    setIsBuffering(true);
    setBufferingText(useTranscodeRef.current ? '正在加载高清有声流…' : '正在加载视频…');
    video.playbackRate = playbackRate;
    applyVideoStyle(video);
    enhancerRef.current.setVolumePercent(video, volumePercent);
    enhancerRef.current.setNightVoiceMode(video, nightVoiceMode);

    const onVideoError = () => {
      if (isQuarkFastUrl) {
        triggerQuarkFallbackToOriginal('夸克极速流播放报错');
      }else if(!hlsRef.current && video.error && video.error.code!==1){
        tryBackup((useTranscodeRef.current?transcodeStartRef.current:0)+video.currentTime);
      }
    };

    const onLoadedMetadata = () => {
      if (quarkLoadGuardTimer) window.clearTimeout(quarkLoadGuardTimer);
      applyVideoStyle(video);
      // 探测内封字幕轨与内嵌音轨
      const textTracks = Array.from(video.textTracks || []).map((t, idx) => ({
        id: t.id || `sub_${idx}`,
        label: t.label || t.language || `内封字幕 ${idx + 1}`,
        language: t.language,
      }));
      setEmbeddedSubtitles(textTracks);

      const audioList = (
        video as HTMLVideoElement & {
          audioTracks?: ArrayLike<{
            id?: string;
            label?: string;
            language?: string;
            enabled?: boolean;
          }>;
        }
      ).audioTracks;
      if (audioList && audioList.length > 0) {
        const mappedAudio: EmbeddedTrackInfo[] = [];
        let enabledId: string | null = null;
        for (let i = 0; i < audioList.length; i += 1) {
          const t = audioList[i];
          const id = t.id || `audio_${i}`;
          mappedAudio.push({
            id,
            label: t.label || t.language || `音轨 ${i + 1}`,
            language: t.language,
          });
          if (t.enabled) enabledId = id;
        }
        setEmbeddedAudioTracks(mappedAudio);
        setActiveAudioTrackId(enabledId || mappedAudio[0]?.id || null);
      } else {
        setEmbeddedAudioTracks([]);
        setActiveAudioTrackId(null);
      }

      const targetStart = resumeOffset(resumeTimeRef.current,useTranscodeRef.current?transcodeStartRef.current:0);
      if (targetStart > 0 && video.duration && targetStart < video.duration) {
        video.currentTime = targetStart;
      } else if (pref.skipIntroSec > 0 && targetStart <= 2) {
        // 记忆有片头跳过秒数时可自动跳过或提示
        if (video.duration > pref.skipIntroSec + 10) {
          // 默认保留按钮给用户点，或自动跳过如果设置了
        }
      }
      resumeTimeRef.current = 0;
    };

    const clearStallTimer = () => {
      if (stallTimerRef.current) {
        window.clearTimeout(stallTimerRef.current);
        stallTimerRef.current = null;
      }
      setSlowRouteTip(null);
      setIsBuffering(false);
    };

    const startStallTimer = () => {
      setIsBuffering(true);
      setBufferingText('正在缓冲…');
      if (stallTimerRef.current || routes.length <= 1) return;
      stallTimerRef.current = window.setTimeout(() => {
        const backup = findFastestBackupRoute();
        if (backup) {
          setSlowRouteTip(backup);
        }
      }, 4000);
    };

    const onPlay = () => {
      setIsPlaying(true);
      void window.prismApi?.power.setBlocker(true);
      enhancerRef.current.resumeIfSuspended();
    };

    const onPause = () => {
      setIsPlaying(false);
      void window.prismApi?.power.setBlocker(false);
      const realT = useTranscodeRef.current
        ? transcodeStartRef.current + (video.currentTime || 0)
        : video.currentTime || 0;
      const realD =
        useTranscodeRef.current && probedDurationRef.current > 0
          ? probedDurationRef.current
          : video.duration || 0;
      saveProgressNow(realT, realD);
    };

    const onProgress = () => {
      try {
        if (video.buffered && video.buffered.length > 0) {
          let end = video.currentTime;
          for(let i=0;i<video.buffered.length;i++){
            if(video.buffered.start(i)<=video.currentTime && video.buffered.end(i)>video.currentTime){
              end=video.buffered.end(i);
              break;
            }
          }
          setBufferedSec(useTranscodeRef.current ? transcodeStartRef.current + end : end);
        }
      } catch {
        // ignore
      }
    };

    const onRateChange = () => {
      if (!rightKeyBoostedRef.current && !mouseBoostedRef.current) {
        setPlaybackRate(video.playbackRate || 1);
      }
    };

    const onTimeUpdate = () => {
      const rawCt = video.currentTime || 0;
      const ct = useTranscodeRef.current ? transcodeStartRef.current + rawCt : rawCt;
      const dur =
        useTranscodeRef.current && probedDurationRef.current > 0
          ? probedDurationRef.current
          : video.duration || 0;
      setCurrentTime(ct);
      setDuration(dur);

      // 实时渲染主/副双字幕（读取最新 Ref，避免事件监听闭包持有空数组）
      const activeCues = subtitleCuesRef.current;
      if (activeCues.length > 0) {
        setCurrentSubtitle(getActiveSubtitleText(activeCues, ct, subtitleOffsetRef.current));
      } else {
        setCurrentSubtitle('');
      }
      const secCues = secondarySubtitleCuesRef.current;
      if (secCues.length > 0) {
        setCurrentSecondarySubtitle(getActiveSubtitleText(secCues, ct, subtitleOffsetRef.current));
      } else {
        setCurrentSecondarySubtitle('');
      }

      // P1 A-B 片段循环：到达 B 点自动无缝跳回 A 点
      const loop = abLoopRef.current;
      if (loop.a !== null && loop.b !== null && loop.b > loop.a + 0.5 && ct >= loop.b) {
        if (useTranscodeRef.current) {
          void seekTranscodeTo(loop.a);
        } else {
          video.currentTime = loop.a;
        }
        return;
      }

      // P2 进度 >= 90% 自动将海报墙影片标记为已看
      if (
        activePlayback?.mediaKey &&
        dur > 120 &&
        ct / dur >= 0.9 &&
        autoWatchedMarkedRef.current !== activePlayback.mediaKey
      ) {
        autoWatchedMarkedRef.current = activePlayback.mediaKey;
        void window.prismApi?.library.setWatched([activePlayback.mediaKey], true);
      }

      if(!video.paused && !video.seeking && video.readyState>=3){
        for(let i=0;i<video.buffered.length;i++){
          if(video.buffered.start(i)<=rawCt && video.buffered.end(i)>rawCt){
            preheat.current(ct,dur,video.buffered.end(i)-rawCt);
            break;
          }
        }
      }

      // 临近片尾（按剧集记忆 skipOutroSec）触发 5 秒连播倒计时
      if (
        settings.cinemaNext!==false && nextEpisode &&
        sleepMode !== 'episode' &&
        !nextCountdownCancelledRef.current &&
        pref.skipOutroSec > 0 &&
        dur > pref.skipOutroSec + 20 &&
        dur - ct <= pref.skipOutroSec
      ) {
        setNextCountdown((prev) => (prev === null ? 5 : prev));
      }
    };

    const onEnded = () => {
      void window.prismApi?.power.setBlocker(false);
      const realD =
        useTranscodeRef.current && probedDurationRef.current > 0
          ? probedDurationRef.current
          : video.duration || 0;
      saveProgressNow(realD, realD);

      if (sleepMode === 'episode') {
        setSleepMode('off');
        setSleepRemainSec(null);
        showToast('睡眠定时生效：本集已播完，自动暂停播放', 'info');
        return;
      }

      if (settings.cinemaNext!==false && nextEpisode && !nextCountdownCancelledRef.current) {
        setNextCountdown((prev) => (prev === null ? 5 : prev));
      }
    };

    video.addEventListener('loadedmetadata', onLoadedMetadata);
    video.addEventListener('error', onVideoError);
    video.addEventListener('waiting', startStallTimer);
    video.addEventListener('stalled', startStallTimer);
    video.addEventListener('playing', clearStallTimer);
    video.addEventListener('canplay', clearStallTimer);
    video.addEventListener('play', onPlay);
    video.addEventListener('pause', onPause);
    video.addEventListener('progress', onProgress);
    video.addEventListener('ratechange', onRateChange);
    video.addEventListener('timeupdate', onTimeUpdate);
    video.addEventListener('ended', onEnded);

    // 注册系统媒体会话（SMTC）物理按键控制
    if ('mediaSession' in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: `${activePlayback?.title || 'PrismPlay'} - ${currentEpisode.title}`,
        artist: currentRoute?.sourceName || 'PrismPlay 棱镜',
        album: currentRoute?.routeName || '',
        artwork: activePlayback?.poster
          ? [{ src: activePlayback.poster, sizes: '512x512', type: 'image/jpeg' }]
          : [],
      });
      navigator.mediaSession.setActionHandler('play', () => void video.play());
      navigator.mediaSession.setActionHandler('pause', () => video.pause());
      navigator.mediaSession.setActionHandler('previoustrack', () => handlePlayPrevEpisode());
      navigator.mediaSession.setActionHandler('nexttrack', () => handlePlayNextEpisode());
      navigator.mediaSession.setActionHandler('seekbackward', () => {
        video.currentTime = Math.max(0, video.currentTime - 10);
      });
      navigator.mediaSession.setActionHandler('seekforward', () => {
        video.currentTime = Math.min(video.duration || 0, video.currentTime + 10);
      });
    }

    return () => {
      if (quarkLoadGuardTimer) window.clearTimeout(quarkLoadGuardTimer);
      clearStallTimer();
      const realT = useTranscodeRef.current
        ? transcodeStartRef.current + (video.currentTime || 0)
        : video.currentTime || 0;
      const realD =
        useTranscodeRef.current && probedDurationRef.current > 0
          ? probedDurationRef.current
          : video.duration || 0;
      saveProgressNow(realT, realD);
      void window.prismApi?.power.setBlocker(false);

      video.removeEventListener('loadedmetadata', onLoadedMetadata);
      video.removeEventListener('error', onVideoError);
      video.removeEventListener('waiting', startStallTimer);
      video.removeEventListener('stalled', startStallTimer);
      video.removeEventListener('playing', clearStallTimer);
      video.removeEventListener('canplay', clearStallTimer);
      video.removeEventListener('play', onPlay);
      video.removeEventListener('pause', onPause);
      video.removeEventListener('progress', onProgress);
      video.removeEventListener('ratechange', onRateChange);
      video.removeEventListener('timeupdate', onTimeUpdate);
      video.removeEventListener('ended', onEnded);

      window.clearTimeout(hlsRetryTimer);
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      art.destroy(false);
      artRef.current = null;
    };
  }, [resolvedPlayUrl]);

  // 每 5 秒定时自动保存断点续播位置
  useEffect(() => {
    const timer = window.setInterval(() => {
      const video = artRef.current?.video;
      if (video && !video.paused && video.currentTime > 1) {
        saveProgressNow();
      }
    }, 5000);
    return () => window.clearInterval(timer);
  }, [saveProgressNow]);

  // 实时更新外挂字幕显示（偏移变化时立刻响应）
  useEffect(() => {
    if (subtitleCues.length > 0) {
      setCurrentSubtitle(getActiveSubtitleText(subtitleCues, currentTime, pref.subtitleOffsetSec));
    } else {
      setCurrentSubtitle('');
    }
  }, [subtitleCues, currentTime, pref.subtitleOffsetSec]);

  // 5 秒连播倒计时
  useEffect(() => {
    if (nextCountdown === null) return;
    if (nextCountdown <= 0) {
      setNextCountdown(null);
      handlePlayNextEpisode();
      return;
    }
    const timer = window.setTimeout(() => {
      setNextCountdown((c) => (c !== null ? c - 1 : null));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [nextCountdown, handlePlayNextEpisode]);

  // 监听老板键：一键静音并暂停
  useEffect(() => {
    if (!window.prismApi) return;
    return window.prismApi.window.onBossKey(() => {
      const video = artRef.current?.video;
      if (video) {
        video.muted = true;
        video.pause();
      }
    });
  }, []);

  // 音量调节（滚轮 + 面板 + 上下键共用）
  const applyVolumePercent = useCallback(
    (nextPct: number) => {
      const clamped = Math.max(0, Math.min(200, Math.round(nextPct)));
      if (clamped > 0) {
        lastNonZeroVolumeRef.current = clamped;
      }
      setVolumePercent(clamped);
      const video = artRef.current?.video;
      if (video) {
        video.muted = clamped === 0;
        enhancerRef.current.setVolumePercent(video, clamped);
      }
      flashHud(clamped === 0 ? '已静音' : `音量 ${clamped}%${clamped > 100 ? ' (放大)' : ''}`);
    },
    [flashHud]
  );

  const handleToggleMute = useCallback(() => {
    if (volumePercent > 0) {
      applyVolumePercent(0);
    } else {
      applyVolumePercent(lastNonZeroVolumeRef.current || 100);
    }
  }, [volumePercent, applyVolumePercent]);

  // 分级键盘快捷键系统（全屏与窗口模式 100% 一致，绝不因快进退全屏）
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if(nativeOpen){
        if(e.key==='Escape' && nativePanel){
          e.preventDefault();setNativePanel(null);return;
        }
        const target=e.target as HTMLElement;
        if(target?.closest('input,select,textarea,[contenteditable=true]'))return;
        if(e.key===' ' && target?.closest('button'))return;
        if(e.ctrlKey && e.code==='KeyG'){
          e.preventDefault();
          if(!e.repeat)void window.prismApi?.cinema.control('enhancement:toggle');
          return;
        }
        if(e.ctrlKey||e.altKey||e.metaKey)return;
        const action:Record<string,string>={' ':'toggle',arrowright:e.shiftKey?'forward30':'forward',
          arrowleft:e.shiftKey?'back30':'back',arrowup:'louder',arrowdown:'quieter',
          f:'fullscreen',m:'mute',a:'audio',s:'subtitle',i:'stats',escape:'exit'};
        const cmd=action[e.key.toLowerCase()];
        if(cmd){
          e.preventDefault();
          if(!e.repeat||e.key.startsWith('Arrow'))void window.prismApi?.cinema.control(cmd);
        }
        return;
      }
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }

      const video = artRef.current?.video;
      if (!video) return;

      if (e.key === ' ') {
        e.preventDefault();
        handleTogglePlay();
        return;
      }

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        stepSeek(e.shiftKey ? -30 : -5);
        return;
      }

      if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (e.repeat) return;
        if (e.shiftKey) {
          stepSeek(30);
          return;
        }
        // 长按 → 临时倍速，松手恢复；短按则快进 5 秒
        rightKeyBoostedRef.current = false;
        rightKeyHoldTimerRef.current = window.setTimeout(() => {
          rightKeyBoostedRef.current = true;
          savedRateRef.current = video.playbackRate || 1;
          video.playbackRate = holdSpeed;
          setIsHoldBoosting(true);
        }, 320);
        return;
      }

      if (e.key === 'ArrowUp') {
        e.preventDefault();
        applyVolumePercent(volumePercent + 5);
        return;
      }

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        applyVolumePercent(volumePercent - 5);
        return;
      }

      if (e.key === 'm' || e.key === 'M') {
        e.preventDefault();
        handleToggleMute();
        return;
      }

      if (e.key === 'c' || e.key === 'C') {
        e.preventDefault();
        setActivePopover((prev) => (prev === 'subtitle' ? 'none' : 'subtitle'));
        resetFullscreenIdle();
        return;
      }

      if (e.key === 'Tab') {
        e.preventDefault();
        setShowStatsOverlay((v) => !v);
        return;
      }

      if (e.key === 'f' || e.key === 'F' || (e.key === 'Enter' && !e.altKey && !e.ctrlKey)) {
        e.preventDefault();
        void toggleFullscreen();
        return;
      }

      if (e.key === 's' || e.key === 'S') {
        e.preventDefault();
        void captureScreenshot();
        return;
      }

      if ((e.key === 'n' || e.key === 'N') && slowRouteTip) {
        e.preventDefault();
        handleSelectRoute(slowRouteTip.targetRouteIdx);
        return;
      }

      if (e.key === '[') {
        e.preventDefault();
        const nextOffset = Number((pref.subtitleOffsetSec - 0.5).toFixed(1));
        updatePref({ subtitleOffsetSec: nextOffset });
        flashHud(`字幕偏移 ${nextOffset > 0 ? `+${nextOffset}` : nextOffset}s`);
        return;
      }

      if (e.key === ']') {
        e.preventDefault();
        const nextOffset = Number((pref.subtitleOffsetSec + 0.5).toFixed(1));
        updatePref({ subtitleOffsetSec: nextOffset });
        flashHud(`字幕偏移 ${nextOffset > 0 ? `+${nextOffset}` : nextOffset}s`);
        return;
      }

      if (e.key === ',') {
        e.preventDefault();
        handleStepFrame(-1);
        return;
      }

      if (e.key === '.') {
        e.preventDefault();
        handleStepFrame(1);
        return;
      }

      if (e.key === 'Escape') {
        if (nextCountdown !== null) {
          nextCountdownCancelledRef.current = true;
          setNextCountdown(null);
          flashHud('已取消自动连播');
        } else if (activePopover !== 'none') {
          setActivePopover('none');
        } else if (showControlMenu) {
          setShowControlMenu(false);
        } else if (isFullscreen) {
          void toggleFullscreen(false);
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') {
        if (rightKeyHoldTimerRef.current) {
          window.clearTimeout(rightKeyHoldTimerRef.current);
          rightKeyHoldTimerRef.current = null;
        }
        const video = artRef.current?.video;
        if (!video) return;
        if (rightKeyBoostedRef.current) {
          video.playbackRate = savedRateRef.current || 1;
          rightKeyBoostedRef.current = false;
          setIsHoldBoosting(false);
        } else if (!e.shiftKey) {
          stepSeek(5);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [
    nativeOpen,nativePanel,holdSpeed,
    slowRouteTip,
    pref.subtitleOffsetSec,
    nextCountdown,
    showControlMenu,
    activePopover,
    isFullscreen,
    volumePercent,
    handleTogglePlay,
    handleToggleMute,
    applyVolumePercent,
    stepSeek,
    toggleFullscreen,
    resetFullscreenIdle,
    captureScreenshot,
    handleSelectRoute,
    updatePref,
    flashHud,
    handleStepFrame,
  ]);

  // 鼠标滚轮调音量 + 长按临时倍速 + 单击播放/暂停 + 双击全屏
  const handleStageWheel = (e: React.WheelEvent) => {
    const step = e.deltaY < 0 ? 5 : -5;
    applyVolumePercent(volumePercent + step);
  };

  const handleStageMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    if (activePopover !== 'none') {
      setActivePopover('none');
    }
    const rect = (e.currentTarget as HTMLDivElement).getBoundingClientRect();
    if (e.clientY > rect.bottom - 92 || e.clientY < rect.top + 56) return;

    mouseBoostedRef.current = false;
    mouseHoldTimerRef.current = window.setTimeout(() => {
      const video = artRef.current?.video;
      if (!video || video.paused) return;
      mouseBoostedRef.current = true;
      savedRateRef.current = video.playbackRate || 1;
      video.playbackRate = holdSpeed;
      setIsHoldBoosting(true);
    }, 360);
  };

  const endMouseHoldBoost = (fromMouseUp = false) => {
    if (mouseHoldTimerRef.current) {
      window.clearTimeout(mouseHoldTimerRef.current);
      mouseHoldTimerRef.current = null;
    }
    if (mouseBoostedRef.current && artRef.current?.video) {
      artRef.current.video.playbackRate = savedRateRef.current || 1;
      mouseBoostedRef.current = false;
      setIsHoldBoosting(false);
      return;
    }
    if (!fromMouseUp) return;
  };

  const handleStageClick = (e: React.MouseEvent) => {
    if (mouseBoostedRef.current) return;
    if (showQuarkQualityMenu) setShowQuarkQualityMenu(false);
    const rect = (e.currentTarget as HTMLDivElement).getBoundingClientRect();
    if (e.clientY > rect.bottom - 92 || e.clientY < rect.top + 56) return;

    // 双击的第 2 次 click（e.detail >= 2）立刻取消单击暂停，完全交由 onDoubleClick 干净切全屏
    if (e.detail >= 2) {
      if (clickTimerRef.current) {
        window.clearTimeout(clickTimerRef.current);
        clickTimerRef.current = null;
      }
      return;
    }

    if (clickTimerRef.current) {
      window.clearTimeout(clickTimerRef.current);
    }
    clickTimerRef.current = window.setTimeout(() => {
      clickTimerRef.current = null;
      handleTogglePlay();
    }, 220);
  };

  const handleStageDoubleClick = (e: React.MouseEvent) => {
    e.preventDefault();
    const rect = (e.currentTarget as HTMLDivElement).getBoundingClientRect();
    if (e.clientY > rect.bottom - 92 || e.clientY < rect.top + 56) return;
    if (clickTimerRef.current) {
      window.clearTimeout(clickTimerRef.current);
      clickTimerRef.current = null;
    }
    void toggleFullscreen();
  };

  // 支持直接把本地字幕文件拖入播放画面加载（若可取到路径则走主进程 GBK/GB18030→UTF-8 自动转码）
  const handleSubtitleDrop = async (e: React.DragEvent) => {
    const file = e.dataTransfer.files?.[0] as (File & { path?: string }) | undefined;
    if (!file) return;
    const lower = file.name.toLowerCase();
    if (lower.endsWith('.srt') || lower.endsWith('.vtt') || lower.endsWith('.ass') || lower.endsWith('.ssa')) {
      e.preventDefault();
      e.stopPropagation();
      const ext = lower.slice(lower.lastIndexOf('.') + 1);
      if (file.path && window.prismApi) {
        const res = await window.prismApi.media.readSubtitleFile(file.path);
        if (res) {
          const cues = parseSubtitleText(res.content, res.ext);
          setSubtitleName(res.name);
          setSubtitleEncoding((res as { encoding?: string }).encoding || 'utf-8');
          setActiveWebDavSubUrl(null);
          setSubtitleCues(cues);
          showToast(`已拖入外挂字幕：${res.name}（共 ${cues.length} 条）`, 'success');
          return;
        }
      }
      const text = await file.text();
      const cues = parseSubtitleText(text, ext);
      setSubtitleName(file.name);
      setSubtitleEncoding('utf-8');
      setActiveWebDavSubUrl(null);
      setSubtitleCues(cues);
      showToast(`已拖入外挂字幕：${file.name}`, 'success');
    }
  };

  if (!activePlayback) return null;

  const effectiveDuration =
    useTranscode && probedDuration > 0 ? probedDuration : duration;
  // P1 修复：窗口模式与全屏模式一致，播放时静止 3s 自动隐藏顶栏与底栏，仅在移动鼠标/暂停/打开浮层时显现
  const controlsVisible =
    !isMiniMode &&
    (webHover || showSidePanel || !uiIdleHidden || !isPlaying || activePopover !== 'none' || showControlMenu || showQuarkQualityMenu);
  const subtitleBottomOffset = isMiniMode
    ? 18
    : controlsVisible
    ? Math.max(pref.subtitleBottomPx, 92)
    : pref.subtitleBottomPx;

  const showSkipIntroBtn =
    pref.skipIntroSec > 3 && currentTime > 0 && currentTime < pref.skipIntroSec - 1;

  return (
    <div className="flex-1 flex h-full overflow-hidden bg-black relative">
      {nativeOpen && <div ref={videoArea} className="absolute inset-0 z-[100] flex flex-col items-center justify-center gap-5 bg-[#0b0d12] text-white">
        {!nativeStatus?.embedded && <><img alt="" className="absolute inset-0 w-full h-full object-cover opacity-25 pointer-events-none object-center" src={activePlayback.backdropUrl || activePlayback.poster || undefined}/>
        <div className="relative text-center px-10">
          <p className="text-sky-300 text-sm mb-4">{nativeStatus?.video||'MPV · 原画播放'}</p>
          <h1 className="text-4xl font-bold mb-4">{activePlayback.title}</h1>
          <p className="text-zinc-300">{!nativeStatus?'正在启动原画播放…':nativeStatus.buffering?'正在缓冲…':nativeStatus.paused?'已暂停':'正在独立窗口播放'}</p>
        </div>
        </>}
        <div ref={bar} className="player-glass native-controls"
          style={{visibility:hideBar?'hidden':'visible'}}
          onPointerEnter={()=>setOverBar(true)} onPointerLeave={()=>setOverBar(false)}>
          <NativeControls title={activePlayback.title} status={nativeStatus} fullscreen={isFullscreen}
            routes={routes} episodeIndex={episodeIndex} routeIndex={routeIndex}
            panel={nativePanel} setPanel={setNativePanel} changeRoute={handleSelectRoute}
            changeEpisode={index=>{
              if(nativeStatus)progressWriter.current(nativeStatus.time,nativeStatus.duration);
              resumeTimeRef.current=0;
              nextCountdownCancelledRef.current=false;
              preloadedNextUrlRef.current=null;
              setNativePanel(null);
              setEpisodeIndex(index);
            }}
            back={()=>{if(nativeStatus)progressWriter.current(nativeStatus.time,nativeStatus.duration);navigate(-1)}}
            switchEngine={()=>{
              if(nativeStatus){
                resumeTimeRef.current=nativeStatus.time;
                setVolumePercent(nativeStatus.muted?0:nativeStatus.volume);
                if(nativeStatus.volume>0)lastNonZeroVolumeRef.current=nativeStatus.volume;
              }
              nativePosition.current=null;
              setNativeOpen(false);
              setOverride('web');
              resetFullscreenIdle();
            }}/>
        </div>
      </div>}
      {transcript && <aside className="absolute inset-y-0 right-0 z-[100] w-80 max-w-full bg-zinc-950/95 text-zinc-200 p-4 overflow-y-auto">
        <div className="sticky top-0 bg-zinc-950 pb-3">
          <button className="float-right text-sky-300" onClick={()=>setTranscript(false)}>关闭</button>
          <strong>台词定位</strong>
          <input className="mt-3 w-full bg-white/10 rounded p-2" placeholder="查找台词" value={lineFilter} onChange={e=>setLineFilter(e.target.value)} />
        </div>
        {subtitleCues.filter(c=>c.text.toLowerCase().includes(lineFilter.toLowerCase())).map((cue,i)=>
          <button key={i} className="block w-full text-left border-b border-white/10 py-3 hover:text-sky-300 text-sm"
            onClick={()=>{seekToAbsolute(Math.max(0,cue.start+pref.subtitleOffsetSec));setTranscript(false)}}>
            <small className="block text-sky-300 tabular-nums">{Math.floor(cue.start/60)}:{String(Math.floor(cue.start%60)).padStart(2,'0')}</small>{cue.text}
          </button>)}
      </aside>}
      {/* 左侧主播放舞台 */}
      <div
        className={`flex-1 relative bg-black flex flex-col overflow-hidden ${
          isFullscreen && !controlsVisible ? 'cursor-hidden' : ''
        }`}
        onMouseMove={resetFullscreenIdle}
        onWheel={handleStageWheel}
        onMouseDown={handleStageMouseDown}
        onMouseUp={() => endMouseHoldBoost(true)}
        onMouseLeave={() => endMouseHoldBoost(false)}
        onClick={handleStageClick}
        onDoubleClick={handleStageDoubleClick}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => void handleSubtitleDrop(e)}
      >
        {/* 顶部悬浮信息栏（非迷你窗模式下显示，全屏静止 2.5s 自动淡出） */}
        {!isMiniMode && (
          <div
            className={`absolute top-0 left-0 right-0 z-[70] px-4 py-3 bg-gradient-to-b from-black/90 via-black/45 to-transparent flex items-center justify-between gap-3 transition-opacity duration-300 ${
              controlsVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
            }`}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3 min-w-0">
              <button
                onClick={() => {
                  saveProgressNow();
                  if (isFullscreen) {
                    void toggleFullscreen(false);
                  }
                  navigate(-1);
                }}
                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-zinc-100 flex items-center justify-center shrink-0 transition-colors"
                title="返回"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h1 className="text-sm font-semibold text-white truncate">
                    {activePlayback.title}
                  </h1>
                  {currentEpisode && (
                    <span className="px-2 py-0.5 rounded-full bg-white/15 text-[11px] text-zinc-100 shrink-0">
                      {currentEpisode.title}
                    </span>
                  )}
                </div>
                <div className="text-[11px] text-zinc-400 truncate">
                  {currentRoute?.sourceName} · {currentRoute?.routeName}
                </div>
              </div>
            </div>

            {/* 影院功能快捷工具组 + 全屏时钟 */}
            <div className="flex items-center gap-1.5 shrink-0">
              {isFullscreen && clockText && (
                <span className="px-2.5 h-8 rounded-lg bg-white/10 text-xs font-mono text-zinc-100 flex items-center tabular-nums mr-1">
                  {clockText}
                </span>
              )}

              <button
                onClick={async () => {
                  const added = await toggleFavorite({
                    mediaKey: activePlayback.mediaKey,
                    title: activePlayback.title,
                    poster: activePlayback.poster,
                    sourceId: activePlayback.sourceId,
                    sourceName: activePlayback.sourceName,
                    vodId: activePlayback.vodId,
                    type: activePlayback.type,
                    year: activePlayback.year,
                    remark: activePlayback.remark,
                    addedAt: Date.now(),
                    routes: activePlayback.routes,
                  });
                  showToast(added ? '已加入收藏夹' : '已取消收藏', 'info');
                }}
                title={isFavorited ? '取消收藏' : '加入收藏'}
                className={`h-8 px-2.5 rounded-lg flex items-center gap-1 text-xs transition-colors ${
                  isFavorited
                    ? 'bg-rose-500/20 text-rose-300 border border-rose-400/30'
                    : 'bg-white/10 hover:bg-white/15 text-zinc-200'
                }`}
              >
                <Heart className={`w-3.5 h-3.5 ${isFavorited ? 'fill-current' : ''}`} />
              </button>

              {useTranscode && (
                <span
                  title="内置 FFmpeg 正在无损直通视频并将杜比/DTS音轨实时转为 AAC"
                  className="h-8 px-2.5 rounded-lg bg-emerald-500/20 border border-emerald-400/35 text-emerald-200 flex items-center gap-1 text-[11px] font-medium"
                >
                  内置有声 · AAC
                </span>
              )}

              {/* 方案 A：夸克云端极速流畅流一键切换与清晰度浮层 */}
              {isQuarkSource && (
                <div className="relative">
                  <button
                    onClick={() => void handleToggleQuarkFastStream()}
                    disabled={loadingQuarkFast}
                    title="切换夸克云端极速流畅流 (m3u8)，不走原盘限速、秒开不卡"
                    className={`h-8 px-2.5 rounded-lg flex items-center gap-1 text-xs font-medium border transition-colors ${
                      activeQuarkVariant
                        ? 'bg-violet-500/30 border-violet-400/50 text-violet-100'
                        : 'bg-violet-500/15 hover:bg-violet-500/25 border-violet-400/35 text-violet-200'
                    }`}
                  >
                    {loadingQuarkFast ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Zap className="w-3.5 h-3.5 text-amber-300" />
                    )}
                    <span>
                      {activeQuarkVariant ? `极速 · ${activeQuarkVariant.label}` : '夸克极速流'}
                    </span>
                  </button>

                  {showQuarkQualityMenu && quarkFastVariants.length > 0 && (
                    <div className="absolute right-0 top-10 z-[90] w-44 p-1.5 rounded-xl bg-[#141720]/95 backdrop-blur-xl border border-white/15 shadow-2xl space-y-0.5">
                      <div className="px-2 py-1 text-[10px] text-zinc-400">选择夸克极速清晰度</div>
                      {quarkFastVariants.map((v) => (
                        <button
                          key={v.resolution}
                          onClick={() => switchToQuarkVariant(v)}
                          className={`w-full px-2.5 py-1.5 rounded-lg text-xs text-left flex items-center justify-between ${
                            activeQuarkVariant?.resolution === v.resolution
                              ? 'bg-violet-500/25 text-violet-100 font-semibold'
                              : 'text-zinc-200 hover:bg-white/10'
                          }`}
                        >
                          <span>{v.label}</span>
                          {v.height ? (
                            <span className="text-[10px] text-zinc-400">{v.height}p</span>
                          ) : null}
                        </button>
                      ))}
                      <div className="my-1 border-t border-white/10" />
                      <button
                        onClick={() => void handleRestoreOriginalStream()}
                        className={`w-full px-2.5 py-1.5 rounded-lg text-xs text-left ${
                          !activeQuarkVariant
                            ? 'bg-sky-500/25 text-sky-200 font-semibold'
                            : 'text-zinc-300 hover:bg-white/10'
                        }`}
                      >
                        WebDAV 原盘直连
                      </button>
                    </div>
                  )}
                </div>
              )}

              <button
                onClick={() => setShowStatsOverlay((v) => !v)}
                title="实时网速与解码诊断面板 (Tab)"
                className={`h-8 px-2 rounded-lg flex items-center gap-1 text-xs transition-colors ${
                  showStatsOverlay
                    ? 'bg-sky-500/30 text-sky-200 border border-sky-400/40'
                    : 'bg-white/10 hover:bg-white/15 text-zinc-200'
                }`}
              >
                <Activity className="w-3.5 h-3.5" />
              </button>

              {!!subtitleCues.length && <button className="text-xs px-2" onClick={()=>setTranscript(true)}>台词</button>}
              <button className="text-xs text-sky-200 px-2 py-2" title="使用 MPV 原画内核播放" onClick={()=>{
                const video=artRef.current?.video;
                resumeTimeRef.current=video?(useTranscodeRef.current?transcodeStartRef.current:0)+video.currentTime:currentTime;
                video?.pause();
                if(nativeWanted) retryNative();
                else setOverride('native');
              }}>切换到 MPV</button>
              <button
                onClick={() => void handleLaunchExternalPlayer()}
                title="用外部播放器打开（PotPlayer / MPV / VLC，支持杜比/DTS 音频与 MKV 内封字幕）"
                className="h-8 px-2.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/35 border border-sky-400/35 text-sky-200 flex items-center gap-1 text-xs"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span className="hidden lg:inline">外部播</span>
              </button>

              <button
                onClick={() => void captureScreenshot()}
                title="无损截图 (S)"
                className="h-8 px-2.5 rounded-lg bg-white/10 hover:bg-white/15 text-zinc-200 flex items-center gap-1 text-xs"
              >
                <Camera className="w-3.5 h-3.5" />
                <span className="hidden xl:inline">截图</span>
              </button>

              <button
                onClick={() => setShowDlnaModal(true)}
                title="局域网 DLNA 投屏"
                className="h-8 px-2.5 rounded-lg bg-white/10 hover:bg-white/15 text-zinc-200 flex items-center gap-1 text-xs"
              >
                <Cast className="w-3.5 h-3.5" />
                <span className="hidden xl:inline">投屏</span>
              </button>

              <button
                onClick={() => void handleStartOfflineCache()}
                title="离线缓存本集"
                className="h-8 px-2.5 rounded-lg bg-white/10 hover:bg-white/15 text-zinc-200 flex items-center gap-1 text-xs"
              >
                <Download className="w-3.5 h-3.5" />
                <span className="hidden xl:inline">缓存</span>
              </button>

              <button
                onClick={() => setShowControlMenu((v) => !v)}
                title="字幕、画面、音频增强与睡眠定时"
                className={`h-8 px-2.5 rounded-lg flex items-center gap-1 text-xs transition-colors ${
                  showControlMenu
                    ? 'bg-sky-500/30 text-sky-200 border border-sky-400/40'
                    : 'bg-white/10 hover:bg-white/15 text-zinc-200'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span className="hidden lg:inline">增强</span>
              </button>

              <button
                onClick={() => void window.prismApi?.window.toggleMiniMode(true)}
                title="无边框置顶迷你窗"
                className="h-8 px-2.5 rounded-lg bg-white/10 hover:bg-white/15 text-zinc-200 flex items-center gap-1 text-xs"
              >
                <Minimize2 className="w-3.5 h-3.5" />
              </button>

              <button
                onClick={() => setShowSidePanel((v) => !v)}
                title="折叠/展开线路与选集"
                className={`h-8 px-2.5 rounded-lg flex items-center gap-1 text-xs transition-colors ${
                  showSidePanel
                    ? 'bg-sky-500/25 text-sky-200 border border-sky-400/40'
                    : 'bg-white/10 hover:bg-white/15 text-zinc-200'
                }`}
              >
                <ListVideo className="w-3.5 h-3.5" />
                <span>选集</span>
              </button>
            </div>
          </div>
        )}

        {/* 方案 B：实时网速、预读缓冲与解码诊断浮层 (Tab 键开关) */}
        {!isMiniMode && (
          <PlayerStatsOverlay
            open={showStatsOverlay}
            onClose={() => setShowStatsOverlay(false)}
            videoEl={artRef.current?.video || null}
            currentTime={currentTime}
            bufferedSec={bufferedSec}
            useTranscode={useTranscode}
            quarkFastLabel={activeQuarkVariant?.label || null}
            playbackRate={playbackRate}
          />
        )}

        {/* 卡顿超过 4 秒主动推线顶部提示条 */}
        {slowRouteTip && (
          <div className="absolute top-16 left-1/2 -translate-x-1/2 z-40 px-4 py-2 rounded-full glass-panel shadow-glass border border-sky-400/40 flex items-center gap-3 text-xs animate-pulse">
            <Zap className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span className="text-zinc-100">
              当前线路较慢，按 <kbd className="px-1.5 py-0.5 rounded bg-white/15 font-mono">N</kbd>{' '}
              或点击切换至最快备用线路（{slowRouteTip.routeLabel}
              {slowRouteTip.latencyMs > 0 ? ` · ${slowRouteTip.latencyMs}ms` : ''}）
            </span>
            <button
              onClick={() => handleSelectRoute(slowRouteTip.targetRouteIdx)}
              className="px-2.5 py-1 rounded-full bg-sky-500 hover:bg-sky-400 text-white font-medium shrink-0"
            >
              立即切换
            </button>
          </div>
        )}

        {/* P3 窗口模式柔和环境流光（Ambient Glow，根据海报主色调投射影院暗色氛围光） */}
        {!isMiniMode && !isFullscreen && settings.ambientGlowEnabled !== false && (
          <div
            className="pointer-events-none absolute inset-0 z-0 transition-opacity duration-700"
            style={{
              background: `radial-gradient(ellipse 80% 65% at 50% 50%, rgba(${ambientRgb}, 0.22), rgba(0,0,0,0) 72%)`,
            }}
          />
        )}

        {/* Artplayer 纯净视频内核容器（禁用内部点击/双击劫持，全部鼠标与全屏交互由外层舞台独占处理） */}
        <div
          ref={containerRef}
          className="pointer-events-none relative z-[1] w-full h-full [&_.art-bottom]:!hidden [&_.art-mask]:!hidden [&_.art-loading]:!hidden [&_.art-notice]:!hidden [&_.art-contextmenus]:!hidden"
        />

        {/* 居中毛玻璃缓冲 / 拖动续流加载指示器 */}
        {isBuffering && (
          <div className="pointer-events-none absolute inset-0 z-[55] flex items-center justify-center">
            <div className="px-5 py-3 rounded-2xl bg-black/70 backdrop-blur-xl border border-white/15 shadow-2xl flex items-center gap-3">
              <Loader2 className="w-5 h-5 animate-spin text-sky-400" />
              <span className="text-xs font-medium text-zinc-100">{bufferingText}</span>
            </div>
          </div>
        )}

        {/* 暂停时居中半透明大播放图标（仿 Bilibili / Infuse 视觉反馈） */}
        {!isPlaying && !isBuffering && !isMiniMode && (
          <div className="pointer-events-none absolute inset-0 z-[50] flex items-center justify-center">
            <div className="w-16 h-16 rounded-full bg-black/55 backdrop-blur-md border border-white/20 flex items-center justify-center shadow-2xl">
              <Play className="w-7 h-7 text-white fill-current ml-1" />
            </div>
          </div>
        )}

        {/* 外挂/云端/内封双语双字幕渲染层（z-[60] 始终位于 Artplayer 全部内置层之上，支持主副双字幕同屏） */}
        {(currentSubtitle || currentSecondarySubtitle) && (
          <div
            className="pointer-events-none absolute left-6 right-6 z-[60] flex flex-col items-center gap-1.5 text-center transition-[bottom] duration-200"
            style={{ bottom: `${subtitleBottomOffset}px` }}
          >
            {currentSecondarySubtitle && (
              <div
                className="max-w-[84%] px-3.5 py-1 rounded-lg font-normal whitespace-pre-line leading-snug text-zinc-200/95"
                style={{
                  fontSize: `${Math.max(
                    12,
                    Math.round((isMiniMode ? pref.subtitleFontSize * 0.55 : pref.subtitleFontSize) * 0.78)
                  )}px`,
                  backgroundColor: `rgba(0, 0, 0, ${Math.min(0.65, (pref.subtitleBgOpacity ?? 0.52) * 0.85)})`,
                  textShadow: '0 2px 6px rgba(0,0,0,0.98), 0 0 3px rgba(0,0,0,0.98)',
                }}
              >
                {currentSecondarySubtitle}
              </div>
            )}
            {currentSubtitle && (
              <div
                className="max-w-[88%] px-4 py-1.5 rounded-lg font-medium whitespace-pre-line leading-snug"
                style={{
                  fontSize: `${isMiniMode ? Math.max(13, Math.round(pref.subtitleFontSize * 0.65)) : pref.subtitleFontSize}px`,
                  color: pref.subtitleColor || '#FFFFFF',
                  backgroundColor: `rgba(0, 0, 0, ${pref.subtitleBgOpacity ?? 0.52})`,
                  textShadow:
                    '0 2px 6px rgba(0,0,0,0.98), 0 0 3px rgba(0,0,0,0.98)',
                }}
              >
                {currentSubtitle}
              </div>
            )}
          </div>
        )}

        {/* 原生统一影院播放控制栏（高对比发光进度条 + 倍速/字幕/音轨/全屏） */}
        {!isMiniMode && (
          <PlayerControlBar
            onHoverBar={active=>{setWebHover(active);resetFullscreenIdle()}}
            videoRef={artRef}
            sourceKey={resolvedPlayUrl}
            timelineOffset={useTranscode ? transcodeStartSec : 0}
            visible={controlsVisible}
            isPlaying={isPlaying}
            currentTime={currentTime}
            duration={effectiveDuration}
            bufferedSec={bufferedSec}
            volumePercent={volumePercent}
            playbackRate={playbackRate}
            isFullscreen={isFullscreen}
            showSidePanel={showSidePanel}
            hasPrevEpisode={episodeIndex > 0}
            hasNextEpisode={Boolean(nextEpisode)}
            aspectRatio={pref.aspectRatio}
            mediaTitle={activePlayback.title}
            chapters={mediaChapters}
            abLoop={abLoop}
            subtitleName={subtitleName}
            secondarySubtitleName={secondarySubtitleName}
            subtitlePreset={pref.subtitlePreset}
            subtitleOffsetSec={pref.subtitleOffsetSec}
            subtitleFontSize={pref.subtitleFontSize}
            subtitleBottomPx={pref.subtitleBottomPx}
            subtitleColor={pref.subtitleColor || '#FFFFFF'}
            subtitleBgOpacity={pref.subtitleBgOpacity ?? 0.52}
            webDavSubtitles={allWebDavSubtitles}
            activeWebDavSubtitleUrl={activeWebDavSubUrl}
            embeddedSubtitles={embeddedSubtitles}
            activeEmbeddedSubtitleId={activeEmbeddedSubId}
            ffmpegSubtitles={ffmpegSubtitles}
            activeFfmpegSubIndex={activeFfmpegSubIdx}
            extractingSubIndex={extractingSubIdx}
            embeddedAudioTracks={embeddedAudioTracks}
            activeAudioTrackId={activeAudioTrackId}
            ffmpegAudioTracks={ffmpegAudioTracks}
            activeFfmpegAudioIndex={activeFfmpegAudioIdx}
            activePopover={activePopover}
            onChangePopover={setActivePopover}
            onTogglePlay={handleTogglePlay}
            onSeek={seekToAbsolute}
            onStepSeek={stepSeek}
            onPrevEpisode={handlePlayPrevEpisode}
            onNextEpisode={handlePlayNextEpisode}
            onVolumeChange={applyVolumePercent}
            onToggleMute={handleToggleMute}
            onChangePlaybackRate={handleChangePlaybackRate}
            onCycleAspectRatio={handleCycleAspectRatio}
            onToggleFullscreen={() => void toggleFullscreen()}
            onToggleMiniMode={() => void window.prismApi?.window.toggleMiniMode(true)}
            onToggleSidePanel={() => setShowSidePanel((v) => !v)}
            onToggleAdvancedMenu={() => setShowControlMenu((v) => !v)}
            onSelectWebDavSubtitle={(track) => void handleSelectWebDavSubtitle(track, false)}
            onSelectSecondaryWebDavSubtitle={(track) => void handleSelectSecondaryWebDavSubtitle(track)}
            onMountOnlineSubtitle={handleMountOnlineSubtitle}
            onClearSecondarySubtitle={() => {
              setSecondarySubtitleName(null);
              setSecondarySubtitleCues([]);
              setCurrentSecondarySubtitle('');
            }}
            onSelectEmbeddedSubtitle={handleSelectEmbeddedSubtitle}
            onSelectFfmpegSubtitle={(track) => void handleSelectFfmpegSubtitle(track, false)}
            onPickLocalSubtitle={() => void handlePickSubtitle()}
            onClearSubtitle={() => {
              setSubtitleName(null);
              setSubtitleEncoding(null);
              setActiveWebDavSubUrl(null);
              setActiveFfmpegSubIdx(null);
              setSubtitleCues([]);
              setCurrentSubtitle('');
              handleSelectEmbeddedSubtitle(null);
            }}
            onAdjustSubtitleOffset={(delta) => {
              const nextOffset = Number((pref.subtitleOffsetSec + delta).toFixed(1));
              updatePref({ subtitleOffsetSec: nextOffset });
              flashHud(`字幕偏移 ${nextOffset > 0 ? `+${nextOffset}` : nextOffset}s`);
            }}
            onChangeSubtitleStyle={updatePref}
            onSelectAudioTrack={handleSelectAudioTrack}
            onSelectFfmpegAudio={(idx) => void handleSelectFfmpegAudio(idx)}
          />
        )}

        {/* 长按倍速顶部胶囊提示 */}
        {isHoldBoosting && (
          <div className="pointer-events-none absolute top-16 left-1/2 -translate-x-1/2 z-[80] px-4 py-1.5 rounded-full bg-black/75 border border-sky-400/40 text-sky-300 text-xs font-semibold flex items-center gap-1.5">
            <FastForward className="w-3.5 h-3.5 animate-pulse" />
            正在 {holdSpeed}.0x 临时倍速播放 · 松手恢复
          </div>
        )}

        {/* 中上方影院毛玻璃 OSD 轻提示（音量/快进/截图/字幕偏移） */}
        {hudText && (
          <div className="pointer-events-none absolute top-20 left-1/2 -translate-x-1/2 z-[80] px-4 py-2 rounded-full bg-black/75 backdrop-blur-xl border border-white/15 shadow-2xl text-xs font-medium text-white flex items-center gap-2">
            {hudText.includes('音量') && <Volume2 className="w-3.5 h-3.5 text-sky-400" />}
            {hudText}
          </div>
        )}

        {/* 状态微标（夜间人声 / 睡眠定时） */}
        {!isMiniMode && (nightVoiceMode || sleepMode !== 'off') && controlsVisible && (
          <div className="pointer-events-none absolute top-16 right-4 z-20 flex items-center gap-1.5">
            {nightVoiceMode && (
              <span className="px-2 py-0.5 rounded-full bg-indigo-500/30 border border-indigo-400/40 text-[10px] text-indigo-200 flex items-center gap-1">
                <Moon className="w-2.5 h-2.5" />
                夜间人声增强
              </span>
            )}
            {sleepMode !== 'off' && (
              <span className="px-2 py-0.5 rounded-full bg-amber-500/25 border border-amber-400/40 text-[10px] text-amber-200">
                睡眠定时已开启
              </span>
            )}
          </div>
        )}

        {/* 跳过片头浮层按钮 */}
        {showSkipIntroBtn && !isMiniMode && (
          <button
            onClick={(e) => {
              e.stopPropagation();
              seekToAbsolute(pref.skipIntroSec);
              flashHud(`已跳过片头至 ${pref.skipIntroSec}s`);
            }}
            className="absolute left-5 bottom-24 z-30 px-4 py-2 rounded-xl glass-panel hover:bg-sky-500/30 border border-sky-400/40 text-xs font-medium text-sky-100 flex items-center gap-1.5 transition-all"
          >
            <SkipForward className="w-3.5 h-3.5 text-sky-400" />
            跳过片头
          </button>
        )}

        {/* 右下角 5 秒连播倒计时提示卡片 */}
        {nextCountdown !== null && nextEpisode && !isMiniMode && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="absolute right-5 bottom-24 z-40 w-72 p-3.5 rounded-xl glass-panel shadow-glass border border-sky-400/35"
          >
            <div className="text-xs font-semibold text-zinc-100">
              {nextCountdown} 秒后即将播放下一集
            </div>
            <div className="text-[11px] text-zinc-400 truncate mt-0.5">{nextEpisode.title}</div>
            <div className="flex items-center gap-2 mt-3">
              <button
                onClick={() => {
                  setNextCountdown(null);
                  handlePlayNextEpisode();
                }}
                className="flex-1 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-white text-xs font-medium"
              >
                立即播放
              </button>
              <button
                onClick={() => {
                  nextCountdownCancelledRef.current = true;
                  setNextCountdown(null);
                }}
                className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-zinc-300 text-xs"
              >
                取消 (Esc)
              </button>
            </div>
          </div>
        )}

        {/* 字幕 / 画质 / 音频增强 / 跳过与睡眠定时悬浮面板 */}
        {!isMiniMode && (
          <div onClick={(e) => e.stopPropagation()} onMouseDown={(e) => e.stopPropagation()}>
            <SubtitleVideoMenu
              open={showControlMenu}
              onClose={() => setShowControlMenu(false)}
              pref={pref}
              onChangePref={updatePref}
              subtitleName={subtitleName}
              subtitleEncoding={subtitleEncoding}
              availableWebDavSubtitles={allWebDavSubtitles}
              activeWebDavSubtitleUrl={activeWebDavSubUrl}
              onSelectWebDavSubtitle={(track) => void handleSelectWebDavSubtitle(track, false)}
              embeddedSubtitles={embeddedSubtitles}
              activeEmbeddedSubtitleId={activeEmbeddedSubId}
              onSelectEmbeddedSubtitle={handleSelectEmbeddedSubtitle}
              ffmpegSubtitles={ffmpegSubtitles}
              activeFfmpegSubIndex={activeFfmpegSubIdx}
              extractingSubIndex={extractingSubIdx}
              onSelectFfmpegSubtitle={(track) => void handleSelectFfmpegSubtitle(track, false)}
              onPickSubtitle={() => void handlePickSubtitle()}
              onClearSubtitle={() => {
                setSubtitleName(null);
                setSubtitleEncoding(null);
                setActiveWebDavSubUrl(null);
                setActiveFfmpegSubIdx(null);
                setSubtitleCues([]);
                setCurrentSubtitle('');
                handleSelectEmbeddedSubtitle(null);
              }}
              embeddedAudioTracks={embeddedAudioTracks}
              activeAudioTrackId={activeAudioTrackId}
              onSelectAudioTrack={handleSelectAudioTrack}
              ffmpegAudioTracks={ffmpegAudioTracks}
              activeFfmpegAudioIndex={activeFfmpegAudioIdx}
              onSelectFfmpegAudio={(idx) => void handleSelectFfmpegAudio(idx)}
              volumePercent={volumePercent}
              onVolumeChange={applyVolumePercent}
              nightVoiceMode={nightVoiceMode}
              onToggleNightVoice={(val) => {
                setNightVoiceMode(val);
                if (artRef.current?.video) {
                  enhancerRef.current.setNightVoiceMode(artRef.current.video, val);
                }
                flashHud(val ? '夜间人声增强：开' : '夜间人声增强：关');
              }}
              sleepMode={sleepMode}
              sleepRemainSec={sleepRemainSec}
              onChangeSleepMode={handleChangeSleepMode}
              currentTime={currentTime}
              duration={effectiveDuration}
              holdSpeed={holdSpeed}
              onChangeHoldSpeed={setHoldSpeed}
              abLoop={abLoop}
              onSetAbLoopA={() => {
                setAbLoop((prev) => ({ ...prev, a: currentTime }));
                flashHud(`已设循环起点 A：${formatDuration(currentTime)}`);
              }}
              onSetAbLoopB={() => {
                setAbLoop((prev) => ({ a: prev.a ?? Math.max(0, currentTime - 10), b: currentTime }));
                flashHud(`已开启 A-B 循环至 ${formatDuration(currentTime)}`);
              }}
              onClearAbLoop={() => {
                setAbLoop({ a: null, b: null });
                flashHud('已清除 A-B 片段循环');
              }}
              onStepFrame={handleStepFrame}
              onFitWindowAspect={handleFitWindowAspect}
            />
          </div>
        )}
      </div>

      {/* 右侧可折叠「线路与选集」面板（全屏时以悬浮抽屉覆盖右侧，不挤压画面） */}
      {!isMiniMode && showSidePanel && (
        <div
          className="episode-drawer"
          onClick={(e) => e.stopPropagation()}
        >
          <SourceEpisodePanel
            open={showSidePanel}
            onClose={() => setShowSidePanel(false)}
            routes={routes}
            routeIndex={routeIndex}
            episodeIndex={episodeIndex}
            watchedEpisodes={watchedEpisodes}
            speedMap={speedMap}
            testingSpeed={testingSpeed}
            onRetestSpeed={() => void runSpeedTests(false)}
            onSelectRoute={handleSelectRoute}
            onSelectEpisode={handleSelectEpisode}
          />
        </div>
      )}

      {/* 局域网 DLNA 投屏弹窗 */}
      <DlnaModal
        open={showDlnaModal}
        onClose={() => setShowDlnaModal(false)}
        streamUrl={currentEpisode?.url || ''}
        title={`${activePlayback.title} ${currentEpisode?.title || ''}`}
      />
    </div>
  );
};
