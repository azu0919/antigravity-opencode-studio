# Antigravity OpenCode Studio

[简体中文](./README.md) · [English](./README.en.md) · [繁體中文](./README.zh-TW.md) · **日本語**

すぐに使えるローカル デュアルエージェント連携ツールチェーンです。**Google Antigravity** がローカルの司令塔（設計・調査・レビュー・テスト）を担い、中〜大規模な改修や複数リポジトリにまたがる実装タスクをローカルの **OpenCode（Google AI Ultra 独立月間プール）** へ自動で並列ディスパッチします。さらに、入力欄の左上に **フレームレス デュアルロボット アニメーション + リアルタイムタスク監視 + 会話ごとの独立トグル + デスクトップペット地形回避** を統合しています（Obsidian Prism Ch27 拡張）。

![Antigravity OpenCode Studio フレームレス双機・リアルタイムタスクバー・ペット地形回避プレビュー](./docs/assets/hero-studio.png)

---

## 一番かんたんな導入方法：AI にそのまま送る

下のメッセージをそのままコピーして Antigravity に送信してください（フォーク先を使う場合はリポジトリ URL を差し替えてください）：

> `https://github.com/azu0919/antigravity-opencode-studio` をクローンし、リポジトリ内の `AI_INSTALL.md` に厳密に従ってローカル環境へのインストール・設定・環境診断・ホットリロードを実行してください。Google AI Ultra への手動ログインや確認操作が必要な場合のみ知らせてください。

AI が [`AI_INSTALL.md`](./AI_INSTALL.md)（英語）または [`AI_INSTALL.zh-CN.md`](./AI_INSTALL.zh-CN.md)（簡体字中国語）を自動で読み込み、不足コンポーネントの確認、冪等インストーラーの実行、単体テストおよびチャンネルサイズ予算の検証まで完了します。

---

## 主な機能

1. **Antigravity マスター + OpenCode 自動分業（`plugins/opencode-master`）**
   - 小規模な変更（`<= 2` ファイルかつ `<= 40` 行）は Antigravity が引き継ぎオーバーヘッドなしで直接編集し、中〜大規模な改修やマルチリポジトリ作業は自動でローカル OpenCode に委譲します。
   - 依存ゼロの並列スケジューラー `opencode-parallel.mjs`：`1..4` 並列実行（既定 3 並列）、HTTP `429` 自動サーキットブレーカー、同一リポジトリでの `git worktree` 分離、`jobs[]` キューのリアルタイム更新に対応します。
2. **品質を落とさない OpenCode 高速化設定（`opencode-config/AGENTS.md` + `opencode.json`）**
   - OpenCode にローカル `agy-fast` MCP サーバーをマウントし、`@tarquinen/opencode-dcp` で長いコンテキストを自動的に圧縮します。
   - グローバル `AGENTS.md` に `tools["agy-fast"]` 全 5 ツールの正確な JS 引数シグネチャをインライン記載し、初手の `search()` 探索を省略します（`gemini-4-neon#xhigh` 環境の実測で 1 タスクあたり約 25〜50 秒を短縮）。
3. **フレームレス デュアルロボット監視 + デスクトップペット地形回避 + ページ切替の滑らか最適化（`obsidian-prism-addon/`）**
   - **フレームレス浮遊デュアルロボット**：入力欄の左上端にぴったり配置され、送信待ちカードや右側の概要バーを自動で避けます。
   - **ワンクリック不要の実行中タスク表示**：待機時はスペースを消費せず、実行中はロボット右側に最大 3 本の極細半透明タスクバーを自動表示し、`タスク名 + 現在のフェーズ（熟考中 / 一括編集 / コード検索 / 検証テスト / キュー待機）+ 経過秒タイマー` をリアルタイム更新します。
   - **2 タブ構成のすりガラス ポップオーバー**：
     - **`タスク`**：リアルタイムキューと直近 5 件の完了履歴を表示。任意の行をクリックすると作業ディレクトリと最新サマリーをその場で展開します。
     - **`モデルとクォータ`**：`Gemini 4 Neon / Hydrogen / Carbon / 3.5 Flash-Lite` と 4 段階の推論強度（`低 / 中 / 高 / 極高`）を即時切り替えでき、本日および過去 30 日間のローカル消費トークンを確認できます。
   - **会話ごとの完全分離**：Antigravity の会話 ID（`sessions/<cid>/` + `[cid:...]` ジョブタグ）単位でオン/オフ、モデル、ロボット状態、タスク一覧を分離し、複数ウィンドウの同時稼働でも混線しません。
   - **デスクトップペット屋根地形回避**：デュアルロボット・ピルバッジ・タスクバーの右端座標を Obsidian Prism ネイティブの `leftReserveWidth` に自動同期し、ピクセルペットやカニが UI の裏に隠れないよう自然に道を譲ります。
   - **ページ／セッション切替の滑らか最適化**：Ch27 フレームレス デュアルロボットは `rAF` 統合計測、`__agPrismOcStudioGeom` キャッシュによる同期リフローゼロのペット回避、DOM/SVG 差分更新、インメモリ セッションスナップショットを採用し、会話切替時のちらつき・引っかかりを解消。RPC も非ブロッキングの `fast` キャッシュ即時応答に対応します。
4. **WallpaperMachine ローカル壁紙エンジン連携 + サンドボックス動的 Web 壁紙（Scheme 2）**
   - **ローカル壁紙ライブラリの自動検出**：macOS で `~/Library/Application Support/WallpaperMachine/Library` を自動検出します（標準の Steam Workshop `431960` ディレクトリ構成に対応）。
   - **読み取り専用・完全オフライン ループバック サンドボックス**：`sandbox="allow-scripts"`（`allow-same-origin` なし）、外部通信ゼロ CSP、単一 fd パス隔離、自動ミュート、`wallpaperPropertyListener` 既定値自動注入、フォーカス喪失／非表示時の一時停止で `web` 動的壁紙を安全に描画します。
   - **切替時のゼロオーバーヘッド ソフト一時停止**：Scheme 2 のサンドボックス `web` 壁紙にゼロオーバーヘッドの `rAF` ソフト一時停止を追加。会話切替の瞬間にフレームを譲り、15〜20 秒離れた場合のみ VRAM を解放するため、短い往復切替で WebGL/Spine アセットが毎回再読み込みされません。
   - **デスクトップ自動追従**：`WallpaperMachine/status.json` をポーリングして現在のデスクトップ壁紙を自動同期します（`video` / `web` はネイティブ動的描画、DLC なしの `scene` は自動でカバー画像フォールバック）。
   - **Prism Dock ネイティブギャラリー統合**：`Web` フィルターピルとワンクリックの「ライブラリ同期 / デスクトップ追従」操作を解放します。
5. **非侵襲パッチ設計とワンクリック ロールバック**
   - 本リポジトリにはサードパーティ製 `obsidian-prism` 本体のソースコードを**一切含まず**、独自開発の Ch27 拡張（4 ファイル）、WallpaperMachine Scheme 2 拡張（2 ファイル）、および冪等パッチスクリプトのみで構成されています。
   - パッチ適用前に元ファイルを `<obsidian-prism>/.opencode-studio-backup/` と `.wallpaper-machine-backup/` へ自動バックアップします。壁紙パッチのみの解除は `npm run uninstall-wallpaper`、両方の逆順バイト単位完全復元は `node scripts/install.mjs --uninstall-prism --reload-prism` でいつでも実行できます。

---

## UI・アーキテクチャ プレビュー

### 2 タブ コントロールセンター & 4 状態ロボット アニメーション

![2 タブ すりガラス コントロールセンターと 4 状態デュアルロボット](./docs/assets/control-popover.png)

### ローカル デュアルエージェント ルーティング & WallpaperMachine Scheme 2 サンドボックス

![ローカル並列ルーティングと WallpaperMachine Scheme 2 サンドボックス構成](./docs/assets/architecture-wallpaper.png)

---

## ディレクトリ構成

```text
├── README.md                             # メインドキュメント（簡体字中国語）
├── README.en.md                          # English documentation
├── README.zh-TW.md                       # 繁體中文ドキュメント
├── README.ja.md                          # 日本語ドキュメント
├── AI_INSTALL.md                         # AI 向け決定論的インストール・検証手順書（English）
├── AI_INSTALL.zh-CN.md                   # AI 向け決定論的インストール・検証手順書（簡体字中国語）
├── docs/assets/                          # README 用高解像度 UI・構成プレビュー画像
├── plugins/opencode-master/              # Antigravity マスタープラグイン（ルール、/delegate スキル、状態管理、並列スケジューラー）
├── opencode-config/AGENTS.md             # OpenCode グローバル高速化ルール（agy-fast 正確シグネチャ内包）
├── obsidian-prism-addon/                 # 独自 Obsidian Prism 拡張（Ch27 4 ファイル + WallpaperMachine Scheme 2 2 ファイル）
└── scripts/
    ├── doctor.mjs                        # 環境診断（AI パース向け --json 対応）
    ├── install.mjs                       # ワンショット冪等インストーラー（--dry-run / --reload-prism / --skip-wallpaper）
    ├── patch-obsidian-prism.mjs          # Ch27 冪等安全パッチャー（--uninstall 復元対応）
    ├── patch-obsidian-prism.test.mjs     # Ch27 パッチャー＆ロールバック E2E 単体テスト
    ├── patch-wallpaper-machine.mjs       # WallpaperMachine Scheme 2 冪等安全パッチャー（--uninstall 復元対応）
    └── patch-wallpaper-machine.test.mjs  # WallpaperMachine パッチャー＆ロールバック E2E 単体テスト
```

---

## 手動インストール（AI を使わない場合）

### 前提条件
- Node.js `>= 20`、`sqlite3`（macOS 標準搭載）
- `ripgrep` の導入を推奨（`brew install ripgrep`）
- [OpenCode CLI](https://opencode.ai) をインストールし、個人の Google AI Ultra アカウントでログイン：`opencode auth login`
- Antigravity のプラグインマネージャーから `agy-fast`（強く推奨）、`ponytail`（任意）、`obsidian-prism`（任意：デュアルロボット可視化 UI 用）をインストール

### インストール・環境診断・テストコマンド
```bash
git clone https://github.com/azu0919/antigravity-opencode-studio.git
cd antigravity-opencode-studio

# 1. 環境診断
npm run doctor

# 2. ドライラン確認（ファイルを一切書き換えません）
npm run install:dry-run

# 3. 本インストール＆Obsidian Prism デーモンをホットリロード
npm run install-all

# 4. 検証用単体テストを実行
npm test
```

Obsidian Prism パッチをアンインストールして元ファイルへ復元する場合：
```bash
# WallpaperMachine Scheme 2 壁紙パッチのみ解除
npm run uninstall-wallpaper

# WallpaperMachine パッチ + Ch27 パッチを逆順解除してデーモンを再読み込み
node scripts/install.mjs --uninstall-prism --reload-prism
```

---

## 注意事項とプライバシー

- **Google AI Ultra サードパーティ パイロット規約**：OpenCode 経由で利用する Google AI Ultra 独立月間プールは現在 Google の無料サービス規約が適用されます（会話やコード断片がモデル改善に利用される可能性があります）。**本番環境の機密鍵や高機密の業務コードを扱う会話では、その会話のトグルを `OFF`（Antigravity メインプールに留める）にするか、有料の Gemini API キーをご利用ください。**
- **クォータ表示について**：Google 公式はサードパーティ パイロットプールの残り `%` 取得 API をまだ公開していません。パネルにはローカル `opencode stats` の実測累計トークン数と HTTP `429` レート制限状態のみを表示し、架空の残量パーセンテージは一切表示しません。

## ライセンス

[MIT](./LICENSE)
