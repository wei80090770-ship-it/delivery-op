# 外送人力效率分析｜第一階段
1. 備份原 GitHub 專案與資料庫。於原 Supabase 專案執行 setup.sql（只新增兩張表及權限，不清除歷史資料）。
2. 將 index.html、workforce.js 放到 GitHub 根目錄。保留原帳號、餐廳及 Group Mapping。
3. OP 管理員匯入標準化 Excel，第一列欄名：TC: date, restaurant_id, minute, self_tc, third_tc；工時: date, center_id, minute, hours。每個日期及單位需完整48筆（minute 0,30,...1410），確認無訂單才填0。餐廳 ID 為資料庫 ID，非店號。工時須先排除值班、非外送等。原始訂單配送類型與原始工時明細尚未提供，不能直接自動轉換。現有 data (64).xlsx 為彙總且未排除非外送，不可直接使用。
4. 選擇日期及中心、Group、餐廳後按更新分析。每日模式使用開始日期。歷史趨勢選全期間。假日排除依既有 special_days 標記（需維護）。
5. Group／餐廳不顯示實際工時與 TPLH。缺少任一選定單位的時段不計算完整指標。歷史已停業餐廳與 Mapping 變更尚需另外處理。資料匯入分批 upsert，可重傳，非整檔原子交易。
6. 本版未連正式 Supabase 測試；先在測試環境確認 SQL 型別、RLS、圖表及匯入。尚未完成獨立六中心總覽、週月趨勢、原始 Excel 自動分類、匯出與 Group 人力分配工具。
