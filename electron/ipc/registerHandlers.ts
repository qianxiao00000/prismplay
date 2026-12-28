import {stat as statFile,statfs} from 'node:fs/promises';
import {join as joinPath} from 'node:path';
import { app, BrowserWindow, clipboard, ipcMain, Menu, session } from 'electron';
import { sites } from '../shared/sites';
import { knownSite, loadDirectory } from '../services/siteDirectory';
import { searchSite,resolveSiteHit,siteTransport } from '../services/siteSearch';
import {catalogTarget} from '../services/publicCatalog';
import { refreshVidHub, vidHubTitles, vidHubUrl } from '../services/vidhub';
import {
  AppSettings,
  FavoriteItem,
  HistoryItem,
  MediaPreference,
  SourceConfig,
  storeService,
} from '../services/storeService';
import { sourceManager } from '../services/sourceManager';
import { playCinema, closeCinema, controlCinema, setCinemaBounds } from '../services/cinema';
import { net } from 'electron';
import { mediaServers } from '../services/mediaServers';
import { readFeed } from '../services/subscriptions';
import { RouteSpeedTarget, testRoutesSpeed } from '../services/speedTest';
import { tencentSheetService } from '../services/tencentSheetService';
import { cloudTransferService } from '../services/cloudTransferService';
import { quanpanSearchService } from '../services/quanpanSearchService';
import { onlineSubtitleService } from '../services/onlineSubtitleService';
import { scanLocalMediaFolders } from '../services/localFolderScanner';
import type { CloudProvider, CloudTransferRequest } from '../shared/types';
import {
  fetchTmdbDetailById,
  scrapeTmdbMetadata,
  searchTmdbCandidates,
  testTmdbConnection,
} from '../services/tmdbService';
import {
  detectInstalledPlayers,
  launchExternalPlayer,
  pickExternalPlayerExe,
} from '../services/externalPlayerService';
import { libraryStoreService } from '../services/libraryStoreService';
import {
  discoverWebDavSubtitlesForVideo,
  listWebDavDirectory,
  webdavScanner,
} from '../services/webdavScanner';
import { webdavProxyService } from '../services/webdavProxyService';
import { alistManager } from '../services/alistManager';
import { ffmpegService } from '../services/ffmpegService';
import { applyElectronProxy, detectLocalProxies } from '../services/proxyService';
import { dlnaService } from '../services/dlnaService';
import { cacheService } from '../services/cacheService';
import {
  exportJsonDialog,
  importJsonDialog,
  openPathInExplorer,
  pickDirectory,
  pickLocalSubtitle,
  pickLocalVideo,
  readSubtitleFile,
  saveScreenshot,
} from '../services/mediaService';
import { updaterService } from '../services/updaterService';

export interface MainWindowControls {
  getWindow: () => BrowserWindow | null;
  toggleMiniMode: (enable?: boolean) => boolean;
  getMiniMode: () => boolean;
  setFullScreen: (flag?: boolean) => boolean;
  fitVideoAspect: (aspectRatio: number) => boolean;
  setPowerSaveBlocker: (active: boolean) => boolean;
  registerBossKey: (accelerator: string) => boolean;
  forceClose: () => void;
}

export function registerIpcHandlers(controls: MainWindowControls) {
  // ---- 窗口控制与迷你置顶窗 ----
  ipcMain.handle('window:minimize', () => {
    controls.getWindow()?.minimize();
  });

  ipcMain.handle('window:toggleMaximize', () => {
    const win = controls.getWindow();
    if (!win) return false;
    if (win.isMaximized()) {
      win.unmaximize();
      return false;
    }
    win.maximize();
    return true;
  });

  ipcMain.handle('window:isMaximized', () => {
    return controls.getWindow()?.isMaximized() ?? false;
  });

  ipcMain.handle('window:close', () => {
    const win = controls.getWindow();
    if (!win) return;
    if (storeService.getSettings().minimizeToTray) {
      win.hide();
    } else {
      controls.forceClose();
    }
  });

  ipcMain.handle('window:toggleMiniMode', (_e, enable?: boolean) => {
    return controls.toggleMiniMode(enable);
  });

  ipcMain.handle('window:fitVideoAspect', (_e, aspectRatio: number) => {
    return controls.fitVideoAspect(aspectRatio);
  });

  ipcMain.handle('window:getMiniMode', () => {
    return controls.getMiniMode();
  });

  ipcMain.handle('window:setFullScreen', (_e, flag?: boolean) => {
    return controls.setFullScreen(flag);
  });

  ipcMain.handle('window:toggleFullScreen', () => {
    return controls.setFullScreen();
  });

  ipcMain.handle('window:isFullScreen', () => {
    return controls.getWindow()?.isFullScreen() ?? false;
  });

  // ---- 防休眠锁 ----
  ipcMain.handle('power:setBlocker', (_e, active: boolean) => {
    return controls.setPowerSaveBlocker(active);
  });

  // ---- 应用信息 ----
  ipcMain.on('cinema:bounds',(event,rect:number[])=>{
    if(controls.getWindow()?.webContents===event.sender)setCinemaBounds(rect);
  });
  ipcMain.handle('cinema:play', (event, url:string, title:string, start:number, volume?:number, style?:string) => {
    const parent = controls.getWindow();
    if (!parent || parent.webContents !== event.sender) throw Error('无效窗口');
    return playCinema(parent, url, title, start, storeService.getSettings(), volume, style);
  });
  ipcMain.handle('cinema:control', (event, action:string) => {
    if (controls.getWindow()?.webContents === event.sender) controlCinema(action);
  });
  ipcMain.handle('cinema:close', event => {
    if (controls.getWindow()?.webContents === event.sender) closeCinema();
  });
  ipcMain.handle('app:runtimeReport',async event=>{
    if(event.sender!==controls.getWindow()?.webContents)throw Error('无效窗口');
    const root=app.isPackaged?joinPath(process.resourcesPath,'player'):joinPath(__dirname,'../../release/player');
    const files=[['MPV','mpv.exe'],['内嵌播放器','libmpv-2.dll'],['播放控制','prism.lua'],['RIFE 脚本','ai/prism.vpy'],['RIFE 插件','ai/rife.dll']];
    const rows=await Promise.all(files.map(async ([name,file])=>{
      const target=!app.isPackaged && file==='prism.lua'?joinPath(__dirname,'../../electron/player/prism.lua'):joinPath(root,file);
      const valid=await statFile(target).then(x=>x.isFile()&&x.size>0,()=>false);
      return [name,valid?'文件就绪':'缺失或无法读取'];
    }));
    const free=await statfs(app.getPath('userData')).then(x=>(x.bavail*x.bsize/1073741824).toFixed(1)+' GiB',()=>'无法读取');
    return [['PrismPlay',app.getVersion()],['Electron',process.versions.electron],['运行环境',process.platform+' / '+process.arch],
      ['数据盘可用空间',free],...rows];
  });
  ipcMain.handle('app:diagnose', async event => {
    if (event.sender !== controls.getWindow()?.webContents) throw Error('无效窗口');
    return Promise.all([
      ['PanSou 搜索','https://so.252035.xyz/api/search?kw=Demo&res=merge'],
      ['GitHub 更新','https://api.github.com/repos/qianxiao00000/prismplay/releases/latest'],
      ['TMDB 服务','https://www.themoviedb.org/'],
      ['QuanPan 首页','https://quanpan.xyz/'],
      ['VidHub 首页',vidHubUrl('vidhub.tv')]
    ].map(async ([name,url])=>{
      const start=Date.now();
      let route='未知';
      try {
        route=await session.defaultSession.resolveProxy(url);
        const res=await net.fetch(url,{signal:AbortSignal.timeout(7000)});
        const code=res.status;
        const valid=name.startsWith('PanSou') && res.ok ? !!(await res.json() as {data?:unknown}).data : res.ok;
        if(!res.bodyUsed)await res.body?.cancel();
        return {name,route,ms:Date.now()-start,status:code===429?'限流 429':code===403?'拒绝访问 403':valid?'可访问':code===200?'响应格式异常':'HTTP '+code};
      }catch{return {name,route,ms:Date.now()-start,status:'连接失败或超时'}}
    }));
  });
  ipcMain.handle('app:getVersion', () => app.getVersion());
  const siteWindows = new Map<string, BrowserWindow>();
  const siteRequest=()=>siteTransport((url,opts)=>net.fetch(String(url),opts),storeService.getSettings().proxyUrl);
  // Reuse only VidHub's own in-memory session after the user opens its window.
  const visitedSites=new Set<string>();
  const vidHubRequest=():typeof fetch=>(url,opts)=>{
    const host=new URL(String(url)).host;
    if(host===new URL(vidHubUrl('vidhub.tv')).host && visitedSites.has(host)){
      const isolated=session.fromPartition('site-'+host);
      return isolated.fetch(String(url),opts);
    }
    return siteRequest()(url,opts);
  };
  ipcMain.handle('app:searchSite',(event,host:string,term:string,refresh:boolean)=>{
    if(event.sender!==controls.getWindow()?.webContents)throw Error('无效窗口');
    return searchSite(host,term,refresh,host==='vidhub.tv'?vidHubRequest():siteRequest());
  });
  ipcMain.handle('app:vidHubTitles', event => {
    if (event.sender !== controls.getWindow()?.webContents) throw new Error('无效窗口');
    return vidHubTitles(vidHubRequest());
  });
  ipcMain.handle('app:directory', (event, refresh) => {
    if (event.sender !== controls.getWindow()?.webContents) throw new Error('无效窗口');
    return loadDirectory(refresh === true,siteRequest());
  });
  ipcMain.handle('app:openSite', async (event, target: string) => {
    const parent = controls.getWindow();
    if (!parent || event.sender !== parent.webContents) return false;
    if (typeof target !== 'string') return false;
    if(vidHubUrl(target))await refreshVidHub(siteRequest());
    const home = target === 'libvio.host' ? 'https://www.libvio.app/all.html'
      : catalogTarget(target) || resolveSiteHit(target) || vidHubUrl(target) || (sites.some(([h]) => h === target) ? 'https://' + target + '/' : knownSite(target) ? target : '');
    if (!home) return false;
    const host = new URL(home).host;
    let win = siteWindows.get(host);
    if (win && !win.isDestroyed()) {
      win.show();
      win.focus();
    } else {
      const isolated = session.fromPartition('site-' + host);
      isolated.setPermissionRequestHandler((_wc, _permission, reply) => reply(false));
      isolated.setPermissionCheckHandler(() => false);
      const blockDownload = (e: Electron.Event) => e.preventDefault();
      isolated.on('will-download', blockDownload);
      const view = new BrowserWindow({
        parent, width: 1120, height: 780, backgroundColor: '#101117',
        webPreferences: { session: isolated, sandbox: true, contextIsolation: true, nodeIntegration: false }
      });
      win = view;
      siteWindows.set(host, view);
      view.once('closed', () => {
        isolated.off('will-download', blockDownload);
        siteWindows.delete(host);
      });
      const wc = view.webContents;
      const https = (url: string) => url.startsWith('https://');
      wc.on('will-navigate', (e, url) => { if (!https(url)) e.preventDefault(); });
      wc.on('will-redirect', (e, url) => { if (!https(url)) e.preventDefault(); });
      const visit = (url: string) => void view.loadURL(url).catch(() => {});
      wc.setWindowOpenHandler(({ url }) => {
        if (https(url) && (new URL(url).origin === new URL(wc.getURL()).origin ||
          (new URL(wc.getURL()).hostname === 'www.libvio.app' && /^www\.libvio(hd)?\.[a-z]+$/.test(new URL(url).host)))) visit(url);
        return { action: 'deny' };
      });
      view.setMenu(Menu.buildFromTemplate([
        { label: '后退', accelerator: 'Alt+Left', click: () => wc.goBack() },
        { label: '首页', click: () => visit(host === new URL(vidHubUrl('vidhub.tv')).host ? vidHubUrl('vidhub.tv') : home) },
        { label: '刷新', role: 'reload' },
        { label: '复制网址', click: () => clipboard.writeText(wc.getURL()) }
      ]));
      wc.on('did-navigate', (_event, url) => view.setTitle(new URL(url).host));
      view.on('page-title-updated', e => e.preventDefault());
    }
    await applyElectronProxy(storeService.getSettings().proxyUrl,win.webContents.session);
    if(win.isDestroyed())return false;
    visitedSites.add(host);
    let failed = false;
    const check = (_event: Electron.Event, _url: string, status: number) => {
      // Keep interactive authentication and challenge pages visible.
      failed=status>=400 && ![401,403,429].includes(status);
    };
    const contents = win.webContents;
    contents.on('did-navigate', check);
    try {
      await win.loadURL(home);
      if (failed && !win.isDestroyed()) win.close();
      return !failed;
    } catch (err) {
      if ((err as { code?: string }).code === 'ERR_ABORTED') return true;
      if (!win.isDestroyed()) win.close();
      return false;
    } finally {
      contents.off('did-navigate', check);
    }
  });
  ipcMain.handle('app:getDataDir', () => storeService.getDataDir());

  // ---- 存储（electron-store）----
  ipcMain.handle('store:getAll', () => storeService.getAll());
  ipcMain.handle('store:getSettings', () => storeService.getSettings());
  ipcMain.handle('store:updateSettings', async (_e, patch: Partial<AppSettings>) => {
    const updated = storeService.updateSettings(patch);
    if (typeof patch.bossKey === 'string') {
      controls.registerBossKey(updated.bossKey);
    }
    if (typeof patch.proxyUrl === 'string') {
      await applyElectronProxy(updated.proxyUrl);
      await Promise.all([...visitedSites].map(host=>applyElectronProxy(updated.proxyUrl,session.fromPartition('site-'+host))));
    }
    return updated;
  });

  ipcMain.handle('store:saveSources', (_e, sources: SourceConfig[]) => {
    return storeService.saveSources(sources);
  });

  ipcMain.handle('store:addSearchHistory', (_e, keyword: string) => {
    return storeService.addSearchHistory(keyword);
  });

  ipcMain.handle('store:clearSearchHistory', () => {
    return storeService.clearSearchHistory();
  });

  ipcMain.handle('store:upsertHistory', (_e, item: HistoryItem) => {
    return storeService.upsertHistory(item);
  });

  ipcMain.handle('store:removeHistory', (_e, mediaKey: string) => {
    return storeService.removeHistory(mediaKey);
  });

  ipcMain.handle('store:clearHistory', () => {
    return storeService.clearHistory();
  });

  ipcMain.handle('store:toggleFavorite', (_e, item: FavoriteItem) => {
    return storeService.toggleFavorite(item);
  });

  ipcMain.handle('store:removeFavorite', (_e, mediaKey: string) => {
    return storeService.removeFavorite(mediaKey);
  });

  ipcMain.handle('store:clearFavorites', () => {
    return storeService.clearFavorites();
  });

  ipcMain.handle('store:getMediaPref', (_e, mediaKey: string) => {
    return storeService.getMediaPref(mediaKey);
  });

  ipcMain.handle('store:saveMediaPref', (_e, pref: MediaPreference) => {
    return storeService.saveMediaPref(pref);
  });

  ipcMain.handle('store:exportBackup', async (_e, options?: { sanitize?: boolean }) => {
    const snapshot = storeService.exportBackup(options);
    return exportJsonDialog(controls.getWindow(), `prismplay-backup-${Date.now()}.json`, snapshot);
  });

  ipcMain.handle('store:importBackup', async () => {
    const res = await importJsonDialog(controls.getWindow());
    if (!res.ok || !res.data || typeof res.data !== 'object') {
      return { ok: false, message: res.message || '取消导入' };
    }
    const next = storeService.importBackup(res.data as Record<string, unknown>);
    return { ok: true, data: next };
  });

  ipcMain.handle('store:exportSources', async () => {
    return exportJsonDialog(
      controls.getWindow(),
      `prismplay-sources-${Date.now()}.json`,
      storeService.getSources()
    );
  });

  ipcMain.handle('store:importSources', async () => {
    const res = await importJsonDialog(controls.getWindow());
    if (!res.ok || !Array.isArray(res.data)) {
      return { ok: false, message: res.message || '文件内容不是有效的片源 JSON 数组' };
    }
    const incoming = (res.data as Array<Partial<SourceConfig>>)
      .filter((s) => s && typeof s.name === 'string' && typeof s.url === 'string')
      .map((s, idx) => ({
        id: s.id || `src_${Date.now()}_${idx}`,
        name: s.name!.trim(),
        type:
          s.type === 'm3u' || s.type === 'webdav'
            ? s.type
            : 'json_api',
        url: s.url!.trim(),
        enabled: s.enabled !== false,
        role: s.role === 'search_only' ? 'search_only' : 'main',
        scanRoots: Array.isArray(s.scanRoots) ? s.scanRoots : undefined,
        username: s.username,
        password: s.password,
        headers: s.headers,
        createdAt: Date.now(),
      })) as SourceConfig[];

    const existing = storeService.getSources();
    const map = new Map<string, SourceConfig>();
    existing.forEach((s) => map.set(s.url, s));
    incoming.forEach((s) => map.set(s.url, s));
    const merged = Array.from(map.values());
    storeService.saveSources(merged);
    return { ok: true, sources: merged, addedCount: incoming.length };
  });

  // ---- 数据源测通、预加载与测速（主进程执行）----
  ipcMain.handle('servers:list',event=>{
    if(event.sender!==controls.getWindow()?.webContents)throw Error('无效窗口');
    return mediaServers.list();
  });
  ipcMain.handle('servers:connect',(event,kind,address,token)=>{
    if(event.sender!==controls.getWindow()?.webContents)throw Error('无效窗口');
    return mediaServers.connect(kind,address,token,fetch);
  });
  ipcMain.handle('servers:disconnect',(event,id:string)=>{
    if(event.sender!==controls.getWindow()?.webContents)throw Error('无效窗口');
    mediaServers.disconnect(id);
    webdavProxyService.revokeServer(id);
  });
  ipcMain.handle('sources:feeds', (event, query: string, id?: string) => {
    if (event.sender !== controls.getWindow()?.webContents) throw Error('无效窗口');
    if(id?.startsWith('server:')){
      return mediaServers.search(id,query,fetch,(source,url)=>webdavProxyService.publishServerStream(source,url)).then(row=>[row]);
    }
    const feeds = storeService.getAll().sources.filter(s =>
      (s.type === 'm3u' || s.type === 'json_api') && (id ? s.id === id : s.enabled));
    return Promise.all(feeds.map(s => readFeed(s, query.trim().slice(0, 150), siteRequest())));
  });
  ipcMain.handle('sources:test', async (_e, source: SourceConfig) => {
    return sourceManager.testSource(source);
  });

  ipcMain.handle('sources:preloadSegment', async (_e, url: string) => {
    return sourceManager.preloadNextEpisodeSegment(url);
  });

  ipcMain.handle('speed:testRoutes', async (_e, targets: RouteSpeedTarget[]) => {
    return testRoutesSpeed(targets);
  });

  // ---- 本地化腾讯文档资源库同步与全盘搜索（quanpan.xyz）----
  ipcMain.handle('resources:getCatalog', () => tencentSheetService.getCachedCatalog());
  ipcMain.handle('resources:getSyncProgress', () => tencentSheetService.getProgress());
  ipcMain.handle('resources:sync', async (_e, customUrl?: string) => {
    return tencentSheetService.syncCatalog(controls.getWindow(), customUrl);
  });
  ipcMain.handle(
    'resources:searchOnline',
    async (
      _e,
      keyword: string,
      options?: { providers?: string[]; videoOnly?: boolean; refresh?: boolean }
    ) => {
      return quanpanSearchService.search(keyword, options);
    }
  );

  // ---- 夸克 / 百度网盘原生账号绑定、分享解析、目录浏览、一键转存与夸克极速流 ----
  ipcMain.handle('cloud:getAccountStatuses', () => cloudTransferService.getAllAccountStatuses());
  ipcMain.handle('cloud:login', (_e, provider: CloudProvider) =>
    cloudTransferService.loginAccount(controls.getWindow(), provider)
  );
  ipcMain.handle('cloud:logout', (_e, provider: CloudProvider) =>
    cloudTransferService.logoutAccount(provider)
  );
  ipcMain.handle(
    'cloud:listFolders',
    (_e, provider: CloudProvider, parentIdOrPath?: string) =>
      cloudTransferService.listPersonalFolders(provider, parentIdOrPath)
  );
  ipcMain.handle(
    'cloud:inspectShare',
    (_e, provider: CloudProvider, shareUrl: string, passcode?: string) =>
      cloudTransferService.inspectShare(provider, shareUrl, passcode)
  );
  ipcMain.handle('cloud:transfer', (_e, req: CloudTransferRequest) =>
    cloudTransferService.transferToMyDrive(req)
  );
  ipcMain.handle('cloud:getQuarkFastStream', (_e, rawUrlOrFilePath: string) =>
    cloudTransferService.getQuarkFastPlayStream(rawUrlOrFilePath)
  );
  ipcMain.handle('webdav:getProxyStats', () => webdavProxyService.getStats());

  // ---- TMDB 元数据刮削与手动重匹配 ----
  ipcMain.handle('tmdb:test', async () => testTmdbConnection());
  ipcMain.handle('tmdb:scrape', async (_e, title: string, year?: string) => {
    const meta = await scrapeTmdbMetadata(title, year);
    if (!meta) return null;
    await webdavProxyService.ensureStarted();
    return {
      ...meta,
      posterUrl: webdavProxyService.toCachedPosterUrl(meta.posterUrl),
      backdropUrl: webdavProxyService.toCachedPosterUrl(meta.backdropUrl),
    };
  });

  ipcMain.handle(
    'tmdb:search',
    async (_e, query: string, preferredType?: 'movie' | 'tv') => {
      return searchTmdbCandidates(query, preferredType);
    }
  );

  ipcMain.handle(
    'tmdb:getDetail',
    async (_e, mediaType: 'movie' | 'tv', tmdbId: number, seasons?: number[]) => {
      return fetchTmdbDetailById(mediaType, tmdbId, seasons);
    }
  );

  // ---- 本地媒体库（WebDAV 递归扫描 + TMDB 海报墙 + 海报本地磁盘缓存）----
  const wrapLibraryItemPosters = <
    T extends {
      posterUrl?: string;
      backdropUrl?: string;
      cast?: Array<{ name: string; character: string; profilePath?: string }>;
      episodes?: Array<{ stillUrl?: string }>;
    }
  >(
    item: T
  ): T => ({
    ...item,
    posterUrl: webdavProxyService.toCachedPosterUrl(item.posterUrl),
    backdropUrl: webdavProxyService.toCachedPosterUrl(item.backdropUrl),
    cast: item.cast?.map((c) => ({
      ...c,
      profilePath: webdavProxyService.toCachedPosterUrl(c.profilePath),
    })),
    episodes: item.episodes?.map((ep) => ({
      ...ep,
      stillUrl: webdavProxyService.toCachedPosterUrl(ep.stillUrl),
    })),
  });

  ipcMain.handle('library:getItems', async () => {
    await webdavProxyService.ensureStarted();
    return libraryStoreService.getAllItemsWithEpisodes().map(wrapLibraryItemPosters);
  });
  ipcMain.handle('library:getItem', async (_e, itemId: string) => {
    await webdavProxyService.ensureStarted();
    const item = libraryStoreService.getItemById(itemId);
    return item ? wrapLibraryItemPosters(item) : null;
  });
  ipcMain.handle(
    'library:scan',
    async (_e, options?: { sourceId?: string; forceFull?: boolean }) => {
      return webdavScanner.scanWebDavSources(controls.getWindow(), options);
    }
  );
  ipcMain.handle(
    'library:scanTargeted',
    async (
      _e,
      options: { provider?: 'quark' | 'baidu'; targetDirPath?: string; expectedTitle?: string }
    ) => {
      return webdavScanner.scanTargetedImport(controls.getWindow(), options);
    }
  );
  ipcMain.handle('library:getScanProgress', () => webdavScanner.getProgress());
  ipcMain.handle(
    'library:rematchTmdb',
    async (_e, itemId: string, mediaType: 'movie' | 'tv', tmdbId: number) => {
      const existing = libraryStoreService.getItemById(itemId);
      const seasons = existing
        ? Array.from(new Set(existing.episodes.map((ep) => ep.seasonNumber || 1)))
        : [1];
      const meta = await fetchTmdbDetailById(mediaType, tmdbId, seasons);
      if (!meta) return { ok: false, message: '无法从 TMDB 拉取该条目详情' };
      const updated = libraryStoreService.applyTmdbMetadataToItem(itemId, meta);
      controls.getWindow()?.webContents.send('library:updated', { updatedAt: Date.now() });
      return { ok: Boolean(updated), item: updated };
    }
  );
  ipcMain.handle('library:rescrapeUnmatched', async () => {
    return webdavScanner.rescrapeUnmatched(controls.getWindow());
  });
  ipcMain.handle('library:rescrapeItems', async (_e, itemIds: string[]) => {
    return webdavScanner.rescrapeItems(controls.getWindow(), itemIds);
  });
  ipcMain.handle('library:renameItem', (_e, itemId: string, newTitle: string) => {
    const res = libraryStoreService.renameItem(itemId, newTitle);
    controls.getWindow()?.webContents.send('library:updated', { updatedAt: Date.now() });
    return res;
  });
  ipcMain.handle('library:removeItem', (_e, itemId: string) => {
    const ok = libraryStoreService.removeItem(itemId);
    if (ok) controls.getWindow()?.webContents.send('library:updated', { updatedAt: Date.now() });
    return ok;
  });
  ipcMain.handle('library:removeItems', (_e, itemIds: string[]) => {
    const count = libraryStoreService.removeItems(itemIds);
    if (count > 0) controls.getWindow()?.webContents.send('library:updated', { updatedAt: Date.now() });
    return count;
  });
  ipcMain.handle('library:setWatched', (_e, itemIds: string[], watched: boolean) => {
    const count = libraryStoreService.setWatched(itemIds, watched);
    if (count > 0) controls.getWindow()?.webContents.send('library:updated', { updatedAt: Date.now() });
    return count;
  });
  ipcMain.handle('library:scanLocalFolders', async () => {
    return scanLocalMediaFolders(controls.getWindow());
  });
  ipcMain.handle('library:removeSource', (_e, sourceId: string) => {
    libraryStoreService.removeSourceItems(sourceId);
    return true;
  });
  ipcMain.handle('library:clear', () => {
    libraryStoreService.clearLibrary();
    return true;
  });

  // ---- WebDAV 原始目录浏览、302 鉴权隔离代理与外挂字幕自动转码缓存 ----
  ipcMain.handle(
    'webdav:listDir',
    async (_e, sourceId: string, dirPathOrUrl?: string) => {
      const source = storeService.getSources().find((s) => s.id === sourceId);
      if (!source || source.type !== 'webdav') {
        throw new Error('未找到对应的 WebDAV 数据源');
      }
      return listWebDavDirectory(source, dirPathOrUrl);
    }
  );

  ipcMain.handle('webdav:getPlayUrl', async (_e, sourceId: string, rawUrl: string) => {
    return webdavProxyService.createPlayableProxyUrl(sourceId, rawUrl);
  });

  ipcMain.handle('webdav:warmUp', async (_e, sourceId: string, rawUrl: string) => {
    return webdavProxyService.warmUpStream(sourceId, rawUrl);
  });

  // ---- 云端在线搜字幕（迅雷公开字幕库，自动编码转 UTF-8 并本地缓存）----
  ipcMain.handle('subtitles:searchOnline', async (_e, query: string) => {
    return onlineSubtitleService.searchSubtitles(query);
  });

  ipcMain.handle(
    'subtitles:downloadOnline',
    async (_e, downloadUrl: string, name: string, ext: string) => {
      return onlineSubtitleService.downloadSubtitle(downloadUrl, name, ext);
    }
  );

  ipcMain.handle(
    'webdav:fetchSubtitle',
    async (
      _e,
      sourceId: string,
      subtitleUrl: string,
      name: string,
      ext: string,
      forceRefresh = false
    ) => {
      return webdavProxyService.fetchAndCacheSubtitle(
        sourceId,
        subtitleUrl,
        name,
        ext,
        forceRefresh
      );
    }
  );

  ipcMain.handle(
    'webdav:discoverSubtitles',
    async (_e, sourceId: string, videoRawUrl: string) => {
      const source = storeService.getSources().find((s) => s.id === sourceId);
      if (!source || source.type !== 'webdav') return [];
      return discoverWebDavSubtitlesForVideo(source, videoRawUrl);
    }
  );

  // ---- 截图与本地文件选择 ----
  ipcMain.handle('media:saveScreenshot', (_e, title: string, dataUrl: string) => {
    return saveScreenshot(title, dataUrl);
  });

  ipcMain.handle('media:pickLocalVideo', () => pickLocalVideo(controls.getWindow()));
  ipcMain.handle('media:pickLocalSubtitle', () => pickLocalSubtitle(controls.getWindow()));
  ipcMain.handle('media:readSubtitleFile', (_e, filePath: string) => readSubtitleFile(filePath));
  ipcMain.handle('media:pickDirectory', (_e, title: string) =>
    pickDirectory(controls.getWindow(), title)
  );
  ipcMain.handle('media:openPath', (_e, targetPath: string) => {
    openPathInExplorer(targetPath);
  });

  // ---- 局域网 DLNA 投屏 ----
  ipcMain.handle('dlna:discover', () => dlnaService.discover());
  ipcMain.handle('dlna:cast', (_e, deviceId: string, url: string, title: string) =>
    dlnaService.cast(deviceId, url, title)
  );
  ipcMain.handle('dlna:stop', (_e, deviceId: string) => dlnaService.stop(deviceId));

  // ---- 离线缓存 ----
  ipcMain.handle('cache:list', () => cacheService.list());
  ipcMain.handle(
    'cache:start',
    (_e, payload: { title: string; episodeTitle: string; url: string }) =>
      cacheService.startDownload(controls.getWindow(), payload)
  );
  ipcMain.handle('cache:cancel', (_e, id: string) => cacheService.cancel(id));
  ipcMain.handle('cache:remove', (_e, id: string) => cacheService.remove(id));
  ipcMain.handle('cache:clear', () => cacheService.clearAll());

  // ---- 本机 Alist 静默托管 ----
  ipcMain.handle('alist:getStatus', () =>
    alistManager.getStatus(storeService.getSettings().alistExePath)
  );
  ipcMain.handle('alist:start', (_e, exePath?: string) => {
    const target = exePath || storeService.getSettings().alistExePath;
    return alistManager.start(target);
  });
  ipcMain.handle('alist:stop', () => alistManager.stop());
  ipcMain.handle('alist:pickExe', () => alistManager.pickExe(controls.getWindow()));

  // ---- 外部播放器一键直连（PotPlayer / MPV / VLC，解决 MKV AC3/DTS 音频与内封字幕）----
  ipcMain.handle('player:detectExternal', () => detectInstalledPlayers());
  ipcMain.handle('player:pickExternal', () => pickExternalPlayerExe(controls.getWindow()));
  ipcMain.handle(
    'player:launchExternal',
    (
      _e,
      payload: { streamUrl: string; title?: string; subtitlePath?: string; exePath?: string }
    ) => {
      const exePath = payload.exePath || storeService.getSettings().externalPlayerPath;
      return launchExternalPlayer({ ...payload, exePath });
    }
  );

  // ---- 本机代理自动探测 ----
  ipcMain.handle('proxy:detect', () => detectLocalProxies());

  // ---- 内置 FFmpeg 媒体探测（含磁盘持久化缓存 + MKV 章节解析）、无损视频直通+AAC有声转码、MKV内封字幕抽取 ----
  ipcMain.handle('ffmpeg:getCachedProbe', (_e, sourceId: string, rawUrl: string) => {
    return ffmpegService.getCachedProbe(`${sourceId}::${rawUrl}`);
  });

  ipcMain.handle('ffmpeg:probe', async (_e, sourceId: string, rawUrl: string) => {
    const stableKey = `${sourceId}::${rawUrl}`;
    const cached = ffmpegService.getCachedProbe(stableKey);
    if (cached) return cached;
    const inputUrl = /^https?:\/\//i.test(rawUrl)
      ? await webdavProxyService.getDirectStreamUrlForToken(sourceId, rawUrl)
      : rawUrl.replace(/^file:\/\/\/?/i, '');
    return ffmpegService.probeMedia(inputUrl, 12000, stableKey);
  });

  ipcMain.handle(
    'ffmpeg:getTranscodeUrl',
    async (_e, sourceId: string, rawUrl: string, startSec = 0, audioIndex = 0) => {
      return webdavProxyService.createTranscodeProxyUrl(sourceId, rawUrl, startSec, audioIndex);
    }
  );

  ipcMain.handle(
    'ffmpeg:extractSubtitle',
    async (_e, sourceId: string, rawUrl: string, subIndex: number) => {
      const inputUrl = /^https?:\/\//i.test(rawUrl)
        ? await webdavProxyService.getDirectStreamUrlForToken(sourceId, rawUrl)
        : rawUrl.replace(/^file:\/\/\/?/i, '');
      return ffmpegService.extractEmbeddedSubtitle(inputUrl, subIndex, `${sourceId}::${rawUrl}`);
    }
  );

  // ---- App 内自动更新 ----
  ipcMain.handle('updater:check', () => updaterService.checkForUpdates(false));
  ipcMain.handle('updater:download', () => updaterService.downloadUpdate());
  ipcMain.handle('updater:getState', () => updaterService.getState());
  ipcMain.handle('updater:openReleases', (_e, url?: string) =>
    updaterService.openReleasesPage(url)
  );
  ipcMain.handle('updater:quitAndInstall', () => updaterService.quitAndInstall());
}
