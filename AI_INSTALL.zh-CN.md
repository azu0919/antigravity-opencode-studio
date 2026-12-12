# AI 自动安装操作手册 (`AI_INSTALL.zh-CN.md`)

[English](./AI_INSTALL.md) · **简体中文**

> **适用对象**：受用户委托在本机安装与配置 `antigravity-opencode-studio` 的 AI 编程助手（Google Antigravity、OpenCode、Claude Code 等）。

请严格按以下顺序逐步执行。**仅在**遇到必须由人工交互完成的步骤时（例如 `opencode auth login`、缺失插件市场组件、或需要 `sudo`/包管理器授权），才暂停并提示用户介入。

---

## 安全护栏（必须遵守）

1. **绝对不要**直接手动编辑 `~/.gemini/config/config.json` 来启用插件——若新安装的插件尚未生效，请提示用户在 Antigravity 的 **Plugins Manager** 中手动启用。
2. **绝对不要**强杀、退出或重启宿主 Antigravity 桌面客户端。热重载 Obsidian Prism 时，仅对已校验的 `obsidian-prism/sidecars/daemon/main.mjs` sidecar 进程发送 `SIGTERM`（`node scripts/install.mjs --reload-prism` 已内置安全校验与处理）。
3. **绝对不要**打印、复制或提交用户的 Token、Cookie 或 OAuth 凭据。
4. **绝对不要**尝试绕过登录或验证码（CAPTCHA）校验；请引导用户在本地终端中以交互方式运行 `opencode auth login`。

---

## Step 1：运行环境体检（Environment Doctor）

在已克隆的仓库根目录执行：

```bash
node scripts/doctor.mjs --json
```

逐项检查返回的 `checks[]`：
- `node`：必须 `>= 20`。若缺失或版本过低，请先让用户升级 Node.js。
- `ripgrep`：若为 `warn`，通过 `brew install ripgrep`（macOS）或对应系统包管理器安装（可选，但可让 `agy-fast` 搜索提速约 10 倍）。
- `sqlite3`：用于读取 OpenCode 实时任务数据库（macOS 已内置；Linux 请安装 `sqlite3`）。
- `opencode`：若为 `fail`，引导或协助安装 OpenCode CLI（`https://opencode.ai`）并验证 `opencode --version`。
- `plugin-agy-fast`：强烈推荐。若缺失，建议先让用户在 Antigravity 中安装 `agy-fast`，以便 `install.mjs` 自动将其 MCP 挂载到 OpenCode。
- `plugin-obsidian-prism`：可选可视化层。若已安装，`install.mjs` 会自动打上 Ch27（`opencodeStudio`）+ 桌宠地形避让补丁；若未安装，可先让用户安装 `obsidian-prism`，或使用 `--skip-prism` 继续。
- `wallpaper-machine-addon`：可选 WallpaperMachine 方案 2 扩展层。报告 `vendor/wallpaper/wallpaper-machine-follow.mjs` 是否已补丁到 `obsidian-prism`，并在 macOS 上检查 `~/Library/Application Support/WallpaperMachine/Library` 是否存在。

---

## Step 2：预演检查与一键幂等安装

先在不修改任何文件的前提下预演全部变更：

```bash
node scripts/install.mjs --dry-run
```

若预演干净退出（退出码 `0`），执行正式安装并安全热重载 Obsidian Prism sidecar：

```bash
node scripts/install.mjs --reload-prism
```

该脚本会以幂等方式执行以下操作：
1. 将 `plugins/opencode-master` 安装到 `~/.gemini/config/plugins/opencode-master`（完整保留已有的 `~/.gemini/cache/opencode-master/` 状态）。
2. 写入 `~/.config/opencode/AGENTS.md`（若原文件内容不同会自动备份为 `AGENTS.md.bak`），并合并更新 `~/.config/opencode/opencode.json`，以本机实际的 `process.execPath` 和 `~/.gemini/config/plugins/agy-fast/dist/mcp-server.mjs` 挂载本地 `agy-fast` MCP，同时配置 `@tarquinen/opencode-dcp@latest`。
3. 若检测到 `~/.gemini/config/plugins/obsidian-prism/cdp.js`：
   - 将 Ch27 原挂钩文件备份至 `~/.gemini/config/plugins/obsidian-prism/.opencode-studio-backup/`，复制 4 个 Ch27 扩展文件，应用 10 处幂等挂钩补丁（含 `ui-runtime.js` 桌宠地形 `leftReserveWidth` 避让与会话 ID 隔离广播），清理 `.bundle-cache/ch1.json` 与 `.bundle-cache/ch-opencodeStudio.json`，并运行 `node --test src/daemon/opencode-studio-rpc.test.mjs`。
   - 除非传入 `--skip-wallpaper`，还会运行 WallpaperMachine 方案 2 补丁器（`patch-wallpaper-machine.mjs`）：将涉及的 21 个原文件备份至 `.wallpaper-machine-backup/`，复制 `vendor/wallpaper/wallpaper-machine-follow.mjs` 与 `wallpaper-machine-scheme2.test.mjs`，应用全部 21 处幂等挂钩补丁（沙箱动态 Web 壁纸 + macOS WallpaperMachine 自动跟随），清理 `.bundle-cache/ch-wallpaper.json` 与 `.bundle-cache/ch-prismDock.json`，并运行 `node --test vendor/wallpaper/wallpaper-machine-scheme2.test.mjs`。
   - 仅向经过校验（核对 cwd 与 `ps -o command=` 包含 `obsidian-prism`）的 `obsidian-prism/sidecars/daemon/main.mjs` sidecar PID 发送 `SIGTERM`，让 Antigravity 自动拉起加载新产物的新进程。

若 `patch-obsidian-prism.mjs` 或 `patch-wallpaper-machine.mjs` 报告锚点不匹配（上游 `obsidian-prism` 行内容发生变化）：
- **不要**强行覆盖；请检查报错文件中的不匹配位置，做最小化适配，或使用 `--skip-wallpaper` / `--skip-prism` 重新执行并将差异报告给用户。

---

## Step 3：验证测试、OpenCode MCP 与鉴权状态

运行全部校验检查：

```bash
npm test
node scripts/doctor.mjs
```

若已安装 `opencode`，验证常驻服务与已挂载插件：

```bash
opencode mcp list
opencode plugin list
opencode auth list
```

- 确认 `opencode mcp list` 中 `agy-fast` 显示已连接。
- 确认 `opencode plugin list` 中包含 `opencode-dcp`。
- 若已对 `obsidian-prism` 应用补丁，验证 Ch7（`wallpaper <= 65,536 B`）、Ch20（`prismDock <= 294,912 B`）与 Ch27（`opencodeStudio <= 65,536 B`）全部满足通道体积预算：
  ```bash
  cd ~/.gemini/config/plugins/obsidian-prism && node -e "const cdp = require('./cdp.js'); const cfg = cdp.readConfig(); new Function(cdp.buildOpenCodeStudioChannel(cfg)); const b = cdp.getChannelBudgetReport(); const ids = ['wallpaper', 'prismDock', 'opencodeStudio']; const out = ids.map(id => b.channels.find(c => c.id === id)); console.log(JSON.stringify(out, null, 2)); if (out.some(ch => !ch?.withinBudget)) process.exit(1);"
  ```

---

## Step 4：最终交付与用户提醒

简明汇报以下结果：
1. 本次已完成安装与验收的组件清单（`opencode-master`、OpenCode `AGENTS.md` + `opencode.json`、`obsidian-prism` Ch27 + 桌宠地形避让 + WallpaperMachine 方案 2）。
2. 仍需用户手动完成的步骤：
   - 若 `opencode auth list` 未显示 Google AI Ultra：请提示用户在终端执行 `opencode auth login` 并选择 **Google AI Ultra**（个人 `@gmail.com`）。
   - 请提示用户在 Antigravity 的 **Plugins Manager** 中确认已启用 `OpenCode Master`（`opencode-master`）（若规则尚未加载，新建一个对话或重新加载即可生效）。
3. 附带一键回滚命令备查：
   ```bash
   # 仅卸载 WallpaperMachine 方案 2 壁纸补丁
   node scripts/install.mjs --uninstall-wallpaper --reload-prism

   # 逆序卸载 WallpaperMachine 方案 2 与 Ch27 补丁并热重载
   node scripts/install.mjs --uninstall-prism --reload-prism
   ```
