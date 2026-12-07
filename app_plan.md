# IPA Quiz App（発音記号クイズアプリ）

発音記号（IPA）を見て英単語や英語フレーズを当てる、個人学習用の静的Webアプリケーション。
単語単位の発音だけでなく、ネイティブ会話特有の「音声変化（Connected Speech）」を段階別のIPAで視覚化し、リスニングと発音理解を結びつけることを目的とする。

## 1. 技術スタック・動作環境

* **フロントエンド:** HTML5 / CSS3 / Vanilla JavaScript（ES Modules）
  * ビルドツール不要。静的ファイルのみで動作し、GitHub Pages 等でそのままホスティング可能。
* **音声読み上げ:** Web Speech API (`window.speechSynthesis` / `en-US`)
* **データ管理:** アプリ同梱 JSON (`data/words.json`)
* **開発・検証環境:** WSL2 (Ubuntu) + Python (`uv` + `pytest`)

## 2. ローカル起動とテスト実行

```bash
# ローカルWebサーバーの起動（ブラウザで http://localhost:8000 を開く）
python3 -m http.server 8000

# 問題データのバリデーションテスト実行
uv run pytest
```

## 3. 機能仕様（MVPスコープ）

### 3.1 出題モード
1. **単語モード (`word`)**
   * 紛らわしい母音・子音ペアや、スペルと発音が乖離している英単語を出題する。
   * 発音記号は基本形（`ipa.standard`）を表示する。
2. **フレーズモード (`phrase`)**
   * 日常会話で音声変化が起きる短い英文・熟語を出題する。
   * 画面上のトグルで、出題するIPAのレベルを切り替えられる：
     * **標準会話 (`standard`)**: 自然な連結・弱形を含むIPA（デフォルト）
     * **高速会話 (`fast`)**: 音の脱落や同化が強く出たカジュアル会話のIPA
   * 答え合わせ時には「辞書形 (`dictionary`) / 標準会話 (`standard`) / 高速会話 (`fast`)」の3段階を比較表示する。

### 3.2 回答方式とヒント機能
* **回答方式の切り替え:**
  * **4択モード:** 正解の `text` と `distractors`（3つ）をシャッフルして表示。
  * **テキスト入力モード:** キーボードでスペルを直接入力（大文字・小文字および末尾の句読点 `.?!` の有無は許容して判定）。
* **段階的ヒントボタン（同音異義語対策）:**
  * ユーザーが任意で「品詞・音声変化の種類」→「日本語訳」→「例文の穴埋め」の順にヒントを開示できる。

### 3.3 音声再生
* 答え合わせ画面（および任意で問題画面の補助ボタン）に「発音を聞く」ボタンを配置し、`speechSynthesis` で `text` および `example.sentence` を読み上げる。

### 3.4 例文IPAボーナスステージ
* **発動条件:** 問題に正解し、かつヒント3（穴埋め例文）を使用していない場合、答え合わせ画面の例文エリアを「ボーナスステージ」として表示する。
  * 不正解・スキップ時、およびヒント3使用済みの正解時は、最初から例文IPA・英文・和訳をすべて表示する。
* **表示と操作:**
  * 最初は例文全体のIPA（`example.ipa`）のみを表示し、英文（`example.sentence`）と和訳（`example.translation`）は隠す。「🔊 例文を聞く」ボタンはリスニングヒントとして最初から利用可能とする。
  * 「表示」ボタン（または `Space` キー）で英文・和訳を開示する。ボーナスステージは任意参加であり、開かずにそのまま `Enter` キー等で次の問題へ進むこともできる。

---

## 4. データスキーマ仕様 (`data/words.json`)

```json
{
  "schema_version": "1.0",
  "accent": "en-US",
  "items": [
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
      "hint": "前置詞 of が弱まり、高速会話では /v/ も抜け落ちます。",
      "example": {
        "sentence": "Jazz isn't really my cup of tea.",
        "translation": "ジャズはあまり私の好みではありません。",
        "ipa": "/ˈdʒæz ˈɪzənt ˈrɪli maɪ ˈkʌp əv ˈtiː/"
      }
    }
  ]
}
```

### フィールド定義
| キー | 型 | 必須 | 説明 |
| :--- | :--- | :---: | :--- |
| `id` | string | 必須 | 一意の識別子（単語は `w_001`、フレーズは `p_001` 形式） |
| `type` | string | 必須 | `"word"` または `"phrase"` |
| `text` | string | 必須 | 正解の英単語または英文 |
| `pos` | string | 必須 | 品詞（例: `"noun"`, `"verb"`, `"phrase"`） |
| `meaning` | string | 必須 | 日本語訳 |
| `level` | integer | 必須 | 難易度（`1`: 基本, `2`: 標準, `3`: 応用） |
| `ipa.standard` | string | 必須 | 標準的なアメリカ英語のIPA（必ず `/` で囲む） |
| `ipa.dictionary` | string | フレーズ必須 | 1語ずつ区切って読んだ辞書形のIPA |
| `ipa.fast` | string | 任意 | 高速・カジュアル会話でのIPA |
| `phonetic_changes` | string[] | 任意 | フレーズに含まれる音声変化タグ（下記固定語彙のみ使用） |
| `homophones` | string[] | 任意 | 同音異義語のリスト（例: `["write", "rite"]`） |
| `distractors` | string[] | 必須 | 4択用の誤答選択肢（必ず3つ指定し、正解 `text` を含めないこと） |
| `hint` | string | 必須 | 発音のポイントや音声変化の解説 |
| `example` | object | 必須 | `sentence`（英文）、`translation`（和訳）、`ipa`（例文全体の標準会話IPA、`/` で囲む）のセット |

### `phonetic_changes` の許可タグ（固定語彙）
* `linking`（連結：子音と母音の結合）
* `elision`（脱落：子音の消失）
* `assimilation`（同化：隣接音による別音への変化、例: `/d/ + /j/ -> /dʒ/`）
* `weak_form`（弱形：機能語の曖昧母音 `/ə/` 化）
* `flapping`（弾き音：母音間の `/t/`, `/d/` の `/ɾ/` 化）

---

## 5. AI開発・データ追加ガイドライン

Antigravity 上で機能実装や問題データ追加を行う際は、以下のルールを厳守すること。

1. **Plan-First（計画優先）:**
   * コードやJSONを変更する前に、必ず変更対象ファイルと実装方針を提示し、承認を得てから編集を行うこと。
2. **IPA生成ルール（フレーズ問題追加時）:**
   * `ipa.standard` および `ipa.fast` には辞書形をそのまま並べず、アメリカ英語（General American）の自然な音声変化（特に `/ɾ/`, `/ə/`, `/dʒ/`, `/tʃ/`）を反映すること。
3. **品質保証（テスト必須）:**
   * `data/words.json` に問題を追加・編集した後は、必ず `uv run pytest` を実行し、スキーマ違反・ID重複・IPA記法エラーがないことを確認すること。