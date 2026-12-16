import React, { useMemo, useState } from 'react';
import { FileCode2, Upload, X } from 'lucide-react';
import { SourceConfig, SourceRole, SourceType } from '@/types/media';

interface BatchImportModalProps {
  open: boolean;
  onClose: () => void;
  onImport: (items: SourceConfig[]) => Promise<void>;
}

function normalizeUrlInput(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withProto);
    if (!parsed.hostname || !parsed.hostname.includes('.')) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function deriveNameFromUrl(urlStr: string): string {
  try {
    const u = new URL(urlStr);
    return u.hostname.replace(/^www\./i, '');
  } catch {
    return '自定义源';
  }
}

export function parseBatchSourceText(
  rawText: string,
  defaultType: SourceType,
  defaultRole: SourceRole
): SourceConfig[] {
  const trimmed = rawText.trim();
  if (!trimmed) return [];

  // 1. 若输入的是标准 JSON 数组，直接解析完整配置字段
  if (trimmed.startsWith('[')) {
    try {
      const arr = JSON.parse(trimmed) as Array<Partial<SourceConfig>>;
      if (Array.isArray(arr)) {
        const out: SourceConfig[] = [];
        arr.forEach((entry, idx) => {
          if (!entry || typeof entry.url !== 'string') return;
          const url = normalizeUrlInput(entry.url);
          if (!url) return;
          const validType: SourceType =
            entry.type === 'json_api' ||
            entry.type === 'm3u' ||
            entry.type === 'webdav' ||
            entry.type === 'custom_web'
              ? entry.type
              : defaultType;
          out.push({
            id: entry.id || `batch_${Date.now()}_${idx}`,
            name: (entry.name || deriveNameFromUrl(url)).trim(),
            type: validType,
            url,
            enabled: entry.enabled !== false,
            role: entry.role === 'search_only' ? 'search_only' : defaultRole,
            searchUrlTemplate: entry.searchUrlTemplate?.trim() || undefined,
            parseRules: entry.parseRules,
            username: entry.username,
            password: entry.password,
            headers: entry.headers,
            createdAt: Date.now(),
          });
        });
        return out;
      }
    } catch {
      // JSON 格式不完整时回退按行解析
    }
  }

  // 2. 按行解析：支持每行一个 URL 或 "名称|URL"
  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#') && !l.startsWith('//'));

  const result: SourceConfig[] = [];
  const seen = new Set<string>();

  lines.forEach((line, idx) => {
    const normalizedSep = line.replace(/｜/g, '|');
    let customName = '';
    let rawUrl = normalizedSep;

    if (normalizedSep.includes('|')) {
      const parts = normalizedSep.split('|');
      customName = parts[0].trim();
      rawUrl = parts.slice(1).join('|').trim();
    }

    const url = normalizeUrlInput(rawUrl);
    if (!url || seen.has(url)) return;
    seen.add(url);

    result.push({
      id: `batch_${Date.now()}_${idx}`,
      name: customName || deriveNameFromUrl(url),
      type: defaultType,
      url,
      enabled: true,
      role: defaultRole,
      parseRules: defaultType === 'custom_web' ? { mode: 'auto' } : undefined,
      createdAt: Date.now(),
    });
  });

  return result;
}

export const BatchImportModal: React.FC<BatchImportModalProps> = ({
  open,
  onClose,
  onImport,
}) => {
  const [text, setText] = useState('');
  const [defaultType, setDefaultType] = useState<SourceType>('custom_web');
  const [defaultRole, setDefaultRole] = useState<SourceRole>('main');
  const [submitting, setSubmitting] = useState(false);

  const parsedPreview = useMemo(
    () => parseBatchSourceText(text, defaultType, defaultRole),
    [text, defaultType, defaultRole]
  );

  if (!open) return null;

  const handleConfirm = async () => {
    if (parsedPreview.length === 0) return;
    setSubmitting(true);
    try {
      await onImport(parsedPreview);
      setText('');
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[80] bg-black/70 backdrop-blur-md flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl rounded-2xl glass-panel shadow-glass p-5 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pb-3 border-b border-white/[0.08]">
          <div className="flex items-center gap-2">
            <FileCode2 className="w-4 h-4 text-sky-400" />
            <h3 className="text-sm font-semibold text-zinc-100">批量导入自定义源</h3>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-white/[0.08] text-zinc-400 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div>
            <label className="block text-zinc-400 mb-1">默认源类型（纯行文本时生效）</label>
            <select
              value={defaultType}
              onChange={(e) => setDefaultType(e.target.value as SourceType)}
              className="w-full h-9 px-3 rounded-lg bg-[#1c1c22] border border-white/[0.08] text-zinc-100"
            >
              <option value="custom_web">自定义通用网页/规则源</option>
              <option value="json_api">标准 JSON / REST 接口</option>
              <option value="m3u">公开 M3U / M3U8 列表</option>
            </select>
          </div>

          <div>
            <label className="block text-zinc-400 mb-1">默认展示角色</label>
            <select
              value={defaultRole}
              onChange={(e) => setDefaultRole(e.target.value as SourceRole)}
              className="w-full h-9 px-3 rounded-lg bg-[#1c1c22] border border-white/[0.08] text-zinc-100"
            >
              <option value="main">展示为主站（首页 + 搜索 + 浏览）</option>
              <option value="search_only">仅参与搜索</option>
            </select>
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px] text-zinc-400">
            <span>支持每行一个 URL、名称|URL、或标准 JSON 数组</span>
            <span className="text-sky-300 font-medium">已识别 {parsedPreview.length} 条有效源</span>
          </div>
          <textarea
            rows={8}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={
              '示例 1（每行一个网址）：\nhttps://example.com/\n\n示例 2（名称|网址）：\n我的媒体站|https://media.example.com/\n\n示例 3（标准 JSON 数组）：\n[{"name":"示例源","type":"custom_web","url":"https://example.com/"}]'
            }
            className="w-full p-3 rounded-xl bg-white/[0.04] border border-white/[0.08] focus:border-sky-400/50 focus:outline-none text-xs text-zinc-100 font-mono leading-relaxed resize-none"
          />
        </div>

        <div className="flex items-center justify-between pt-2 border-t border-white/[0.07]">
          <span className="text-[11px] text-zinc-500">
            重复 URL 将自动去重合并，导入后可在列表逐条微调规则或一键 WebView 浏览
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-3.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.1] text-xs text-zinc-300"
            >
              取消
            </button>
            <button
              type="button"
              disabled={parsedPreview.length === 0 || submitting}
              onClick={() => void handleConfirm()}
              className="h-9 px-4 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-white text-xs font-medium flex items-center gap-1.5"
            >
              <Upload className="w-3.5 h-3.5" />
              确认导入 ({parsedPreview.length})
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
