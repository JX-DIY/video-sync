// ==UserScript==
// @name         Video Sync - 跨设备视频同步
// @namespace    video-sync
// @version      1.0.0
// @description  手机、平板、电脑实时同步视频播放进度。支持任意网页视频、YouTube、Bilibili。
// @author       You
// @match        *://*/*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  // ========== 配置 ==========
  let WS_URL = getServerUrl();

  function getServerUrl() {
    const defaultUrl = location.protocol === 'https:' ? 'wss://localhost:3000/ws' : 'ws://localhost:3000/ws';
    try { return localStorage.getItem('videoSync_server') || defaultUrl; }
    catch (e) { return defaultUrl; }
  }

  function setServerUrl(url) {
    WS_URL = url;
    try { localStorage.setItem('videoSync_server', url); } catch (e) { /* */ }
  }
  const SYNC_PULSE_INTERVAL = 5000;
  const SEEK_DEBOUNCE_MS = 200;
  const RECONNECT_BASE_MS = 1000;
  const RECONNECT_MAX_MS = 30000;

  // ========== 全局状态 ==========
  const S = {
    ws: null,
    roomCode: null,
    memberId: null,
    isHost: false,
    members: [],
    connectionState: 'disconnected', // disconnected | connecting | connected
    video: null,
    videoState: null,
    reconnectAttempts: 0,
    syncPulseTimer: null,
    isApplyingRemote: false
  };

  // ========== 平台检测 ==========
  function detectPlatform() {
    const host = location.hostname;
    if (host.includes('youtube.com') || host.includes('youtu.be')) return 'youtube';
    if (host.includes('bilibili.com')) return 'bilibili';
    const vids = document.querySelectorAll('video');
    if (vids.length > 0) return 'generic';
    return 'unknown';
  }

  // ========== 视频元素查找 ==========
  function getVideoElement() {
    const platform = detectPlatform();
    if (platform === 'youtube') return getYouTubeVideo();
    if (platform === 'bilibili') return document.querySelector('video');
    // generic
    const videos = document.querySelectorAll('video');
    if (videos.length === 0) return null;
    if (videos.length === 1) return videos[0];
    let best = videos[0], bestArea = 0;
    for (const v of videos) {
      const area = (v.videoWidth || v.clientWidth || 0) * (v.videoHeight || v.clientHeight || 0);
      if (area > bestArea) { bestArea = area; best = v; }
    }
    return best;
  }

  function getYouTubeVideo() {
    const videos = document.querySelectorAll('video');
    for (const v of videos) {
      const src = (v.src || '').toLowerCase();
      if (src.includes('ad') || src.includes('doubleclick') || src.includes('googleads')) continue;
      return v;
    }
    return null;
  }

  function getVideoState(video) {
    if (!video) return null;
    return {
      currentTime: video.currentTime,
      duration: video.duration,
      paused: video.paused,
      playbackRate: video.playbackRate,
      ended: video.ended
    };
  }

  // ========== 视频控制 ==========
  function applyRemoteEvent(event) {
    const video = getVideoElement();
    if (!video) return;

    S.isApplyingRemote = true;
    try {
      switch (event.action) {
        case 'play':
          if (event.currentTime != null && Math.abs(video.currentTime - event.currentTime) > 0.3) {
            video.currentTime = event.currentTime;
          }
          if (event.playbackRate != null && event.playbackRate > 0) video.playbackRate = event.playbackRate;
          if (video.paused) video.play().catch(() => {});
          break;

        case 'pause':
          if (event.currentTime != null && Math.abs(video.currentTime - event.currentTime) > 0.3) {
            video.currentTime = event.currentTime;
          }
          if (!video.paused) video.pause();
          break;

        case 'seek':
          if (event.currentTime != null) video.currentTime = event.currentTime;
          if (event.playbackRate != null && event.playbackRate > 0) video.playbackRate = event.playbackRate;
          break;

        case 'rate_change':
          if (event.playbackRate != null && event.playbackRate > 0) video.playbackRate = event.playbackRate;
          break;

        case 'sync':
          if (video.paused && !event.paused) {
            video.play().catch(() => {});
          } else if (!video.paused && event.paused) {
            video.pause();
          }
          if (event.currentTime != null && Math.abs(video.currentTime - event.currentTime) > 0.3) {
            video.currentTime = event.currentTime;
          }
          if (event.playbackRate != null && event.playbackRate > 0) video.playbackRate = event.playbackRate;
          break;
      }
    } finally {
      S.isApplyingRemote = false;
    }
  }

  // ========== 事件捕获 ==========
  let capturedVideo = null;
  let eventBindings = [];
  let seekTimer = null;

  function startCapture(video) {
    stopCapture();
    capturedVideo = video;
    S.video = video;

    const onPlay = () => { if (!S.isApplyingRemote) sendLocalEvent('play'); };
    const onPause = () => { if (!S.isApplyingRemote) sendLocalEvent('pause'); };
    const onSeeked = () => {
      if (S.isApplyingRemote) return;
      clearTimeout(seekTimer);
      seekTimer = setTimeout(() => sendLocalEvent('seek'), SEEK_DEBOUNCE_MS);
    };
    const onRate = () => { if (!S.isApplyingRemote) sendLocalEvent('rate_change'); };

    video.addEventListener('play', onPlay);
    video.addEventListener('pause', onPause);
    video.addEventListener('seeked', onSeeked);
    video.addEventListener('ratechange', onRate);

    eventBindings = [
      { ev: 'play', fn: onPlay },
      { ev: 'pause', fn: onPause },
      { ev: 'seeked', fn: onSeeked },
      { ev: 'ratechange', fn: onRate }
    ];
  }

  function stopCapture() {
    if (capturedVideo) {
      eventBindings.forEach(({ ev, fn }) => capturedVideo.removeEventListener(ev, fn));
      capturedVideo = null;
      eventBindings = [];
    }
    clearTimeout(seekTimer);
  }

  function sendLocalEvent(action) {
    if (!capturedVideo) return;
    const st = getVideoState(capturedVideo);
    if (!st) return;

    S.videoState = st;

    if (S.ws && S.ws.readyState === WebSocket.OPEN && S.isHost) {
      S.ws.send(JSON.stringify({
        type: 'room_event',
        event: { action, currentTime: st.currentTime, playbackRate: st.playbackRate, duration: st.duration, senderTime: Date.now() }
      }));
    }
    updatePanel();
  }

  // ========== WebSocket ==========
  function connect() {
    if (S.ws && (S.ws.readyState === WebSocket.OPEN || S.ws.readyState === WebSocket.CONNECTING)) return;

    // HTTPS 页面不能用 ws://，提前警告用户
    if (location.protocol === 'https:' && WS_URL.startsWith('ws://')) {
      showToast('⚠ 当前页面是 HTTPS，浏览器会拦截 ws:// 连接。请在 HTTP 页面上测试，或将服务器升级为 wss://');
    }

    S.connectionState = 'connecting';
    updatePanel();
    updateButton();

    try {
      S.ws = new WebSocket(WS_URL);
    } catch (e) {
      S.connectionState = 'disconnected';
      showToast('无法创建连接: ' + e.message);
      updatePanel();
      updateButton();
      return;
    }

    S.ws.onopen = () => {
      S.connectionState = 'connected';
      S.reconnectAttempts = 0;
      updatePanel();
      updateButton();

      if (S.roomCode) {
        if (S.isHost) {
          S.ws.send(JSON.stringify({ type: 'create_room', nickname: getDeviceName() }));
        } else {
          S.ws.send(JSON.stringify({ type: 'join_room', roomCode: S.roomCode, nickname: getDeviceName() }));
        }
      }
    };

    S.ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        handleServerMsg(msg);
      } catch (e) { /* ignore */ }
    };

    S.ws.onclose = () => {
      S.connectionState = 'disconnected';
      stopSyncPulse();
      updatePanel();
      updateButton();
      scheduleReconnect();
    };

    S.ws.onerror = () => {
      showToast('连接失败！确认服务器地址正确、且服务已启动');
      S.ws.close();
    };
  }

  function disconnect() {
    stopSyncPulse();
    stopCapture();
    if (S.ws) {
      try { S.ws.send(JSON.stringify({ type: 'leave_room' })); } catch (e) { /* */ }
      S.ws.close();
      S.ws = null;
    }
    S.roomCode = null;
    S.memberId = null;
    S.isHost = false;
    S.members = [];
    S.connectionState = 'disconnected';
    S.video = null;
    S.videoState = null;
    updatePanel();
    updateButton();
  }

  function scheduleReconnect() {
    if (!S.roomCode) return;
    const delay = Math.min(RECONNECT_BASE_MS * Math.pow(2, S.reconnectAttempts), RECONNECT_MAX_MS);
    S.reconnectAttempts++;
    setTimeout(connect, delay);
  }

  function handleServerMsg(msg) {
    switch (msg.type) {
      case 'room_created':
        S.roomCode = msg.roomCode;
        S.memberId = msg.memberId;
        S.isHost = true;
        S.members = msg.members || [];
        startSyncPulse();
        startCapture(getVideoElement());
        saveRoom();
        updatePanel();
        updateButton();
        break;

      case 'room_joined':
        S.roomCode = msg.roomCode;
        S.memberId = msg.memberId;
        S.isHost = false;
        S.members = msg.members || [];
        saveRoom();
        updatePanel();
        updateButton();
        // 向主机请求当前状态
        S.ws.send(JSON.stringify({ type: 'sync_request' }));
        break;

      case 'member_joined':
        S.members = [...S.members, msg.member];
        updatePanel();
        break;

      case 'member_left':
        S.members = S.members.filter(m => m.id !== msg.memberId);
        updatePanel();
        break;

      case 'host_changed':
        S.members = S.members.map(m => ({ ...m, isHost: m.id === msg.newHostId }));
        if (S.memberId === msg.newHostId) {
          S.isHost = true;
          startSyncPulse();
          startCapture(getVideoElement());
        }
        updatePanel();
        break;

      case 'room_event':
        if (!S.isHost) applyRemoteEvent(msg.event);
        break;

      case 'sync_pulse':
        if (!S.isHost) {
          applyRemoteEvent({
            action: 'sync',
            currentTime: msg.currentTime,
            playbackRate: msg.playbackRate,
            paused: msg.paused
          });
        }
        break;

      case 'sync_request':
        if (S.isHost && S.videoState) {
          S.ws.send(JSON.stringify({
            type: 'sync_response',
            currentTime: S.videoState.currentTime,
            playbackRate: S.videoState.playbackRate,
            paused: S.videoState.paused
          }));
        }
        break;

      case 'sync_response':
        if (!S.isHost && msg.currentTime != null) {
          applyRemoteEvent({
            action: 'seek',
            currentTime: msg.currentTime,
            playbackRate: msg.playbackRate
          });
        }
        break;

      case 'error':
        showToast(msg.message || '发生错误');
        break;
    }
  }

  function startSyncPulse() {
    stopSyncPulse();
    if (!S.isHost) return;
    S.syncPulseTimer = setInterval(() => {
      if (!S.isHost) return;
      const video = getVideoElement();
      if (!video) return;
      const st = getVideoState(video);
      if (!st) return;
      S.videoState = st;
      if (S.ws && S.ws.readyState === WebSocket.OPEN) {
        S.ws.send(JSON.stringify({
          type: 'sync_pulse',
          currentTime: st.currentTime,
          playbackRate: st.playbackRate,
          paused: st.paused
        }));
      }
    }, SYNC_PULSE_INTERVAL);
  }

  function stopSyncPulse() {
    if (S.syncPulseTimer) {
      clearInterval(S.syncPulseTimer);
      S.syncPulseTimer = null;
    }
  }

  function getDeviceName() {
    const ua = navigator.userAgent;
    if (/Mobile|Android|iPhone/.test(ua)) return '手机';
    if (/iPad|Tablet/.test(ua)) return '平板';
    return '电脑';
  }

  function saveRoom() {
    try {
      localStorage.setItem('videoSync_room', JSON.stringify({ roomCode: S.roomCode, memberId: S.memberId, isHost: S.isHost }));
    } catch (e) { /* */ }
  }

  function loadRoom() {
    try {
      const data = JSON.parse(localStorage.getItem('videoSync_room'));
      if (data && data.roomCode) {
        S.roomCode = data.roomCode;
        S.memberId = data.memberId;
        S.isHost = data.isHost;
        return true;
      }
    } catch (e) { /* */ }
    return false;
  }

  function clearRoom() {
    try { localStorage.removeItem('videoSync_room'); } catch (e) { /* */ }
  }

  // ========== UI ==========
  function injectUI() {
    const css = document.createElement('style');
    css.textContent = `
.vs-overlay * { margin:0; padding:0; box-sizing:border-box; }
.vs-overlay { position:fixed; top:0; right:-360px; width:340px; height:100vh; z-index:2147483647;
  font-family:system-ui,-apple-system,sans-serif; font-size:14px; color:#e0e0e0;
  background:#1a1a2e; box-shadow:-4px 0 24px rgba(0,0,0,.5); transition:right .25s ease; }
.vs-overlay.open { right:0; }
.vs-overlay-header { display:flex; align-items:center; justify-content:space-between; padding:16px;
  border-bottom:1px solid #2a2a4a; }
.vs-overlay-title { font-size:16px; font-weight:700; color:#7c5cfc; }
.vs-overlay-close { width:28px; height:28px; border:none; background:#2a2a4a; color:#aaa; border-radius:6px;
  cursor:pointer; font-size:16px; line-height:28px; text-align:center; }
.vs-overlay-close:hover { background:#3a3a5c; }
.vs-overlay-body { padding:16px; }
.vs-status { display:inline-block; padding:4px 10px; border-radius:12px; font-size:11px; font-weight:600; margin-bottom:12px; }
.vs-status.off { background:#3a3a5c; color:#888; }
.vs-status.on { background:#1a3a2a; color:#4caf84; }
.vs-btn { width:100%; padding:10px; border:none; border-radius:8px; font-size:14px; font-weight:600; cursor:pointer;
  transition:opacity .15s; margin-bottom:8px; }
.vs-btn:hover { opacity:.85; }
.vs-btn:disabled { opacity:.5; cursor:not-allowed; }
.vs-btn.primary { background:#7c5cfc; color:#fff; }
.vs-btn.secondary { background:#2a2a4a; color:#ccc; }
.vs-btn.danger { background:#3a1a2a; color:#e06060; }
.vs-divider { text-align:center; margin:12px 0; color:#555; font-size:12px; }
.vs-divider span { background:#1a1a2e; padding:0 8px; position:relative; z-index:1; }
.vs-divider::before { content:''; display:block; border-top:1px solid #2a2a4a; margin-bottom:-8px; }
.vs-input-row { display:flex; gap:8px; margin-bottom:8px; }
.vs-input { flex:1; padding:10px; background:#12121f; border:1px solid #2a2a4a; border-radius:8px;
  color:#fff; font-size:16px; text-align:center; text-transform:uppercase; letter-spacing:4px; outline:none; }
.vs-input:focus { border-color:#7c5cfc; }
.vs-error { color:#e06060; font-size:12px; min-height:18px; }
.vs-room-info { display:flex; align-items:center; gap:8px; padding:10px; background:#12121f;
  border-radius:8px; margin-bottom:12px; }
.vs-room-label { font-size:11px; color:#888; }
.vs-room-code { font-size:22px; font-weight:800; letter-spacing:6px; color:#7c5cfc; }
.vs-role-tag { font-size:11px; padding:2px 8px; border-radius:10px; background:#2a1a5c; color:#9c7cfc; margin-left:auto; }
.vs-section { margin-bottom:12px; }
.vs-section-title { font-size:12px; color:#888; margin-bottom:6px; }
.vs-member { padding:6px 8px; border-radius:6px; font-size:13px; display:flex; align-items:center; gap:6px; }
.vs-member-dot { width:8px; height:8px; border-radius:50%; background:#4caf84; flex-shrink:0; }
.vs-member-tag { font-size:10px; padding:1px 6px; border-radius:8px; background:#2a1a5c; color:#9c7cfc; margin-left:auto; }
.vs-video-status { font-size:12px; padding:8px; background:#12121f; border-radius:6px; color:#888; }
.vs-video-status.ok { color:#4caf84; }
.vs-toast { position:fixed; top:16px; left:50%; transform:translateX(-50%); z-index:2147483648;
  background:#e06060; color:#fff; padding:10px 20px; border-radius:8px; font-size:13px;
  animation:vsFadeIn .3s ease; pointer-events:none; }
@keyframes vsFadeIn { from{opacity:0;transform:translateX(-50%) translateY(-10px);} to{opacity:1;transform:translateX(-50%) translateY(0);} }
.vs-fab { position:fixed; bottom:24px; right:24px; z-index:2147483646;
  width:48px; height:48px; border-radius:50%; background:#7c5cfc; border:none; cursor:pointer;
  box-shadow:0 4px 16px rgba(124,92,252,.4); display:flex; align-items:center; justify-content:center;
  transition:transform .15s,box-shadow .15s; }
.vs-fab:hover { transform:scale(1.1); box-shadow:0 6px 24px rgba(124,92,252,.6); }
.vs-fab svg { width:24px; height:24px; fill:#fff; }
.vs-fab.connected { background:#4caf84; box-shadow:0 4px 16px rgba(76,175,132,.4); }
.vs-fab.disconnected { background:#888; box-shadow:0 4px 16px rgba(136,136,136,.3); }
`;
    document.head.appendChild(css);

    // 浮动按钮
    const fab = document.createElement('button');
    fab.className = 'vs-fab disconnected';
    fab.title = 'Video Sync';
    fab.innerHTML = '<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>';
    fab.onclick = () => togglePanel();
    document.body.appendChild(fab);

    // 侧边面板
    const panel = document.createElement('div');
    panel.className = 'vs-overlay';
    panel.id = 'vs-panel';
    panel.innerHTML = `
<div class="vs-overlay-header">
  <span class="vs-overlay-title">Video Sync</span>
  <button class="vs-overlay-close" id="vs-close">&times;</button>
</div>
<div class="vs-overlay-body" id="vs-body"></div>
`;
    document.body.appendChild(panel);

    document.getElementById('vs-close').onclick = () => closePanel();

    // 存储DOM引用
    window._vsFab = fab;
    window._vsPanel = panel;
    window._vsBody = document.getElementById('vs-body');

    updatePanel();
    updateButton();
  }

  function togglePanel() {
    const panel = window._vsPanel;
    if (panel) panel.classList.toggle('open');
  }

  function closePanel() {
    const panel = window._vsPanel;
    if (panel) panel.classList.remove('open');
  }

  function updateButton() {
    const fab = window._vsFab;
    if (!fab) return;
    fab.className = 'vs-fab ' + (S.connectionState === 'connected' ? 'connected' : 'disconnected');
  }

  function updatePanel() {
    const body = window._vsBody;
    if (!body) return;

    if (S.roomCode && S.connectionState === 'connected') {
      // 已连接视图
      const membersHtml = (S.members || []).map(m =>
        `<div class="vs-member"><span class="vs-member-dot"></span>${m.nickname || m.id}${m.isHost ? '<span class="vs-member-tag">主机</span>' : ''}</div>`
      ).join('');

      const videoInfo = S.videoState
        ? `进度 ${fmtTime(S.videoState.currentTime)} | ${S.videoState.paused ? '暂停' : '播放'} | ${S.videoState.playbackRate || 1}x`
        : (S.video ? '已检测到视频' : '请打开有视频的页面');

      body.innerHTML = `
<div class="vs-status on">已连接</div>
<div class="vs-room-info">
  <span class="vs-room-label">房间</span>
  <span class="vs-room-code">${S.roomCode}</span>
  <span class="vs-role-tag">${S.isHost ? '主机' : '跟随者'}</span>
</div>
<div class="vs-section">
  <div class="vs-section-title">成员 (${(S.members || []).length})</div>
  ${membersHtml}
</div>
<div class="vs-section">
  <div class="vs-section-title">视频状态</div>
  <div class="vs-video-status ${S.videoState || S.video ? 'ok' : ''}">${videoInfo}</div>
</div>
<button class="vs-btn danger" id="vs-leave">离开房间</button>
`;
      document.getElementById('vs-leave').onclick = () => disconnect();
    } else {
      // 未连接视图
      body.innerHTML = `
<div class="vs-status off">${S.connectionState === 'connecting' ? '连接中...' : '未连接'}</div>
<button class="vs-btn primary" id="vs-create" ${S.connectionState === 'connecting' ? 'disabled' : ''}>创建房间</button>
<div class="vs-divider"><span>或</span></div>
<div class="vs-input-row">
  <input class="vs-input" id="vs-code" type="text" maxlength="4" placeholder="房间码" autocomplete="off">
  <button class="vs-btn secondary" id="vs-join" style="width:auto;margin-bottom:0;" ${S.connectionState === 'connecting' ? 'disabled' : ''}>加入</button>
</div>
<div class="vs-error" id="vs-error"></div>
<div class="vs-section" style="margin-top:12px;">
  <div class="vs-section-title" style="cursor:pointer;user-select:none;" id="vs-server-toggle">⚙ 服务器地址 ▾</div>
  <div id="vs-server-area" style="display:none;margin-top:6px;">
    <input class="vs-input" id="vs-server-url" type="text" placeholder="ws://192.168.x.x:3000/ws" style="font-size:12px;letter-spacing:0;text-align:left;" value="${WS_URL}">
    <button class="vs-btn secondary" id="vs-server-save" style="margin-top:6px;">保存地址</button>
  </div>
</div>
`;

      document.getElementById('vs-create').onclick = () => {
        S.roomCode = null; S.isHost = false; S.memberId = null; S.members = [];
        connect();
      };

      document.getElementById('vs-join').onclick = () => {
        const code = document.getElementById('vs-code').value.trim().toUpperCase();
        if (code.length !== 4) {
          document.getElementById('vs-error').textContent = '请输入4位房间码';
          return;
        }
        S.roomCode = code; S.isHost = false; S.memberId = null; S.members = [];
        connect();
      };

      document.getElementById('vs-server-toggle').onclick = () => {
        const area = document.getElementById('vs-server-area');
        area.style.display = area.style.display === 'none' ? 'block' : 'none';
      };

      document.getElementById('vs-server-save').onclick = () => {
        const url = document.getElementById('vs-server-url').value.trim();
        if (url) {
          setServerUrl(url);
          showToast('服务器地址已保存');
        }
      };
    }
  }

  function showToast(msg) {
    const el = document.createElement('div');
    el.className = 'vs-toast';
    el.textContent = msg;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 3000);
  }

  function fmtTime(s) {
    if (s == null) return '--:--';
    const m = Math.floor(s / 60);
    const sec = Math.floor(s % 60);
    return m + ':' + String(sec).padStart(2, '0');
  }

  // ========== 视频监控 ==========
  function watchVideo() {
    let currentVideo = getVideoElement();

    // 定时轮询检查（兼容 SPA 页面）
    setInterval(() => {
      const v = getVideoElement();
      if (v && v !== currentVideo) {
        // 新视频出现
        currentVideo = v;
        S.video = v;
        if (S.isHost && S.connectionState === 'connected') {
          startCapture(v);
        }
        updatePanel();
      } else if (!v && currentVideo) {
        // 视频被移除
        stopCapture();
        currentVideo = null;
        S.video = null;
        S.videoState = null;
        updatePanel();
      }
    }, 2000);
  }

  // ========== 启动 ==========
  function init() {
    // 所有页面都注入UI，不管有没有视频
    injectUI();
    watchVideo();

    // 尝试恢复上次的房间
    if (loadRoom()) {
      connect();
    }

    // 初始检测
    const video = getVideoElement();
    if (video) {
      S.video = video;
      if (S.isHost && S.connectionState === 'connected') {
        startCapture(video);
      }
      updatePanel();
    }
  }

  // 确保 DOM 就绪
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
