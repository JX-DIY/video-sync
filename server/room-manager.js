const config = require('./config');

class RoomManager {
  constructor() {
    this.rooms = new Map();
    this.clients = new Map();
  }

  createRoom(ws, nickname) {
    if (this.clients.has(ws)) {
      return { error: { code: 'ALREADY_IN_ROOM', message: 'Already in a room' } };
    }
    if (this.rooms.size >= config.maxRooms) {
      return { error: { code: 'SERVER_FULL', message: 'Server room limit reached' } };
    }

    const roomCode = this._generateRoomCode();
    const memberId = this._generateMemberId();

    const room = {
      code: roomCode,
      hostId: memberId,
      members: new Map(),
      createdAt: Date.now(),
      lastActivityAt: Date.now()
    };

    const member = { id: memberId, nickname: nickname || 'Host', joinedAt: Date.now() };
    room.members.set(memberId, member);

    this.rooms.set(roomCode, room);
    this.clients.set(ws, { roomCode, memberId });

    return {
      roomCode,
      memberId,
      members: this._serializeMembers(room),
      hostId: room.hostId
    };
  }

  joinRoom(ws, roomCode, nickname) {
    if (this.clients.has(ws)) {
      return { error: { code: 'ALREADY_IN_ROOM', message: 'Already in a room' } };
    }

    const room = this.rooms.get(roomCode);
    if (!room) {
      return { error: { code: 'ROOM_NOT_FOUND', message: 'Room not found' } };
    }
    if (room.members.size >= config.maxMembersPerRoom) {
      return { error: { code: 'ROOM_FULL', message: 'Room is full' } };
    }

    const memberId = this._generateMemberId();
    const member = { id: memberId, nickname: nickname || 'Member', joinedAt: Date.now() };
    room.members.set(memberId, member);
    room.lastActivityAt = Date.now();

    this.clients.set(ws, { roomCode, memberId });

    return {
      roomCode,
      memberId,
      members: this._serializeMembers(room),
      hostId: room.hostId
    };
  }

  leaveRoom(ws) {
    const client = this.clients.get(ws);
    if (!client) return null;

    const { roomCode, memberId } = client;
    const room = this.rooms.get(roomCode);
    this.clients.delete(ws);

    if (!room) return null;

    room.members.delete(memberId);
    const wasHost = room.hostId === memberId;

    if (room.members.size === 0) {
      this.rooms.delete(roomCode);
      return { roomCode, memberId, wasHost, newHostId: null, roomEmpty: true };
    }

    if (wasHost) {
      const firstMember = room.members.values().next().value;
      room.hostId = firstMember.id;
      return { roomCode, memberId, wasHost: true, newHostId: firstMember.id, roomEmpty: false };
    }

    return { roomCode, memberId, wasHost: false, newHostId: null, roomEmpty: false };
  }

  broadcast(roomCode, message, excludeWs) {
    const room = this.rooms.get(roomCode);
    if (!room) return;

    const data = JSON.stringify(message);
    for (const [ws, client] of this.clients) {
      if (client.roomCode === roomCode && ws !== excludeWs && ws.readyState === 1) {
        ws.send(data);
      }
    }
  }

  getRoomMembers(roomCode) {
    const room = this.rooms.get(roomCode);
    if (!room) return [];
    return this._serializeMembers(room);
  }

  isHost(ws) {
    const client = this.clients.get(ws);
    if (!client) return false;
    const room = this.rooms.get(client.roomCode);
    return room && room.hostId === client.memberId;
  }

  getClientInfo(ws) {
    return this.clients.get(ws) || null;
  }

  touchRoom(roomCode) {
    const room = this.rooms.get(roomCode);
    if (room) room.lastActivityAt = Date.now();
  }

  cleanupStaleRooms() {
    const now = Date.now();
    for (const [code, room] of this.rooms) {
      if (now - room.lastActivityAt > config.roomTTL) {
        for (const [ws, client] of this.clients) {
          if (client.roomCode === code) this.clients.delete(ws);
        }
        this.rooms.delete(code);
      }
    }
  }

  getStats() {
    let totalConnections = 0;
    for (const room of this.rooms.values()) {
      totalConnections += room.members.size;
    }
    return { rooms: this.rooms.size, connected: totalConnections };
  }

  _generateRoomCode() {
    const chars = config.roomCodeChars;
    let code;
    do {
      code = '';
      for (let i = 0; i < config.roomCodeLength; i++) {
        code += chars[Math.floor(Math.random() * chars.length)];
      }
    } while (this.rooms.has(code));
    return code;
  }

  _generateMemberId() {
    return 'm-' + Math.random().toString(36).slice(2, 10);
  }

  _serializeMembers(room) {
    return Array.from(room.members.values()).map(m => ({
      id: m.id,
      nickname: m.nickname,
      isHost: m.id === room.hostId
    }));
  }
}

module.exports = RoomManager;
