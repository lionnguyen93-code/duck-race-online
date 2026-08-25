const express = require('express');
const http = require('http');
const os = require('os');
const crypto = require('crypto');
const { Server } = require('socket.io');
const QRCode = require('qrcode');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' },
  pingInterval: 10000,
  pingTimeout: 20000
});

app.set('trust proxy', 1);
app.use(express.static('public'));
app.get('/health', (_req, res) => res.status(200).send('ok'));

function publicBaseUrl(req) {
  const configured = String(process.env.PUBLIC_URL || '').trim().replace(/\/$/, '');
  if (configured) return configured;
  const proto = req.get('x-forwarded-proto') || req.protocol || 'http';
  const host = req.get('x-forwarded-host') || req.get('host');
  return `${proto}://${host}`;
}

const rooms = new Map();
const PORT = Number(process.env.PORT || 3000);
const RACE_MS = 120_000;
const MAX_PROGRESS = 100;
const TAP_GAIN = 0.18;
const MIN_TAP_INTERVAL_MS = 55;
const DUCK_COLORS = ['#ffd84d','#ff8fab','#8bd3ff','#a7f3a1','#c7a8ff','#ffad66','#76e4d4','#ff7f7f','#9fd166','#f7a8d8'];

function newId() {
  return crypto.randomUUID ? crypto.randomUUID() : crypto.randomBytes(16).toString('hex');
}

function getLanIp() {
  if (process.env.HOST_IP) return process.env.HOST_IP;
  const nets = os.networkInterfaces();
  const candidates = [];
  for (const [name, list] of Object.entries(nets)) {
    for (const n of list || []) {
      if (n.family === 'IPv4' && !n.internal) {
        const privateIp = /^10\.|^192\.168\.|^172\.(1[6-9]|2\d|3[01])\./.test(n.address);
        candidates.push({ name, address: n.address, privateIp });
      }
    }
  }
  const preferred = candidates.find(x => x.privateIp && /wi-?fi|wireless|wlan/i.test(x.name))
    || candidates.find(x => x.privateIp)
    || candidates[0];
  return preferred?.address || 'localhost';
}

function makeCode() {
  let code;
  do code = String(Math.floor(1000 + Math.random() * 9000));
  while (rooms.has(code));
  return code;
}

function rankPlayers(players) {
  return [...players].sort((a, b) => {
    if (a.finishAt && b.finishAt) return a.finishAt - b.finishAt;
    if (a.finishAt) return -1;
    if (b.finishAt) return 1;
    return (b.progress - a.progress) || (a.joinedAt - b.joinedAt);
  });
}

function publicRoom(room) {
  const players = [...room.players.values()].map(p => ({
    id: p.id,
    name: p.name,
    progress: p.progress,
    joinedAt: p.joinedAt,
    finishAt: p.finishAt || null,
    lane: p.lane,
    color: p.color,
    online: !!p.online
  }));
  const rankedIds = rankPlayers(players).map(p => p.id);
  return {
    code: room.code,
    state: room.state,
    startsAt: room.startsAt,
    endsAt: room.endsAt,
    winnerId: room.winnerId,
    rankedIds,
    players: players.sort((a,b)=>a.lane-b.lane)
  };
}

function emitRoom(room) {
  io.to(room.code).emit('room:update', publicRoom(room));
}

function findPlayerByToken(room, token) {
  if (!token) return null;
  for (const p of room.players.values()) {
    if (p.sessionToken === token) return p;
  }
  return null;
}

app.get('/api/info', (req, res) => {
  const baseUrl = publicBaseUrl(req);
  res.json({ hostUrl: baseUrl, publicUrl: baseUrl });
});

app.get('/api/room/:code/qr', async (req, res) => {
  const room = rooms.get(req.params.code);
  if (!room) return res.status(404).send('Room not found');
  const url = `${publicBaseUrl(req)}/player.html?room=${room.code}`;
  const png = await QRCode.toBuffer(url, { width: 500, margin: 2, color: { dark: '#10213f', light: '#ffffff' } });
  res.type('png').send(png);
});

io.on('connection', socket => {
  socket.on('host:create', cb => {
    const code = makeCode();
    const room = {
      code,
      hostId: socket.id,
      state: 'lobby',
      startsAt: null,
      endsAt: null,
      winnerId: null,
      players: new Map(),
      timer: null,
      countdownTimer: null
    };
    rooms.set(code, room);
    socket.join(code);
    cb?.({
      ok: true,
      room: publicRoom(room),
      playerUrl: `/player.html?room=${code}`
    });
  });

  socket.on('player:join', ({ code, name, sessionToken }, cb) => {
    const room = rooms.get(String(code));
    if (!room) return cb?.({ ok:false, error:'Phòng đã hết hiệu lực. Hãy quét lại QR trên màn hình Host.' });

    const token = String(sessionToken || '').trim();
    const existing = findPlayerByToken(room, token);

    // Reconnect/reload: allow the same player back during any race state.
    if (existing) {
      if (existing.socketId && existing.socketId !== socket.id) {
        const oldSocket = io.sockets.sockets.get(existing.socketId);
        if (oldSocket) oldSocket.data.playerId = null;
      }
      existing.socketId = socket.id;
      existing.online = true;
      existing.disconnectedAt = null;
      socket.join(room.code);
      socket.data.roomCode = room.code;
      socket.data.playerId = existing.id;
      cb?.({
        ok: true,
        reconnected: true,
        playerId: existing.id,
        sessionToken: existing.sessionToken,
        room: publicRoom(room)
      });
      emitRoom(room);
      return;
    }

    // New players can only enter while waiting in the lobby.
    if (room.state !== 'lobby') return cb?.({ ok:false, error:'Ván đua đã bắt đầu. Vui lòng chờ ván tiếp theo.' });
    const clean = String(name || '').trim().slice(0,18);
    if (!clean) return cb?.({ ok:false, error:'Vui lòng nhập tên.' });

    const lane = room.players.size;
    const player = {
      id: newId(),
      sessionToken: newId(),
      socketId: socket.id,
      name: clean,
      progress: 0,
      joinedAt: Date.now(),
      lastTap: 0,
      finishAt: null,
      lane,
      color: DUCK_COLORS[lane % DUCK_COLORS.length],
      online: true,
      disconnectedAt: null
    };
    room.players.set(player.id, player);
    socket.join(room.code);
    socket.data.roomCode = room.code;
    socket.data.playerId = player.id;
    cb?.({
      ok: true,
      reconnected: false,
      playerId: player.id,
      sessionToken: player.sessionToken,
      room: publicRoom(room)
    });
    emitRoom(room);
  });

  socket.on('host:start', ({ code }, cb) => {
    const room = rooms.get(String(code));
    if (!room) return cb?.({ ok:false, error:'Không tìm thấy phòng.' });
    if (room.hostId !== socket.id) return cb?.({ ok:false, error:'Chỉ Host mới có thể bắt đầu.' });
    if (room.state !== 'lobby') return cb?.({ ok:false, error:'Phòng không ở trạng thái chờ.' });
    if (room.players.size < 1) return cb?.({ ok:false, error:'Cần ít nhất 1 người chơi.' });
    for (const p of room.players.values()) {
      p.progress = 0;
      p.finishAt = null;
      p.lastTap = 0;
    }
    room.state = 'countdown';
    room.startsAt = Date.now() + 3000;
    room.endsAt = room.startsAt + RACE_MS;
    room.winnerId = null;
    emitRoom(room);
    room.countdownTimer = setTimeout(() => {
      if (!rooms.has(room.code) || room.state !== 'countdown') return;
      room.state = 'racing';
      emitRoom(room);
      room.timer = setTimeout(() => finishRace(room), RACE_MS);
    }, 3000);
    cb?.({ ok:true });
  });

  socket.on('player:tap', ({ code }) => {
    const room = rooms.get(String(code));
    if (!room || room.state !== 'racing') return;
    const playerId = socket.data.playerId;
    const p = playerId ? room.players.get(playerId) : null;
    if (!p || p.socketId !== socket.id || p.finishAt) return;
    const now = Date.now();
    if (now < room.startsAt || now > room.endsAt || now - p.lastTap < MIN_TAP_INTERVAL_MS) return;
    p.lastTap = now;
    p.progress = Math.min(MAX_PROGRESS, p.progress + TAP_GAIN);
    if (p.progress >= MAX_PROGRESS && !p.finishAt) p.finishAt = now;
    if ([...room.players.values()].every(x => x.finishAt)) finishRace(room);
    else emitRoom(room);
  });

  socket.on('host:reset', ({ code }, cb) => {
    const room = rooms.get(String(code));
    if (!room) return cb?.({ ok:false, error:'Không tìm thấy phòng.' });
    if (room.hostId !== socket.id) return cb?.({ ok:false, error:'Chỉ Host mới có thể chơi lại.' });
    clearTimeout(room.timer);
    clearTimeout(room.countdownTimer);
    room.state = 'lobby';
    room.startsAt = null;
    room.endsAt = null;
    room.winnerId = null;
    for (const p of room.players.values()) {
      p.progress = 0;
      p.finishAt = null;
      p.lastTap = 0;
    }
    emitRoom(room);
    cb?.({ ok:true });
  });

  socket.on('disconnect', () => {
    const code = socket.data.roomCode;
    const playerId = socket.data.playerId;
    if (!code || !playerId) return;
    const room = rooms.get(code);
    if (!room) return;
    const p = room.players.get(playerId);
    if (!p || p.socketId !== socket.id) return;

    // Keep the player in the room. A later Socket.IO reconnect/reload can reclaim
    // the same player using the private session token stored in localStorage.
    p.online = false;
    p.socketId = null;
    p.disconnectedAt = Date.now();
    emitRoom(room);
  });
});

function finishRace(room) {
  if (room.state === 'finished') return;
  clearTimeout(room.timer);
  room.state = 'finished';
  const ranked = rankPlayers(room.players.values());
  room.winnerId = ranked[0]?.id || null;
  emitRoom(room);
}

server.listen(PORT, '0.0.0.0', () => {
  const ip = getLanIp();
  console.log('');
  console.log('========================================');
  console.log(' DUCK RACE DA SAN SANG');
  console.log(` Host: http://localhost:${PORT}`);
  console.log(` Dien thoai: http://${ip}:${PORT}`);
  console.log(' GIU CUA SO NAY MO TRONG KHI CHOI');
  console.log('========================================');
});
