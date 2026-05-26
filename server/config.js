module.exports = {
  port: parseInt(process.env.PORT, 10) || 3000,
  heartbeatInterval: 20000,
  roomTTL: 3600000,
  maxRooms: parseInt(process.env.MAX_ROOMS, 10) || 500,
  maxMembersPerRoom: 10,
  maxConnectionsPerIP: 10,
  maxEventsPerSecond: 50,
  cleanupInterval: 300000,
  roomCodeChars: 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789',
  roomCodeLength: 4
};
