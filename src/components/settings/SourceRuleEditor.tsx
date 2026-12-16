import React from 'react';
import { ChevronDown, ChevronUp, Code2 } from 'lucide-react';
import { CustomParseRules, SourceRole } from '@/types/media';

interface SourceRuleEditorProps {
  expanded: boolean;
  onToggleExpand: () => void;
  role: SourceRole;
  onChangeRole: (role: SourceRole) => void;
  searchUrlTemplate: string;
  onChangeSearchUrlTemplate: (val: string) => void;
  rules: CustomParseRules;
  onChangeRules: (patch: Partial<CustomParseRules>) => void;
}

export const SourceRuleEditor: React.FC<SourceRuleEditorProps> = ({
  expanded,
  onToggleExpand,
  role,
  onChangeRole,
  searchUrlTemplate,
  onChangeSearchUrlTemplate,
  rules,
  onChangeRules,
}) => {
  return (
    <div className="rounded-xl bg-white/[0.03] border border-white/[0.07] overflow-hidden text-xs">
      <div className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3 flex-wrap">
          <div className="flex items-center gap-1.5">
            <span className="text-zinc-400">源角色：</span>
            <select
              value={role}
              onChange={(e) => onChangeRole(e.target.value as SourceRole)}
              className="h-7 px-2 rounded-md bg-[#1c1c22] border border-white/[0.08] text-zinc-100 text-[11px]"
            >
              <option value="main">展示为主站</option>
              <option value="search_only">仅参与搜索</option>
            </select>
          </div>

          <button
            type="button"
            onClick={onToggleExpand}
            className="text-sky-400 hover:text-sky-300 flex items-center gap-1 text-[11px]"
          >
            <Code2 className="w-3.5 h-3.5" />
            <span>{expanded ? '收起解析规则与搜索模板' : '展开可选解析规则 / 搜索模板（默认留空自动启发式）'}</span>
            {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {expanded && (
        <div className="px-3.5 pb-3.5 pt-2 border-t border-white/[0.06] space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            <div className="md:col-span-2">
              <label className="block text-[11px] text-zinc-400 mb-1">
                可选搜索 URL 模板（支持 {'{q}'} 与 {'{page}'} 占位符）
              </label>
              <input
                type="text"
                value={searchUrlTemplate}
                onChange={(e) => onChangeSearchUrlTemplate(e.target.value)}
                placeholder="例如：https://example.com/search?q={q}&page={page}"
                className="w-full h-8 px-2.5 rounded-lg bg-white/[0.05] border border-white/[0.08] text-zinc-100 focus:outline-none focus:border-sky-400/50"
              />
            </div>

            <div>
              <label className="block text-[11px] text-zinc-400 mb-1">解析模式</label>
              <select
                value={rules.mode || 'auto'}
                onChange={(e) =>
                  onChangeRules({ mode: e.target.value as CustomParseRules['mode'] })
                }
                className="w-full h-8 px-2.5 rounded-lg bg-[#1c1c22] border border-white/[0.08] text-zinc-100"
              >
                <option value="auto">自动启发式（留空即可）</option>
                <option value="css">标准 CSS 选择器</option>
                <option value="json">标准 JSON 路径映射</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            <div>
              <label className="block text-[11px] text-zinc-400 mb-1">
                {rules.mode === 'json' ? '列表 JSON 路径（如 data.list）' : '列表容器选择器（如 .card-item）'}
              </label>
              <input
                type="text"
                value={rules.listSelector || ''}
                onChange={(e) => onChangeRules({ listSelector: e.target.value })}
                placeholder="留空则启用通用图文启发式"
                className="w-full h-8 px-2.5 rounded-lg bg-white/[0.05] border border-white/[0.08] text-zinc-100 focus:outline-none focus:border-sky-400/50"
              />
            </div>

            <div>
              <label className="block text-[11px] text-zinc-400 mb-1">
                {rules.mode === 'json' ? '标题字段（如 title）' : '标题选择器（如 h3 / a@title）'}
              </label>
              <input
                type="text"
                value={rules.titleSelector || ''}
                onChange={(e) => onChangeRules({ titleSelector: e.target.value })}
                placeholder="可选，支持 selector@attr"
                className="w-full h-8 px-2.5 rounded-lg bg-white/[0.05] border border-white/[0.08] text-zinc-100 focus:outline-none focus:border-sky-400/50"
              />
            </div>

            <div>
              <label className="block text-[11px] text-zinc-400 mb-1">
                {rules.mode === 'json' ? '封面字段（如 poster）' : '封面选择器/属性（如 img@data-src）'}
              </label>
              <input
                type="text"
                value={rules.coverSelector || ''}
                onChange={(e) => onChangeRules({ coverSelector: e.target.value })}
                placeholder="可选，默认读取 img src/srcset"
                className="w-full h-8 px-2.5 rounded-lg bg-white/[0.05] border border-white/[0.08] text-zinc-100 focus:outline-none focus:border-sky-400/50"
              />
            </div>

            <div>
              <label className="block text-[11px] text-zinc-400 mb-1">
                {rules.mode === 'json' ? '详情链接字段（如 url）' : '详情链接选择器（如 a@href）'}
              </label>
              <input
                type="text"
                value={rules.linkSelector || ''}
                onChange={(e) => onChangeRules({ linkSelector: e.target.value })}
                placeholder="可选，默认取首个 <a> href"
                className="w-full h-8 px-2.5 rounded-lg bg-white/[0.05] border border-white/[0.08] text-zinc-100 focus:outline-none focus:border-sky-400/50"
              />
            </div>

            <div>
              <label className="block text-[11px] text-zinc-400 mb-1">
                下一页选择器（可选）
              </label>
              <input
                type="text"
                value={rules.nextPageSelector || ''}
                onChange={(e) => onChangeRules({ nextPageSelector: e.target.value })}
                placeholder="如 a.next@href"
                className="w-full h-8 px-2.5 rounded-lg bg-white/[0.05] border border-white/[0.08] text-zinc-100 focus:outline-none focus:border-sky-400/50"
              />
            </div>

            {rules.mode === 'json' && (
              <div>
                <label className="block text-[11px] text-zinc-400 mb-1">
                  媒体流地址字段（可选，如 playUrl）
                </label>
                <input
                  type="text"
                  value={rules.mediaUrlField || ''}
                  onChange={(e) => onChangeRules({ mediaUrlField: e.target.value })}
                  placeholder="可选，若直接含公开媒体直链"
                  className="w-full h-8 px-2.5 rounded-lg bg-white/[0.05] border border-white/[0.08] text-zinc-100 focus:outline-none focus:border-sky-400/50"
                />
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
