# Video Sync - 跨设备视频实时同步

手机、平板、电脑在播放同一网页视频时，进度、暂停/播放、倍速实时同步。

## 两种使用方式

| 方式 | 优点 | 缺点 |
|------|------|------|
| **油猴脚本（推荐）** | 兼容性极好，Edge/Chrome/Firefox/Kiwi/Safari 全平台可用 | 需要先装 Tampermonkey |
| 浏览器扩展 | 独立运行，体验更好 | 部分移动浏览器不支持 |

## 方式一：油猴脚本（推荐，全平台通用）

### 1. 装 Tampermonkey

每个设备装一次就行：

- **电脑 Chrome/Edge**：应用商店搜 "Tampermonkey" 安装
- **手机 Edge**：Edge 菜单 → 扩展 → 搜 "Tampermonkey" 安装
- **手机 Kiwi**：应用商店搜 "Tampermonkey" 安装
- **手机 Safari**：App Store 搜 "Userscripts" 安装

### 2. 导入脚本

所有设备同样操作：

1. 点 Tampermonkey 图标 → "管理面板"
2. 把 `video-sync.user.js` 文件拖进去，或点 "+" 新建脚本粘贴内容
3. 确认脚本已启用（开关是绿色）

### 3. 启动服务器

一台电脑上运行（所有设备要能访问到它）：

```bash
cd server
npm install
npm start
```

看到 `Video Sync Server running on port 3000` 就是成功了。

### 4. 使用

**电脑端：**
1. 打开一个视频页面（如 YouTube）
2. 页面右下角会出现一个紫色圆形按钮，点它
3. 在滑出的面板中点 **"创建房间"**
4. 记下显示的 4 位房间码，比如 `ABU7`

**手机/平板端：**
1. 打开**同一个视频页面**
2. 点右下角的紫色按钮
3. 在输入框里输入电脑上那 4 位房间码
4. 点 **"加入"**

之后电脑上的播放/暂停/拖进度条，手机会自动同步。

---

## 方式二：浏览器扩展

### 电脑 Chrome/Edge

1. 地址栏输入 `chrome://extensions` 回车
2. 右上角打开"开发者模式"
3. 点"加载已解压的扩展程序"，选择 `extension/` 文件夹

### 手机 Kiwi

1. 应用商店装 Kiwi Browser
2. 同样打开 `chrome://extensions`，加载 `extension/` 文件夹

### 手机 Edge / Chrome 安卓 / Safari

**不支持扩展**，请用方式一（油猴脚本）。

---

## 修改服务器地址

默认地址是 `ws://localhost:3000/ws`（局域网用）。

如果在外网用，需要改地址。打开 `video-sync.user.js`，找到最上面几行的：

```javascript
const WS_URL = 'ws://localhost:3000/ws';
```

改成你的服务器地址，比如：

```javascript
const WS_URL = 'wss://myserver.com:3000/ws';
```

---

## 自建服务器

```bash
docker compose up -d
```

Nginx 反向代理示例（配合 SSL）：

```nginx
location /ws {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
}
```

---

## 常见问题

**问：两个设备必须用同一个视频网站吗？**
对，要打开同一个视频页面。比如都打开同一个 YouTube 链接。

**问：Bilibili / 其他视频网站能用吗？**
能。任意有 `<video>` 标签的网页都支持，YouTube 和 Bilibili 有专项优化。

**问：Netflix 能用吗？**
不能。Netflix 有 DRM 版权保护，脚本无法控制它的播放器。

**问：不同 WiFi 能用吗？**
能，但服务器必须有公网 IP，且使用 `wss://`（SSL）。局域网内直接 `ws://` 就行。

**问：进度同步不准怎么办？**
正常情况下误差小于 0.3 秒。如果偏差大，主机拖一下进度条就会重新对齐。
