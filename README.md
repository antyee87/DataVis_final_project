# 台灣鳥類分布 · Phoenixmap
115學年政大資料視覺化課程期末報告

## 資料來源
> 部份資料出處：農業部生物多樣性研究所-台灣生物多樣性網絡 (https://www.tbn.org.tw)。 
> 
> 上述資料原依「政府資料開放授權條款 (Open Government Data License: https://data.gov.tw/license)」進行公眾釋出，使用者於遵守該條款各項規定之前提下，得利用之。 

### 資料內容
- 下載類型：觀測紀錄表
- 搜尋時間：2026-11-20
- TBN搜尋網址：https://www.tbn.org.tw/data/queryform?ft=taxongroup:birds+date:2021-11-15,2026-10-01+sensitivecategory:none,a01+coordinateuncertainty:1,5000
- 搜尋條件：類群=鳥類 + 觀測時間=2021-11-15至2026-10-01 + 敏感狀態=無、輕度 + 座標誤差=1至5000（公尺）
- 觀測紀錄數：10424740
- 涵括時間：2021-11-15 - 2026-08-15

### 資料集列表
- 人禾環境倫理發展基金會_2017-2023東北部獨流溪魚蝦蟹螺調查
- Investigation and Monitoring for Ecology at the Taipei Water Special District,(2023-2024)(1/2)
- 中正路污水處理廠生態調查
- WRA-五河局生態檢核野生生物調查資料（110-111年）
- Observation.org, Nature data from around the World
- WRA-北港溪/朴子溪鳥類現地調查
- Investigation Current Status of River in Taiwan between 2002 to 2022
- 黑鳶衛星追蹤研究
- iNaturalist Research-grade Observations
- The Taiwan Breeding Bird Survey Data
- 淡水河流域同步鳥類調查 Tamsui River Bird Count
- 成龍溼地鳥類生態紀錄
- eBird Taiwan - 鳥類觀察資料集
- 基隆市螢火蟲生態調查資料集
- The Survey Data of Mianhua and Huaping Islets Wildlife Refuge
- 花蓮農地野生物分布資料集（花蓮場計畫）
- 基隆市封溪護魚資料集
- NABU|naturgucker
- Ecological Survey of Beigang River and Puzi River Basin in 2023 to 2024
- 玉里野生動物保護區範圍檢討及持續監測調查計畫委託專業服務(案號：108c021)
- 綠網_臺灣本島歐亞水獺再調查
- 基隆綠網調查資料集
- 國家公園生物多樣性資料庫-物種調查點資料
- 觀察家生態顧問有限公司紅外線自動相機調查資料
- 北方三島（棉花嶼、花瓶嶼、彭佳嶼）調查資料集
- 蘇花改自動照相機資料集
- 南投縣鹿谷鄉清秀堤段生態檢核補充調查
- 蘇花改路殺資料集
- Acoustic detections of birds using the SILIC in Yushan National Park, Taiwan
- Investigation and Monitoring for Ecology at the Taipei Water Special District,(2023-2024)(2/2)

## 資料處理
保留特定欄位:
- 紀錄識別號
- 觀測年
- 觀測月
- 觀測日
- 原始座標誤差(公尺)
- 緯度(十進位)
- 經度(十進位)
- 海拔
- 個體數量
- TaiCOL編碼

然後依TaiCOL編碼將資料拆分，使用其中較大的資料進行呈現 \
資料處理的部分只上傳處理程式，由於大小過大，沒有上傳原始資料。

## 筆記  
查詢觀測紀錄: https://www.tbn.org.tw/occurrence/[紀錄識別號] \
查詢物種: https://taicol.tw/zh-hant/taxon/[TaiCOL編號] \
Phoenixmap實作參考: https://github.com/valivalter/Phoenixmap/blob/main/bin/phoenixmap.js
  
計算包覆點集的外邊界: Concave Hull \
https://github.com/mapbox/concaveman \
https://turfjs.org/docs/api/concave  

## 任務紀錄
11/28 資料處理完成 (Ant) \
12/1 Phoenixmap基礎算法修改 (Ant) \
12/8 網頁設計 (Ant) 

## TODO
- [ ] 網頁改進
- [ ] 報告投影片
