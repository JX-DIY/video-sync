export default {
  port: 8000,
  heartbeatInterval: 20000,
  roomTTL: 3600000,
  maxRooms: 500,
  maxMembersPerRoom: 10,
  maxConnectionsPerIP: 10,
  maxEventsPerSecond: 50,
  cleanupInterval: 300000,
  roomCodeChars: 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789',
  roomCodeLength: 4
};
