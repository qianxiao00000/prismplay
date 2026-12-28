export const sites = [
  ['kanju.ai', '看剧 AI'],
  ['libvio.host', 'LIBVIO'],
  ['iiice.cn', '下次一定'],
  ['vidhub.tv', 'VidHub'],
  ['www.jianpian15.com', '荐片'],
  ['search.bilibili.com','哔哩哔哩'],
  ['www.1905.com','1905 电影网'],
  ['search.cctv.com','央视网'],
  ['yinghe.tv', '硬核指南'],
] as const;

export interface SiteEntry {
  title: string;
  url: string;
  providers: string[];
}
export interface DirectoryResult {
  entries: SiteEntry[];
  errors: string[];
}

export type SiteHit = {title:string;key:string;kind:'page'|'directory';category?:string;year?:string};
export type SiteResult = {host:string;label:string;hits:SiteHit[];entries?:SiteHit[];searchKey?:string;note:string;error?:string;ms:number};
