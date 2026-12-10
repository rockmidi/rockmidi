# RockMIDI

在瀏覽器裡使用的 MIDI 工具，不需要安裝，所有處理都在本機完成。

## 功能

- **虛擬鍵盤與合成器**：用滑鼠或電腦鍵盤彈奏（下排 `Z`–`,`、上排 `Q`–`I`，`←` `→` 換八度），可切換波形與音量。
- **MIDI 裝置**：透過 Web MIDI 連接實體 MIDI 鍵盤，即時發聲，支援延音踏板（CC64），並在「訊號監看」顯示 Note、CC、Pitch Bend 等訊息。
- **MIDI 檔案播放**：拖放或選擇 `.mid` 檔，顯示音軌、頻道、音符數與長度，可播放、暫停、拖曳進度；第 10 頻道會以簡易鼓聲播放。內建示範曲可直接試聽。

## 手機

- 窄螢幕會顯示兩個八度的鍵盤，用「八度」的 − + 移動範圍；可以多指同時按和在琴鍵上滑動。
- iPhone：iOS 17 以上在靜音模式下也會發聲；較舊的 iOS 需要關掉側邊的靜音開關。
- iPhone／iPad 的瀏覽器不支援 Web MIDI，無法連接 MIDI 鍵盤；Android 的 Chrome 可以用 USB OTG 線連接。

## 使用方式

ES module 需要透過 HTTP 開啟（直接雙擊 `index.html` 無法載入）：

```bash
npm start            # 或：python3 -m http.server 8080
```

然後打開 <http://localhost:8080>。

Web MIDI 支援 Chrome、Edge、Firefox；Safari 目前不支援連接 MIDI 裝置，但鍵盤與檔案播放仍可使用。

## 測試

```bash
npm test
```

## 檔案結構

```
index.html        頁面
css/style.css     樣式
js/main.js        介面整合
js/synth.js       Web Audio 合成器
js/keyboard.js    虛擬鍵盤
js/player.js      MIDI 檔案播放器
js/midifile.js    .mid 檔解析（也可在 Node 使用）
tests/            單元測試
```
