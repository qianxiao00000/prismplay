# PrismPlay（棱镜）

Windows 11 深色毛玻璃风格的多源聚合桌面观影播放器，基于 **Electron + Vite + React + TypeScript + Tailwind CSS** 构建，全纯 JS 依赖架构（零本地 C++ 编译依赖），支持通过 GitHub Actions 云端一键打包 NSIS 安装包并自动发布到 GitHub Releases。

## 云端自动打包发布（GitHub Actions）

1. 在 GitHub 创建一个新仓库，将本目录所有文件上传到 `main` 分支（确保保留 `.github/workflows/build-windows.yml` 与 `build/icon.png`）。
2. 在仓库的 **Settings → Actions → General → Workflow permissions** 中确认允许 **Read and write permissions**。
3. 推送到 `main` 分支、推送 `v*` 标签（如 `v1.0.0`），或在 **Actions** 页面手动点击 **Run workflow**，云端将自动在 `windows-latest`（Node.js 20）环境下完成构建、发布 GitHub Release（含 NSIS 安装包与 `latest.yml`）并备份上传 Artifact。

## 片源配置说明

软件源码内**不包含任何硬编码片源地址**。打开应用后进入 **设置 → 片源池管理**，可自由添加或导入：
- 标准 JSON / REST 公开视频接口
- 公开 M3U / M3U8 播放列表 URL
- 个人 WebDAV 目录（支持 Basic Auth）

标准导入格式请参考 [examples/sources.example.json](./examples/sources.example.json)。

## 常用快捷键

- `Space`：播放 / 暂停
- `← / →`：后退 / 快进 5 秒；`Shift + ← / →`：进退 30 秒
- 长按 `→` 或长按视频画面：临时 2x / 3x 倍速，松手恢复
- 鼠标滚轮：调节音量（支持最高 200% 软件放大）
- `F`：全屏切换（静止 2.5 秒自动隐藏控制栏与光标）
- `S`：一键无损截图保存（`片名_时间戳.png`）
- `N`：卡顿提示时一键切换至最快备用线路（自动序号对齐并续播）
- `[` / `]`：外挂字幕时间轴微调 `-0.5s` / `+0.5s`
- `?`：打开快捷键速查浮层
- `Alt + B`（可在设置自定义）：全局老板键，一键静音并隐藏窗口
