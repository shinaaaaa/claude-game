# nemu-lab
Claude と Colab（colab/nemu_lab.ipynb）がネムの画像生成をやり取りする作業用ブランチです。
- `jobs/<id>.json` … Claude が置く生成の注文
- `results/<id>/` … Colab が返す結果（grid.jpg, 各画像, meta.json）
ゲーム本体には使いません（採用した画像だけ main の assets/nemu に入れます）。
