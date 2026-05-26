let WS_URL = 'ws://localhost:3000/ws';

async function loadServerUrl() {
  const data = await chrome.storage.local.get('serverUrl');
  if (data.serverUrl) {
    WS_URL = data.serverUrl;
  }
}

loadServerUrl();

const RECONNECT_BASE_MS = 1000;
const RECONNECT_MAX_MS = 30000;
const SYNC_PULSE_INTERVAL = 5000;
const HEARTBEAT_INTERVAL = 20;

let ws = null;
let state = {
  connectionState: 'disconnected',
  roomCode: null,
  memberId: null,
  isHost: false,
  members: [],
  activeVideoTabId: null,
  reconnectAttempts: 0,
  syncPulseTimer: null,
  videoState: null
};

async function saveState() {
  await chrome.storage.session.set({ videoSync: state });
}

async function loadState() {
  const stored = await chrome.storage.session.get('videoSync');
  if (stored.videoSync) {
    state = { ...state, ...stored.videoSync };
    state.connectionState = 'disconnected';
  }
}

function notifyPopup(msg) {
  chrome.runtime.sendMessage(msg).catch(() => {});
}

function connect() {
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;

  state.connectionState = 'connecting';
  saveState();
  notifyPopup({ type: 'state_update', state });

  ws = new WebSocket(WS_URL);

  ws.onopen = () => {
    state.connectionState = 'connected';
    state.reconnectAttempts = 0;
    saveState();
    notifyPopup({ type: 'state_update', state });

    if (state.roomCode) {
      if (state.isHost) {
        ws.send(JSON.stringify({ type: 'create_room', nickname: state.memberId }));
      } else {
        ws.send(JSON.stringify({ type: 'join_room', roomCode: state.roomCode, nickname: state.memberId }));
      }
    }

    startHeartbeat();
    startSyncPulse();
  };

  ws.onmessage = (event) => {
    try {
      const msg = JSON.parse(event.data);
      handleServerMessage(msg);
    } catch {}
  };

  ws.onclose = () => {
    state.connectionState = 'disconnected';
    stopSyncPulse();
    saveState();
    notifyPopup({ type: 'state_update', state });
    scheduleReconnect();
  };

  ws.onerror = () => {
    ws.close();
  };
}

function scheduleReconnect() {
  const delay = Math.min(RECONNECT_BASE_MS * Math.pow(2, state.reconnectAttempts), RECONNECT_MAX_MS);
  state.reconnectAttempts++;
  setTimeout(connect, delay);
}

function startHeartbeat() {
  chrome.alarms.create('heartbeat', { periodInMinutes: 0.5 });
}

function stopSyncPulse() {
  if (state.syncPulseTimer) {
    clearInterval(state.syncPulseTimer);
    state.syncPulseTimer = null;
  }
}

function startSyncPulse() {
  stopSyncPulse();
  if (!state.isHost) return;
  state.syncPulseTimer = setInterval(() => {
    sendSyncPulse();
  }, SYNC_PULSE_INTERVAL);
}

function sendSyncPulse() {
  if (!state.videoState || !state.roomCode || !state.isHost) return;
  ws.send(JSON.stringify({
    type: 'sync_pulse',
    currentTime: state.videoState.currentTime,
    playbackRate: state.videoState.playbackRate,
    paused: state.videoState.paused
  }));
}

function handleServerMessage(msg) {
  switch (msg.type) {
    case 'room_created':
      state.roomCode = msg.roomCode;
      state.memberId = msg.memberId;
      state.isHost = true;
      state.members = msg.members;
      saveState();
      notifyPopup({ type: 'state_update', state });
      notifyContentScript({ type: 'start_capture' });
      break;

    case 'room_joined':
      state.roomCode = msg.roomCode;
      state.memberId = msg.memberId;
      state.isHost = false;
      state.members = msg.members;
      saveState();
      notifyPopup({ type: 'state_update', state });
      requestSync(msg.hostId);
      break;

    case 'member_joined':
      state.members = [...state.members, msg.member];
      saveState();
      notifyPopup({ type: 'state_update', state });
      break;

    case 'member_left':
      state.members = state.members.filter(m => m.id !== msg.memberId);
      saveState();
      notifyPopup({ type: 'state_update', state });
      break;

    case 'host_changed':
      state.members = state.members.map(m => ({ ...m, isHost: m.id === msg.newHostId }));
      if (state.memberId === msg.newHostId) {
        state.isHost = true;
        startSyncPulse();
        notifyContentScript({ type: 'start_capture' });
      }
      saveState();
      notifyPopup({ type: 'state_update', state });
      break;

    case 'room_event':
      if (!state.isHost) {
        notifyContentScript({ type: 'apply_event', event: msg.event });
      }
      break;

    case 'sync_pulse':
      if (!state.isHost) {
        notifyContentScript({
          type: 'apply_event',
          event: {
            action: 'sync',
            currentTime: msg.currentTime,
            playbackRate: msg.playbackRate,
            paused: msg.paused,
            serverTime: msg.serverTime
          }
        });
      }
      break;

    case 'sync_request':
      if (state.isHost && state.videoState) {
        ws.send(JSON.stringify({
          type: 'sync_response',
          currentTime: state.videoState.currentTime,
          playbackRate: state.videoState.playbackRate,
          paused: state.videoState.paused
        }));
      }
      break;

    case 'sync_response':
      if (!state.isHost) {
        notifyContentScript({
          type: 'apply_event',
          event: {
            action: 'seek',
            currentTime: msg.currentTime,
            playbackRate: msg.playbackRate
          }
        });
      }
      break;

    case 'error':
      notifyPopup({ type: 'error', error: msg });
      break;

    case 'pong':
      break;
  }
}

async function notifyContentScript(msg) {
  if (!state.activeVideoTabId) {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tabs[0]) state.activeVideoTabId = tabs[0].id;
  }
  if (state.activeVideoTabId) {
    chrome.tabs.sendMessage(state.activeVideoTabId, msg).catch(() => {});
  }
}

function requestSync(hostId) {
  ws.send(JSON.stringify({ type: 'sync_request' }));
}

function disconnect() {
  stopSyncPulse();
  if (ws) {
    try { ws.send(JSON.stringify({ type: 'leave_room' })); } catch {}
    ws.close();
  }
  state.connectionState = 'disconnected';
  state.roomCode = null;
  state.memberId = null;
  state.isHost = false;
  state.members = [];
  state.activeVideoTabId = null;
  state.videoState = null;
  saveState();
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === 'heartbeat') {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'ping', sentAt: Date.now() }));
    } else if (state.roomCode) {
      connect();
    }
  }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  switch (msg.type) {
    case 'get_state':
      sendResponse(state);
      break;

    case 'create_room':
      disconnect();
      connect();
      break;

    case 'join_room':
      disconnect();
      state.roomCode = msg.roomCode;
      connect();
      break;

    case 'leave_room':
      disconnect();
      notifyPopup({ type: 'state_update', state });
      break;

    case 'local_event':
      state.videoState = {
        currentTime: msg.event.currentTime,
        playbackRate: msg.event.playbackRate || 1,
        paused: msg.event.action === 'pause'
      };
      if (state.isHost && ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'room_event', event: msg.event }));
      }
      break;

    case 'video_detected':
      state.activeVideoTabId = sender.tab ? sender.tab.id : state.activeVideoTabId;
      if (state.roomCode && state.isHost) {
        chrome.tabs.sendMessage(sender.tab.id, { type: 'start_capture' }).catch(() => {});
      }
      saveState();
      notifyPopup({ type: 'state_update', state });
      break;

    case 'video_lost':
      state.activeVideoTabId = null;
      state.videoState = null;
      saveState();
      notifyPopup({ type: 'state_update', state });
      break;

    case 'server_changed':
      loadServerUrl().then(() => {
        disconnect();
        if (state.roomCode) connect();
      });
      break;
  }
});

loadState();
if (state.roomCode) connect();
