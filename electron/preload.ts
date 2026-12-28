import { contextBridge, ipcRenderer } from 'electron';

const prismApi = {
  // 窗口控制与迷你置顶窗
  window: {
    minimize: () => ipcRenderer.invoke('window:minimize'),
    toggleMaximize: () => ipcRenderer.invoke('window:toggleMaximize') as Promise<boolean>,
    isMaximized: () => ipcRenderer.invoke('window:isMaximized') as Promise<boolean>,
    close: () => ipcRenderer.invoke('window:close'),
    toggleMiniMode: (enable?: boolean) =>
      ipcRenderer.invoke('window:toggleMiniMode', enable) as Promise<boolean>,
    getMiniMode: () => ipcRenderer.invoke('window:getMiniMode') as Promise<boolean>,
    setFullScreen: (flag: boolean) =>
      ipcRenderer.invoke('window:setFullScreen', flag) as Promise<boolean>,
    toggleFullScreen: () => ipcRenderer.invoke('window:toggleFullScreen') as Promise<boolean>,
    isFullScreen: () => ipcRenderer.invoke('window:isFullScreen') as Promise<boolean>,
    fitVideoAspect: (aspectRatio: number) =>
      ipcRenderer.invoke('window:fitVideoAspect', aspectRatio) as Promise<boolean>,
    onFullScreenChanged: (cb: (isFull: boolean) => void) => {
      const listener = (_e: Electron.IpcRendererEvent, val: boolean) => cb(val);
      ipcRenderer.on('window:fullScreenChanged', listener);
      return () => ipcRenderer.removeListener('window:fullScreenChanged', listener);
    },
    onMaximizedChanged: (cb: (isMax: boolean) => void) => {
      const listener = (_e: Electron.IpcRendererEvent, val: boolean) => cb(val);
      ipcRenderer.on('window:maximizedChanged', listener);
      return () => ipcRenderer.removeListener('window:maximizedChanged', listener);
    },
    onMiniModeChanged: (cb: (isMini: boolean) => void) => {
      const listener = (_e: Electron.IpcRendererEvent, val: boolean) => cb(val);
      ipcRenderer.on('window:miniModeChanged', listener);
      return () => ipcRenderer.removeListener('window:miniModeChanged', listener);
    },
    onBossKey: (cb: () => void) => {
      const listener = () => cb();
      ipcRenderer.on('window:bossKeyTriggered', listener);
      return () => ipcRenderer.removeListener('window:bossKeyTriggered', listener);
    },
  },

  // 防休眠锁
  power: {
    setBlocker: (active: boolean) =>
      ipcRenderer.invoke('power:setBlocker', active) as Promise<boolean>,
  },

  // 应用信息
  app: {
    diagnose: () => ipcRenderer.invoke('app:diagnose'),
    getVersion: () => ipcRenderer.invoke('app:getVersion') as Promise<string>,
    openSite: (target: string) => ipcRenderer.invoke('app:openSite', target),
    runtimeReport:()=>ipcRenderer.invoke('app:runtimeReport'),
    servers:()=>ipcRenderer.invoke('servers:list'),
    connectServer:(kind:string,address:string,token:string)=>ipcRenderer.invoke('servers:connect',kind,address,token),
    disconnectServer:(id:string)=>ipcRenderer.invoke('servers:disconnect',id),
    searchSite:(host:string,term:string,refresh:boolean)=>ipcRenderer.invoke('app:searchSite',host,term,refresh),
    vidHubTitles: () => ipcRenderer.invoke('app:vidHubTitles'),
    directory: (refresh: boolean) => ipcRenderer.invoke('app:directory', refresh),
    getDataDir: () => ipcRenderer.invoke('app:getDataDir') as Promise<string>,
  },

  // 本地持久化（electron-store）
  store: {
    getAll: () => ipcRenderer.invoke('store:getAll'),
    getSettings: () => ipcRenderer.invoke('store:getSettings'),
    updateSettings: (patch: Record<string, unknown>) =>
      ipcRenderer.invoke('store:updateSettings', patch),
    saveSources: (sources: unknown[]) => ipcRenderer.invoke('store:saveSources', sources),
    addSearchHistory: (keyword: string) =>
      ipcRenderer.invoke('store:addSearchHistory', keyword) as Promise<string[]>,
    clearSearchHistory: () =>
      ipcRenderer.invoke('store:clearSearchHistory') as Promise<string[]>,
    upsertHistory: (item: unknown) => ipcRenderer.invoke('store:upsertHistory', item),
    removeHistory: (mediaKey: string) => ipcRenderer.invoke('store:removeHistory', mediaKey),
    clearHistory: () => ipcRenderer.invoke('store:clearHistory'),
    toggleFavorite: (item: unknown) => ipcRenderer.invoke('store:toggleFavorite', item),
    removeFavorite: (mediaKey: string) => ipcRenderer.invoke('store:removeFavorite', mediaKey),
    clearFavorites: () => ipcRenderer.invoke('store:clearFavorites'),
    getMediaPref: (mediaKey: string) => ipcRenderer.invoke('store:getMediaPref', mediaKey),
    saveMediaPref: (pref: unknown) => ipcRenderer.invoke('store:saveMediaPref', pref),
    exportBackup: (options?: { sanitize?: boolean }) =>
      ipcRenderer.invoke('store:exportBackup', options),
    importBackup: () => ipcRenderer.invoke('store:importBackup'),
    exportSources: () => ipcRenderer.invoke('store:exportSources'),
    importSources: () => ipcRenderer.invoke('store:importSources'),
  },

  // 数据源测通与分片预加载
  sources: {
    feeds: (q: string, id?: string) => ipcRenderer.invoke('sources:feeds', q, id),
    test: (source: unknown) => ipcRenderer.invoke('sources:test', source),
    preloadSegment: (url: string) => ipcRenderer.invoke('sources:preloadSegment', url),
  },

  // 本地化腾讯文档影视资源库 + 全盘搜索（quanpan.xyz）
  resources: {
    getCatalog: () => ipcRenderer.invoke('resources:getCatalog'),
    getSyncProgress: () => ipcRenderer.invoke('resources:getSyncProgress'),
    sync: (customUrl?: string) => ipcRenderer.invoke('resources:sync', customUrl),
    searchOnline: (
      keyword: string,
      options?: { providers?: string[]; videoOnly?: boolean; refresh?: boolean }
    ) => ipcRenderer.invoke('resources:searchOnline', keyword, options),
    onSyncProgress: (cb: (progress: unknown) => void) => {
      const listener = (_e: Electron.IpcRendererEvent, progress: unknown) => cb(progress);
      ipcRenderer.on('resources:syncProgress', listener);
      return () => ipcRenderer.removeListener('resources:syncProgress', listener);
    },
  },

  // 夸克 / 百度网盘原生授权、一键导入与夸克极速流
  cloud: {
    getAccountStatuses: () => ipcRenderer.invoke('cloud:getAccountStatuses'),
    login: (provider: 'quark' | 'baidu') => ipcRenderer.invoke('cloud:login', provider),
    logout: (provider: 'quark' | 'baidu') => ipcRenderer.invoke('cloud:logout', provider),
    listFolders: (provider: 'quark' | 'baidu', parentIdOrPath?: string) =>
      ipcRenderer.invoke('cloud:listFolders', provider, parentIdOrPath),
    inspectShare: (provider: 'quark' | 'baidu', shareUrl: string, passcode?: string) =>
      ipcRenderer.invoke('cloud:inspectShare', provider, shareUrl, passcode),
    transfer: (req: unknown) => ipcRenderer.invoke('cloud:transfer', req),
    getQuarkFastStream: (rawUrlOrFilePath: string) =>
      ipcRenderer.invoke('cloud:getQuarkFastStream', rawUrlOrFilePath),
  },

  // 线路并发测速
  speed: {
    testRoutes: (targets: Array<{ routeId: string; url: string }>) =>
      ipcRenderer.invoke('speed:testRoutes', targets),
  },

  // TMDB 元数据刮削与手动重匹配
  tmdb: {
    test: () => ipcRenderer.invoke('tmdb:test'),
    scrape: (title: string, year?: string) => ipcRenderer.invoke('tmdb:scrape', title, year),
    search: (query: string, preferredType?: 'movie' | 'tv') =>
      ipcRenderer.invoke('tmdb:search', query, preferredType),
    getDetail: (mediaType: 'movie' | 'tv', tmdbId: number, seasons?: number[]) =>
      ipcRenderer.invoke('tmdb:getDetail', mediaType, tmdbId, seasons),
  },

  // 本地持久化媒体库与 WebDAV 递归扫描
  library: {
    getItems: () => ipcRenderer.invoke('library:getItems'),
    getItem: (itemId: string) => ipcRenderer.invoke('library:getItem', itemId),
    scan: (options?: { sourceId?: string; forceFull?: boolean }) =>
      ipcRenderer.invoke('library:scan', options),
    scanTargeted: (options: {
      provider?: 'quark' | 'baidu';
      targetDirPath?: string;
      expectedTitle?: string;
    }) => ipcRenderer.invoke('library:scanTargeted', options),
    getScanProgress: () => ipcRenderer.invoke('library:getScanProgress'),
    rematchTmdb: (itemId: string, mediaType: 'movie' | 'tv', tmdbId: number) =>
      ipcRenderer.invoke('library:rematchTmdb', itemId, mediaType, tmdbId),
    rescrapeUnmatched: () => ipcRenderer.invoke('library:rescrapeUnmatched'),
    rescrapeItems: (itemIds: string[]) => ipcRenderer.invoke('library:rescrapeItems', itemIds),
    renameItem: (itemId: string, newTitle: string) =>
      ipcRenderer.invoke('library:renameItem', itemId, newTitle),
    removeItem: (itemId: string) => ipcRenderer.invoke('library:removeItem', itemId),
    removeItems: (itemIds: string[]) => ipcRenderer.invoke('library:removeItems', itemIds),
    setWatched: (itemIds: string[], watched: boolean) =>
      ipcRenderer.invoke('library:setWatched', itemIds, watched),
    scanLocalFolders: () => ipcRenderer.invoke('library:scanLocalFolders'),
    removeSource: (sourceId: string) => ipcRenderer.invoke('library:removeSource', sourceId),
    clear: () => ipcRenderer.invoke('library:clear'),
    onScanProgress: (cb: (progress: unknown) => void) => {
      const listener = (_e: Electron.IpcRendererEvent, progress: unknown) => cb(progress);
      ipcRenderer.on('library:scanProgress', listener);
      return () => ipcRenderer.removeListener('library:scanProgress', listener);
    },
    onLibraryUpdated: (cb: () => void) => {
      const listener = () => cb();
      ipcRenderer.on('library:updated', listener);
      return () => ipcRenderer.removeListener('library:updated', listener);
    },
  },

  // WebDAV 原始目录浏览、302 无 Auth 泄露代理与字幕缓存转码
  webdav: {
    listDir: (sourceId: string, dirPathOrUrl?: string) =>
      ipcRenderer.invoke('webdav:listDir', sourceId, dirPathOrUrl),
    getPlayUrl: (sourceId: string, rawUrl: string) =>
      ipcRenderer.invoke('webdav:getPlayUrl', sourceId, rawUrl),
    warmUp: (sourceId: string, rawUrl: string) =>
      ipcRenderer.invoke('webdav:warmUp', sourceId, rawUrl),
    fetchSubtitle: (
      sourceId: string,
      subtitleUrl: string,
      name: string,
      ext: string,
      forceRefresh?: boolean
    ) => ipcRenderer.invoke('webdav:fetchSubtitle', sourceId, subtitleUrl, name, ext, forceRefresh),
    discoverSubtitles: (sourceId: string, videoRawUrl: string) =>
      ipcRenderer.invoke('webdav:discoverSubtitles', sourceId, videoRawUrl),
    getProxyStats: () => ipcRenderer.invoke('webdav:getProxyStats'),
  },

  // 截图与本地文件
  media: {
    saveScreenshot: (title: string, dataUrl: string) =>
      ipcRenderer.invoke('media:saveScreenshot', title, dataUrl),
    pickLocalVideo: () => ipcRenderer.invoke('media:pickLocalVideo') as Promise<string | null>,
    pickLocalSubtitle: () => ipcRenderer.invoke('media:pickLocalSubtitle'),
    readSubtitleFile: (filePath: string) =>
      ipcRenderer.invoke('media:readSubtitleFile', filePath),
    pickDirectory: (title: string) =>
      ipcRenderer.invoke('media:pickDirectory', title) as Promise<string | null>,
    openPath: (targetPath: string) => ipcRenderer.invoke('media:openPath', targetPath),
  },

  // 局域网 DLNA 投屏
  dlna: {
    discover: () => ipcRenderer.invoke('dlna:discover'),
    cast: (deviceId: string, url: string, title: string) =>
      ipcRenderer.invoke('dlna:cast', deviceId, url, title),
    stop: (deviceId: string) => ipcRenderer.invoke('dlna:stop', deviceId),
  },

  // 离线缓存
  cache: {
    list: () => ipcRenderer.invoke('cache:list'),
    start: (payload: { title: string; episodeTitle: string; url: string }) =>
      ipcRenderer.invoke('cache:start', payload),
    cancel: (id: string) => ipcRenderer.invoke('cache:cancel', id),
    remove: (id: string) => ipcRenderer.invoke('cache:remove', id),
    clear: () => ipcRenderer.invoke('cache:clear'),
    onProgress: (cb: (item: unknown) => void) => {
      const listener = (_e: Electron.IpcRendererEvent, item: unknown) => cb(item);
      ipcRenderer.on('cache:progress', listener);
      return () => ipcRenderer.removeListener('cache:progress', listener);
    },
  },

  // 本机 Alist 无黑框静默托管
  alist: {
    getStatus: () => ipcRenderer.invoke('alist:getStatus'),
    start: (exePath?: string) => ipcRenderer.invoke('alist:start', exePath),
    stop: () => ipcRenderer.invoke('alist:stop'),
    pickExe: () => ipcRenderer.invoke('alist:pickExe') as Promise<string | null>,
    onStatus: (cb: (status: unknown) => void) => {
      const listener = (_e: Electron.IpcRendererEvent, status: unknown) => cb(status);
      ipcRenderer.on('alist:status', listener);
      return () => ipcRenderer.removeListener('alist:status', listener);
    },
  },

  // 外部播放器（PotPlayer / MPV / VLC）
  cinema: {
    bounds:(rect:number[])=>ipcRenderer.send('cinema:bounds',rect),
    onStatus: (cb:(status:import('./shared/types').CinemaStatus)=>void) => {
      const listener=(_event:Electron.IpcRendererEvent,status:Parameters<typeof cb>[0])=>cb(status);
      ipcRenderer.on('cinema:status',listener);
      return ()=>ipcRenderer.removeListener('cinema:status',listener);
    },
    play: (url:string,title:string,start:number,volume?:number,style?:string) => ipcRenderer.invoke('cinema:play',url,title,start,volume,style),
    control: (action:string) => ipcRenderer.invoke('cinema:control',action),
    close: () => ipcRenderer.invoke('cinema:close')
  },
  externalPlayer: {
    detect: () => ipcRenderer.invoke('player:detectExternal'),
    pick: () => ipcRenderer.invoke('player:pickExternal') as Promise<string | null>,
    launch: (payload: {
      streamUrl: string;
      title?: string;
      subtitlePath?: string;
      exePath?: string;
    }) => ipcRenderer.invoke('player:launchExternal', payload),
  },

  // 本机代理端口自动探测
  proxy: {
    detect: () => ipcRenderer.invoke('proxy:detect'),
  },

  // 云端在线字幕搜索与自动转码挂载
  subtitles: {
    searchOnline: (query: string) => ipcRenderer.invoke('subtitles:searchOnline', query),
    downloadOnline: (downloadUrl: string, name: string, ext: string) =>
      ipcRenderer.invoke('subtitles:downloadOnline', downloadUrl, name, ext),
  },

  // 内置 FFmpeg 音轨探测、无损视频+AAC实时转码与 MKV 内封字幕抽取
  ffmpeg: {
    getCachedProbe: (sourceId: string, rawUrl: string) =>
      ipcRenderer.invoke('ffmpeg:getCachedProbe', sourceId, rawUrl),
    probe: (sourceId: string, rawUrl: string) =>
      ipcRenderer.invoke('ffmpeg:probe', sourceId, rawUrl),
    getTranscodeUrl: (
      sourceId: string,
      rawUrl: string,
      startSec?: number,
      audioIndex?: number
    ) => ipcRenderer.invoke('ffmpeg:getTranscodeUrl', sourceId, rawUrl, startSec, audioIndex),
    extractSubtitle: (sourceId: string, rawUrl: string, subIndex: number) =>
      ipcRenderer.invoke('ffmpeg:extractSubtitle', sourceId, rawUrl, subIndex),
  },

  // 自动更新
  updater: {
    check: () => ipcRenderer.invoke('updater:check'),
    download: () => ipcRenderer.invoke('updater:download'),
    getState: () => ipcRenderer.invoke('updater:getState'),
    openReleases: (url?: string) => ipcRenderer.invoke('updater:openReleases', url),
    quitAndInstall: () => ipcRenderer.invoke('updater:quitAndInstall'),
    onStatus: (cb: (state: unknown) => void) => {
      const listener = (_e: Electron.IpcRendererEvent, state: unknown) => cb(state);
      ipcRenderer.on('updater:status', listener);
      return () => ipcRenderer.removeListener('updater:status', listener);
    },
  },
};

contextBridge.exposeInMainWorld('prismApi', prismApi);
