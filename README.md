# EDH Build Helper でマイデッキを切り替える

[EDH Build Helper](https://umetyaduke-edh-build-helper.hf.space/) で複数のデッキをブラウザに保存できる、非公式のユーザースクリプトです。

**[スクリプトをインストール](https://raw.githubusercontent.com/japan4415/edh-build-helper-helper-gm/dist/edh-multi-deck.user.js)**

Greasemonkey や Tampermonkey などを有効にしたブラウザでリンクを開き、インストールを選びます。以前コードを手で貼り付けた方も、自動更新を受け取るために一度このリンクから入れ直してください。旧版が別に残った場合は無効にしてください。

## 使い方

1. [マイデッキ](https://umetyaduke-edh-build-helper.hf.space/?view=deck) を開きます。今のデッキがそのまま最初の1件になります。
2. 「＋ 新規」で空のデッキを作ります。今のデッキをもとに調整したいときは、デッキ名を押して「複製」を選びます。
3. デッキ名を押すと、保存したデッキの一覧から切り替えられます。統率者の検索画面から開くデッキの小窓でも使えます。

変更は自動保存されます。デッキの選択は同じブラウザのタブ間で共有されます。サイトデータを消すと保存したデッキも消えるため、大切なデッキはサイトのエクスポート機能で控えを残してください。

## 自動更新

`main` が更新されると、GitHub Actions が検証後に `dist` ブランチへ本体と更新確認用のファイルを公開します。配布のたびにバージョンが上がります。ブラウザ側では、拡張機能の自動更新を有効にしておくと次の更新確認で新版を取得できます。

## 開発

編集するファイルは [src/edh-multi-deck.js](src/edh-multi-deck.js) です。配布用の `@version` は自動で付くので、手動での変更やタグの作成は不要です。`dist` は自動配布専用です。

Node.js と `git worktree add --orphan` が使える環境で、以下のコマンドを実行できます。

```sh
node --check src/edh-multi-deck.js
bash test/publish.sh
```

配布テストは一時ディレクトリ内の Git リポジトリで初回配布、更新、再実行、古いコミットの実行を検証します。

デッキの復元や削除時の競合は、CI で Chrome を使って検証します。手元で試す場合は `node test/browser.mjs --manual` を実行し、表示されたローカル URL をブラウザで開きます。テストデータは実際のサイトから分離されます。
