import { SourceConfig } from './storeService';
import { listWebDavDirectory } from './webdavScanner';

const DEFAULT_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36 PrismPlay/1.5';

export async function fetchWithTimeout(
  url: string,
  options: RequestInit = {},
  timeoutMs = 6000
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers: Record<string, string> = {
      'User-Agent': DEFAULT_UA,
      ...(options.headers as Record<string, string> | undefined),
    };
    return await fetch(url, {
      ...options,
      headers,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

class SourceManager {
  async testSource(
    source: SourceConfig
  ): Promise<{ ok: boolean; latencyMs: number; count: number; message: string }> {
    const start = performance.now();
    try {
      if (source.type === 'webdav') {
        const firstRoot = source.scanRoots?.[0];
        const entries = await listWebDavDirectory(source, firstRoot, 15000);
        const dirs = entries.filter((e) => e.isDir).length;
        const videos = entries.filter((e) => e.isVideo).length;
        const latencyMs = Math.round(performance.now() - start);
        return {
          ok: true,
          latencyMs,
          count: entries.length,
          message: `WebDAV 连接成功：发现 ${dirs} 个文件夹、${videos} 个视频`,
        };
      }

      const res = await fetchWithTimeout(source.url, { headers: source.headers }, 6000);
      const latencyMs = Math.round(performance.now() - start);
      if (!res.ok) {
        return {
          ok: false,
          latencyMs,
          count: 0,
          message: `HTTP ${res.status}`,
        };
      }
      return {
        ok: true,
        latencyMs,
        count: 1,
        message: '连接测试通过',
      };
    } catch (err) {
      const cause = (err as { cause?: { code?: string; message?: string } })?.cause;
      const detail =
        cause?.code || cause?.message || (err instanceof Error ? err.message : '片源连接失败');
      return {
        ok: false,
        latencyMs: Math.round(performance.now() - start),
        count: 0,
        message: detail,
      };
    }
  }

  /**
   * 后台静默预加载下一集 m3u8 首个分片或视频文件前 256KB，减少切集首帧耗时
   */
  async preloadNextEpisodeSegment(streamUrl: string): Promise<{ ok: boolean }> {
    try {
      const signal=AbortSignal.timeout(8000);
      let url=new URL(streamUrl);
      for(let depth=0;depth<3;depth++){
        if(!['http:','https:'].includes(url.protocol))return {ok:false};
        const response=await fetch(url,{signal,headers:{'User-Agent':DEFAULT_UA,Range:'bytes=0-262143'}});
        if(!response.ok || !response.body){
          await response.body?.cancel();
          return {ok:false};
        }
        const reader=response.body.getReader();
        const chunks:Buffer[]=[];
        let size=0;
        try{
          while(size<262144){
            const {done,value}=await reader.read();
            if(done)break;
            const bytes=Buffer.from(value.subarray(0,262144-size));
            chunks.push(bytes);
            size+=bytes.length;
          }
        }finally{await reader.cancel()}
        if(size===0)return {ok:false};
        const data=Buffer.concat(chunks);
        if(!data.subarray(0,16).toString().trimStart().startsWith('#EXTM3U')){
          return {ok:!response.headers.get('content-type')?.includes('text/html')};
        }
        const first=data.toString().split(/\r?\n/).map(s=>s.trim()).find(s=>s && !s.startsWith('#'));
        if(!first)return {ok:false};
        url=new URL(first,response.url);
      }
      return {ok:false};
    } catch {
      return { ok: false };
    }
  }
}

export const sourceManager = new SourceManager();
