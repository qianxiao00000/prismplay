import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Globe,
  Loader2,
  RotateCw,
  Square,
} from 'lucide-react';
import { useApp } from '@/context/AppContext';

interface ElectronWebViewElement extends HTMLElement {
  src: string;
  canGoBack?: () => boolean;
  canGoForward?: () => boolean;
  goBack?: () => void;
  goForward?: () => void;
  reload?: () => void;
  stop?: () => void;
  getURL?: () => string;
}

function normalizeWebUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

export const WebBrowser: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { sources } = useApp();

  const webSources = useMemo(
    () => sources.filter((s) => s.enabled && (s.type === 'custom_web' || /^https?:\/\//i.test(s.url))),
    [sources]
  );

  const paramUrl = searchParams.get('url') || '';
  const initialUrl = normalizeWebUrl(paramUrl || webSources[0]?.url || '');

  const [activeUrl, setActiveUrl] = useState(initialUrl);
  const [addressInput, setAddressInput] = useState(initialUrl);
  const [loading, setLoading] = useState(false);
  const [pageTitle, setPageTitle] = useState(searchParams.get('title') || '内置网页浏览');

  const webviewRef = useRef<ElectronWebViewElement | null>(null);

  useEffect(() => {
    if (paramUrl) {
      const normalized = normalizeWebUrl(paramUrl);
      setActiveUrl(normalized);
      setAddressInput(normalized);
    } else if (!activeUrl && webSources[0]?.url) {
      const normalized = normalizeWebUrl(webSources[0].url);
      setActiveUrl(normalized);
      setAddressInput(normalized);
    }
  }, [paramUrl, webSources]);

  useEffect(() => {
    const el = webviewRef.current;
    if (!el) return;

    const onStart = () => setLoading(true);
    const onStop = () => {
      setLoading(false);
      const current = el.getURL?.();
      if (current) setAddressInput(current);
    };
    const onTitle = (e: Event) => {
      const title = (e as unknown as { title?: string }).title;
      if (title) setPageTitle(title);
    };
    const onNavigate = (e: Event) => {
      const url = (e as unknown as { url?: string }).url;
      if (url) setAddressInput(url);
    };

    el.addEventListener('did-start-loading', onStart);
    el.addEventListener('did-stop-loading', onStop);
    el.addEventListener('page-title-updated', onTitle);
    el.addEventListener('did-navigate', onNavigate);
    el.addEventListener('did-navigate-in-page', onNavigate);

    return () => {
      el.removeEventListener('did-start-loading', onStart);
      el.removeEventListener('did-stop-loading', onStop);
      el.removeEventListener('page-title-updated', onTitle);
      el.removeEventListener('did-navigate', onNavigate);
      el.removeEventListener('did-navigate-in-page', onNavigate);
    };
  }, [activeUrl]);

  const handleGoAddress = (e: React.FormEvent) => {
    e.preventDefault();
    const target = normalizeWebUrl(addressInput);
    if (!target) return;
    setActiveUrl(target);
    setSearchParams({ url: target });
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[#121214]">
      {/* 内置浏览器控制栏 */}
      <div className="shrink-0 px-3 py-2 bg-[#16161b] border-b border-white/[0.07] flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1">
          <button
            onClick={() => {
              if (webviewRef.current?.canGoBack?.()) {
                webviewRef.current.goBack?.();
              } else {
                navigate(-1);
              }
            }}
            title="后退"
            className="w-8 h-8 rounded-lg hover:bg-white/[0.08] text-zinc-300 flex items-center justify-center"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <button
            onClick={() => webviewRef.current?.goForward?.()}
            title="前进"
            className="w-8 h-8 rounded-lg hover:bg-white/[0.08] text-zinc-300 flex items-center justify-center"
          >
            <ArrowRight className="w-4 h-4" />
          </button>
          <button
            onClick={() =>
              loading ? webviewRef.current?.stop?.() : webviewRef.current?.reload?.()
            }
            title={loading ? '停止加载' : '刷新'}
            className="w-8 h-8 rounded-lg hover:bg-white/[0.08] text-zinc-300 flex items-center justify-center"
          >
            {loading ? (
              <Square className="w-3.5 h-3.5 text-amber-400" />
            ) : (
              <RotateCw className="w-4 h-4" />
            )}
          </button>
        </div>

        {/* 地址栏 */}
        <form onSubmit={handleGoAddress} className="flex-1 min-w-[200px] flex items-center gap-2">
          <div className="flex-1 h-8 px-3 rounded-lg bg-white/[0.05] border border-white/[0.08] focus-within:border-sky-400/50 flex items-center gap-2">
            {loading ? (
              <Loader2 className="w-3.5 h-3.5 text-sky-400 animate-spin shrink-0" />
            ) : (
              <Globe className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
            )}
            <input
              type="text"
              value={addressInput}
              onChange={(e) => setAddressInput(e.target.value)}
              placeholder="输入任意网页地址回车浏览…"
              className="w-full bg-transparent text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            className="h-8 px-3 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 text-sky-200 text-xs font-medium shrink-0"
          >
            访问
          </button>
        </form>

        {/* 快速切换已配置的自定义源 */}
        {webSources.length > 0 && (
          <select
            value={
              webSources.find((s) => activeUrl.startsWith(normalizeWebUrl(s.url)))?.id || ''
            }
            onChange={(e) => {
              const target = webSources.find((s) => s.id === e.target.value);
              if (target) {
                const nextUrl = normalizeWebUrl(target.url);
                setActiveUrl(nextUrl);
                setAddressInput(nextUrl);
                setPageTitle(target.name);
                setSearchParams({ url: nextUrl, title: target.name });
              }
            }}
            className="h-8 px-2.5 rounded-lg bg-[#1d1d24] border border-white/[0.08] text-xs text-zinc-200 max-w-[180px]"
          >
            <option value="">切换自定义源…</option>
            {webSources.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* 网页主体（Electron 受控 WebView） */}
      {activeUrl ? (
        <div className="flex-1 relative min-h-0 bg-zinc-950">
          <webview
            ref={(el) => {
              webviewRef.current = el as ElectronWebViewElement | null;
            }}
            src={activeUrl}
            partition="persist:prism-webview"
            allowpopups
            className="w-full h-full"
          />
        </div>
      ) : (
        <div className="flex-1 flex flex-col items-center justify-center text-center px-6 gap-3">
          <div className="w-12 h-12 rounded-2xl bg-sky-500/15 text-sky-400 flex items-center justify-center">
            <Globe className="w-6 h-6" />
          </div>
          <div className="text-sm font-medium text-zinc-200">{pageTitle}</div>
          <p className="text-xs text-zinc-500 max-w-md leading-relaxed">
            在上方地址栏输入网址，或在「设置 → 片源池管理」添加你自己的自定义源后点击一键浏览，即可在内置浏览器中按常规网页打开与播放。
          </p>
        </div>
      )}
    </div>
  );
};
