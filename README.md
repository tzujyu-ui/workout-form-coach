# 重訓動作教練（Workout Form Coach）

純前端本機 3D 重訓動作分析應用（Vite + React + TypeScript + Tailwind CSS + MediaPipe PoseLandmarker + Vitest）。  
所有骨架推論與動作評分皆於使用者瀏覽器本機運算，不上傳任何影片至伺服器。

> ⚠️ **免責聲明**：僅供訓練參考，不能取代專業教練或醫療建議。

---

## 快速開始（兩種使用方式）

### 方式一：免安裝 Node 依賴，直接以靜態網站啟動（使用內附 `dist/`）

壓縮檔已內含預先建置完成的 `dist/` 靜態網站（執行真實影片分析時，瀏覽器會自動從官方 CDN 載入 MediaPipe WASM 與 `pose_landmarker_lite.task` 模型並快取於記憶體；若需完全離線自託管，可將該兩檔案放至 `public/mediapipe/` 後重新執行 `npm run build`）：

- **本機靜態伺服器**（擇一執行，接著用 Chrome / Safari / Edge 開啟網址）：
  ```bash
  # Python 3（macOS / Linux 通常內建）
  python3 -m http.server 8080 --directory dist
  # 瀏覽器開啟：http://localhost:8080
  ```
  或使用 Node.js：
  ```bash
  npx serve dist
  ```
- **靜態網站託管**：
  直接將 `dist/` 資料夾拖放至 **Netlify Drop**、**Cloudflare Pages**，或部署至 **Vercel** / **GitHub Pages** 即可立即使用（含真實影片上傳分析）。

> 💡 建議透過 HTTP/HTTPS 伺服器開啟（例如 `http://localhost:8080` 或 HTTPS 靜態網站），勿直接雙擊 `dist/index.html`（`file://` 協定會被瀏覽器 CORS 阻擋載入 WASM 與 ES 模組）。

### 方式二：開發模式與執行單元測試

需求：Node.js 20+

```bash
npm install
npm run dev      # 啟動本機開發伺服器（預設 http://localhost:5173）
npm test         # 執行 18 個測試檔案、63 項 Vitest 單元測試
npm run build    # TypeScript 檢查並重新建置 dist/
```

---

## 支援的 12 個重訓動作與建議視角

| # | 動作名稱 | 模組 ID | 建議拍攝視角 |
|---|---------|---------|-------------|
| 1 | 寬握高位下拉 | `lat_pulldown` | 正面 |
| 2 | 30° 俯身斜板啞鈴划船 | `incline_db_row_30` | 側面 |
| 3 | 反向飛鳥 | `reverse_fly` | 背面 / 斜後 |
| 4 | 45° 上斜啞鈴彎舉 | `incline_db_curl_45` | 側面 |
| 5 | 站姿錘式彎舉 | `standing_hammer_curl` | 側面 / 斜前 |
| 6 | 保加利亞分腿蹲 | `bulgarian_split_squat` | 側面（單側） |
| 7 | 啞鈴羅馬尼亞硬拉 | `db_rdl` | 側面 |
| 8 | 推肩 | `overhead_press` | 正面 |
| 9 | 繩索面拉 | `cable_face_pull` | 側面 / 斜側 |
| 10 | 坐姿窄握划船 | `seated_close_grip_row` | 側面 |
| 11 | 龍門架單臂側平舉 | `single_arm_cable_lateral_raise` | 正面 / 背面（單側） |
| 12 | 30° 上斜啞鈴臥推 | `incline_db_press_30` | 側面 / 斜前 |

---

## 影片上傳與測試說明
- 支援格式：`MP4`、`MOV`、`WebM`（部分 iPhone `.mov` 若採 HEVC/H.265 編碼在桌面 Chrome 可能無法解碼，建議轉為 H.264 MP4 或於 Safari 開啟）。
- 效能最佳化：推論畫布自動縮放至寬度 ≤ 640px 並以約 18 fps 節流，且嚴格以影片真實時間戳（`video.currentTime * 1000`）計算離心／向心節奏。
- 內建「載入範例測試」模式：不需外部影片即可體驗標準動作、低信心度遮擋拒判與代償扣分流程。
