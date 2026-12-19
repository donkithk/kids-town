# A–C 與建築第一、二批美術預覽（不合併）

預設關閉。開啟時，城鎮畫面使用 2026-11-04 鎖定的 A 木框和 C 探險公會，2026-12-05 鎖定的圖書館、商店、銀行、健身室、農場切圖，以及 2026-12-06 鎖定的醫院、工坊、燈塔、競技場、天文台切圖。廣場 B 沒有鋪上地圖。美術預覽打開時，地面改為核准的連續彩繪草地、暖色石環，建築切圖約為先前的 81%。道路與植物由玩家放置，不是審查圖裡的固定樣本。不改 8×8、擴建環、足跡相接、點擊格、`--s` 陰影縮放、導覽，也不改每日戰鬥獲勝上限。預覽關閉時仍是原本的淺褐地塊。

## 本機怎麼看

不要用倉庫裡的 `kids_town.db`，也不要開隧道。

不解壓 git、也不要打開倉庫裡的 `kids_town.db` 或隧道。審查包在 Agent Store：`/cursor/stores/self/art-abc-review.tar.gz`。裡面沒有資料庫。

```bash
mkdir -p /tmp/art-abc-review
tar -xzf /cursor/stores/self/art-abc-review.tar.gz -C /tmp/art-abc-review
cd /tmp/art-abc-review/kids-town
python3 -m pip install -r requirements.txt
ART_PREVIEW_PORT=9124 ART_PREVIEW_DB=/tmp/kids-town-art-preview.db python3 scripts/art_abc_preview_server.py
```

`--port 9124` 跟 `ART_PREVIEW_PORT` 一樣，只聽 `127.0.0.1`。兩個都沒給時仍是 **9123**。`--port` 蓋過環境變數。路徑若是倉庫的 `kids_town.db`，腳本會拒絕。

瀏覽器開 `http://127.0.0.1:9124/kids/?art=abc`。登入走現有登入流程，不另開免登入截圖。地圖上有健身室 `(0,0)`、探險公會 `(2,0)`、圖書館 `(4,0)`、商店 `(6,0)`、農場 `(0,2)`、銀行 `(4,2)`、醫院 `(6,2)`、工坊 `(0,4)`、燈塔 `(2,4)`、競技場 `(4,4)`、天文台 `(6,4)`。`(3,3)` 留空。選單「關閉美術預覽」可關掉。`?art=off` 強制關閉。

對照測試：

```bash
python3 -m pytest tests/test_art_abc_preview.py -v
```

## 畫面上有什麼

- **A** `derived/ui-town-wood-frame-cutout.png`：1280×720，奶油中心挖空。預覽打開時整張圖以 1.08 倍置中放大，舞台把外圈木條裁掉，所以看得見的框變薄、中間開口變大。不是九宮格，也沒有重畫原圖。只在城鎮分頁蓋上。8×8 加外圈鎖格會縮進這個開口，不再靠地圖內的捲軸。視窗若矮過 720 或窄過 1280，整座舞台按可見區域等比縮小並留深色信箱，地圖不再另出捲軸。離開城鎮或進入戰鬥時，木框和這段位移會收回。
- **主目錄**：抽屜改放在 1280×720 舞台裡，跟信箱一起縮放，奶油紙面、木色邊。預覽開或關都可以完整看到關閉鈕。底欄在遮罩之上，點「公會大廳」等分頁會先收起目錄。
- **C** `derived/building-adventure-guild-cutout.png`：641×833，四角透明，沒有奶油方塊。寬度仍是原點那一格，底邊對齊石台。名字是 DOM。接觸陰影仍是原來的橢圓，跟 `--s` 一起縮。
- **建築第一批** `assets/art-locked-2026-12-05/derived/building-*-cutout.png`：圖書館、商店、銀行、健身室、農場。預覽打開時換成切圖，寬度仍是原點那一格，底邊對齊石台。名字是 DOM。接觸陰影仍是原來的橢圓。預覽關閉時回到舊 SVG。原圖沒有重畫。農場屋頂是人字頂，另有一座石煙囪；銀行門廊與山牆略偏前左。這兩處是鎖定時已經接受的樣子。
- **建築第二批** `assets/art-locked-2026-12-06/derived/building-*-cutout.png`：醫院、工坊、燈塔、競技場、天文台。預覽打開時換成切圖，跟公會和第一批一樣用 `is-locked-cutout`，寬度仍是原點那一格，底邊對齊石台，名字依切圖高度抬到屋頂上方。接觸陰影仍是原來的橢圓。預覽關閉時回到舊 SVG。原圖沒有重畫，也沒有再用奶油洪水：這五張已經是透明底。角落是黑色，若按公會的距離洪水去切，會把深色的石材和木材一併挖掉，所以只按透明像素的外框裁切。醫院的木框架比奶油石牆的稿更明顯，山牆也更清楚，門是單扇。工坊屋頂是普通的人字頂，有些窗格略偏藍。競技場更接近圓形，牆身中段有一圈木帶，有些外窗略偏藍。這些是鎖定時已經接受的樣子。競技場用的是第二稿。
- **B** 原圖留在 `originals/bg-town-plaza.jpg`，沒有派生圖，也沒有設成地圖背景。

| 建築 | 預覽開 | 預覽關 |
| --- | --- | --- |
| 圖書館 | `art-locked-2026-12-05/derived/building-library-cutout.png` | `bldg-library-iso.svg` |
| 商店 | `art-locked-2026-12-05/derived/building-shop-cutout.png` | `bldg-shop-iso.svg` |
| 銀行 | `art-locked-2026-12-05/derived/building-bank-cutout.png` | `bldg-shop-iso.svg`（沒有銀行 SVG，沿用商店） |
| 健身室 | `art-locked-2026-12-05/derived/building-gym-cutout.png` | `bldg-gym-iso.svg` |
| 農場 | `art-locked-2026-12-05/derived/building-farm-cutout.png` | `bldg-farm-iso.svg` |
| 探險公會 | `art-locked-2026-11-04/derived/building-adventure-guild-cutout.png` | `bldg-expedition-guild-iso.svg` |
| 醫院 | `art-locked-2026-12-06/derived/building-hospital-cutout.png` | `bldg-hospital-iso.svg` |
| 工坊 | `art-locked-2026-12-06/derived/building-workshop-cutout.png` | `bldg-workshop-iso.svg` |
| 燈塔 | `art-locked-2026-12-06/derived/building-lighthouse-cutout.png` | `bldg-lighthouse-iso.svg` |
| 競技場 | `art-locked-2026-12-06/derived/building-arena-cutout.png` | `bldg-arena-iso.svg` |
| 天文台 | `art-locked-2026-12-06/derived/building-observatory-cutout.png` | `bldg-observatory-iso.svg` |

動畫開或關只影響舊 SVG 的檔名（`-still`）。切圖沒有另一張靜態圖。

切圖算法在 `assets/art-locked-2026-11-04/DERIVE.md`、`assets/art-locked-2026-12-05/DERIVE.md` 與 `assets/art-locked-2026-12-06/DERIVE.md`。原圖沒有改過。

## 不足（如實）

- 廣場是 6×6 菱形加木板十字和石板環，而且伸出地圖矩形，碰到頂欄、底欄和左右邊。鋪在 8×8 後面會多出一套格子。用顏色把格子抹掉，不是留下可讀的殘影，就是連樹一起吃掉。所以這次預覽不顯示 B。
- 木框是整張 1280×720，沒有核准過的九宮格。開口是透明的，裡面看到的是現有綠色地圖，不是廣場。
- 公會比舊 SVG 高。名字依切圖高度抬到屋頂上方，避免壓在旗上。陰影沒有改位置，橢圓可能比新石台寬一點。石台和草叢是原圖裡的，QC 已接受。窗戶是藍灰，偏出色票，同樣接受、不重畫。
- 圖書館、商店、銀行、健身室、農場，以及醫院、工坊、燈塔、競技場、天文台，都只在預覽打開時換成鎖定切圖。預覽關閉時仍是舊 SVG。
- 煙囪頂的洞是奶油被挖掉後的透明，不是另外畫的內壁。第二批沒有再做這一步。

## 還沒有鎖定圖的清單

2026-11-04 鎖定的是 A、B、C。2026-12-05 補上圖書館、商店、銀行、健身室、農場。2026-12-06 補上醫院、工坊、燈塔、競技場、天文台。下面仍沒有對應的鎖定繪圖，這次沒有補畫。

| 缺什麼 | 現況 |
| --- | --- |
| 廣場可對上 8×8 的草地 | B 不能直接用，見上 |
| 物品圖 | `generated/` 裡沒有鎖定的物品組 |
| 商店／公會內頁圖示 | 仍是扁平 emoji／向量；shot list 標成非本批 |
| 任務卡、領取鈕、徽章、HUD chip、榮譽面板、分頁木紋 | asset kit 的 `ASSETS.md` 有規格，`ui/` 沒有那些匯出檔 |
| 英雄 | asset kit 有 `sprite-hero.png`，不在這次鎖定，沒有接上 |
| 怪物 | 2026-11-04 鎖定寫明延後。這次沒有接狼、豬、熊、蠍 |

Footer 五個 SVG（城鎮首頁、公會大廳、任務板、商店、背包）是另一套，不是這次 A–C。
