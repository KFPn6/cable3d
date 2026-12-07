# cable3d — 図面→寸法→交点座標→曲げ計算

## 使い方（他PC含む）

1. [Node.js 18+](https://nodejs.org/) を入れる
2. 抽出用 API キーを用意する
   - [OpenAI](https://platform.openai.com/api-keys) で `OPENAI_API_KEY` を発行する
3. Windows に IBM i Access ODBC（DSN 例: `MYIBMI`）を用意する
4. このフォルダに `.env` を作る（`.env.example` をコピー）

```
OPENAI_API_KEY=sk-...
OPENAI_MODEL=gpt-6.1-terra

PORT=8767
IBMI_ODBC=DSN=MYIBMI;UID=...;PWD=...;CCSID=1208
IBMI_LIB=WAKDLIB
```

5. 依存インストールと起動

```
cd cable3d
npm install
node server.js
```

6. ブラウザで http://127.0.0.1:8767/ を開く（`file://` 直開きよりこちら推奨）

### 品番から座標（推奨）

1. 品番を入力して「候補検索」
2. 候補をクリック → IBM i `JYDWMP00.WMFIDT` の図面プレビュー（透かしなし）
3. 「座標取得」→ サーバーが抽出→交点座標まで実行し、3D/印刷に反映

寸法表も同時に埋まるので、必要なら区間を直して「確認して座標へ」で再計算できます。

### ファイルから

図面 PDF/画像を選ぶ →「座標取得」→ 区間を確認・修正 → 必要なら「確認して座標へ」／「結果を保存」

API キーが無くても、保存済み結果の一覧にある `104／324 正解寸法` と座標例ボタンで計算部分は使えます。

## API

| メソッド | パス | 内容 |
|---|---|---|
| GET | `/api/health` | 稼働・provider・キー・ODBC 有無 |
| GET | `/api/parts?q=` | 品番候補（`JYDWMP00`） |
| GET | `/api/drawing?part=` | 図面バイナリ（透かしなし） |
| POST | `/api/coords-from-part` | `{ "part": "..." }` → 寸法＋交点（成功時のみ `saved/` に品番単位で上書き保存） |
| POST | `/api/extract` | 画像 base64 → 寸法のみ（ファイル経路） |
| GET | `/api/results` | 保存結果一覧 |
| GET | `/api/results/:id` | 保存結果1件 |
| POST | `/api/results` | 保存（座標取得からのみ想定） |
| DELETE | `/api/results/:id` | 保存結果削除 |

保存は **座標取得時のみ**。品番ごとに1件（再取得は上書き）。正解寸法の読み込みでは保存しません。`saved/*.json` は gitignore。

ラスタ画像（PNG/JPEG 等）のみ。PDF 図面は 415 を返します。

## 評価（回帰）

```
node eval-fixtures.js
```

`fixtures/02YE104-00.*` と `02YE324-00.*` で、寸法JSON→座標が正解と一致することを確認します。

## ファイル

| ファイル | 役割 |
|---|---|
| `index.html` | UI（品番・抽出確認・座標・3D・印刷） |
| `bend.js` | 245.bas 相当の曲げ計算 |
| `dimensionsToCoords.js` | 寸法JSON→交点座標（ローカル） |
| `extractPrompt.js` | 図面抽出プロンプト |
| `drawingDb.js` | ODBC で `JYDWMP00` 読取 |
| `server.js` | 静的配信 + API |
| `fixtures/` | 正解寸法・座標 |

図面画像だけ OpenAI に送ります。座標変換と曲げ計算はすべてローカルです。WAKA（`zm_list.php` / `create_image.php`）は使いません。
