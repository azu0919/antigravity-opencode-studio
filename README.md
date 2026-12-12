# Antigravity OpenCode Studio

**简体中文** · [English](./README.en.md) · [繁體中文](./README.zh-TW.md) · [日本語](./README.ja.md)

一套开箱即用的本地双机协同工具链：让 **Google Antigravity** 担任本地总控（规划、探索、审查、测试），自动把中大型/多仓编码任务派发给本地 **OpenCode（Google AI Ultra 独立月度池）** 并行执行，并在输入框左上角提供 **无框双机器人动画 + 实时任务监控 + 会话级独立开关 + 桌宠地形避让**（基于 Obsidian Prism Ch27 扩展）。

![Antigravity OpenCode Studio 无框双机、实时任务条与桌宠地形避让实景](./docs/assets/hero-studio.png)

---

## 最省事安装方式：直接发给你的 AI

把下面这段话直接复制发给你的 Antigravity（把仓库地址换成实际的 GitHub URL）：

> 帮我克隆 `https://github.com/azu0919/antigravity-opencode-studio`，严格按照仓库里的 `AI_INSTALL.zh-CN.md`（或 `AI_INSTALL.md`）为我本机完成安装、配置、体检与热重载生效；如果需要我手动登录 Google AI Ultra 账号或点确认，再提醒我。

AI 会自动读取 [`AI_INSTALL.zh-CN.md`](./AI_INSTALL.zh-CN.md)（中文）或 [`AI_INSTALL.md`](./AI_INSTALL.md)（English），检查缺项、运行幂等安装器并验证全部单测与通道预算。

---

## 核心特性

1. **Antigravity 主控 + OpenCode 自动分工（`plugins/opencode-master`）**
   - 小改（`<= 2` 文件且 `<= 40` 行）由反重力直接写完，零交接延迟；中大型改造与多仓任务自动派给本地 OpenCode。
   - 零依赖并发调度器 `opencode-parallel.mjs`：支持 `1..4` 路并行（默认 3 路）、HTTP `429` 自动熔断、同仓 `git worktree` 隔离、实时写入 `jobs[]` 队列。
2. **OpenCode 零折损提速配置（`opencode-config/AGENTS.md` + `opencode.json`）**
   - 在 OpenCode 中挂载本地 `agy-fast` MCP 并加载 `@tarquinen/opencode-dcp` 自动瘦身长上下文。
   - 全局 `AGENTS.md` 直接内联 `tools["agy-fast"]` 5 个工具的精确 JS 参数签名，首轮跳过 `search()` 工具探查（在 `gemini-4-neon#xhigh` 档位下实测每单立省约 25–50 秒）。
3. **无框双机实时监控 + 桌宠地形融合 + 切页丝滑优化（`obsidian-prism-addon/`）**
   - **无框悬浮双机**：紧贴输入框左上边缘，自动避让排队卡片与右侧概览栏。
   - **免点击直看执行中任务**：空闲时不占位；执行中在双机右侧自动浮出最多 3 条极细半透明任务条，实时显示 `任务名 + 当前阶段（深度思考中 / 批量改代码 / 搜代码 / 跑校验测试 / 排队中）+ 跳秒计时`。
   - **双页签磨砂浮层**：
     - **`任务`**：实时队列 + 最近 5 条已完成记录，点击任意行原地展开目录与最新进展摘要。
     - **`模型与额度`**：实时切换 `Gemini 4 Neon / Hydrogen / Carbon / 3.5 Flash-Lite` 与 4 档推理强度（`低 / 中 / 高 / 极高`），查看今日与近 30 天本机实耗。
   - **每个会话完全独立**：按 Antigravity 会话 ID（`sessions/<cid>/` + `[cid:...]` 任务标记）隔离开关、模型、双机状态与任务列表，多窗口并行互不串台。
   - **桌宠屋顶地形避让**：自动将双机器人、微胶囊与任务条的右边界同步给 Obsidian Prism 原生 `leftReserveWidth`，所有像素宠与小螃蟹自动让位，不再钻到控件后面被遮挡。
   - **页面/会话切换丝滑优化**：Ch27 无框双机采用 rAF 合并测量、零同步回流（`__agPrismOcStudioGeom` 缓存）桌宠避让、DOM/SVG 差量更新与会话内存快照，切换对话零闪烁零卡顿；RPC 支持 `fast` 非阻塞缓存直出。
4. **WallpaperMachine 本地壁纸引擎接入 + 沙箱动态网页壁纸（方案 2）**
   - **自动发现本地壁纸库**：macOS 自动发现 `~/Library/Application Support/WallpaperMachine/Library`（兼容标准 Steam Workshop `431960` 目录结构）。
   - **只读无网回环沙箱**：以 `sandbox="allow-scripts"`（无 `allow-same-origin`）、零外网 CSP、单 fd 路径监牢、自动静音、自动注入 `wallpaperPropertyListener` 默认参数与失焦/隐藏挂起安全渲染 `web` 动态壁纸。
   - **切页零开销软暂停**：WallpaperMachine 方案 2 的沙箱 `web` 壁纸新增零开销 `rAF` 软暂停（切换对话瞬时让帧、切走 15–20 秒后才释放显存，不再因短暂切换反复重载 WebGL/Spine 包）。
   - **跟随桌面自动切换**：轮询 `WallpaperMachine/status.json` 自动同步当前桌面壁纸（`video` / `web` 原生动态渲染，`scene` 无 DLC 时自动封面兜底）。
   - **Prism Dock 原生画廊集成**：解锁 `Web` 筛选胶囊与一键「同步壁纸库 / 跟随桌面」控件。
5. **干净无侵入、支持一键回滚**
   - 本仓库**不包含**任何第三方 `obsidian-prism` 本体源码，仅包含我们自研的 Ch27（4 个文件）与 WallpaperMachine 方案 2（2 个文件）及对应幂等补丁脚本。
   - 补丁前分别自动备份原文件到 `<obsidian-prism>/.opencode-studio-backup/` 与 `.wallpaper-machine-backup/`，随时可 `npm run uninstall-wallpaper` 单独卸载壁纸补丁，或 `node scripts/install.mjs --uninstall-prism --reload-prism` 逆序字节级完整还原。

---

## 界面与架构预览

### 双页签控制台 & 双机四态动画

![双页签磨砂控制台与双机四态动画](./docs/assets/control-popover.png)

### 本地双机路由 & WallpaperMachine 方案 2 沙箱架构

![本地双机并行路由与 WallpaperMachine 沙箱壁纸架构](./docs/assets/architecture-wallpaper.png)

---

## 目录结构

```text
├── README.md                             # 项目主文档（简体中文）
├── README.en.md                          # English documentation
├── README.zh-TW.md                       # 繁體中文文件
├── README.ja.md                          # 日本語ドキュメント
├── AI_INSTALL.md                         # 专为 AI 编写的确定性安装与验收 SOP（English）
├── AI_INSTALL.zh-CN.md                   # 专为 AI 编写的确定性安装与验收 SOP（简体中文）
├── docs/assets/                          # README 高分界面与架构展示图
├── plugins/opencode-master/              # Antigravity 总控插件（规则、/delegate 技能、会话态与并发调度器）
├── opencode-config/AGENTS.md             # OpenCode 全局提速规则（内联 agy-fast 精确签名）
├── obsidian-prism-addon/                 # 自研 Obsidian Prism 扩展（4 个 Ch27 文件 + 2 个 WallpaperMachine 方案 2 文件）
└── scripts/
    ├── doctor.mjs                        # 环境体检（支持 --json 供 AI 解析）
    ├── install.mjs                       # 一键幂等安装器（支持 --dry-run / --reload-prism / --skip-wallpaper）
    ├── patch-obsidian-prism.mjs          # Ch27 幂等安全补丁器（支持 --uninstall 还原）
    ├── patch-obsidian-prism.test.mjs     # Ch27 补丁器与回滚端到端单测
    ├── patch-wallpaper-machine.mjs       # WallpaperMachine 方案 2 幂等安全补丁器（支持 --uninstall 还原）
    └── patch-wallpaper-machine.test.mjs  # WallpaperMachine 补丁器与回滚端到端单测
```

---

## 手动安装（不用 AI 时）

### 前置条件
- Node.js `>= 20`、`sqlite3`（macOS 自带）
- 推荐安装 `ripgrep`（`brew install ripgrep`）
- 安装 [OpenCode CLI](https://opencode.ai) 并登录个人 Google AI Ultra 账号：`opencode auth login`
- 在 Antigravity 插件市场中安装 `agy-fast`（强烈推荐）、`ponytail`（可选）与 `obsidian-prism`（可选，用于双机可视化界面）

### 安装与体检命令
```bash
git clone https://github.com/azu0919/antigravity-opencode-studio.git
cd antigravity-opencode-studio

# 1. 环境体检
npm run doctor

# 2. 预演检查（不写入任何文件）
npm run install:dry-run

# 3. 正式安装并热重载 Obsidian Prism 守护进程
npm run install-all

# 4. 运行自检单测
npm test
```

如需卸载 Obsidian Prism 补丁并恢复原文件：
```bash
# 仅卸载 WallpaperMachine 方案 2 壁纸补丁
npm run uninstall-wallpaper

# 逆序卸载 WallpaperMachine 补丁 + Ch27 补丁并热重载守护进程
node scripts/install.mjs --uninstall-prism --reload-prism
```

---

## 注意事项与隐私说明

- **Google AI Ultra 第三方试点条款**：通过 OpenCode 使用 Google AI Ultra 独立月度池目前走 Google 非付费服务条款（对话与代码片段可能用于模型改进），**含敏感生产密钥或极高机密业务代码请把该会话开关拨到 `OFF`（留在反重力主池）或改用付费 Gemini API Key**。
- **额度显示说明**：Google 官方尚未开放第三方试点池剩余 `%` 查询接口，面板展示的为本机 `opencode stats` 真实累计消耗 Token 与 `429` 限流状态，绝不虚构剩余百分比。

## License

[MIT](./LICENSE)
