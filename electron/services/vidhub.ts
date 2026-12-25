const origin = 'https://vidhub2.top';
export function vidHubUrl(key: string) {
  if (key === 'vidhub.tv') return origin + '/';
  if (/^vidhub:\d{1,12}$/.test(key)) return origin + '/voddetail/' + key.slice(7) + '.html';
  if (key.startsWith('vidhub-search:')) {
    const term = key.slice(14).trim();
    if (term) return origin + '/vodsearch/-------------.html?' + new URLSearchParams({ wd: term.slice(0,150) });
  }
  return '';
}

export function parseVidHub(html: string) {
  const titles = new Map<string, {id:string; title:string; category:string; poster:string}>();
  let category = '推荐';
  for (const match of html.matchAll(/<h2[^>]*>[\s\S]{1,250}?<\/h2>|<a\s[^>]{1,1000}>/gi)) {
    const tag = match[0];
    if (tag.startsWith('<h2')) {
      category = tag.replace(/<[^>]+>/g,'').split('•')[0].trim() || '推荐';
      continue;
    }
    const id = tag.match(/\shref="\/voddetail\/(\d{1,12})\.html"/)?.[1];
    const title = tag.match(/\stitle="([^"]{1,150})"/)?.[1].trim();
    if (!id || !title || titles.get(id)?.poster) continue;
    const start = match.index! + tag.length;
    const poster = html.slice(start,start+800).match(/^\s*(?:<i[^>]*><\/i>)?\s*<\/a>\s*<img[^>]*data-src="(https:\/\/[^"]+)"/)?.[1] || '';
    titles.set(id, {id,title:title.replace(/&amp;/g, '&').replace(/&quot;/g, '"'),category,poster});
  }
  return Array.from(titles.values());
}

let cache: ReturnType<typeof parseVidHub> = [];
let expires = 0;
let pending: Promise<typeof cache> | undefined;
export function vidHubTitles(request: typeof fetch = fetch) {
  if (Date.now() < expires) return Promise.resolve(cache);
  return pending ??= request(origin, { signal: AbortSignal.timeout(10000), redirect: 'error' })
    .then(async response => {
      if (!response.ok) throw new Error('HTTP ' + response.status);
      const titles = parseVidHub(await response.text());
      if (!titles.length) throw new Error('未识别首页片单');
      expires = Date.now() + 15 * 60_000;
      return cache = titles;
    }).finally(() => { pending = undefined; });
}
