export interface SubtitleCue {
  start: number;
  end: number;
  text: string;
}

function parseTimestamp(raw: string): number {
  const clean = raw.trim().replace(',', '.');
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

function stripTags(text: string): string {
  return text
    .replace(/\{\\[^}]+\}/g, '') // ASS 样式标签
    .replace(/<[^>]+>/g, '') // HTML/VTT 标签
    .replace(/\\N|\\n/g, '\n')
    .trim();
}

function parseSrtOrVtt(content: string): SubtitleCue[] {
  const normalized = content.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const blocks = normalized.split(/\n{2,}/);
  const cues: SubtitleCue[] = [];

  for (const block of blocks) {
    const lines = block
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length < 2) continue;
    if (lines[0].toUpperCase().startsWith('WEBVTT') || lines[0].startsWith('NOTE')) continue;

    const timeLineIdx = lines.findIndex((l) => l.includes('-->'));
    if (timeLineIdx < 0) continue;

    const [startRaw, endRawPart] = lines[timeLineIdx].split('-->');
    const endRaw = (endRawPart || '').trim().split(/\s+/)[0];
    const start = parseTimestamp(startRaw);
    const end = parseTimestamp(endRaw);
    const text = stripTags(lines.slice(timeLineIdx + 1).join('\n'));

    if (text && end > start) {
      cues.push({ start, end, text });
    }
  }

  return cues.sort((a, b) => a.start - b.start);
}

function parseAss(content: string): SubtitleCue[] {
  const lines = content.replace(/^\uFEFF/, '').split(/\r?\n/);
  const cues: SubtitleCue[] = [];

  for (const line of lines) {
    if (!line.startsWith('Dialogue:')) continue;
    const body = line.slice('Dialogue:'.length).trim();
    // ASS Dialogue 固定前 9 个逗号后为 Text 字段
    const fields: string[] = [];
    let startIdx = 0;
    let commas = 0;
    for (let i = 0; i < body.length && commas < 9; i += 1) {
      if (body[i] === ',') {
        fields.push(body.slice(startIdx, i));
        startIdx = i + 1;
        commas += 1;
      }
    }
    fields.push(body.slice(startIdx));
    if (fields.length < 10) continue;

    const start = parseTimestamp(fields[1]);
    const end = parseTimestamp(fields[2]);
    const text = stripTags(fields[9]);
    if (text && end > start) {
      cues.push({ start, end, text });
    }
  }

  return cues.sort((a, b) => a.start - b.start);
}

export function parseSubtitleText(content: string, ext?: string): SubtitleCue[] {
  const lower = (ext || '').toLowerCase();
  if (lower === 'ass' || lower === 'ssa' || content.includes('[Events]')) {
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
  return active.map((c) => c.text).join('\n');
}
