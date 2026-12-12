# nemu-lab
Claude と Colab のワーカーがネムの画像生成をやり取りする作業用ブランチです（ゲーム本体には使いません）。

画像・プロンプト・注文の中身は **Google Drive の暗号化領域（rclone crypt）にだけ** 保存します。
このブランチ（公開）に載るのは、次のものだけです。

- `jobs/<id>.json.age` … 生成の注文（age で暗号化）
- `results/<id>/meta.json` … プロンプトを除いた記録（枚数・seed・所要時間など）
- `results/<id>/preview.tar.age` … 縮小版と完全な記録（age で暗号化）
- `reviews.json.age` … 採用・不採用・理由・判断基準（age で暗号化）
- `keys/recipients.txt` … 暗号化の宛先（公開鍵）
- `status/`, `control.json` … ワーカーの状態と指示

手元での見方: `tools/colab-wsl/run.sh gallery`（一覧）、`pull <id>`（原寸）、`preview <id>`（縮小版）。
