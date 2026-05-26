const http = require('http');
const { WebSocketServer } = require('ws');
const config = require('./config');
const RoomManager = require('./room-manager');

const roomManager = new RoomManager();

const server = http.createServer((req, res) => {
  if (req.url === '/health') {
    const stats = roomManager.getStats();
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status: 'ok', ...stats }));
    return;
  }

  if (req.url === '/test') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<!DOCTYPE html>
<html lang="zh-CN">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Video Sync 测试页</title>
<style>
*{margin:0;padding:0;box-sizing:border-box}
body{font-family:system-ui;background:#000;color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;min-height:100vh}
h2{font-size:14px;color:#aaa;margin-bottom:12px}
video{max-width:100%;max-height:70vh;border-radius:8px;background:#111}
.note{font-size:12px;color:#666;margin-top:16px}
code{background:#222;padding:2px 6px;border-radius:4px}
</style></head>
<body>
<h2>测试视频 — Video Sync</h2>
<video id="v" controls autoplay loop muted
  src="https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4"
  style="width:720px"></video>
<div class="note">视频源来自 Google 公开测试素材 (Big Buck Bunny)</div>
<div class="note">服务器: <code>${req.headers.host || 'localhost:' + config.port}</code></div>
</body></html>`);
    return;
  }

  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(`<!DOCTYPE html>
<html lang="zh-CN">
<head><meta charset="utf-8"><title>Video Sync Server</title>
<style>body{font-family:system-ui;max-width:600px;margin:40px auto;padding:0 20px;line-height:1.6}
code{background:#f0f0f0;padding:2px 6px;border-radius:4px}</style></head>
<body>
<h1>Video Sync Server</h1><p>跨设备视频同步中继服务器正在运行。</p>
<p>WebSocket 地址：<code>ws://${req.headers.host || 'localhost:' + config.port}/ws</code></p>
<p><a href="/test">测试页面</a> | <a href="/health">服务器状态</a></p>
</body></html>`);
});

const wss = new WebSocketServer({ server, path: '/ws' });

wss.on('connection', (ws, req) => {
  ws.isAlive = true;
  ws._clientIP = req.headers['x-forwarded-for'] || req.socket.remoteAddress;

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }

    if (msg.type === 'ping') {
      ws.send(JSON.stringify({ type: 'pong', sentAt: msg.sentAt, serverTime: Date.now() }));
      ws.isAlive = true;
      return;
    }

    handleMessage(ws, msg);
  });

  ws.on('close', () => handleDisconnect(ws));
  ws.on('error', () => handleDisconnect(ws));
  ws.on('pong', () => { ws.isAlive = true; });
});

function handleMessage(ws, msg) {
  const { type } = msg;

  if (type === 'create_room') {
    const result = roomManager.createRoom(ws, msg.nickname);
    if (result.error) {
      ws.send(JSON.stringify({ type: 'error', ...result.error }));
      return;
    }
    ws.send(JSON.stringify({ type: 'room_created', roomCode: result.roomCode, memberId: result.memberId, members: result.members, hostId: result.hostId }));
    return;
  }

  if (type === 'join_room') {
    const roomCode = (msg.roomCode || '').toUpperCase().trim();
    if (!/^[A-HJ-NP-Z2-9]{4}$/.test(roomCode)) {
      ws.send(JSON.stringify({ type: 'error', code: 'INVALID_CODE', message: 'Invalid room code' }));
      return;
    }
    const result = roomManager.joinRoom(ws, roomCode, msg.nickname);
    if (result.error) {
      ws.send(JSON.stringify({ type: 'error', ...result.error }));
      return;
    }
    ws.send(JSON.stringify({ type: 'room_joined', roomCode: result.roomCode, memberId: result.memberId, members: result.members, hostId: result.hostId }));
    roomManager.broadcast(roomCode, { type: 'member_joined', member: result.members.find(m => m.id === result.memberId) }, ws);
    return;
  }

  if (type === 'room_event') {
    const client = roomManager.getClientInfo(ws);
    if (!client) { ws.send(JSON.stringify({ type: 'error', code: 'NOT_IN_ROOM', message: 'Not in a room' })); return; }
    if (!roomManager.isHost(ws)) { ws.send(JSON.stringify({ type: 'error', code: 'NOT_HOST', message: 'Only host can send events' })); return; }

    roomManager.touchRoom(client.roomCode);
    roomManager.broadcast(client.roomCode, {
      type: 'room_event',
      senderId: client.memberId,
      event: msg.event,
      serverTime: Date.now()
    }, ws);
    return;
  }

  if (type === 'sync_pulse') {
    const client = roomManager.getClientInfo(ws);
    if (!client) return;
    roomManager.touchRoom(client.roomCode);
    roomManager.broadcast(client.roomCode, {
      type: 'sync_pulse',
      senderId: client.memberId,
      currentTime: msg.currentTime,
      playbackRate: msg.playbackRate,
      paused: msg.paused,
      serverTime: Date.now()
    }, ws);
    return;
  }

  if (type === 'sync_request') {
    const client = roomManager.getClientInfo(ws);
    if (!client) return;
    const room = roomManager.rooms.get(client.roomCode);
    if (!room) return;

    for (const [memberWs, mc] of roomManager.clients) {
      if (mc.roomCode === client.roomCode && mc.memberId === room.hostId && memberWs.readyState === 1) {
        memberWs.send(JSON.stringify({ type: 'sync_request', requesterId: client.memberId }));
        break;
      }
    }
    return;
  }

  if (type === 'sync_response') {
    const client = roomManager.getClientInfo(ws);
    if (!client) return;
    roomManager.touchRoom(client.roomCode);
    roomManager.broadcast(client.roomCode, {
      type: 'sync_response',
      senderId: client.memberId,
      currentTime: msg.currentTime,
      playbackRate: msg.playbackRate,
      paused: msg.paused,
      serverTime: Date.now()
    });
    return;
  }

  if (type === 'leave_room') {
    handleDisconnect(ws);
  }
}

function handleDisconnect(ws) {
  const result = roomManager.leaveRoom(ws);
  if (!result) return;

  if (!result.roomEmpty) {
    if (result.wasHost && result.newHostId) {
      roomManager.broadcast(result.roomCode, {
        type: 'host_changed',
        newHostId: result.newHostId,
        departedId: result.memberId
      });
    } else {
      roomManager.broadcast(result.roomCode, {
        type: 'member_left',
        memberId: result.memberId
      });
    }
  }
}

const heartbeatTimer = setInterval(() => {
  wss.clients.forEach((ws) => {
    if (!ws.isAlive) {
      handleDisconnect(ws);
      return ws.terminate();
    }
    ws.isAlive = false;
    ws.ping();
  });
}, config.heartbeatInterval);

const cleanupTimer = setInterval(() => {
  roomManager.cleanupStaleRooms();
}, config.cleanupInterval);

server.listen(config.port, () => {
  console.log(`Video Sync Server running on port ${config.port}`);
  console.log(`Health: http://localhost:${config.port}/health`);
  console.log(`WebSocket: ws://localhost:${config.port}/ws`);
  console.log(`Test page: http://localhost:${config.port}/test`);
});

wss.on('close', () => {
  clearInterval(heartbeatTimer);
  clearInterval(cleanupTimer);
});
