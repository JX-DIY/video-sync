import config from './config.js';

export class RoomManager {
  constructor() {
    this.rooms = new Map();
    this.clients = new Map();
  }

  createRoom(socket, nickname) {
    if (this.clients.has(socket)) {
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
    this.clients.set(socket, { roomCode, memberId });

    return {
      roomCode,
      memberId,
      members: this._serializeMembers(room),
      hostId: room.hostId
    };
  }

  joinRoom(socket, roomCode, nickname) {
    if (this.clients.has(socket)) {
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

    this.clients.set(socket, { roomCode, memberId });

    return {
      roomCode,
      memberId,
      members: this._serializeMembers(room),
      hostId: room.hostId
    };
  }

  leaveRoom(socket) {
    const client = this.clients.get(socket);
    if (!client) return null;

    const { roomCode, memberId } = client;
    const room = this.rooms.get(roomCode);
    this.clients.delete(socket);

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

  broadcast(roomCode, message, excludeSocket) {
    const room = this.rooms.get(roomCode);
    if (!room) return;

    const data = JSON.stringify(message);
    for (const [socket, client] of this.clients) {
      if (client.roomCode === roomCode && socket !== excludeSocket && socket.readyState === 1) {
        try { socket.send(data); } catch {}
      }
    }
  }

  isHost(socket) {
    const client = this.clients.get(socket);
    if (!client) return false;
    const room = this.rooms.get(client.roomCode);
    return room && room.hostId === client.memberId;
  }

  getClientInfo(socket) {
    return this.clients.get(socket) || null;
  }

  touchRoom(roomCode) {
    const room = this.rooms.get(roomCode);
    if (room) room.lastActivityAt = Date.now();
  }

  cleanupStaleRooms() {
    const now = Date.now();
    for (const [code, room] of this.rooms) {
      if (now - room.lastActivityAt > config.roomTTL) {
        for (const [sock, client] of this.clients) {
          if (client.roomCode === code) {
            try { sock.close(); } catch {}
            this.clients.delete(sock);
          }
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
