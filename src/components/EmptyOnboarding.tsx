import React from 'react';
import { useNavigate } from 'react-router-dom';
import { FolderPlus, HardDrive, Upload, Video } from 'lucide-react';
import { useApp } from '@/context/AppContext';

export const EmptyOnboarding: React.FC = () => {
  const navigate = useNavigate();
  const { refreshStore, showToast, playLocalOrUrl } = useApp();

  const handleImportSources = async () => {
    const res = await window.prismApi?.store.importSources();
    if (res?.ok) {
      await refreshStore();
      showToast(`已成功导入 ${res.addedCount || 0} 个片源配置`, 'success');
    } else if (res?.message && res.message !== '取消导入') {
      showToast(res.message, 'warning');
    }
  };

  const handlePickLocalVideo = async () => {
    const filePath = await window.prismApi?.media.pickLocalVideo();
    if (filePath) {
      playLocalOrUrl(filePath);
    }
  };

  return (
    <div className="max-w-3xl mx-auto mt-6 p-8 rounded-2xl glass-panel relative overflow-hidden">
      <div
        className="pointer-events-none absolute -top-24 -right-24 w-72 h-72 rounded-full blur-3xl opacity-25"
        style={{ background: 'radial-gradient(circle, #38bdf8 0%, transparent 70%)' }}
      />

      <div className="flex items-center gap-4 mb-6">
        <img src="./icon.png" alt="PrismPlay" className="w-14 h-14 rounded-2xl shadow-glow" />
        <div>
          <h2 className="text-xl font-semibold text-zinc-100">欢迎使用 PrismPlay（棱镜）</h2>
          <p className="text-sm text-zinc-400 mt-1">
            极简纯净的 Windows 多源聚合桌面播放器 · 零广告脚本 · 零内置硬编码片源
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <button
          onClick={() => void handleImportSources()}
          className="p-5 rounded-xl glass-surface hover:bg-white/[0.07] hover:border-sky-400/40 text-left transition-all group"
        >
          <div className="w-10 h-10 rounded-xl bg-sky-500/15 text-sky-400 flex items-center justify-center mb-3 group-hover:scale-105 transition-transform">
            <Upload className="w-5 h-5" />
          </div>
          <div className="text-sm font-semibold text-zinc-100">导入片源配置</div>
          <p className="text-xs text-zinc-400 mt-1 leading-relaxed">
            支持标准 JSON / M3U 配置，或在设置中批量导入自定义网页源（附内置 WebView 兜底）
          </p>
        </button>

        <button
          onClick={() => navigate('/settings?tab=sources&preset=webdav')}
          className="p-5 rounded-xl glass-surface hover:bg-white/[0.07] hover:border-cyan-400/40 text-left transition-all group"
        >
          <div className="w-10 h-10 rounded-xl bg-cyan-500/15 text-cyan-400 flex items-center justify-center mb-3 group-hover:scale-105 transition-transform">
            <HardDrive className="w-5 h-5" />
          </div>
          <div className="text-sm font-semibold text-zinc-100">配置 WebDAV</div>
          <p className="text-xs text-zinc-400 mt-1 leading-relaxed">
            直连个人 NAS、Alist 或私有网盘 WebDAV 目录，原画直出畅看私人片库
          </p>
        </button>

        <button
          onClick={() => void handlePickLocalVideo()}
          className="p-5 rounded-xl glass-surface hover:bg-white/[0.07] hover:border-indigo-400/40 text-left transition-all group"
        >
          <div className="w-10 h-10 rounded-xl bg-indigo-500/15 text-indigo-400 flex items-center justify-center mb-3 group-hover:scale-105 transition-transform">
            <Video className="w-5 h-5" />
          </div>
          <div className="text-sm font-semibold text-zinc-100">本地视频试播</div>
          <p className="text-xs text-zinc-400 mt-1 leading-relaxed">
            点击挑选 MP4/WebM 文件，或直接将本地视频 / M3U8 链接拖进窗口立即开播
          </p>
        </button>
      </div>

      <div className="mt-6 pt-4 border-t border-white/[0.06] flex items-center justify-between text-xs text-zinc-500">
        <span>提示：随时按 ? 键打开快捷键速查浮层</span>
        <button
          onClick={() => navigate('/settings?tab=sources')}
          className="text-sky-400 hover:text-sky-300 flex items-center gap-1"
        >
          <FolderPlus className="w-3.5 h-3.5" />
          手动添加片源
        </button>
      </div>
    </div>
  );
};
