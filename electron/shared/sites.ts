export const sites = [
  ['kanju.ai', '看剧 AI'],
  ['libvio.host', 'LIBVIO'],
  ['iiice.cn', '下次一定'],
  ['vidhub.tv', 'VidHub'],
  ['www.jianoian.tv', 'jianoian.tv'],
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

export type SiteHit = {title:string;key:string;kind:'page'|'directory';year?:string};
export type SiteResult = {host:string;label:string;hits:SiteHit[];note:string;error?:string;ms:number};
