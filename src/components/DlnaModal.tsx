import React, { useEffect, useState } from 'react';
import { Cast, Loader2, RefreshCw, Tv, X } from 'lucide-react';
import { DlnaDeviceInfo } from '@/types/media';
import { useApp } from '@/context/AppContext';

export const DlnaModal: React.FC<{
  open: boolean;
  onClose: () => void;
  streamUrl: string;
  title: string;
}> = ({ open, onClose, streamUrl, title }) => {
  const { showToast } = useApp();
  const [devices, setDevices] = useState<DlnaDeviceInfo[]>([]);
  const [scanning, setScanning] = useState(false);
  const [castingId, setCastingId] = useState<string | null>(null);
  const [activeDeviceId, setActiveDeviceId] = useState<string | null>(null);

  const scan = async () => {
    setScanning(true);
    try {
      const list = (await window.prismApi?.dlna.discover()) || [];
      setDevices(list);
    } finally {
      setScanning(false);
    }
  };

  useEffect(() => {
    if (open) {
      void scan();
    }
  }, [open]);

  if (!open) return null;

  const handleCast = async (device: DlnaDeviceInfo) => {
    setCastingId(device.id);
    try {
      const res = await window.prismApi?.dlna.cast(device.id, streamUrl, title);
      if (res?.ok) {
        setActiveDeviceId(device.id);
        showToast(res.message, 'success');
      } else {
        showToast(res?.message || '投屏失败', 'warning');
      }
    } finally {
      setCastingId(null);
    }
  };

  const handleStop = async (deviceId: string) => {
    await window.prismApi?.dlna.stop(deviceId);
    setActiveDeviceId(null);
    showToast('已停止局域网投屏', 'info');
  };

  return (
    <div
      className="fixed inset-0 z-[75] bg-black/65 backdrop-blur-md flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl glass-panel shadow-glass p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pb-3 border-b border-white/[0.08]">
          <div className="flex items-center gap-2">
            <Cast className="w-4 h-4 text-sky-400" />
            <h3 className="text-sm font-semibold text-zinc-100">局域网 DLNA 投屏</h3>
          </div>
          <div className="flex items-center gap-1">
            <button
              onClick={() => void scan()}
              disabled={scanning}
              className="p-1.5 rounded-lg hover:bg-white/[0.08] text-zinc-300 disabled:opacity-50"
              title="重新扫描设备"
            >
              <RefreshCw className={`w-4 h-4 ${scanning ? 'animate-spin' : ''}`} />
            </button>
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg hover:bg-white/[0.08] text-zinc-400 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="mt-4 min-h-[160px] max-h-72 overflow-y-auto space-y-2">
          {scanning && devices.length === 0 ? (
            <div className="h-36 flex flex-col items-center justify-center text-zinc-400 gap-2">
              <Loader2 className="w-6 h-6 animate-spin text-sky-400" />
              <span className="text-xs">正在扫描同一局域网下的电视 / 盒子…</span>
            </div>
          ) : devices.length === 0 ? (
            <div className="h-36 flex flex-col items-center justify-center text-zinc-500 text-xs text-center px-4">
              <Tv className="w-7 h-7 mb-2 text-zinc-600" />
              <p>未发现支持 DLNA 的设备</p>
              <p className="mt-1 text-[11px] text-zinc-600">
                请确认电视/盒子与电脑处于同一 Wi-Fi，且已开启无线投屏/DLNA
              </p>
            </div>
          ) : (
            devices.map((dev) => {
              const isActive = activeDeviceId === dev.id;
              return (
                <div
                  key={dev.id}
                  className="p-3 rounded-xl glass-surface flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-lg bg-sky-500/15 text-sky-400 flex items-center justify-center shrink-0">
                      <Tv className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-zinc-100 truncate">{dev.name}</div>
                      <div className="text-[11px] text-zinc-500 truncate">{dev.host}</div>
                    </div>
                  </div>
                  {isActive ? (
                    <button
                      onClick={() => void handleStop(dev.id)}
                      className="px-3 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 text-xs shrink-0"
                    >
                      停止
                    </button>
                  ) : (
                    <button
                      onClick={() => void handleCast(dev)}
                      disabled={castingId === dev.id}
                      className="px-3 py-1.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 text-sky-200 text-xs shrink-0 disabled:opacity-50"
                    >
                      {castingId === dev.id ? '推送中…' : '推送画面'}
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
