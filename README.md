# PrismPlay（棱镜）

Windows 11 深色毛玻璃风格的个人云盘影院海报墙与 4K 桌面播放器，基于 **Electron + Vite + React + TypeScript + Tailwind CSS** 构建（纯 JS + 内置 `ffmpeg-static` 架构，零本地 C++ 编译依赖），支持通过 GitHub Actions 云端一键打包 NSIS 安装包并自动发布到 GitHub Releases。

## 核心特性

- **个人云盘海报墙（Alist / WebDAV + TMDB）**
  - 原生直连 WebDAV `PROPFIND` 递归扫描（绕过系统代理对 `127.0.0.1` 的干扰），支持夸克、百度、阿里、123、天翼等多云盘标签区分与筛选。
  - 自动解析剧集季/集、分辨率与规格（4K / 1080P / HDR / 蓝光原盘），自动关联同目录外挂字幕并调用 TMDB v3 刮削海报、剧照与演职员，海报自动本地磁盘缓存。
  - 支持本机 `alist.exe` 无黑框静默托管（随应用自启、退出时自动关闭）。
- **全本地化影视资源库 + 一键导入个人网盘**
  - 原生直连解析公开腾讯文档资源表（默认集成「免费分享电影合集资源表」，也可自定义其他腾讯文档表格链接），零网页嵌入、本地 JSON 持久化缓存、支持多工作表分类与毫秒级繁简模糊搜索。
  - 首次一次性扫码绑定夸克/百度网盘账号后，支持**卡片「一键导入网盘」**或弹窗精细勾选分享文件并选择目标保存目录；导入完成后自动触发 WebDAV 扫描与 TMDB 海报刮削，直接点击即可观看。
- **4K 影院级播放与内置 FFmpeg 转码**
  - 本地 WebDAV 302 鉴权隔离代理（重定向网盘 CDN 时自动剥离 `Authorization` 并透传 `Range`）。
  - 内置 FFmpeg 视频无损直通 (`-c:v copy`) + AC3/DTS/多音轨实时转码 AAC，支持 MKV 内封字幕抽取、多字幕样式/偏移微调、200% 软件音量增益与夜间人声增强。
  - 支持一键调用外置播放器（PotPlayer / MPV / VLC）、局域网 DLNA 投屏、迷你置顶窗与离线缓存。

## 快速开始（本地开发与构建）

```bash
# 安装依赖
npm install

# 静态类型检查（渲染进程 + Electron 主进程）
npm run typecheck

# 构建渲染进程与主进程
npm run build

# 打包 Windows NSIS 安装包
npm run package:win
```

## 云端自动打包发布（GitHub Actions）

1. 将代码推送到 GitHub 仓库的 `main` 分支（确保保留 `.github/workflows/build-windows.yml` 与 `build/icon.png`）。
2. 在仓库 **Settings → Actions → General → Workflow permissions** 中开启 **Read and write permissions**。
3. 推送到 `main` 分支、推送 `v*` 标签（如 `v1.5.0`），或在 **Actions** 页面手动点击 **Run workflow**，云端将在 `windows-latest`（Node.js 20）环境下自动构建、发布 GitHub Release（含 NSIS 安装包与 `latest.yml`）并上传 Artifact。

## 常用快捷键

- `Space` / 单击画面：播放 / 暂停
- `← / →`：后退 / 快进 5 秒（全屏不退出）；`Shift + ← / →`：进退 30 秒
- 长按 `→` 或长按视频画面：临时 2x / 3x 倍速，松手恢复
- `↑ / ↓` / 鼠标滚轮：调节音量 ±5%（支持最高 200% 软件放大）；`M`：静音/恢复
- `F` / `Enter` / 双击画面：窗口级原生全屏切换（静止 2.5 秒自动隐藏控制栏与光标）
- `C`：打开 / 关闭字幕快捷切换浮层；`[` / `]`：外挂字幕时间轴微调 `-0.5s` / `+0.5s`
- `S`：一键无损截图保存（`片名_时间戳.png`）
- `N`：卡顿提示时一键切换至最快备用线路（自动序号对齐并续播）
- `?`：打开快捷键速查浮层
- `Alt + B`（可在设置自定义）：全局老板键，一键静音并隐藏窗口
