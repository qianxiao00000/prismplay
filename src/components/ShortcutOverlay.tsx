import React from 'react';
import { Keyboard, X } from 'lucide-react';
import { useApp } from '@/context/AppContext';

const GROUPS = [
  {
    title: '播放与进度控制',
    items: [
      { key: 'Space / 单击画面', desc: '播放 / 暂停' },
      { key: '← / →', desc: '后退 / 快进 5 秒（全屏不退出）' },
      { key: 'Shift + ← / →', desc: '后退 / 快进 30 秒' },
      { key: '长按 → / 长按画面', desc: '临时 2x / 3x 倍速，松手恢复' },
      { key: '↑ / ↓ / 鼠标滚轮', desc: '调节音量 ±5%（支持 200% 放大）' },
      { key: 'M', desc: '一键静音 / 恢复音量' },
    ],
  },
  {
    title: '画面、字幕与换源',
    items: [
      { key: 'F / Enter / 双击', desc: '进入 / 退出窗口级原生全屏' },
      { key: 'C', desc: '打开 / 关闭字幕快捷切换菜单' },
      { key: '[ / ]', desc: '外挂字幕时间轴微调 -0.5s / +0.5s' },
      { key: 'S', desc: '一键无损截图保存（片名_时间戳.png）' },
      { key: 'N', desc: '卡顿提示时一键切换最快备用线路' },
      { key: 'Esc', desc: '逐层关闭浮层、菜单或退出全屏' },
    ],
  },
  {
    title: '桌面效率',
    items: [
      { key: '?', desc: '打开 / 关闭快捷键速查浮层' },
      { key: '拖拽视频或 URL', desc: '任意界面拖入本地视频或流地址直接播放' },
      { key: '老板键（默认 Alt+B）', desc: '全局一键静音并隐藏窗口，再按恢复' },
    ],
  },
];

export const ShortcutOverlay: React.FC = () => {
  const { showShortcuts, setShowShortcuts, settings } = useApp();

  if (!showShortcuts) return null;

  return (
    <div
      className="fixed inset-0 z-[80] bg-black/65 backdrop-blur-md flex items-center justify-center p-4"
      onClick={() => setShowShortcuts(false)}
    >
      <div
        className="w-full max-w-2xl rounded-2xl glass-panel shadow-glass p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pb-4 border-b border-white/[0.08]">
          <div className="flex items-center gap-2.5">
            <Keyboard className="w-5 h-5 text-sky-400" />
            <h3 className="text-base font-semibold text-zinc-100">PrismPlay 快捷键速查</h3>
          </div>
          <button
            onClick={() => setShowShortcuts(false)}
            className="w-8 h-8 rounded-lg hover:bg-white/[0.08] text-zinc-400 hover:text-white flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 mt-5">
          {GROUPS.map((group) => (
            <div key={group.title} className="space-y-2.5">
              <div className="text-xs font-semibold text-sky-400 tracking-wide">
                {group.title}
              </div>
              <div className="space-y-2">
                {group.items.map((item) => (
                  <div
                    key={item.key}
                    className="flex items-center justify-between gap-3 text-xs py-1.5 border-b border-white/[0.04]"
                  >
                    <span className="text-zinc-300">{item.desc}</span>
                    <kbd className="px-2 py-0.5 rounded bg-white/[0.08] border border-white/[0.12] text-zinc-100 font-mono text-[11px] shrink-0">
                      {item.key.includes('Alt+B') ? settings.bossKey || 'Alt+B' : item.key}
                    </kbd>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>

        <div className="mt-5 pt-3 border-t border-white/[0.06] text-[11px] text-zinc-500 flex justify-between">
          <span>按 ? 或 Esc 随时关闭本面板</span>
          <span>长按画面可随时开启临时倍速预览</span>
        </div>
      </div>
    </div>
  );
};
