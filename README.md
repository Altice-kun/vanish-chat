# vanish:// — 消えるチャット

ニックネームだけで話せる、**一定時間が経つとログが自動で消える**チャットです。GitHub Pages でホストされる静的サイト + Firebase Realtime Database で複数人のリアルタイム共有を実現しています。

- 保持時間は 30秒〜24時間の間で選択でき、設定は全員に共有されます
- 各メッセージには残り時間を示す減衰バーが付き、時間が来ると自動で消滅します
- アカウント登録なし。ニックネームはブラウザに保存されるだけです

## セットアップ(必須: Firebase)

このチャットが実際に動くには、あなた自身の Firebase プロジェクトが必要です(無料枠で十分動きます)。

### 1. Firebaseプロジェクトを作る
1. https://console.firebase.google.com/ を開き、「プロジェクトを追加」
2. プロジェクト名は何でもOK(例: `vanish-chat`)。Googleアナリティクスは不要なのでオフでOK

### 2. Realtime Database を有効化
1. 左メニュー「構築」→「Realtime Database」→「データベースを作成」
2. ロケーションは任意、**「テストモードで開始」**を選択(あとでルールを差し替えます)

### 3. ルールを設定する(重要)
「Realtime Database」→「ルール」タブを開き、以下に置き換えて「公開」してください。
認証なしの匿名チャットなので、最低限のバリデーション(文字数・型チェック)だけ入れています。

```json
{
  "rules": {
    "messages": {
      ".read": true,
      ".write": true,
      ".indexOn": ["ts"],
      "$msgId": {
        ".validate": "newData.hasChildren(['nick','text','ts']) && newData.child('nick').isString() && newData.child('nick').val().length <= 20 && newData.child('text').isString() && newData.child('text').val().length <= 500"
      }
    },
    "config": {
      "ttlSeconds": {
        ".read": true,
        ".write": true,
        ".validate": "newData.isNumber() && newData.val() >= 10 && newData.val() <= 604800"
      }
    },
    "$other": {
      ".read": false,
      ".write": false
    }
  }
}
```

> ⚠️ この構成は誰でも書き込み・削除ができる「オープンな公開チャット」です(ログイン機能を持たない、という今回の要件どおり)。荒らし対策が必要な場合は、Firebase Authentication の匿名認証や、Cloud Functions でのレート制限を追加検討してください。

### 4. アプリの設定値を取得する
1. 左上の ⚙(プロジェクトの設定)→「全般」タブ
2. 「マイアプリ」で Web アプリ(`</>`)を追加(アプリ名は任意、Hostingは不要)
3. 表示される `firebaseConfig` の値をコピー

### 5. `docs/firebase-config.js` に貼り付ける
このリポジトリの `docs/firebase-config.js` を開き、`YOUR_...` の部分を実際の値に置き換えて保存・コミット・pushしてください。push すると自動的に公開サイトへ反映されます。

```bash
git add docs/firebase-config.js
git commit -m "Add Firebase config"
git push
```

## 公開URL

GitHub Pages: **https://altice-kun.github.io/vanish-chat/**

(Pages の設定が反映されるまで数分かかることがあります)

## 仕組みのメモ

- メッセージは `messages/{id}` に `{ nick, text, ts }` として保存されます
- 保持時間は `config/ttlSeconds` に共有設定として保存され、誰かが変更すると全員に反映されます
- サーバーがないため、削除は「接続中のどれかのクライアントが期限切れを検知して削除する」方式です。誰も接続していない間はメッセージが残り続けますが、次に誰かがアクセスした瞬間に期限切れ分は掃除されます
- ローカルに保存されるのはニックネームのみです
