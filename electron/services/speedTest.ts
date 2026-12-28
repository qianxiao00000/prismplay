import { fetchWithTimeout } from './sourceManager';

export interface RouteSpeedTarget {
  routeId: string;
  url: string;
}

export interface RouteSpeedResult {
  routeId: string;
  url: string;
  latencyMs: number | null;
  ok: boolean;
  status?: number;
}

async function testSingleUrl(target: RouteSpeedTarget, timeoutMs = 4500): Promise<RouteSpeedResult> {
  if (!target.url || !/^https?:\/\//i.test(target.url)) {
    return {
      routeId: target.routeId,
      url: target.url,
      latencyMs: null,
      ok: false,
    };
  }

  const start = performance.now();
  try {
    // 使用轻量 GET + Range 探测首包 TTFB，避免部分服务器拒绝 HEAD
    const res = await fetchWithTimeout(
      target.url,
      {
        method: 'GET',
        headers: {
          Range: 'bytes=0-1023',
        },
      },
      timeoutMs
    );
    const latencyMs = Math.max(1, Math.round(performance.now() - start));
    // 立刻中止响应体读取以节省流量
    try {
      await res.body?.cancel();
    } catch {
      // ignore
    }

    const ok = (res.status===200 || res.status===206) &&
      !/text\/html|application\/(json|problem\+json)/i.test(res.headers.get('content-type')||'') &&
      res.headers.get('content-length')!=='0';
    return {
      routeId: target.routeId,
      url: target.url,
      latencyMs: ok ? latencyMs : null,
      ok,
      status: res.status,
    };
  } catch {
    return {
      routeId: target.routeId,
      url: target.url,
      latencyMs: null,
      ok: false,
    };
  }
}

export async function testRoutesSpeed(targets: RouteSpeedTarget[]): Promise<RouteSpeedResult[]> {
  if (!targets.length) return [];
  const results = await Promise.all(targets.map((target) => testSingleUrl(target)));
  return results.sort((a, b) => {
    if (a.ok && !b.ok) return -1;
    if (!a.ok && b.ok) return 1;
    return (a.latencyMs ?? 999999) - (b.latencyMs ?? 999999);
  });
}
