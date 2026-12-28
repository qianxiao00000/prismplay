import {smoke,safe,failed,record} from './startup';
import {
  app,
  BrowserWindow,
  dialog,
  globalShortcut,
  Menu,
  nativeImage,
  powerSaveBlocker,
  Rectangle,
  screen,
  Tray,
} from 'electron';
import fs from 'fs';
import path from 'path';
import { storeService } from './services/storeService';
import { registerIpcHandlers } from './ipc/registerHandlers';
import { updaterService } from './services/updaterService';
import { dlnaService } from './services/dlnaService';
import { webdavProxyService } from './services/webdavProxyService';
import { alistManager } from './services/alistManager';
import { applyElectronProxy } from './services/proxyService';

// 根据设置决定是否关闭硬件解码（需在 app.whenReady 前调用）
const initialSettings = storeService.getSettings();
if (!safe && !initialSettings.hardwareAcceleration) {
  app.disableHardwareAcceleration();
}

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let isQuitting = false;
let isMiniMode = false;
let savedNormalBounds: Rectangle | null = null;
let wasMaximizedBeforeMini = false;
let wasMaximizedBeforeFullScreen = false;
let savedBoundsBeforeFullScreen: Rectangle | null = null;
let lastFullScreenToggleAt = 0;
let powerBlockerId: number | null = null;
let currentBossKey = '';

function getIconPath(): string {
  const candidates = [
    path.join(process.resourcesPath || '', 'icon.png'),
    path.join(__dirname, '../build/icon.png'),
    path.join(app.getAppPath(), 'build/icon.png'),
  ];
  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return path.join(__dirname, '../build/icon.png');
}

function setPowerSaveBlocker(active: boolean): boolean {
  if (active) {
    if (powerBlockerId === null || !powerSaveBlocker.isStarted(powerBlockerId)) {
      powerBlockerId = powerSaveBlocker.start('prevent-display-sleep');
    }
    return true;
  } else {
    if (powerBlockerId !== null && powerSaveBlocker.isStarted(powerBlockerId)) {
      powerSaveBlocker.stop(powerBlockerId);
    }
    powerBlockerId = null;
    return false;
  }
}

function restoreWindowAfterFullScreen() {
  if (!mainWindow || mainWindow.isDestroyed() || mainWindow.isFullScreen()) return;
  const shouldMaximize = wasMaximizedBeforeFullScreen;
  const restoreBounds = savedBoundsBeforeFullScreen;
  wasMaximizedBeforeFullScreen = false;
  savedBoundsBeforeFullScreen = null;

  if (shouldMaximize) {
    if (!mainWindow.isMaximized()) {
      mainWindow.maximize();
    }
  } else {
    if (mainWindow.isMaximized()) {
      mainWindow.unmaximize();
    }
    if (restoreBounds) {
      mainWindow.setBounds(restoreBounds, false);
    }
  }
}

function setWindowFullScreen(flag?: boolean): boolean {
  if (!mainWindow || mainWindow.isDestroyed()) return false;
  const now = Date.now();
  const current = mainWindow.isFullScreen();
  const target = typeof flag === 'boolean' ? flag : !current;
  if (target === current) return current;

  // 防止短时间重复双击或连击触发全屏状态竞争
  if (typeof flag !== 'boolean' && now - lastFullScreenToggleAt < 260) {
    return current;
  }
  lastFullScreenToggleAt = now;

  if (target) {
    wasMaximizedBeforeFullScreen = mainWindow.isMaximized();
    savedBoundsBeforeFullScreen = wasMaximizedBeforeFullScreen
      ? mainWindow.getNormalBounds()
      : mainWindow.getBounds();
    mainWindow.setFullScreen(true);
    return true;
  } else {
    mainWindow.setFullScreen(false);
    return false;
  }
}

function fitWindowToAspectRatio(aspectRatio: number): boolean {
  if (!mainWindow || mainWindow.isDestroyed()) return false;
  if (!Number.isFinite(aspectRatio) || aspectRatio < 0.5 || aspectRatio > 4) return false;
  if (mainWindow.isFullScreen()) mainWindow.setFullScreen(false);
  if (mainWindow.isMaximized()) mainWindow.unmaximize();

  const cur = mainWindow.getBounds();
  const display = screen.getDisplayMatching(cur);
  const workArea = display.workArea;

  const titleBarHeight = 48;
  const maxW = Math.round(workArea.width * 0.9);
  const maxH = Math.round(workArea.height * 0.9);

  let targetW = Math.min(maxW, Math.max(960, cur.width));
  let targetH = Math.round(targetW / aspectRatio) + titleBarHeight;

  if (targetH > maxH) {
    targetH = maxH;
    targetW = Math.round((targetH - titleBarHeight) * aspectRatio);
  }
  if (targetH < 620) {
    targetH = 620;
    targetW = Math.min(maxW, Math.round((targetH - titleBarHeight) * aspectRatio));
  }
  targetW = Math.max(960, Math.min(maxW, targetW));

  const x = Math.round(workArea.x + (workArea.width - targetW) / 2);
  const y = Math.round(workArea.y + (workArea.height - targetH) / 2);
  mainWindow.setBounds({ x, y, width: targetW, height: targetH }, true);
  return true;
}

function toggleMiniMode(enable?: boolean): boolean {
  if (!mainWindow) return false;
  const target = typeof enable === 'boolean' ? enable : !isMiniMode;
  if (target === isMiniMode) return isMiniMode;

  if (target) {
    wasMaximizedBeforeMini = mainWindow.isMaximized();
    if (wasMaximizedBeforeMini) {
      mainWindow.unmaximize();
    }
    if (mainWindow.isFullScreen()) {
      mainWindow.setFullScreen(false);
    }
    savedNormalBounds = mainWindow.getBounds();

    const display = screen.getDisplayMatching(savedNormalBounds);
    const workArea = display.workArea;
    const width = 480;
    const height = 270;
    const x = Math.round(workArea.x + workArea.width - width - 24);
    const y = Math.round(workArea.y + workArea.height - height - 24);

    mainWindow.setMinimumSize(320, 180);
    mainWindow.setAlwaysOnTop(true, 'floating');
    mainWindow.setBounds({ x, y, width, height }, true);
    isMiniMode = true;
  } else {
    mainWindow.setAlwaysOnTop(false);
    mainWindow.setMinimumSize(960, 620);
    if (savedNormalBounds) {
      mainWindow.setBounds(savedNormalBounds, true);
    }
    if (wasMaximizedBeforeMini) {
      mainWindow.maximize();
    }
    isMiniMode = false;
  }

  mainWindow.webContents.send('window:miniModeChanged', isMiniMode);
  return isMiniMode;
}

function registerBossKey(accelerator: string): boolean {
  if (currentBossKey) {
    try {
      globalShortcut.unregister(currentBossKey);
    } catch {
      // ignore
    }
    currentBossKey = '';
  }

  const trimmed = (accelerator || '').trim();
  if (!trimmed) return false;

  try {
    const ok = globalShortcut.register(trimmed, () => {
      if (!mainWindow) return;
      if (mainWindow.isVisible() && !mainWindow.isMinimized()) {
        // 一键静音并隐藏窗口
        mainWindow.webContents.send('window:bossKeyTriggered');
        mainWindow.hide();
      } else {
        mainWindow.show();
        mainWindow.focus();
      }
    });
    if (ok) {
      currentBossKey = trimmed;
    }
    return ok;
  } catch {
    return false;
  }
}

function createTray() {
  if (tray) return;
  const iconImg = nativeImage.createFromPath(getIconPath()).resize({ width: 16, height: 16 });
  tray = new Tray(iconImg);
  tray.setToolTip('PrismPlay（棱镜）');

  const contextMenu = Menu.buildFromTemplate([
    {
      label: '显示 PrismPlay',
      click: () => {
        if (!mainWindow) return;
        mainWindow.show();
        mainWindow.focus();
      },
    },
    {
      label: '一键静音并隐藏（老板键）',
      click: () => {
        if (!mainWindow) return;
        mainWindow.webContents.send('window:bossKeyTriggered');
        mainWindow.hide();
      },
    },
    { type: 'separator' },
    {
      label: '退出 PrismPlay',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);

  tray.setContextMenu(contextMenu);
  tray.on('click', () => {
    if (!mainWindow) return;
    if (mainWindow.isVisible()) {
      mainWindow.focus();
    } else {
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

function createWindow() {
  const iconPath = getIconPath();

  const windowOptions: Electron.BrowserWindowConstructorOptions = {
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 620,
    frame: false,
    titleBarStyle: 'hidden',
    backgroundColor: '#121214',
    icon: iconPath,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: false,
      sandbox: false,
      webviewTag: false,
    },
  };

  mainWindow = new BrowserWindow(windowOptions);

  // 安全边界：禁止主渲染窗口被意外打开新窗口或跳转到不可信外部域名
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  const window=mainWindow;
  window.webContents.on('render-process-gone',(_,details)=>{
    record('renderer exit '+details.reason);
    if(smoke)app.exit(2);
  });
  window.webContents.once('did-finish-load',async()=>{
    record('renderer loaded');
    if(storeService.recoveredUpdate && !smoke){
      record('restored configuration from verified update backup');
      void dialog.showMessageBox(window,{
        type:'info',title:'配置已恢复',message:'更新后的配置缺失或损坏，已恢复更新前的备份。'
      });
    }
    if(!smoke)return;
    try{
      for(let n=0;n<60;n++){
        const rendered=await window.webContents.executeJavaScript("Boolean(document.querySelector('main[data-app-ready=true]')?.innerText.trim())");
        if(rendered){record('smoke passed');app.exit(0);return}
        await new Promise(resolve=>setTimeout(resolve,250));
      }
      app.exit(3);
    }catch(error){failed(error)}
  });
  window.webContents.on('did-fail-load',(_,code,_desc,_url,main)=>{
    if(main && code!==-3)failed(new Error('页面加载失败 '+code));
  });
  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    const devUrl = process.env.VITE_DEV_SERVER_URL;
    const isAllowed =
      targetUrl.startsWith('file://') ||
      (devUrl ? targetUrl.startsWith(devUrl) : false);
    if (!isAllowed) {
      event.preventDefault();
    }
  });

  // Windows 11 尝试开启亚克力深色材质（不支持时静默回退至深色半透明底色）
  if (process.platform === 'win32') {
    try {
      (mainWindow as unknown as { setBackgroundMaterial?: (m: string) => void }).setBackgroundMaterial?.(
        'acrylic'
      );
    } catch {
      // ignore on older Windows
    }
  }

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });

  mainWindow.on('maximize', () => {
    mainWindow?.webContents.send('window:maximizedChanged', true);
  });

  mainWindow.on('unmaximize', () => {
    mainWindow?.webContents.send('window:maximizedChanged', false);
  });

  mainWindow.on('enter-full-screen', () => {
    mainWindow?.webContents.send('window:fullScreenChanged', true);
  });

  mainWindow.on('leave-full-screen', () => {
    mainWindow?.webContents.send('window:fullScreenChanged', false);
    // 在原生退出全屏事件完成后的下一帧精准恢复窗口最大化状态或原始尺寸
    setTimeout(() => {
      restoreWindowAfterFullScreen();
    }, 30);
  });

  mainWindow.on('close', (event) => {
    if (!isQuitting && storeService.getSettings().minimizeToTray) {
      event.preventDefault();
      mainWindow?.hide();
    }
  });

  mainWindow.on('closed', () => {
    setPowerSaveBlocker(false);
    mainWindow = null;
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    void mainWindow.loadURL(devUrl);
  } else {
    void mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  // 自动更新静默检查 & Alist 状态推送绑定
  if(safe)return;
  updaterService.init(mainWindow, storeService.getSettings().autoCheckUpdate);
  alistManager.init(mainWindow);
}

// 单实例锁
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    const bootSettings = storeService.getSettings();
    if(!safe)await applyElectronProxy(bootSettings.proxyUrl).catch(err=>record('proxy',err));
    await webdavProxyService.ensureStarted();

    registerIpcHandlers({
      getWindow: () => mainWindow,
      toggleMiniMode,
      getMiniMode: () => isMiniMode,
      setFullScreen: setWindowFullScreen,
      fitVideoAspect: fitWindowToAspectRatio,
      setPowerSaveBlocker,
      registerBossKey,
      forceClose: () => {
        isQuitting = true;
        mainWindow?.close();
        app.quit();
      },
    });

    createWindow();
    if(safe)return;
    createTray();
    registerBossKey(bootSettings.bossKey);

    // 若用户配置了本机 alist.exe 且开启自动托管，则在后台静默拉起（无黑框）
    if (bootSettings.alistAutoStart && bootSettings.alistExePath) {
      void alistManager.start(bootSettings.alistExePath);
    }
  }).catch(failed);

  app.on('before-quit', () => {
    isQuitting = true;
    setPowerSaveBlocker(false);
    dlnaService.destroy();
    webdavProxyService.close();
    void alistManager.stop();
  });

  app.on('will-quit', () => {
    globalShortcut.unregisterAll();
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
