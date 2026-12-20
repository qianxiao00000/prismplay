import React, { useEffect, useState } from 'react';
import { Activity, X } from 'lucide-react';
import { ProxyStreamStats } from '@/types/media';

interface PlayerStatsOverlayProps {
  open: boolean;
  onClose: () => void;
  videoEl: HTMLVideoElement | null;
  currentTime: number;
  bufferedSec: number;
  useTranscode: boolean;
  quarkFastLabel: string | null;
  playbackRate: number;
}

function formatRate(bps: number): string {
  if (!bps || bps <= 0) return '0 KB/s';
  if (bps >= 1024 * 1024) return `${(bps / (1024 * 1024)).toFixed(2)} MB/s`;
  return `${Math.round(bps / 1024)} KB/s`;
}

function formatMB(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 MB';
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const MODE_LABELS: Record<ProxyStreamStats['mode'], string> = {
  'quark-hls': '夸克云端极速流 (m3u8)',
  'alist-ring': 'Alist 单连接 48MB 大缓存',
  parallel: '外部 CDN 3路并发预读',
  direct: '原画直通流',
  idle: '空闲 / 本地文件',
};

export const PlayerStatsOverlay: React.FC<PlayerStatsOverlayProps> = ({
  open,
  onClose,
  videoEl,
  currentTime,
  bufferedSec,
  useTranscode,
  quarkFastLabel,
  playbackRate,
}) => {
  const [proxyStats, setProxyStats] = useState<ProxyStreamStats | null>(null);
  const [videoInfo, setVideoInfo] = useState({
    width: 0,
    height: 0,
    dropped: 0,
    total: 0,
  });

  useEffect(() => {
    if (!open) return;
    const tick = async () => {
      try {
        const st = await window.prismApi?.webdav.getProxyStats();
        if (st) setProxyStats(st);
      } catch {
        // ignore
      }
      if (videoEl) {
        const q = videoEl.getVideoPlaybackQuality?.();
        setVideoInfo({
          width: videoEl.videoWidth || 0,
          height: videoEl.videoHeight || 0,
          dropped: q?.droppedVideoFrames || 0,
          total: q?.totalVideoFrames || 0,
        });
      }
    };
    void tick();
    const timer = window.setInterval(() => void tick(), 1000);
    return () => window.clearInterval(timer);
  }, [open, videoEl]);

  if (!open) return null;

  const bufferAheadSec = Math.max(0, bufferedSec - currentTime);
  const speedBps = proxyStats?.bytesPerSec || 0;
  const speedColor =
    speedBps >= 3 * 1024 * 1024
      ? 'text-emerald-300'
      : speedBps >= 1024 * 1024
      ? 'text-sky-300'
      : 'text-amber-300';

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      className="absolute left-4 top-16 z-[85] w-72 rounded-xl bg-black/80 backdrop-blur-xl border border-white/15 p-3.5 text-[11px] text-zinc-200 shadow-2xl space-y-2 select-text"
    >
      <div className="flex items-center justify-between pb-1.5 border-b border-white/10">
        <div className="flex items-center gap-1.5 font-semibold text-white">
          <Activity className="w-3.5 h-3.5 text-sky-400" />
          实时网速与解码诊断 (Tab)
        </div>
        <button
          onClick={onClose}
          className="p-0.5 rounded hover:bg-white/10 text-zinc-400 hover:text-white"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="space-y-1.5 font-mono">
        <div className="flex justify-between gap-2">
          <span className="text-zinc-400">实时下载速度</span>
          <span className={`font-semibold tabular-nums ${speedColor}`}>
            {formatRate(speedBps)}
          </span>
        </div>
        <div className="flex justify-between gap-2">
          <span className="text-zinc-400">传输模式</span>
          <span className="text-zinc-100 truncate">
            {quarkFastLabel
              ? `夸克极速 · ${quarkFastLabel}`
              : useTranscode
              ? 'FFmpeg 无损+AAC转码'
              : MODE_LABELS[proxyStats?.mode || 'idle']}
          </span>
        </div>
        <div className="flex justify-between gap-2">
          <span className="text-zinc-400">播放器缓冲余量</span>
          <span className="text-sky-200 tabular-nums">{bufferAheadSec.toFixed(1)} 秒</span>
        </div>
        <div className="flex justify-between gap-2">
          <span className="text-zinc-400">代理预读缓存</span>
          <span className="text-zinc-200 tabular-nums">
            {formatMB(proxyStats?.bufferedAheadBytes || 0)}
          </span>
        </div>
        <div className="flex justify-between gap-2">
          <span className="text-zinc-400">分辨率 / 倍速</span>
          <span className="text-zinc-200 tabular-nums">
            {videoInfo.width > 0 ? `${videoInfo.width}×${videoInfo.height}` : '检测中'} ·{' '}
            {playbackRate}x
          </span>
        </div>
        <div className="flex justify-between gap-2">
          <span className="text-zinc-400">丢帧统计</span>
          <span
            className={`tabular-nums ${
              videoInfo.dropped > 30 ? 'text-amber-300' : 'text-emerald-300'
            }`}
          >
            {videoInfo.dropped} / {videoInfo.total}
          </span>
        </div>
      </div>

      {speedBps > 0 && speedBps < 1024 * 1024 && !quarkFastLabel && (
        <div className="pt-1.5 border-t border-white/10 text-[10px] text-amber-300/90 leading-relaxed font-sans">
          当前网盘拉流低于 1 MB/s（疑似账号限速），建议点右上角「夸克极速流」切换云端流畅流。
        </div>
      )}
    </div>
  );
};
