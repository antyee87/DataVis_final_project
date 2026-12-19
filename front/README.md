# 台灣鳥類分布 Phoenixmap

需以 HTTP 伺服器開啟（Web Worker 與 fetch 不支援 file://），例如在此資料夾執行：

    python3 -m http.server 8000

然後開啟 http://localhost:8000/ 。需要能連線 jsdelivr（Leaflet、turf、topojson-client）。底圖使用 `twCounty2010.topo.json`，不需要圖磚或 API key。

- `category_data/<taiCOLTaxonID>.csv`：觀測資料（由 category_list.csv 對應）
- `js/phoenixmap.js`：演算法（含圖例密度 Promise）；`js/phoenix-worker.js`：背景計算
- `twCounty2010.topo.json`：縣市界底圖

## 計算設定（v20261209）
- 凹包演算法可在 **concaveman**（預設，https://github.com/mapbox/concaveman ，由 jsDelivr 載入）與 **turf.convex** 之間切換；`concavity` 預設 10，數值愈小外框愈貼近資料點、愈大愈接近凸包。變更後按地圖上的重繪鈕套用。
- 篩選新增緯度／經度範圍；地圖右上 `#` 鈕可開關經緯線。
- 若 concaveman CDN 無法載入，圖層會顯示錯誤，可切換為 turf.convex。
- 可調整線段取樣數 n（100–20000，預設 3000）與平滑視窗大小 x（單位為取樣點數，預設 300，上限 (n−1)/2）；變更後按重繪鈕套用。
