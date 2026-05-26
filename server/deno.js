import config from './config.js';
import { RoomManager } from './room-manager.js';

const roomManager = new RoomManager();
const sockets = new Set();

function handleMessage(socket, msg) {
  const { type } = msg;

  if (type === 'ping') {
    socket.send(JSON.stringify({ type: 'pong', sentAt: msg.sentAt, serverTime: Date.now() }));
    socket._isAlive = true;
    return;
  }

  if (type === 'create_room') {
    const result = roomManager.createRoom(socket, msg.nickname);
    if (result.error) {
      socket.send(JSON.stringify({ type: 'error', ...result.error }));
      return;
    }
    socket.send(JSON.stringify({ type: 'room_created', roomCode: result.roomCode, memberId: result.memberId, members: result.members, hostId: result.hostId }));
    return;
  }

  if (type === 'join_room') {
    const roomCode = (msg.roomCode || '').toUpperCase().trim();
    if (!/^[A-HJ-NP-Z2-9]{4}$/.test(roomCode)) {
      socket.send(JSON.stringify({ type: 'error', code: 'INVALID_CODE', message: 'Invalid room code' }));
      return;
    }
    const result = roomManager.joinRoom(socket, roomCode, msg.nickname);
    if (result.error) {
      socket.send(JSON.stringify({ type: 'error', ...result.error }));
      return;
    }
    socket.send(JSON.stringify({ type: 'room_joined', roomCode: result.roomCode, memberId: result.memberId, members: result.members, hostId: result.hostId }));
    roomManager.broadcast(roomCode, { type: 'member_joined', member: result.members.find(m => m.id === result.memberId) }, socket);
    return;
  }

  if (type === 'room_event') {
    const client = roomManager.getClientInfo(socket);
    if (!client) { socket.send(JSON.stringify({ type: 'error', code: 'NOT_IN_ROOM', message: 'Not in a room' })); return; }
    if (!roomManager.isHost(socket)) { socket.send(JSON.stringify({ type: 'error', code: 'NOT_HOST', message: 'Only host can send events' })); return; }
    roomManager.touchRoom(client.roomCode);
    roomManager.broadcast(client.roomCode, {
      type: 'room_event',
      senderId: client.memberId,
      event: msg.event,
      serverTime: Date.now()
    }, socket);
    return;
  }

  if (type === 'sync_pulse') {
    const client = roomManager.getClientInfo(socket);
    if (!client) return;
    roomManager.touchRoom(client.roomCode);
    roomManager.broadcast(client.roomCode, {
      type: 'sync_pulse',
      senderId: client.memberId,
      currentTime: msg.currentTime,
      playbackRate: msg.playbackRate,
      paused: msg.paused,
      serverTime: Date.now()
    }, socket);
    return;
  }

  if (type === 'sync_request') {
    const client = roomManager.getClientInfo(socket);
    if (!client) return;
    const room = roomManager.rooms.get(client.roomCode);
    if (!room) return;
    for (const [s, mc] of roomManager.clients) {
      if (mc.roomCode === client.roomCode && mc.memberId === room.hostId && s.readyState === 1) {
        s.send(JSON.stringify({ type: 'sync_request', requesterId: client.memberId }));
        break;
      }
    }
    return;
  }

  if (type === 'sync_response') {
    const client = roomManager.getClientInfo(socket);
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
    handleDisconnect(socket);
  }
}

function handleDisconnect(socket) {
  const result = roomManager.leaveRoom(socket);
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

// Heartbeat
setInterval(() => {
  for (const socket of sockets) {
    if (!socket._isAlive) {
      handleDisconnect(socket);
      try { socket.close(); } catch {}
      sockets.delete(socket);
      continue;
    }
    socket._isAlive = false;
    try { socket.send(JSON.stringify({ type: 'ping', sentAt: Date.now() })); } catch {
      sockets.delete(socket);
    }
  }
}, config.heartbeatInterval);

// Cleanup stale rooms
setInterval(() => {
  roomManager.cleanupStaleRooms();
}, config.cleanupInterval);

Deno.serve({ port: config.port }, (req) => {
  const url = new URL(req.url);

  if (url.pathname === '/health') {
    const stats = roomManager.getStats();
    return new Response(JSON.stringify({ status: 'ok', ...stats }), {
      headers: { 'content-type': 'application/json' }
    });
  }

  if (url.pathname === '/test') {
    return new Response(`<!DOCTYPE html>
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
<div class="note">服务器: <code>${req.headers.get('host') || 'localhost'}</code></div>
</body></html>`, { headers: { 'content-type': 'text/html; charset=utf-8' } });
  }

  if (req.headers.get('upgrade') === 'websocket' && url.pathname === '/ws') {
    const { socket, response } = Deno.upgradeWebSocket(req);

    socket._isAlive = true;
    sockets.add(socket);

    socket.addEventListener('open', () => {
      socket._isAlive = true;
    });

    socket.addEventListener('message', (event) => {
      let msg;
      try { msg = JSON.parse(event.data); } catch { return; }
      handleMessage(socket, msg);
    });

    socket.addEventListener('close', () => {
      handleDisconnect(socket);
      sockets.delete(socket);
    });

    socket.addEventListener('error', () => {
      handleDisconnect(socket);
      sockets.delete(socket);
    });

    return response;
  }

  // Home page
  return new Response(`<!DOCTYPE html>
<html lang="zh-CN">
<head><meta charset="utf-8"><title>Video Sync Server</title>
<style>body{font-family:system-ui;max-width:600px;margin:40px auto;padding:0 20px;line-height:1.6}
code{background:#f0f0f0;padding:2px 6px;border-radius:4px}</style></head>
<body>
<h1>Video Sync Server</h1><p>跨设备视频同步中继服务器正在运行。</p>
<p>WebSocket 地址：<code>wss://${req.headers.get('host') || 'localhost'}/ws</code></p>
<p><a href="/test">测试页面</a> | <a href="/health">服务器状态</a></p>
</body></html>`, { headers: { 'content-type': 'text/html; charset=utf-8' } });
});
