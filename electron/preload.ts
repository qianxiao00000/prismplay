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
    getVersion: () => ipcRenderer.invoke('app:getVersion') as Promise<string>,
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
    exportBackup: () => ipcRenderer.invoke('store:exportBackup'),
    importBackup: () => ipcRenderer.invoke('store:importBackup'),
    exportSources: () => ipcRenderer.invoke('store:exportSources'),
    importSources: () => ipcRenderer.invoke('store:importSources'),
  },

  // 多源请求与并发聚合搜索
  sources: {
    fetchHome: () => ipcRenderer.invoke('sources:fetchHome'),
    search: (keyword: string, filterSourceIds?: string[]) =>
      ipcRenderer.invoke('sources:search', keyword, filterSourceIds),
    fetchDetail: (sourceId: string, vodId: string) =>
      ipcRenderer.invoke('sources:fetchDetail', sourceId, vodId),
    test: (source: unknown) => ipcRenderer.invoke('sources:test', source),
    batchCheck: (sources?: unknown[]) => ipcRenderer.invoke('sources:batchCheck', sources),
    parseCustomDetail: (sourceId: string, detailUrl: string) =>
      ipcRenderer.invoke('sources:parseCustomDetail', sourceId, detailUrl),
    preloadSegment: (url: string) => ipcRenderer.invoke('sources:preloadSegment', url),
  },

  // 线路并发测速
  speed: {
    testRoutes: (targets: Array<{ routeId: string; url: string }>) =>
      ipcRenderer.invoke('speed:testRoutes', targets),
  },

  // TMDB 元数据刮削
  tmdb: {
    scrape: (title: string, year?: string) => ipcRenderer.invoke('tmdb:scrape', title, year),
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

  // 自动更新
  updater: {
    check: () => ipcRenderer.invoke('updater:check'),
    getState: () => ipcRenderer.invoke('updater:getState'),
    quitAndInstall: () => ipcRenderer.invoke('updater:quitAndInstall'),
    onStatus: (cb: (state: unknown) => void) => {
      const listener = (_e: Electron.IpcRendererEvent, state: unknown) => cb(state);
      ipcRenderer.on('updater:status', listener);
      return () => ipcRenderer.removeListener('updater:status', listener);
    },
  },
};

contextBridge.exposeInMainWorld('prismApi', prismApi);
