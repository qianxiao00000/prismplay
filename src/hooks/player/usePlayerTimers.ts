import {controlsIdleMs} from '@shared/networkPlayback';
import { useCallback, useEffect, useRef, useState } from 'react';
import { SleepTimerMode } from '@/components/player/SubtitleVideoMenu';

interface UsePlayerTimersOptions {
  isFullscreen: boolean;
  onSleepPause: () => void;
  showToast: (text: string, type?: 'info' | 'success' | 'warning') => void;
}

/**
 * 播放器定时器组合 Hook：
 * - 居中 HUD 临时浮层提示（1.3s 自动消失）
 * - 全屏静止 2.5s 自动隐藏 UI 与鼠标指针
 * - 睡眠定时器（30m / 60m / 本集结束自动暂停）
 */
export function usePlayerTimers({
  isFullscreen,
  onSleepPause,
  showToast,
}: UsePlayerTimersOptions) {
  const [hudText, setHudText] = useState<string | null>(null);
  const hudTimerRef = useRef<number | null>(null);

  const [uiIdleHidden, setUiIdleHidden] = useState(false);
  const idleTimerRef = useRef<number | null>(null);

  const [sleepMode, setSleepMode] = useState<SleepTimerMode>('off');
  const [sleepRemainSec, setSleepRemainSec] = useState<number | null>(null);

  const flashHud = useCallback((text: string) => {
    setHudText(text);
    if (hudTimerRef.current) window.clearTimeout(hudTimerRef.current);
    hudTimerRef.current = window.setTimeout(() => setHudText(null), 1300);
  }, []);

  useEffect(() => {
    return () => {
      if (hudTimerRef.current) window.clearTimeout(hudTimerRef.current);
    };
  }, []);

  const resetFullscreenIdle = useCallback(() => {
    setUiIdleHidden(false);
    if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
    // 窗口模式与全屏模式下统一支持静止 3 秒自动隐藏控制栏，带来纯粹沉浸观影体验
    idleTimerRef.current = window.setTimeout(() => {
      setUiIdleHidden(true);
    }, controlsIdleMs);
  }, []);

  useEffect(() => {
    resetFullscreenIdle();
    return () => {
      if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
    };
  }, [isFullscreen, resetFullscreenIdle]);

  const handleChangeSleepMode = useCallback(
    (mode: SleepTimerMode) => {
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
    },
    [showToast]
  );

  useEffect(() => {
    if (sleepRemainSec === null) return;
    if (sleepRemainSec <= 0) {
      onSleepPause();
      setSleepMode('off');
      setSleepRemainSec(null);
      showToast('睡眠定时器已到期，自动暂停播放', 'info');
      return;
    }
    const timer = window.setInterval(() => {
      setSleepRemainSec((prev) => (prev !== null ? prev - 1 : null));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [sleepRemainSec, onSleepPause, showToast]);

  return {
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
  };
}
