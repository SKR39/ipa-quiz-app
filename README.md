# IPA Quiz App（発音記号・音声変化クイズ）

発音記号（IPA）を見て英単語や英語フレーズを当てる、個人学習用の静的Webアプリケーションです。  
単語ごとの発音だけでなく、アメリカ英語（General American / `en-US`）の自然な会話で起きる**音声変化（Connected Speech）**を段階別のIPAで視覚化し、リスニングと発音理解を結びつけます。

---

## 主な機能

- **2つの出題モード & 難易度フィルタ（Lv.1〜Lv.3） & 問題数設定**
  - **単語モード (`word`)**: 母音・子音の混同ペアや、スペルと発音が乖離した英単語（黙字など）を出題
  - **フレーズモード (`phrase`)**: 日常会話で音声変化が起きる熟語・短文を出題。出題時のIPAを **標準会話 (`standard`)** / **高速会話 (`fast`)** から切り替え可能
  - **1セッションの問題数**: `10問` / `20問` / `全問` から選択可能（初期値 `20問`、設定は自動保存。「間違えた問題だけ復習する」時は全件出題）
- **3段階のIPA比較表示（フレーズ答え合わせ時）**
  - **辞書形 (`dictionary`)** / **標準会話 (`standard`)** / **高速会話 (`fast`)** を並べて比較し、連結・脱落・同化・弱形・弾き音の解説を表示
- **回答方式の切り替え**
  - **4択モード**: 選択肢をシャッフル表示（キーボードの `1`〜`4` キーでも回答可能）
  - **テキスト入力モード**: スペルを直接入力（大文字・小文字や末尾 `.?!` の有無を許容。同音異義語を入力した場合は不正解にせず再入力を案内）
- **段階的ヒント（最大3ステップ）**
  1. 品詞・音声変化タグ（同音異義語の有無）
  2. 日本語訳
  3. 穴埋め例文
- **例文IPAボーナスステージ**
  - ヒント3（穴埋め例文）を使わずに正解すると、答え合わせ画面で例文全体のIPA（`example.ipa`）だけが表示される読解チャレンジが発動（`Space` キーまたは「表示」ボタンで英文・和訳を開示）
- **音声読み上げ & 復習モード**
  - Web Speech API（`window.speechSynthesis` / `en-US`）による単語・フレーズ・例文の音声再生
  - セッション終了後、間違えた問題だけを抽出して再挑戦可能
- **スマホ対応・PWA（ホーム画面に追加 / オフライン動作）**
  - GitHub Pages などの HTTPS 環境からスマホのホーム画面に追加可能（Network-First の Service Worker によりオフラインでも学習継続可能）

### キーボードショートカット

| キー | 動作 |
| :--- | :--- |
| `1` 〜 `4` | 4択モードでの選択肢回答 |
| `Space` | 答え合わせ時、ボーナスステージの英文・和訳を表示 |
| `Enter` | テキスト入力の送信 ／ 答え合わせ後に次の問題へ進む |

---

## 技術スタック

- **フロントエンド**: HTML5 / CSS3 / Vanilla JavaScript（ES Modules）
  - バンドラ・ビルドツール不要。静的ファイルのみで動作し、GitHub Pages 等でそのままホスティング可能
- **音声合成**: Web Speech API (`en-US`)
- **データ検証・テスト**: Python 3.12+ / [`uv`](https://docs.astral.sh/uv/) / `pytest`

---

## ローカル起動・テスト実行

### 1. アプリの起動

リポジトリのルートで任意の静的HTTPサーバーを起動し、ブラウザで `http://localhost:8000` を開きます。

```bash
python3 -m http.server 8000
```

### 2. バリデーション・整合性テストの実行

`data/words.json` のスキーマ・IPA文字種チェック、および HTML/CSS/JS 間の整合性テストを実行します。

```bash
# 初回のみ（開発依存パッケージの同期）
uv sync

# テスト実行
uv run pytest -v
```

---

## GitHub Pages での公開・スマホからの利用

`.github/workflows/deploy-pages.yml` により、`master` ブランチへプッシュすると自動でテスト（`uv run pytest`）を実行し、公開用ファイルのみを GitHub Pages にデプロイします。

### 初回の公開設定（GitHub 側）
1. リポジトリの公開設定を **Public** にする（**Settings → General → Danger Zone → Change visibility**）
2. **Settings → Pages → Build and deployment → Source** で **GitHub Actions** を選択する
3. `master` へのプッシュ（または **Actions → Deploy to GitHub Pages → Run workflow**）後、以下の URL で公開されます：
   - `https://skr39.github.io/ipa-quiz-app/`

### スマホのホーム画面に追加（PWA）
- **iPhone (Safari)**: 公開 URL を開く → 共有ボタン（□↑）→「ホーム画面に追加」
- **Android (Chrome)**: 公開 URL を開く → メニュー（⋮）→「ホーム画面に追加」または「アプリをインストール」

---

## ディレクトリ構成

```text
.
├── .github/workflows/
│   └── deploy-pages.yml            # テスト＆GitHub Pages自動デプロイ
├── index.html                      # メイン画面
├── manifest.webmanifest            # PWAマニフェスト
├── sw.js                           # オフライン対応 Service Worker (Network-First)
├── icons/                          # PWA・ファビコン用アイコン (SVG / PNG)
├── css/
│   └── style.css                   # レイアウト・IPAフォント・レスポンシブ設定
├── js/
│   ├── app.js                      # エントリポイント・イベント制御・SW登録
│   ├── dom.js                      # DOM要素参照
│   ├── quiz.js                     # 出題管理・正誤判定・ヒント生成ロジック
│   ├── renderer.js                 # 画面描画・ボーナスステージ表示制御
│   └── speech.js                   # Web Speech API (en-US) ラッパー
├── data/
│   └── words.json                  # 単語・フレーズ問題データ
├── tests/
│   ├── validator.py                # スキーマ・IPA記法・横断整合性バリデータ
│   ├── test_words.py               # 実データ検証テスト
│   ├── test_validator_unit.py      # バリデータ異常系・境界値テスト
│   └── test_frontend_integrity.py  # HTML/CSS/JS/PWA/HTTP配信の静的契約テスト
└── app_plan.md                     # アプリ仕様書・AI開発ガイドライン
```

---

## 問題データの追加方法 (`data/words.json`)

問題は `data/words.json` の `items` 配列に追加します（詳細なフィールド定義は [app_plan.md](app_plan.md) を参照）。

```json
{
  "id": "p_001",
  "type": "phrase",
  "text": "cup of tea",
  "pos": "noun phrase",
  "meaning": "一杯の紅茶 / 好みのもの",
  "level": 1,
  "ipa": {
    "dictionary": "/kʌp ɑːv tiː/",
    "standard": "/kʌp əv tiː/",
    "fast": "/kʌp ə tiː/"
  },
  "phonetic_changes": ["weak_form", "elision"],
  "homophones": [],
  "distractors": ["cap of tea", "cup on tea", "cut of tea"],
  "hint": "前置詞 of が弱形 /əv/ になり、高速会話では子音 /t/ の前で /v/ も脱落して /ə/ になります。",
  "example": {
    "sentence": "Jazz isn't really my cup of tea.",
    "translation": "ジャズはあまり私の好みではありません。",
    "ipa": "/ˈdʒæz ˈɪzənt ˈrɪli maɪ ˈkʌp əv ˈtiː/"
  }
}
```

### データ追加時のチェックポイント
1. **ID採番**: 単語は `w_XXX`、フレーズは `p_XXX`（3桁以上の連番、重複不可）
2. **IPA記法**: `/` で囲み、強勢記号には `ˈ` / `ˌ`、長音記号には `ː` を使用する（ASCII の `'` や `:` は不可）。フレーズの `standard` / `fast` には辞書形の単純コピーではなく General American の音声変化（`/ɾ/`, `/ə/`, `/dʒ/`, `/tʃ/` 等）を反映する
3. **`phonetic_changes` の許可タグ**: `linking`, `elision`, `assimilation`, `weak_form`, `flapping` のみ使用可能
4. **4択選択肢 (`distractors`)**: 重複のない3件を指定し、正解 `text` や `homophones`（同音異義語）を含めない
5. **テスト実行**: 編集後は必ず `uv run pytest` を実行して全件パスすることを確認する
