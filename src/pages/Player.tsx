import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Artplayer from 'artplayer';
import Hls from 'hls.js';
import {
  ArrowLeft,
  Camera,
  Cast,
  Download,
  ExternalLink,
  FastForward,
  Heart,
  ListVideo,
  Minimize2,
  Moon,
  SkipForward,
  SlidersHorizontal,
  Volume2,
  X,
  Zap,
} from 'lucide-react';
import { useApp } from '@/context/AppContext';
import {
  ExternalSubtitleTrack,
  MediaPreference,
  ProbedAudioTrack,
  ProbedSubtitleTrack,
  RouteSpeedResult,
} from '@/types/media';
import { formatDuration } from '@/utils/format';
import { alignEpisodeIndex } from '@/utils/episodeAlign';
import {
  getActiveSubtitleText,
  parseSubtitleText,
  SubtitleCue,
} from '@/utils/subtitleParser';
import { AudioEnhancer } from '@/components/player/AudioEnhancer';
import { SourceEpisodePanel } from '@/components/player/SourceEpisodePanel';
import {
  EmbeddedTrackInfo,
  SleepTimerMode,
  SubtitleVideoMenu,
} from '@/components/player/SubtitleVideoMenu';
import { DlnaModal } from '@/components/DlnaModal';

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
    sources,
    history,
    favorites,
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
  const [showSidePanel, setShowSidePanel] = useState(true);
  const [showControlMenu, setShowControlMenu] = useState(false);
  const [showDlnaModal, setShowDlnaModal] = useState(false);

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
    subtitleOffsetRef.current = pref.subtitleOffsetSec;
  }, [pref.subtitleOffsetSec]);

  // 音频增强
  const [volumePercent, setVolumePercent] = useState(100);
  const [nightVoiceMode, setNightVoiceMode] = useState(false);

  // 全屏 2.5s 自动隐藏光标与 UI
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [uiIdleHidden, setUiIdleHidden] = useState(false);
  const idleTimerRef = useRef<number | null>(null);

  // 长按临时倍速
  const [holdSpeed, setHoldSpeed] = useState<2 | 3>(2);
  const [isHoldBoosting, setIsHoldBoosting] = useState(false);
  const savedRateRef = useRef<number>(1);
  const rightKeyHoldTimerRef = useRef<number | null>(null);
  const rightKeyBoostedRef = useRef(false);
  const mouseHoldTimerRef = useRef<number | null>(null);
  const mouseBoostedRef = useRef(false);

  // 居中 HUD 提示（音量/快进/字幕微调）
  const [hudText, setHudText] = useState<string | null>(null);
  const hudTimerRef = useRef<number | null>(null);

  // 跳过片头浮层 & 5 秒连播倒计时 & 睡眠定时器
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);

  // 字幕轨切换、时间轴偏移微调或暂停状态下，立即刷新当前画面字幕（修复异步加载字幕后的闭包滞后）
  useEffect(() => {
    if (subtitleCues.length > 0) {
      setCurrentSubtitle(getActiveSubtitleText(subtitleCues, currentTime, pref.subtitleOffsetSec));
    } else {
      setCurrentSubtitle('');
    }
  }, [subtitleCues, currentTime, pref.subtitleOffsetSec]);
  const [nextCountdown, setNextCountdown] = useState<number | null>(null);
  const nextCountdownCancelledRef = useRef(false);
  const preloadedNextUrlRef = useRef<string | null>(null);

  const [sleepMode, setSleepMode] = useState<SleepTimerMode>('off');
  const [sleepRemainSec, setSleepRemainSec] = useState<number | null>(null);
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

  const flashHud = useCallback((text: string) => {
    setHudText(text);
    if (hudTimerRef.current) window.clearTimeout(hudTimerRef.current);
    hudTimerRef.current = window.setTimeout(() => setHudText(null), 1300);
  }, []);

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

  useEffect(() => {
    if (routes.length > 0 && !activePlayback?.isLocal) {
      void runSpeedTests(true);
    }
  }, [activePlayback?.mediaKey]);

  // 切换线路：跨源序号对齐 + 自动继承播放进度
  const handleSelectRoute = useCallback(
    (targetRouteIdx: number) => {
      const targetRoute = routes[targetRouteIdx];
      if (!targetRoute) return;
      const nowTime = artRef.current?.currentTime || currentTime || 0;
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

  // 转码模式下精准跳转秒数或切换国语/原声多音轨（无缝继承当前进度）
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
    const isMkvOrLegacy = /\.(mkv|avi|ts|flv|mov)(\?|$)/i.test(rawUrl);

    setFfmpegAudioTracks([]);
    setFfmpegSubtitles([]);
    setActiveFfmpegAudioIdx(0);
    setActiveFfmpegSubIdx(null);
    setProbedDuration(0);

    let cancelled = false;

    const initStream = async () => {
      if (isM3u8 || !window.prismApi) {
        setUseTranscode(false);
        setTranscodeStartSec(0);
        setResolvedPlayUrl(rawUrl);
        return;
      }

      const startAt = resumeTimeRef.current > 2 ? resumeTimeRef.current : 0;

      if (isMkvOrLegacy) {
        setUseTranscode(true);
        setTranscodeStartSec(startAt);
        const transcodeUrl = await window.prismApi.ffmpeg.getTranscodeUrl(
          sourceId,
          rawUrl,
          startAt,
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

      try {
        // 先让主视频流抢占全部带宽完成首帧出画，1.2 秒后再轻量探测音轨/时长
        await new Promise((r) => setTimeout(r, 1200));
        if (cancelled) return;
        const probe = await window.prismApi.ffmpeg.probe(sourceId, rawUrl);
        if (cancelled || !probe.available) return;

        if (probe.durationSec > 0) setProbedDuration(probe.durationSec);
        setFfmpegAudioTracks(probe.audioTracks || []);
        setFfmpegSubtitles(probe.subtitleTracks || []);

        if (!isMkvOrLegacy && probe.needsAudioTranscode) {
          const curT = artRef.current?.video?.currentTime || startAt;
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

        // 仅对本地文件自动抽取内封字幕；远程网盘大文件不自动全片抽字幕（避免拖垮网盘播放带宽）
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

    void initStream();
    return () => {
      cancelled = true;
    };
  }, [currentEpisode?.url, currentEpisode?.isWebDav, currentEpisode?.sourceId, currentRoute?.sourceId, sources]);

  // 挂载 WebDAV 外挂字幕（先缓存到本地并自动检测编码，GBK/GB18030 自动转 UTF-8）
  const handleSelectWebDavSubtitle = useCallback(
    async (track: ExternalSubtitleTrack, silent = false) => {
      if (!window.prismApi) return;
      const res = await window.prismApi.webdav.fetchSubtitle(
        track.sourceId,
        track.url,
        track.name,
        track.ext
      );
      if (res.ok && res.content) {
        const cues = parseSubtitleText(res.content, res.ext);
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
      } else if (!silent) {
        showToast(res.message || '加载云盘字幕失败', 'warning');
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

  // 切换剧集时自动挂载同目录匹配到的 WebDAV 外挂字幕（优先中文字幕）
  useEffect(() => {
    const subs = currentEpisode?.subtitles || [];
    if (subs.length === 0) {
      setActiveWebDavSubUrl(null);
      return;
    }
    const preferred =
      subs.find((s) => /(zh|chs|cht|sc|tc|cn|简|繁|中)/i.test(s.name)) || subs[0];
    if (preferred) {
      void handleSelectWebDavSubtitle(preferred, true);
    }
  }, [currentEpisode?.id]);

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

  // 应用画面比例与画质滤镜到 video 元素
  const applyVideoStyle = useCallback(
    (video?: HTMLVideoElement | null) => {
      const el = video || artRef.current?.video;
      if (!el) return;
      el.style.filter = `brightness(${pref.brightness}%) contrast(${pref.contrast}%) saturate(${pref.saturate}%)`;
      if (pref.aspectRatio === '21:9') {
        // 21:9 影院去黑边裁切放大
        el.style.objectFit = 'cover';
        el.style.transform = 'scale(1.32)';
      } else if (pref.aspectRatio === 'fill') {
        el.style.objectFit = 'cover';
        el.style.transform = 'none';
      } else if (pref.aspectRatio === '16:9') {
        el.style.objectFit = 'fill';
        el.style.transform = 'none';
      } else {
        el.style.objectFit = 'contain';
        el.style.transform = 'none';
      }
    },
    [pref.aspectRatio, pref.brightness, pref.contrast, pref.saturate]
  );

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

    const art = new Artplayer({
      container: containerRef.current,
      url: streamUrl,
      type: isM3u8 ? 'm3u8' : '',
      autoplay: true,
      autoSize: false,
      autoMini: false,
      screenshot: false,
      setting: true,
      playbackRate: true,
      aspectRatio: false,
      fullscreen: true,
      fullscreenWeb: false,
      pip: false,
      mutex: true,
      theme: '#38bdf8',
      lang: 'zh-cn',
      hotkey: false, // 由 PrismPlay 统一接管分级快捷键
      customType: {
        m3u8: (video: HTMLVideoElement, url: string) => {
          if (Hls.isSupported()) {
            let networkRetryCount = 0;
            const hls = new Hls({
              // 调大缓冲上限 + 快速起播 + 指数退避重试
              maxBufferLength: 60,
              maxMaxBufferLength: 120,
              maxBufferSize: 80 * 1000 * 1000,
              startLevel: -1,
              enableWorker: true,
              lowLatencyMode: false,
              fragLoadingTimeOut: 12000,
              fragLoadingMaxRetry: 6,
              fragLoadingRetryDelay: 800,
              manifestLoadingMaxRetry: 5,
              levelLoadingMaxRetry: 5,
            });
            hls.loadSource(url);
            hls.attachMedia(video);
            hls.on(Hls.Events.ERROR, (_event, data) => {
              if (!data.fatal) return;
              if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
                networkRetryCount += 1;
                if (networkRetryCount <= 5) {
                  const backoff = Math.min(8000, 600 * Math.pow(2, networkRetryCount - 1));
                  window.setTimeout(() => {
                    hls.startLoad();
                  }, backoff);
                }
              } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
                hls.recoverMediaError();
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
    applyVideoStyle(video);
    enhancerRef.current.setVolumePercent(video, volumePercent);
    enhancerRef.current.setNightVoiceMode(video, nightVoiceMode);

    const onLoadedMetadata = () => {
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

      const targetStart = resumeTimeRef.current;
      if (targetStart > 2 && video.duration && targetStart < video.duration - 5) {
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
    };

    const startStallTimer = () => {
      if (stallTimerRef.current || routes.length <= 1) return;
      stallTimerRef.current = window.setTimeout(() => {
        const backup = findFastestBackupRoute();
        if (backup) {
          setSlowRouteTip(backup);
        }
      }, 4000);
    };

    const onPlay = () => {
      void window.prismApi?.power.setBlocker(true);
      enhancerRef.current.resumeIfSuspended();
    };

    const onPause = () => {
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

    const onTimeUpdate = () => {
      const rawCt = video.currentTime || 0;
      const ct = useTranscodeRef.current ? transcodeStartRef.current + rawCt : rawCt;
      const dur =
        useTranscodeRef.current && probedDurationRef.current > 0
          ? probedDurationRef.current
          : video.duration || 0;
      setCurrentTime(ct);
      setDuration(dur);

      // 实时渲染外挂/内封字幕（读取最新 Ref，避免事件监听闭包持有空数组）
      const activeCues = subtitleCuesRef.current;
      if (activeCues.length > 0) {
        setCurrentSubtitle(getActiveSubtitleText(activeCues, ct, subtitleOffsetRef.current));
      } else {
        setCurrentSubtitle('');
      }

      // 最后 30 秒后台静默预加载下一集首个分片
      if (
        nextEpisode &&
        dur > 60 &&
        dur - ct <= 30 &&
        preloadedNextUrlRef.current !== nextEpisode.url
      ) {
        preloadedNextUrlRef.current = nextEpisode.url;
        void window.prismApi?.sources.preloadSegment(nextEpisode.url);
      }

      // 临近片尾（按剧集记忆 skipOutroSec）触发 5 秒连播倒计时
      if (
        nextEpisode &&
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

      if (nextEpisode && !nextCountdownCancelledRef.current) {
        setNextCountdown((prev) => (prev === null ? 5 : prev));
      }
    };

    video.addEventListener('loadedmetadata', onLoadedMetadata);
    video.addEventListener('waiting', startStallTimer);
    video.addEventListener('stalled', startStallTimer);
    video.addEventListener('playing', clearStallTimer);
    video.addEventListener('canplay', clearStallTimer);
    video.addEventListener('play', onPlay);
    video.addEventListener('pause', onPause);
    video.addEventListener('timeupdate', onTimeUpdate);
    video.addEventListener('ended', onEnded);

    art.on('fullscreen', (state: boolean) => {
      setIsFullscreen(state);
      if (!state) setUiIdleHidden(false);
    });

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
      video.removeEventListener('waiting', startStallTimer);
      video.removeEventListener('stalled', startStallTimer);
      video.removeEventListener('playing', clearStallTimer);
      video.removeEventListener('canplay', clearStallTimer);
      video.removeEventListener('play', onPlay);
      video.removeEventListener('pause', onPause);
      video.removeEventListener('timeupdate', onTimeUpdate);
      video.removeEventListener('ended', onEnded);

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
        saveProgressNow(video.currentTime, video.duration);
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

  // 睡眠定时器（30 分钟 / 60 分钟倒计时）
  const handleChangeSleepMode = (mode: SleepTimerMode) => {
    setSleepMode(mode);
    if (mode === '30m') {
      setSleepRemainSec(30 * 60);
      showToast('已设置 30 分钟后自动暂停', 'info');
    } else if (mode === '60m') {
      setSleepRemainSec(60 * 60);
      showToast('已设置 60 分钟后自动暂停', 'info');
    } else if (mode === 'episode') {
      setSleepRemainSec(null);
      showToast('已设置播完本集后自动暂停', 'info');
    } else {
      setSleepRemainSec(null);
    }
  };

  useEffect(() => {
    if (sleepRemainSec === null) return;
    if (sleepRemainSec <= 0) {
      artRef.current?.video?.pause();
      setSleepMode('off');
      setSleepRemainSec(null);
      showToast('睡眠定时器已到期，自动暂停播放', 'info');
      return;
    }
    const timer = window.setInterval(() => {
      setSleepRemainSec((prev) => (prev !== null ? prev - 1 : null));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [sleepRemainSec, showToast]);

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

  // 全屏静止 2.5 秒后控制栏与鼠标指针同步隐藏
  const resetFullscreenIdle = useCallback(() => {
    setUiIdleHidden(false);
    if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
    if (isFullscreen) {
      idleTimerRef.current = window.setTimeout(() => {
        setUiIdleHidden(true);
      }, 2500);
    }
  }, [isFullscreen]);

  useEffect(() => {
    resetFullscreenIdle();
    return () => {
      if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
    };
  }, [isFullscreen, resetFullscreenIdle]);

  // 音量调节（滚轮 + 面板共用）
  const applyVolumePercent = useCallback(
    (nextPct: number) => {
      const clamped = Math.max(0, Math.min(200, Math.round(nextPct)));
      setVolumePercent(clamped);
      const video = artRef.current?.video;
      if (video) {
        video.muted = clamped === 0;
        enhancerRef.current.setVolumePercent(video, clamped);
      }
      flashHud(`音量 ${clamped}%${clamped > 100 ? ' (放大)' : ''}`);
    },
    [flashHud]
  );

  // 分级键盘快捷键系统
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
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
        if (video.paused) {
          void video.play();
          flashHud('继续播放');
        } else {
          video.pause();
          flashHud('已暂停');
        }
        return;
      }

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        const delta = e.shiftKey ? 30 : 5;
        if (useTranscodeRef.current) {
          const nextSec = Math.max(0, transcodeStartRef.current + video.currentTime - delta);
          void seekTranscodeTo(nextSec);
        } else {
          video.currentTime = Math.max(0, video.currentTime - delta);
        }
        flashHud(`后退 ${delta} 秒`);
        return;
      }

      if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (e.repeat) return;
        if (e.shiftKey) {
          if (useTranscodeRef.current) {
            const nextSec = transcodeStartRef.current + video.currentTime + 30;
            void seekTranscodeTo(nextSec);
          } else {
            video.currentTime = Math.min(video.duration || 0, video.currentTime + 30);
          }
          flashHud('快进 30 秒');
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

      if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        if (artRef.current) {
          artRef.current.fullscreen = !artRef.current.fullscreen;
        }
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

      if (e.key === 'Escape') {
        if (nextCountdown !== null) {
          nextCountdownCancelledRef.current = true;
          setNextCountdown(null);
          flashHud('已取消自动连播');
        } else if (showControlMenu) {
          setShowControlMenu(false);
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
          if (useTranscodeRef.current) {
            void seekTranscodeTo(transcodeStartRef.current + video.currentTime + 5);
          } else {
            video.currentTime = Math.min(video.duration || 0, video.currentTime + 5);
          }
          flashHud('快进 5 秒');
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
    holdSpeed,
    slowRouteTip,
    pref.subtitleOffsetSec,
    nextCountdown,
    showControlMenu,
    captureScreenshot,
    handleSelectRoute,
    updatePref,
    flashHud,
  ]);

  // 鼠标滚轮调音量 + 长按画面临时倍速
  const handleStageWheel = (e: React.WheelEvent) => {
    const step = e.deltaY < 0 ? 5 : -5;
    applyVolumePercent(volumePercent + step);
  };

  const handleStageMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    // 避开底部 Artplayer 控制栏区域
    const rect = (e.currentTarget as HTMLDivElement).getBoundingClientRect();
    if (e.clientY > rect.bottom - 70 || e.clientY < rect.top + 52) return;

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

  const endMouseHoldBoost = () => {
    if (mouseHoldTimerRef.current) {
      window.clearTimeout(mouseHoldTimerRef.current);
      mouseHoldTimerRef.current = null;
    }
    if (mouseBoostedRef.current && artRef.current?.video) {
      artRef.current.video.playbackRate = savedRateRef.current || 1;
      mouseBoostedRef.current = false;
      setIsHoldBoosting(false);
    }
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

  const showSkipIntroBtn =
    pref.skipIntroSec > 3 && currentTime > 0 && currentTime < pref.skipIntroSec - 1;

  return (
    <div className="flex-1 flex h-full overflow-hidden bg-black relative">
      {/* 左侧主播放舞台 */}
      <div
        className={`flex-1 relative bg-black flex flex-col overflow-hidden ${
          isFullscreen && uiIdleHidden ? 'cursor-hidden' : ''
        }`}
        onMouseMove={resetFullscreenIdle}
        onWheel={handleStageWheel}
        onMouseDown={handleStageMouseDown}
        onMouseUp={endMouseHoldBoost}
        onMouseLeave={endMouseHoldBoost}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => void handleSubtitleDrop(e)}
      >
        {/* 顶部悬浮信息栏（非迷你窗模式下显示，全屏静止 2.5s 隐藏） */}
        {!isMiniMode && (
          <div
            className={`absolute top-0 left-0 right-0 z-30 px-4 py-3 bg-gradient-to-b from-black/85 via-black/40 to-transparent flex items-center justify-between gap-3 transition-opacity duration-300 ${
              isFullscreen && uiIdleHidden ? 'opacity-0 pointer-events-none' : 'opacity-100'
            }`}
          >
            <div className="flex items-center gap-3 min-w-0">
              <button
                onClick={() => {
                  saveProgressNow();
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

            {/* 影院功能快捷工具组 */}
            <div className="flex items-center gap-1.5 shrink-0">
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

        {/* 转码模式下的统一精准全局时间轴拖动条（已隐藏原生失真进度条，无双进度条割裂） */}
        {useTranscode && probedDuration > 0 && !isMiniMode && !uiIdleHidden && (
          <div className="absolute left-3 right-3 bottom-12 z-30 px-3.5 py-1.5 rounded-full bg-black/75 backdrop-blur-xl border border-white/10 flex items-center gap-3 text-[11px] shadow-xl">
            <span className="text-sky-300 font-mono tabular-nums shrink-0">
              {formatDuration(currentTime)}
            </span>
            <input
              type="range"
              min={0}
              max={Math.floor(probedDuration)}
              value={Math.min(Math.floor(probedDuration), Math.floor(currentTime))}
              onChange={(e) => setCurrentTime(Number(e.target.value))}
              onMouseUp={(e) => void seekTranscodeTo(Number((e.target as HTMLInputElement).value))}
              onTouchEnd={(e) => void seekTranscodeTo(Number((e.target as HTMLInputElement).value))}
              title="拖动可精准定位至任意秒数（内置 FFmpeg 实时续流）"
              className="flex-1 accent-sky-400 cursor-pointer h-1"
            />
            <span className="text-zinc-400 font-mono tabular-nums shrink-0">
              {formatDuration(probedDuration)}
            </span>
          </div>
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

        {/* Artplayer 视频核心容器 */}
        <div
          ref={containerRef}
          className={`w-full h-full ${
            useTranscode ? '[&_.art-progress]:!hidden [&_.art-control-time]:!hidden' : ''
          } ${
            isFullscreen && uiIdleHidden ? '[&_.art-bottom]:opacity-0 [&_.art-bottom]:pointer-events-none' : ''
          }`}
        />

        {/* 外挂字幕渲染层（支持自定义字号、颜色、底框透明度，并保留在迷你窗模式中） */}
        {currentSubtitle && (
          <div
            className="pointer-events-none absolute left-4 right-4 z-20 flex justify-center text-center"
            style={{ bottom: `${isMiniMode ? 18 : pref.subtitleBottomPx}px` }}
          >
            <div
              className="px-3.5 py-1 rounded-lg font-medium whitespace-pre-line leading-snug"
              style={{
                fontSize: `${isMiniMode ? Math.max(13, Math.round(pref.subtitleFontSize * 0.65)) : pref.subtitleFontSize}px`,
                color: pref.subtitleColor || '#FFFFFF',
                backgroundColor: `rgba(0, 0, 0, ${pref.subtitleBgOpacity ?? 0.52})`,
                textShadow:
                  '0 2px 6px rgba(0,0,0,0.95), 0 0 2px rgba(0,0,0,0.95)',
              }}
            >
              {currentSubtitle}
            </div>
          </div>
        )}

        {/* 长按倍速顶部胶囊提示 */}
        {isHoldBoosting && (
          <div className="pointer-events-none absolute top-16 left-1/2 -translate-x-1/2 z-40 px-4 py-1.5 rounded-full bg-black/75 border border-sky-400/40 text-sky-300 text-xs font-semibold flex items-center gap-1.5">
            <FastForward className="w-3.5 h-3.5 animate-pulse" />
            正在 {holdSpeed}.0x 临时倍速播放 · 松手恢复
          </div>
        )}

        {/* 中上方影院毛玻璃 OSD 轻提示（音量/快进/截图/字幕偏移） */}
        {hudText && (
          <div className="pointer-events-none absolute top-20 left-1/2 -translate-x-1/2 z-40 px-4 py-2 rounded-full bg-black/75 backdrop-blur-xl border border-white/15 shadow-2xl text-xs font-medium text-white flex items-center gap-2">
            {hudText.includes('音量') && <Volume2 className="w-3.5 h-3.5 text-sky-400" />}
            {hudText}
          </div>
        )}

        {/* 状态微标（夜间人声 / 睡眠定时） */}
        {!isMiniMode && (nightVoiceMode || sleepMode !== 'off') && !uiIdleHidden && (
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
            onClick={() => {
              if (artRef.current?.video) {
                artRef.current.video.currentTime = pref.skipIntroSec;
                flashHud(`已跳过片头至 ${pref.skipIntroSec}s`);
              }
            }}
            className="absolute left-5 bottom-20 z-30 px-4 py-2 rounded-xl glass-panel hover:bg-sky-500/30 border border-sky-400/40 text-xs font-medium text-sky-100 flex items-center gap-1.5 transition-all"
          >
            <SkipForward className="w-3.5 h-3.5 text-sky-400" />
            跳过片头
          </button>
        )}

        {/* 右下角 5 秒连播倒计时提示卡片 */}
        {nextCountdown !== null && nextEpisode && !isMiniMode && (
          <div className="absolute right-5 bottom-20 z-40 w-72 p-3.5 rounded-xl glass-panel shadow-glass border border-sky-400/35">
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
          <SubtitleVideoMenu
            open={showControlMenu}
            onClose={() => setShowControlMenu(false)}
            pref={pref}
            onChangePref={updatePref}
            subtitleName={subtitleName}
            subtitleEncoding={subtitleEncoding}
            availableWebDavSubtitles={currentEpisode?.subtitles || []}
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
            duration={duration}
            holdSpeed={holdSpeed}
            onChangeHoldSpeed={setHoldSpeed}
          />
        )}
      </div>

      {/* 右侧可折叠「线路与选集」面板 */}
      {!isMiniMode && (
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
