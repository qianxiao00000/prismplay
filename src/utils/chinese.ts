import * as OpenCC from 'opencc-js/t2cn';

let converter: ((text: string) => string) | null = null;

function getToSimplified(): (text: string) => string {
  if (!converter) {
    try {
      converter = OpenCC.Converter({ from: 't', to: 'cn' });
    } catch {
      converter = (t: string) => t;
    }
  }
  return converter;
}

export function normalizeChinese(text: string): string {
  return getToSimplified()(text || '')
    .toLowerCase()
    .replace(/[\s\-_·:：,，.。!！?？()（）【】[\]《》'"]+/g, '')
    .trim();
}

export function fuzzyMatchChinese(target: string, keyword: string): boolean {
  const normKey = normalizeChinese(keyword);
  if (!normKey) return true;
  return normalizeChinese(target).includes(normKey);
}
