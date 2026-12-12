# Antigravity OpenCode Studio

[简体中文](./README.md) · [English](./README.en.md) · **繁體中文** · [日本語](./README.ja.md)

一套開箱即用的本機雙機協作工具鏈：由 **Google Antigravity** 擔任本機總控（規劃、探索、審查、測試），自動將中大型與多儲存庫開發任務並行派發給本機 **OpenCode（Google AI Ultra 獨立月度額度池）** 執行，並在輸入框左上角提供 **無框雙機器人動畫 + 即時任務監控 + 工作階段獨立開關 + 桌寵地形避讓**（基於 Obsidian Prism Ch27 擴充）。

![Antigravity OpenCode Studio 無框雙機、即時任務列與桌寵地形避讓實景](./docs/assets/hero-studio.png)

---

## 最省事安裝方式：直接交給你的 AI

將以下這段話直接複製貼給你的 Antigravity（若有 Fork，請將儲存庫網址換成實際的 GitHub URL）：

> 請幫我複製 `https://github.com/azu0919/antigravity-opencode-studio`，嚴格依照儲存庫中的 `AI_INSTALL.md`（或 `AI_INSTALL.zh-CN.md`）為我的電腦完成安裝、設定、環境健檢與熱重載生效；若需要我手動登入 Google AI Ultra 帳號或點選確認，再提醒我。

AI 會自動讀取 [`AI_INSTALL.md`](./AI_INSTALL.md)（English）或 [`AI_INSTALL.zh-CN.md`](./AI_INSTALL.zh-CN.md)（简体中文），檢查缺少的相依套件、執行冪等安裝程式並驗證所有單元測試與通道大小預算。

---

## 核心特性

1. **Antigravity 主控 + OpenCode 自動分工（`plugins/opencode-master`）**
   - 小幅修改（`<= 2` 個檔案且 `<= 40` 行）由 Antigravity 直接完成，零交接延遲；中大型重構與多儲存庫任務則自動派發給本機 OpenCode。
   - 零相依並行排程器 `opencode-parallel.mjs`：支援 `1..4` 路並行（預設 3 路）、HTTP `429` 自動熔斷、同儲存庫 `git worktree` 隔離，並即時寫入 `jobs[]` 佇列。
2. **OpenCode 零折損效能最佳化設定（`opencode-config/AGENTS.md` + `opencode.json`）**
   - 在 OpenCode 中掛載本機 `agy-fast` MCP 伺服器並載入 `@tarquinen/opencode-dcp` 自動精簡長上下文。
   - 全域 `AGENTS.md` 直接內嵌 `tools["agy-fast"]` 5 個工具的精確 JS 參數簽名，首輪直接跳過 `search()` 工具探查（在 `gemini-4-neon#xhigh` 檔位下實測每單現省約 25–50 秒）。
3. **無框雙機即時監控 + 桌寵地形融合 + 切換頁面絲滑效能最佳化（`obsidian-prism-addon/`）**
   - **無框懸浮雙機器人**：緊貼輸入框左上邊緣，自動避讓排隊卡片與右側概覽列。
   - **免點擊直看執行中任務**：閒置時不佔空間；執行中會在雙機右側自動浮出最多 3 條極細半透明任務列，即時顯示 `任務名稱 + 目前階段（深度思考中 / 批次改程式碼 / 搜尋程式碼 / 執行驗證測試 / 排隊中）+ 跳秒計時`。
   - **雙分頁霧面浮動面板**：
     - **`任務`**：即時佇列 + 最近 5 筆已完成紀錄，點擊任意一列即可原地展開工作目錄與最新進展摘要。
     - **`模型與額度`**：即時切換 `Gemini 4 Neon / Hydrogen / Carbon / 3.5 Flash-Lite` 與 4 檔推理強度（`低 / 中 / 高 / 極高`），檢視今日與近 30 天本機實際消耗。
   - **每個工作階段完全隔離**：依 Antigravity 工作階段 ID（`sessions/<cid>/` + `[cid:...]` 任務標記）獨立隔離雙機開關、模型、狀態與任務佇列，多視窗並行互不干擾。
   - **桌寵屋頂地形避讓**：自動將雙機器人、微膠囊與任務列的右邊界同步給 Obsidian Prism 原生 `leftReserveWidth`，所有像素寵物與小螃蟹都會自動讓位，不再鑽到介面後方被遮擋。
   - **頁面／工作階段切換絲滑效能最佳化**：Ch27 無框雙機採用 `rAF` 合併量測、零同步回流（`__agPrismOcStudioGeom` 快取）桌寵避讓、DOM/SVG 差量更新與工作階段記憶體快照，切換對話零閃爍零卡頓；RPC 支援 `fast` 非阻塞快取直出。
4. **WallpaperMachine 本機桌布引擎整合 + 沙箱動態網頁桌布（方案 2）**
   - **自動探索本機桌布庫**：macOS 自動偵測 `~/Library/Application Support/WallpaperMachine/Library`（相容標準 Steam Workshop `431960` 目錄結構）。
   - **唯讀無外網回環沙箱**：以 `sandbox="allow-scripts"`（不含 `allow-same-origin`）、零外網 CSP、單一 fd 路徑隔離、自動靜音、自動注入 `wallpaperPropertyListener` 預設參數以及失焦／隱藏暫停機制安全渲染 `web` 動態桌布。
   - **切換對話零負擔軟暫停**：WallpaperMachine 方案 2 的沙箱 `web` 桌布新增零負擔 `rAF` 軟暫停機制（切換對話瞬時讓出影格、離開 15–20 秒後才釋放顯示記憶體，不再因短暫切換反覆重載 WebGL/Spine 資源包）。
   - **跟隨桌面自動切換**：輪詢 `WallpaperMachine/status.json` 自動同步目前桌面桌布（`video` / `web` 原生動態渲染，`scene` 無 DLC 時自動以封面圖備援）。
   - **Prism Dock 原生圖庫整合**：解鎖 `Web` 篩選膠囊與一鍵「同步桌布庫 / 跟隨桌面」控制項。
5. **非侵入式修補架構，支援一鍵回滾**
   - 本儲存庫**不包含**任何第三方 `obsidian-prism` 本體原始碼，僅包含我們自研的 Ch27 擴充（4 個檔案）、WallpaperMachine 方案 2 擴充（2 個檔案）及對應的冪等修補腳本。
   - 套用修補前會自動將原始檔案分別備份至 `<obsidian-prism>/.opencode-studio-backup/` 與 `.wallpaper-machine-backup/`，隨時可透過 `npm run uninstall-wallpaper` 單獨移除桌布修補，或執行 `node scripts/install.mjs --uninstall-prism --reload-prism` 逆序位元組級完整回滾。

---

## 介面與架構預覽

### 雙分頁控制台 & 雙機四態動畫

![雙分頁霧面控制台與雙機四態動畫](./docs/assets/control-popover.png)

### 本機雙機路由 & WallpaperMachine 方案 2 沙箱架構

![本機雙機並行路由與 WallpaperMachine 沙箱桌布架構](./docs/assets/architecture-wallpaper.png)

---

## 目錄結構

```text
├── README.md                             # 專案主文件（简体中文）
├── README.en.md                          # English documentation
├── README.zh-TW.md                       # 繁體中文文件
├── README.ja.md                          # 日本語ドキュメント
├── AI_INSTALL.md                         # 專為 AI 編寫的確定性安裝與驗收手冊（English）
├── AI_INSTALL.zh-CN.md                   # 專為 AI 編寫的確定性安裝與驗收手冊（简体中文）
├── docs/assets/                          # README 高解析介面與架構展示圖
├── plugins/opencode-master/              # Antigravity 總控外掛（規則、/delegate 技能、工作階段狀態與並行排程器）
├── opencode-config/AGENTS.md             # OpenCode 全域提速規則（內嵌 agy-fast 精確簽名）
├── obsidian-prism-addon/                 # 自研 Obsidian Prism 擴充（4 個 Ch27 檔案 + 2 個 WallpaperMachine 方案 2 檔案）
└── scripts/
    ├── doctor.mjs                        # 環境健檢（支援 --json 供 AI 解析）
    ├── install.mjs                       # 一鍵冪等安裝程式（支援 --dry-run / --reload-prism / --skip-wallpaper）
    ├── patch-obsidian-prism.mjs          # Ch27 冪等安全修補器（支援 --uninstall 回滾）
    ├── patch-obsidian-prism.test.mjs     # Ch27 修補器與回滾端對端單元測試
    ├── patch-wallpaper-machine.mjs       # WallpaperMachine 方案 2 冪等安全修補器（支援 --uninstall 回滾）
    └── patch-wallpaper-machine.test.mjs  # WallpaperMachine 修補器與回滾端對端單元測試
```

---

## 手動安裝（不透過 AI 時）

### 前置需求
- Node.js `>= 20`、`sqlite3`（macOS 內建）
- 建議安裝 `ripgrep`（`brew install ripgrep`）
- 安裝 [OpenCode CLI](https://opencode.ai) 並登入個人 Google AI Ultra 帳號：`opencode auth login`
- 在 Antigravity 外掛市場安裝 `agy-fast`（強烈建議）、`ponytail`（選用）與 `obsidian-prism`（選用，用於雙機視覺化介面）

### 安裝與健檢指令
```bash
git clone https://github.com/azu0919/antigravity-opencode-studio.git
cd antigravity-opencode-studio

# 1. 環境健檢
npm run doctor

# 2. 預演檢查（不寫入任何檔案）
npm run install:dry-run

# 3. 正式安裝並熱重載 Obsidian Prism 背景常駐程式
npm run install-all

# 4. 執行自檢單元測試
npm test
```

如需移除 Obsidian Prism 修補並還原原始檔案：
```bash
# 僅移除 WallpaperMachine 方案 2 桌布修補
npm run uninstall-wallpaper

# 逆序移除 WallpaperMachine 修補 + Ch27 修補並熱重載背景常駐程式
node scripts/install.mjs --uninstall-prism --reload-prism
```

---

## 注意事項與隱私說明

- **Google AI Ultra 第三方試點條款**：透過 OpenCode 使用 Google AI Ultra 獨立月度額度池目前適用 Google 非付費服務條款（對話內容與程式碼片段可能用於模型改進）。**涉及敏感正式環境金鑰或高度機密商業程式碼時，請將該工作階段開關切換為 `OFF`（留在 Antigravity 主池），或改用付費 Gemini API Key。**
- **額度顯示說明**：Google 官方尚未開放第三方試點額度池的剩餘 `%` 查詢介面，面板呈現的是本機 `opencode stats` 的真實累計消耗 Token 與 `429` 限流狀態，絕不虛構剩餘百分比。

## License

[MIT](./LICENSE)
