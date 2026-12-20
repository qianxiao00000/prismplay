import { app } from 'electron';
import { ChildProcess, spawn } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export interface ProbedAudioTrack {
  audioIndex: number; // 0:a:<audioIndex>
  codec: string;
  language: string;
  title: string;
  channels: string;
  browserSupported: boolean;
}

export interface ProbedSubtitleTrack {
  subIndex: number; // 0:s:<subIndex>
  codec: string;
  language: string;
  title: string;
  textBased: boolean;
}

export interface MediaProbeResult {
  available: boolean;
  durationSec: number;
  videoCodec: string;
  needsAudioTranscode: boolean;
  audioTracks: ProbedAudioTrack[];
  subtitleTracks: ProbedSubtitleTrack[];
}

const BROWSER_AUDIO_CODECS = new Set(['aac', 'mp3', 'opus', 'vorbis', 'flac', 'mp4a']);
const TEXT_SUB_CODECS = new Set([
  'subrip',
  'srt',
  'ass',
  'ssa',
  'webvtt',
  'mov_text',
  'text',
  'utf8',
]);

const LANG_LABEL_MAP: Record<string, string> = {
  chi: '中文',
  zho: '中文',
  zh: '中文',
  chs: '简体中文',
  cht: '繁体中文',
  eng: '英语',
  en: '英语',
  jpn: '日语',
  ja: '日语',
  kor: '韩语',
  ko: '韩语',
  yue: '粤语',
  fra: '法语',
  deu: '德语',
  spa: '西班牙语',
  und: '默认',
};

function formatLang(code: string): string {
  const lower = (code || '').toLowerCase();
  return LANG_LABEL_MAP[lower] || (lower ? lower.toUpperCase() : '默认');
}

export function getFfmpegPath(): string | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const rawPath: string | null = require('ffmpeg-static');
    if (!rawPath) return null;
    const unpacked = rawPath.replace('app.asar', 'app.asar.unpacked');
    if (fs.existsSync(unpacked)) return unpacked;
    if (fs.existsSync(rawPath)) return rawPath;
    return null;
  } catch {
    return null;
  }
}

function parseDurationSec(stderr: string): number {
  const m = stderr.match(/Duration:\s*(\d{2}):(\d{2}):(\d{2}(?:\.\d+)?)/);
  if (!m) return 0;
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
}

function parseFfmpegProbeOutput(stderr: string): MediaProbeResult {
  const durationSec = parseDurationSec(stderr);
  const lines = stderr.split(/\r?\n/);

  let videoCodec = '';
  const audioTracks: ProbedAudioTrack[] = [];
  const subtitleTracks: ProbedSubtitleTrack[] = [];

  let currentTarget: ProbedAudioTrack | ProbedSubtitleTrack | null = null;
  let audioIdx = 0;
  let subIdx = 0;

  for (const line of lines) {
    const streamMatch = line.match(
      /^\s*Stream #\d+:\d+(?:\[0x[0-9a-f]+\])?(?:\(([^)]+)\))?:\s*(Video|Audio|Subtitle):\s*([a-zA-Z0-9_+-]+)(.*)$/i
    );
    if (streamMatch) {
      const lang = (streamMatch[1] || 'und').trim();
      const kind = streamMatch[2].toLowerCase();
      const codec = streamMatch[3].toLowerCase();
      const rest = streamMatch[4] || '';

      if (kind === 'video') {
        if (!videoCodec) videoCodec = codec;
        currentTarget = null;
      } else if (kind === 'audio') {
        const chMatch = rest.match(/\b(7\.1|5\.1|stereo|mono|quad)\b/i);
        const track: ProbedAudioTrack = {
          audioIndex: audioIdx++,
          codec,
          language: lang,
          title: `${formatLang(lang)} · ${codec.toUpperCase()}${chMatch ? ` ${chMatch[1]}` : ''}`,
          channels: chMatch ? chMatch[1] : '',
          browserSupported: BROWSER_AUDIO_CODECS.has(codec),
        };
        audioTracks.push(track);
        currentTarget = track;
      } else if (kind === 'subtitle') {
        const track: ProbedSubtitleTrack = {
          subIndex: subIdx++,
          codec,
          language: lang,
          title: `${formatLang(lang)} (${codec.toUpperCase()})`,
          textBased: TEXT_SUB_CODECS.has(codec),
        };
        subtitleTracks.push(track);
        currentTarget = track;
      }
      continue;
    }

    // 读取 Stream 下方的 Metadata title（如「国语配音」「简中特效」）
    if (currentTarget) {
      const titleMatch = line.match(/^\s+title\s*:\s*(.+)$/i);
      if (titleMatch && titleMatch[1].trim()) {
        const metaTitle = titleMatch[1].trim();
        if ('audioIndex' in currentTarget) {
          currentTarget.title = `${metaTitle} (${currentTarget.codec.toUpperCase()})`;
        } else {
          currentTarget.title = metaTitle;
        }
      } else if (/^\s*Stream #|^\s*Chapter #|^\s*Output #/i.test(line)) {
        currentTarget = null;
      }
    }
  }

  const firstAudio = audioTracks[0];
  const needsAudioTranscode = Boolean(firstAudio && !firstAudio.browserSupported);

  return {
    available: true,
    durationSec,
    videoCodec,
    needsAudioTranscode,
    audioTracks,
    subtitleTracks,
  };
}

class FfmpegService {
  private probeCache = new Map<string, { result: MediaProbeResult; ts: number }>();

  isAvailable(): boolean {
    return Boolean(getFfmpegPath());
  }

  async probeMedia(inputUrl: string, timeoutMs = 12000): Promise<MediaProbeResult> {
    const cached = this.probeCache.get(inputUrl);
    if (cached && Date.now() - cached.ts < 10 * 60 * 1000) {
      return cached.result;
    }

    const ffmpegPath = getFfmpegPath();
    if (!ffmpegPath) {
      return {
        available: false,
        durationSec: 0,
        videoCodec: '',
        needsAudioTranscode: false,
        audioTracks: [],
        subtitleTracks: [],
      };
    }

    return new Promise((resolve) => {
      let stderr = '';
      const child = spawn(
        ffmpegPath,
        [
          '-hide_banner',
          '-analyzeduration',
          '1500000',
          '-probesize',
          '1500000',
          '-i',
          inputUrl,
        ],
        { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] }
      );

      const timer = setTimeout(() => {
        try {
          child.kill();
        } catch {
          // ignore
        }
      }, timeoutMs);

      child.stderr.on('data', (chunk: Buffer) => {
        stderr += chunk.toString('utf-8');
      });

      child.on('close', () => {
        clearTimeout(timer);
        const result = parseFfmpegProbeOutput(stderr);
        this.probeCache.set(inputUrl, { result, ts: Date.now() });
        resolve(result);
      });

      child.on('error', () => {
        clearTimeout(timer);
        resolve({
          available: false,
          durationSec: 0,
          videoCodec: '',
          needsAudioTranscode: false,
          audioTracks: [],
          subtitleTracks: [],
        });
      });
    });
  }

  /**
   * 视频无损直通 (-c:v copy) + 指定音轨实时转码 AAC (-c:a aac)
   * - 使用 -noaccurate_seek 确保视频拷贝与音频重编码严格从同一关键帧起点开始，彻底杜绝 seek 后音画差几秒
   * - 启用 -flush_packets 1 + -frag_duration 1000000，每 1 秒即刻吐出分片，无需等满整个大 GOP 才出首帧
   */
  spawnRemuxAacStream(
    inputUrl: string,
    startSec = 0,
    audioIndex = 0
  ): ChildProcess | null {
    const ffmpegPath = getFfmpegPath();
    if (!ffmpegPath) return null;

    const args: string[] = [
      '-hide_banner',
      '-loglevel',
      'error',
      '-probesize',
      '500000',
      '-analyzeduration',
      '500000',
      '-fflags',
      '+genpts+discardcorrupt',
    ];

    if (startSec > 0.5) {
      // 关键：在 -i 之前同时指定 -noaccurate_seek，使音频与 -c:v copy 的视频严格对齐在同一关键帧，防止音画偏移
      args.push('-noaccurate_seek', '-ss', startSec.toFixed(2));
    }

    if (/^https?:\/\//i.test(inputUrl)) {
      args.push('-reconnect', '1', '-reconnect_streamed', '1', '-reconnect_delay_max', '3');
    }

    args.push(
      '-i',
      inputUrl,
      '-map',
      '0:v:0',
      '-map',
      `0:a:${Math.max(0, audioIndex)}?`,
      '-c:v',
      'copy',
      '-c:a',
      'aac',
      '-b:a',
      '192k',
      '-ac',
      '2',
      '-af',
      'aresample=async=1:min_hard_comp=0.100000:first_pts=0',
      '-avoid_negative_ts',
      'make_zero',
      '-muxdelay',
      '0',
      '-muxpreload',
      '0',
      '-flush_packets',
      '1',
      '-frag_duration',
      '1000000',
      '-movflags',
      'frag_keyframe+empty_moov+default_base_moof',
      '-f',
      'mp4',
      'pipe:1'
    );

    return spawn(ffmpegPath, args, {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  }

  /**
   * 抽取 MKV 内封文本字幕（SRT/ASS/WebVTT）为 UTF-8 SRT 并缓存到本地
   */
  async extractEmbeddedSubtitle(
    inputUrl: string,
    subIndex: number,
    cacheSeed: string
  ): Promise<{ ok: boolean; content?: string; cachedPath?: string; message?: string }> {
    const ffmpegPath = getFfmpegPath();
    if (!ffmpegPath) {
      return { ok: false, message: '未找到内置 FFmpeg 组件' };
    }

    const cacheDir = path.join(app.getPath('userData'), 'subtitle-cache');
    fs.mkdirSync(cacheDir, { recursive: true });
    const hash = crypto
      .createHash('sha1')
      .update(`embedded::${cacheSeed}::sub_${subIndex}`)
      .digest('hex');
    const cachedPath = path.join(cacheDir, `${hash}.srt`);

    if (fs.existsSync(cachedPath)) {
      const content = fs.readFileSync(cachedPath, 'utf-8');
      if (content.trim().length > 0) {
        return { ok: true, content, cachedPath };
      }
    }

    return new Promise((resolve) => {
      const args = [
        '-hide_banner',
        '-loglevel',
        'error',
        '-i',
        inputUrl,
        '-map',
        `0:s:${Math.max(0, subIndex)}`,
        '-f',
        'srt',
        'pipe:1',
      ];

      const child = spawn(ffmpegPath, args, {
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });

      const chunks: Buffer[] = [];
      let errText = '';
      const timer = setTimeout(() => {
        try {
          child.kill();
        } catch {
          // ignore
        }
      }, 35000);

      child.stdout.on('data', (c: Buffer) => chunks.push(c));
      child.stderr.on('data', (c: Buffer) => {
        errText += c.toString('utf-8');
      });

      child.on('close', (code) => {
        clearTimeout(timer);
        const content = Buffer.concat(chunks).toString('utf-8').trim();
        if (content.length > 0) {
          fs.writeFileSync(cachedPath, content, 'utf-8');
          resolve({ ok: true, content, cachedPath });
        } else {
          resolve({
            ok: false,
            message: errText.trim() || `未能抽取内封字幕（退出码 ${code}）`,
          });
        }
      });

      child.on('error', (err) => {
        clearTimeout(timer);
        resolve({ ok: false, message: err.message });
      });
    });
  }
}

export const ffmpegService = new FfmpegService();
