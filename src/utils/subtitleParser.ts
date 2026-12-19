export interface SubtitleCue {
  start: number;
  end: number;
  text: string;
}

function parseTimestamp(raw: string): number {
  const clean = raw
    .trim()
    .replace(',', '.')
    .replace(/[^\d:.]/g, '');
  const parts = clean.split(':').map((p) => Number(p));
  if (parts.some((n) => Number.isNaN(n))) return 0;
  if (parts.length === 3) {
    return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  if (parts.length === 2) {
    return parts[0] * 60 + parts[1];
  }
  return parts[0] || 0;
}

function isAssDrawingText(raw: string): boolean {
  // 过滤 ASS 矢量绘图指令（如 {\p1}m 0 0 l 100 100），避免在画布上渲染出一堆坐标字母
  return /\{\\[^}]*p[1-9][^}]*\}/i.test(raw);
}

function stripTags(text: string): string {
  return text
    .replace(/\{\\[^}]*\}/g, '') // ASS 样式标签
    .replace(/<[^>]+>/g, '') // HTML/VTT 标签
    .replace(/\\N|\\n/g, '\n')
    .replace(/\\h/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .trim();
}

function parseSrtOrVtt(content: string): SubtitleCue[] {
  const normalized = content
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');

  const lines = normalized.split('\n');
  const cues: SubtitleCue[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i].trim();
    if (!line || line.toUpperCase().startsWith('WEBVTT') || line.startsWith('NOTE')) {
      i += 1;
      continue;
    }

    if (line.includes('-->')) {
      const [startRaw, endRawPart] = line.split('-->');
      const endRaw = (endRawPart || '').trim().split(/\s+/)[0];
      const start = parseTimestamp(startRaw);
      const end = parseTimestamp(endRaw);

      const textLines: string[] = [];
      i += 1;
      while (i < lines.length) {
        const nextLine = lines[i].trim();
        if (!nextLine) break;
        // 容错：某些非规范 SRT 缺少空行，直接紧跟下一条序号 + 时间轴
        if (
          /^\d+$/.test(nextLine) &&
          i + 1 < lines.length &&
          lines[i + 1].includes('-->')
        ) {
          break;
        }
        if (nextLine.includes('-->')) {
          break;
        }
        textLines.push(nextLine);
        i += 1;
      }

      const text = stripTags(textLines.join('\n'));
      if (text && end > start) {
        cues.push({ start, end, text });
      }
      continue;
    }

    i += 1;
  }

  return cues.sort((a, b) => a.start - b.start);
}

function parseAss(content: string): SubtitleCue[] {
  const lines = content.replace(/^\uFEFF/, '').split(/\r?\n/);
  const cues: SubtitleCue[] = [];

  // 解析 [Events] 中的 Format 行以自适应任意字段顺序（默认 Text 在第 10 列）
  let startCol = 1;
  let endCol = 2;
  let textCol = 9;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (/^Format\s*:/i.test(line)) {
      const cols = line
        .slice(line.indexOf(':') + 1)
        .split(',')
        .map((c) => c.trim().toLowerCase());
      const sIdx = cols.indexOf('start');
      const eIdx = cols.indexOf('end');
      const tIdx = cols.indexOf('text');
      if (sIdx >= 0 && eIdx >= 0 && tIdx >= 0) {
        startCol = sIdx;
        endCol = eIdx;
        textCol = tIdx;
      }
      continue;
    }

    if (!/^Dialogue\s*:/i.test(line)) continue;
    const body = line.slice(line.indexOf(':') + 1).trim();

    const fields: string[] = [];
    let startIdx = 0;
    let commas = 0;
    for (let i = 0; i < body.length && commas < textCol; i += 1) {
      if (body[i] === ',') {
        fields.push(body.slice(startIdx, i));
        startIdx = i + 1;
        commas += 1;
      }
    }
    fields.push(body.slice(startIdx));
    if (fields.length <= textCol) continue;

    const rawText = fields[textCol] || '';
    if (isAssDrawingText(rawText)) continue;

    const start = parseTimestamp(fields[startCol] || '');
    const end = parseTimestamp(fields[endCol] || '');
    const text = stripTags(rawText);
    if (text && end > start) {
      cues.push({ start, end, text });
    }
  }

  return cues.sort((a, b) => a.start - b.start);
}

export function parseSubtitleText(content: string, ext?: string): SubtitleCue[] {
  const lower = (ext || '').toLowerCase();
  if (
    lower === 'ass' ||
    lower === 'ssa' ||
    /\[Events\]/i.test(content) ||
    /^Dialogue\s*:/im.test(content)
  ) {
    return parseAss(content);
  }
  return parseSrtOrVtt(content);
}

export function getActiveSubtitleText(
  cues: SubtitleCue[],
  currentTimeSec: number,
  offsetSec = 0
): string {
  if (!cues.length) return '';
  const t = currentTimeSec - offsetSec;
  const active = cues.filter((c) => t >= c.start && t <= c.end);
  if (!active.length) return '';
  const deduped: string[] = [];
  for (const cue of active) {
    if (!deduped.includes(cue.text)) {
      deduped.push(cue.text);
    }
  }
  return deduped.join('\n');
}
