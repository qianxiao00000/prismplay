import { app, BrowserWindow, net, shell } from 'electron';
import {portable} from '../startup';
import {cancelRecovery,installerTemp, launchInstaller, snapshotConfig} from './installer';
import { autoUpdater } from 'electron-updater';
import {prepareRollback,isNewStable,latest,verified,downloadFile,releases as RELEASES_PAGE,type Release,type RequestFile} from './updateFiles';
import fs from 'fs';
import path from 'path';
import { storeService } from './storeService';

export interface UpdateStatePayload {
  status:
    | 'idle'
    | 'checking'
    | 'available'
    | 'not-available'
    | 'downloading'
    | 'downloaded'
    | 'error';
  version?: string;
  releaseNotes?: string;
  percent?: number;
  speedBps?: number;
  downloadedBytes?: number;
  totalBytes?: number;
  installerPath?: string;
  message?: string;
  downloadUrl?: string;
}

function formatFriendlyError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err || '');
  if (/ENOSPC/.test(raw))return '磁盘空间不足，请清理后重新下载';
  if (/EACCES|EPERM/.test(raw))return '无法写入更新目录，请检查目录权限或关闭已打开的安装包';
  if (/TIMED_OUT|ETIMEDOUT|timeout|abort/i.test(raw)) {
    return '连接 GitHub 超时：请在「设置 → 网络与 TMDB」配置本机代理或 GitHub 加速前缀后重试';
  }
  if (/ERR_PROXY|ERR_TUNNEL/i.test(raw))return '无法连接代理，请在设置的网络页检测代理或选择直连';
  if (/ERR_CONNECTION|ENOTFOUND|ECONNREFUSED|ECONNRESET/i.test(raw)) {
    return '无法连接到 GitHub（网络受限或代理未开启），可配置代理或前往 Releases 下载';
  }
  const firstLine = raw.split(/\r?\n/)[0].slice(0, 140);
  return firstLine || '检查更新失败，可重试或前往 Releases 页面下载';
}


function applyGithubProxy(rawUrl: string): string {
  const prefix = (storeService.getSettings().githubProxyUrl || '').trim();
  if (!prefix) return rawUrl;
  try{if(new URL(prefix).protocol!=='https:')return rawUrl}catch{return rawUrl}
  const normalizedPrefix = prefix.endsWith('/') ? prefix : `${prefix}/`;
  if (rawUrl.startsWith(normalizedPrefix)) return rawUrl;
  return `${normalizedPrefix}${rawUrl}`;
}

class UpdaterService {
  private win: BrowserWindow | null = null;
  private initialized = false;
  private pending?:Promise<UpdateStatePayload>;
  private installPending=false;
  private release?:Release;
  private differential=false;
  private downloadedInstallerPath: string | null = null;
  private lastState: UpdateStatePayload = { status: 'idle' };

  init(win: BrowserWindow, silentCheck: boolean) {
    this.win = win;
    if (this.initialized) return;
    this.initialized = true;

    // Prefer the NSIS differential path when the installed base is available.
    autoUpdater.autoDownload = false;
    autoUpdater.disableDifferentialDownload = false;
    autoUpdater.on('error',()=>{ /* downloadUpdate handles failure and retries the full package */ });
    autoUpdater.on('download-progress',p=>{
      if(this.differential)this.emit({...this.lastState,status:'downloading',percent:Math.floor(p.percent),
        downloadedBytes:p.transferred,totalBytes:p.total,speedBps:p.bytesPerSecond});
    });
    autoUpdater.autoInstallOnAppQuit = false;

    if (silentCheck && app.isPackaged) {
      setTimeout(() => {
        if(this.lastState.status==='idle')void this.checkForUpdates(true);
      }, 4500);
    }
  }

  private emit(state: UpdateStatePayload) {
    this.lastState = state;
    if (this.win && !this.win.isDestroyed()) {
      this.win.webContents.send('updater:status', state);
    }
  }

  getState(): UpdateStatePayload {
    return this.lastState;
  }

  private routes():RequestFile[]{
    const requests:RequestFile[]=[(url,opts)=>net.fetch(url,opts)];
    const proxy=storeService.getSettings().proxyUrl?.trim();
    // Keep explicitly configured remote proxies in effect.
    if(!proxy || proxy==='direct' || /^(?:https?:\/\/|socks5:\/\/)?(?:127\.0\.0\.1|localhost):\d+\/?$/i.test(proxy))
      requests.push((url,opts)=>fetch(url,opts));
    return requests;
  }

  private folder(){
    return path.join(app.getPath('userData'),'updates');
  }

  private run(job:()=>Promise<UpdateStatePayload>,silent=false){
    if(this.pending)return this.pending;
    if(this.installPending)return Promise.resolve(this.lastState);
    this.pending=job().catch((err):UpdateStatePayload=>{
      const state:UpdateStatePayload={status:'error',message:formatFriendlyError(err),downloadUrl:RELEASES_PAGE,
        version:this.release?.version};
      if(!silent)this.emit(state);
      return state;
    }).finally(()=>{this.pending=undefined});
    return this.pending;
  }

  private ready(release:Release,file:string){
    this.downloadedInstallerPath=file;
    this.emit({status:'downloaded',version:release.version,installerPath:file,downloadUrl:release.url,
      percent:100,releaseNotes:release.notes,totalBytes:release.size,downloadedBytes:release.size,
      message:portable?'免安装 ZIP 已校验。解压到新目录试用，确认后再迁移 Data 文件夹，保留旧版以便回退。':'v'+release.version+' 已通过完整性校验，可安装更新'});
    return this.lastState;
  }

  private async check(silent:boolean){
    if(!silent)this.emit({status:'checking',message:'正在检查 GitHub 正式版…'});
    this.release=undefined;
    this.downloadedInstallerPath=null;
    const release=await latest(this.routes(),portable);
    const current=app.getVersion();
    if(!isNewStable(release.version,current)){
      const state:UpdateStatePayload={status:'not-available',version:current,message:'当前已是最新版本 v'+current};
      if(!silent)this.emit(state);
      return state;
    }
    this.release=release;
    const target=path.join(this.folder(),release.name);
    if(await verified(target,release))return this.ready(release,target);
    this.emit({status:'available',version:release.version,releaseNotes:release.notes,downloadUrl:release.url,
      totalBytes:release.size,message:'发现新版本 v'+release.version+(portable?'，免安装 ZIP 约 ':'，安装包约 ')+Math.ceil(release.size/1048576)+' MB'});
    return this.lastState;
  }

  checkForUpdates(silent=false){
    return this.run(()=>this.check(silent),silent);
  }

  private async tryDifferential(release:Release){
    const base=path.join(process.env.LOCALAPPDATA||app.getPath('appData'),'prismplay-updater','installer.exe');
    if(!app.isPackaged || process.platform!=='win32' || !fs.existsSync(base))return;
    let timeout:NodeJS.Timeout|undefined;
    try{
      const update=await Promise.race([autoUpdater.checkForUpdates(),new Promise<null>(resolve=>{
        timeout=setTimeout(()=>resolve(null),10000);
      })]);
      if(!update?.isUpdateAvailable || update.updateInfo.version!==release.version)return;
      this.differential=true;
      const [file]=await autoUpdater.downloadUpdate(update.cancellationToken);
      if(file?.endsWith('.exe') && await verified(file,release))return file;
    }catch{ /* fall through to the verified full installer */ }
    finally{clearTimeout(timeout);this.differential=false}
  }

  downloadUpdate(){
    return this.run(async()=>{
      if(!this.release){
        const checked=await this.check(false);
        if(checked.status!=='available')return checked;
      }
      const release=this.release;
      if(!release)throw Error('请重新检查更新');
      const state:UpdateStatePayload={status:'downloading',version:release.version,releaseNotes:release.notes,
        downloadUrl:release.url,totalBytes:release.size,percent:0,message:'正在连接下载服务器…'};
      this.emit(state);
      const urls=this.routes().map(request=>({request,url:release.url}));
      const accelerated=applyGithubProxy(release.url);
      if(accelerated!==release.url)urls.unshift({request:urls[0].request,url:accelerated});
      else if(!portable){
        const file=await this.tryDifferential(release);
        if(file)return this.ready(release,file);
      }
      const file=await downloadFile(release,this.folder(),[...urls,...urls],(received,speed,index)=>{
        const percent=Math.min(99,Math.floor(received*100/release.size));
        this.emit({...state,percent,downloadedBytes:received,speedBps:speed,
          message:received===release.size?'正在校验安装包…':!received && index?'连接失败，正在切换下载线路…':'正在下载 v'+release.version});
      });
      return this.ready(release,file);
    });
  }

  async quitAndInstall(){
    if(this.installPending || this.pending)return;
    this.installPending=true;
    const release=this.release;
    const file=this.downloadedInstallerPath;
    try{
      if(!release||!file||!await verified(file,release)){
        this.downloadedInstallerPath=null;
        throw Error('安装包已更改或丢失，请重新下载');
      }
      if(portable){
        if(!file.endsWith('.zip'))throw Error('免安装版只能使用 ZIP 更新');
        shell.showItemInFolder(file);
        this.installPending=false;
        return;
      }
      const temp=installerTemp([process.env.LOCALAPPDATA,app.getPath('userData'),app.getPath('temp')],release.size);
      const dir=storeService.getDataDir();
      const cache=path.join(process.env.LOCALAPPDATA||app.getPath('appData'),'prismplay-updater','installer.exe');
      await prepareRollback(this.folder(),app.getVersion(),cache,this.routes()).catch(()=>undefined);
      if(!await verified(file,release))throw Error('安装包校验失败，请重新下载');
      snapshotConfig(dir,release.version);
      try{await launchInstaller(file,temp)}
      catch(error){cancelRecovery(dir);throw error}
      app.quit();
    }catch(err){
      this.installPending=false;
      this.emit({status:'error',message:formatFriendlyError(err),version:release?.version,downloadUrl:RELEASES_PAGE});
    }
  }

  openReleasesPage(url?: string) {
    void shell.openExternal(url || RELEASES_PAGE);
  }

}

export const updaterService = new UpdaterService();
