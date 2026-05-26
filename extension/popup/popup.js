const $ = (s) => document.querySelector(s);
const viewDisconnected = $('#view-disconnected');
const viewConnected = $('#view-connected');
const btnCreate = $('#btn-create');
const btnJoin = $('#btn-join');
const btnLeave = $('#btn-leave');
const inputCode = $('#input-code');
const errorMsg = $('#error-msg');
const roomCodeEl = $('#room-code');
const roleTag = $('#role-tag');
const memberList = $('#member-list');
const memberCount = $('#member-count');
const videoStatus = $('#video-status');
const statusBadge = $('#status-badge');

let currentState = null;

btnCreate.addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'create_room' });
  showConnecting();
});

btnJoin.addEventListener('click', () => {
  const code = inputCode.value.trim().toUpperCase();
  if (code.length !== 4) {
    errorMsg.textContent = '请输入4位房间码';
    return;
  }
  chrome.runtime.sendMessage({ type: 'join_room', roomCode: code });
  showConnecting();
});

btnLeave.addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'leave_room' });
  showDisconnected();
});

inputCode.addEventListener('input', () => {
  errorMsg.textContent = '';
});

chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === 'state_update') {
    currentState = msg.state;
    render(msg.state);
  }
  if (msg.type === 'error') {
    errorMsg.textContent = msg.error.message || '连接失败';
  }
});

function showConnecting() {
  errorMsg.textContent = '';
  btnCreate.textContent = '连接中...';
  btnCreate.disabled = true;
}

function showDisconnected() {
  viewConnected.classList.remove('active');
  viewDisconnected.classList.add('active');
  btnCreate.textContent = '创建房间';
  btnCreate.disabled = false;
  inputCode.value = '';
}

function render(state) {
  if (state.connectionState === 'connected' && state.roomCode) {
    viewDisconnected.classList.remove('active');
    viewConnected.classList.add('active');
    roomCodeEl.textContent = state.roomCode;
    roleTag.textContent = state.isHost ? '主机' : '跟随者';
    statusBadge.textContent = '已连接';
    statusBadge.className = 'status-badge connected';

    memberList.innerHTML = '';
    (state.members || []).forEach(m => {
      const li = document.createElement('li');
      li.innerHTML = `<span class="dot"></span>${m.nickname || m.id}${m.isHost ? '<span class="host-tag">主机</span>' : ''}`;
      memberList.appendChild(li);
    });
    memberCount.textContent = (state.members || []).length;

    if (state.videoState) {
      videoStatus.textContent = `进度 ${fmtTime(state.videoState.currentTime)} | ${state.videoState.paused ? '已暂停' : '播放中'} | ${state.videoState.playbackRate || 1}x`;
      videoStatus.className = 'video-status detected';
    } else {
      videoStatus.textContent = state.activeVideoTabId ? '已检测到视频' : '请打开有视频的页面';
      videoStatus.className = 'video-status' + (state.activeVideoTabId ? ' detected' : '');
    }
  } else {
    viewConnected.classList.remove('active');
    viewDisconnected.classList.add('active');
    btnCreate.textContent = '创建房间';
    btnCreate.disabled = false;
  }
}

function fmtTime(s) {
  if (!s && s !== 0) return '--:--';
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return m + ':' + String(sec).padStart(2, '0');
}

chrome.runtime.sendMessage({ type: 'get_state' }, (state) => {
  if (state) {
    currentState = state;
    render(state);
  }
});

// Server URL settings
const inputServer = $('#input-server');
const btnSaveServer = $('#btn-save-server');

chrome.storage.local.get('serverUrl', (data) => {
  if (data.serverUrl) {
    inputServer.value = data.serverUrl;
  }
});

btnSaveServer.addEventListener('click', () => {
  const url = inputServer.value.trim();
  if (!url) return;
  chrome.storage.local.set({ serverUrl: url }, () => {
    btnSaveServer.textContent = '已保存';
    setTimeout(() => { btnSaveServer.textContent = '保存'; }, 1500);
    chrome.runtime.sendMessage({ type: 'server_changed', url });
  });
});

// Donate toggle
const btnDonate = document.getElementById('btn-donate');
const donatePanel = document.getElementById('donate-panel');
btnDonate.addEventListener('click', () => {
  donatePanel.classList.toggle('show');
  btnDonate.textContent = donatePanel.classList.contains('show') ? '收起' : '☕ 打赏';
});
