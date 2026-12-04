# VINYL DIG AUDIO SYSTEM — 設計仕様（公開サイト向け）

更新日: 2026-12-04  
対象: VINYL DIG Virtual Record Room  
方針: 既存3D ROOMのデザイン・操作・記事連携を維持し、音楽機能を安全に整理する。  
この文書は設計仕様と作業進捗を記録する。実装は feature/audio-system-plan-2026-12-04 ブランチ上で行い、mainおよび公開サイトは未変更。

## 1. 現状確認

mainブランチの index.html を確認。既存実装には以下が含まれる。
- ラウンジ用Spotify埋め込み領域（#loungeSpotifyBar / #recordSpotifyEmbed）
- レコード選択時にSpotifyアルバムまたはYouTube埋め込みを切り替える処理
- ルーフトップ用音楽プレーヤー
- DJ用プレーヤー
- HOME操作時に各プレーヤーを停止・リセットする stopAllRoomMusic()
- 記事リーダー内のSpotify / YouTube iframe表示

既存プレーヤーを一括置換せず、現行動作を回帰テスト対象として保護する。

## 2. Spotifyの利用条件と公開サイトでの境界

Spotify公式ポリシーを前提に、次を必須条件とする。
- Spotifyは個人・非商用利用が原則。事業者が公開空間でSpotify音源を放送・再生する用途には使わない。
- 公開サイトではSpotify公式の埋め込みウィジェットを、訪問者が自分で操作する作品紹介・試聴導線として扱う。自動再生、サイト側からの一斉再生、共有BGM化は行わない。
- Spotifyコンテンツを動画・照明・アニメーション等の視覚メディアに同期させない。再生状態に応じてスピーカーを点滅・振動させる機能も実装しない。
- Spotify Web API / Connectの再生制御は公開来場者向け機能にしない。専用アカウントの認証情報やアクセストークンをブラウザーへ埋め込まない。
- Spotify Connectは、VINYL DIG専用アカウントを用いた管理者本人の個人的な機器操作の範囲に限る。公開サイトの訪問者へ音声を配信する仕組みにはしない。
- Spotifyの商標・表示・メタデータ・ジャケット画像は最新のBranding GuidelinesおよびDeveloper Policyに従い、Spotifyへのリンクと帰属表示を保つ。
- 商用・公開空間でVINYL DIGが音楽を流す必要が生じた場合は、Spotifyではなく、その用途を許諾する音楽配信サービスと必要な権利処理を別途選定する。

## 3. 推奨アーキテクチャ

### A. 公開3D ROOM
- 現行のSpotify公式埋め込みを維持し、訪問者が個別に操作する。
- ページロード時の自動再生はしない。
- Spotify埋め込みとYouTube等の他サービスを自動連鎖・ミックスしない。
- Spotify再生状態を読み取って3D演出へ渡す仕組みは追加しない。
- スピーカーの見た目は常設の静的オブジェクトとし、音源の再生状態に同期させない。
- 照明・環境アニメーションを設ける場合も、Spotify音源とは独立した時間・操作で動かす。

### B. VINYL DIG専用Spotify Connect（公開サイトから分離）
- 管理者本人がSpotify公式アプリから専用アカウントを操作する。
- 必要に応じて別の非公開管理画面でデバイス一覧・認証状態を扱う構想はあるが、公開3D ROOMへ組み込まない。
- Spotify Web APIのOAuth認証、Premium要件、開発モードのユーザー制限、API変更・利用規約を事前確認する。
- Client Secret / Refresh Token等はサーバー側の秘密情報として保管し、GitHubや静的サイトへコミットしない。
- 専用アカウントでのConnect操作も個人的利用の範囲を越えて公開再生・店舗放送に使わない。

### C. 商用BGMが必要になった場合
- 公開・商用利用を明示的に許諾するサービスまたは権利者と契約する。
- 許諾範囲（Web配信、同時接続数、地域、録音・原盤権、著作権、アーカイブ）を確認してから実装する。
- 契約前は公開サイトでの共有BGM・自動再生を実装しない。

## 4. 実装フェーズ

### Phase 0 — 保全（完了）
- 2026-12-04時点のmainから backup/pre-audio-system-2026-12-04 ブランチを作成。
- このブランチは変更前の復旧ポイントとして保持する。

### Phase 1 — 既存機能の棚卸し（設計完了）
- Spotify / YouTube / DJ / ラウンジ / ルーフトップ / HOME停止の責務を一覧化。
- 既存のDOM ID・イベント・音源URLを維持する。
- 現在の公開版を直接編集せず、開発ブランチで作業する。

### Phase 2 — 公開プレーヤーの整理（実装着手・静的確認待ち）
- 開発ブランチでSpotify埋め込みiframeの `allow` から `autoplay` を削除。
- プレーヤー説明を、訪問者が個別に操作し共有BGM・サイト側自動再生を行わない旨に更新。
- レコード選択時にSpotifyで開くリンクをプレーヤー付近へ追加。
- 既存のSpotify停止ボタンとHOME停止処理を保持。
- ブラウザー実機での再生・停止、HOME停止、モバイル表示の確認は未実施。
- 公式Spotify埋め込みの表示・リンク・訪問者操作を確認。
- 自動再生や公開共有再生がないことを確認。
- Spotify音源と3D演出を同期させるコードを追加しない。
- HOME操作時に埋め込みiframeを停止する既存挙動を確認する。

### Phase 3 — スピーカー表示（未着手）
- 3Dルーム内のスピーカーの配置・外観だけを調整する。
- 音源再生状態とは無関係な静的表示とする。
- 見た目の変更は開発ブランチで比較し、既存のルーム配置を壊さない。

### Phase 4 — Connectの管理者向け検討（未着手）
- 公開サイトとは別の非公開管理手段として実現可能性を確認する。
- Spotify Developer Dashboardのアプリ設定、Premium、OAuth、APIクォータ、規約を確認する。
- 公開サイトに管理者トークンや秘密情報を含めない。

### Phase 5 — 回帰テスト（未着手）
- iPhone Safari / PCブラウザー
- HOME / OUTSIDE / LOUNGE / ROOFTOPの遷移
- Spotify埋め込みの手動再生・停止
- YouTube / DJ / 記事リーダーの既存動作
- HOME押下時の停止・画面リセット
- スマートフォンの表示崩れ・操作不能がないこと

### Phase 6 — 公開（未着手）
- 変更差分・テスト結果を事前報告する。
- 明示的な承認前にmainへマージ・公開デプロイしない。

## 5. 完了条件
- 既存3D ROOMの空間、カメラプリセット、レコード棚、記事リンクを壊さない。
- Spotify埋め込みは訪問者が個別に操作する公式ウィジェットとして動作する。
- Spotify音源を公開BGMとして共有・放送しない。
- Spotifyの再生音と視覚演出を同期しない。
- 管理者用Connectの認証情報を公開コードに含めない。
- HOME停止、ルーフトップ、DJ、YouTube、記事リーダーが回帰テストを通過する。
- 公開前に変更内容とURLへの影響を報告し、承認を得る。

## 6. 公式参照先
- Spotify Developer Policy: https://developer.spotify.com/policy
- Spotify public / commercial use: https://support.spotify.com/article/spotify-public-commercial-use/
- Spotify Web API: https://developer.spotify.com/documentation/web-api
- Get available devices: https://developer.spotify.com/documentation/web-api/reference/get-a-users-available-devices
- Transfer playback: https://developer.spotify.com/documentation/web-api/reference/transfer-a-users-playback
- Quota modes: https://developer.spotify.com/documentation/web-api/concepts/quota-modes

**現時点の判断:** 公開3D ROOMでは公式Spotify埋め込みを個別操作で維持。Spotify Connectは公開サイトから切り離した管理者専用の個人操作として扱う。共有BGMや音源同期演出は実装しない。
