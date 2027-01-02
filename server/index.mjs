// Superpower Aeroplane Chess (超能力飞行棋) Online Multiplayer Server
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { attachWebSocketServer } from './wsServer.mjs';
import { GameRoom } from './gameEngine.mjs';
import { stepAIBots } from './aiBot.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const SHARED_DIR = path.join(ROOT, 'shared');
const PORT = Number(process.env.PORT || 3088);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js':   'application/javascript; charset=utf-8',
  '.mjs':  'application/javascript; charset=utf-8',
  '.css':  'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.jpg':  'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png':  'image/png',
  '.svg':  'image/svg+xml'
};

// Active Rooms & Client Connections
const rooms = new Map(); // roomCode -> GameRoom
const clientMeta = new Map(); // wsClient -> { playerId, roomCode }
const playerSockets = new Map(); // playerId -> wsClient

function genRoomCode() {
  for (let i = 0; i < 100; i++) {
    const code = String(Math.floor(1000 + Math.random() * 9000));
    if (!rooms.has(code)) return code;
  }
  return String(Date.now()).slice(-4);
}

function broadcastRoom(room) {
  for (const p of room.players) {
    if (p.isAI) continue;
    const ws = playerSockets.get(p.id);
    if (ws && !ws.closed) {
      ws.sendJSON({ type: 'STATE', state: room.getStateForPlayer(p.id) });
    }
  }
}

function sendError(ws, message) {
  if (ws && !ws.closed) ws.sendJSON({ type: 'ERROR', message });
}

function getLanIPs() {
  const nets = os.networkInterfaces();
  const list = [];
  for (const [name, addrs] of Object.entries(nets)) {
    if (!addrs) continue;
    if (/vmware|virtual|vbox|clash|tun|tap|loopback|wsl|docker|vethernet/i.test(name)) continue;
    for (const a of addrs) {
      if (a.family !== 'IPv4' || a.internal) continue;
      if (a.address.startsWith('169.254.') || a.address.startsWith('198.18.')) continue;
      list.push({ name, ip: a.address });
    }
  }
  return list;
}

// HTTP Server (Static SPA + /shared/constants.mjs + /api/health + /api/lan)
const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];

  if (urlPath === '/api/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size }));
    return;
  }

  if (urlPath === '/api/lan') {
    const ips = getLanIPs();
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ port: PORT, urls: ips.map(x => `http://${x.ip}:${PORT}`) }));
    return;
  }

  let filePath = path.join(PUBLIC_DIR, urlPath === '/' ? 'index.html' : urlPath);
  if (!fs.existsSync(filePath) && urlPath.startsWith('/shared/')) {
    filePath = path.join(SHARED_DIR, urlPath.slice('/shared/'.length));
  }

  // Prevent path traversal
  const resolved = path.resolve(filePath);
  if (!resolved.startsWith(PUBLIC_DIR) && !resolved.startsWith(SHARED_DIR)) {
    res.writeHead(403); res.end('Forbidden'); return;
  }

  fs.readFile(resolved, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }
    const ext = path.extname(resolved).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    res.end(data);
  });
});

// WebSocket Connection Handler
attachWebSocketServer(server, (ws) => {
  const playerId = 'p_' + ws.id;
  clientMeta.set(ws, { playerId, roomCode: null });
  playerSockets.set(playerId, ws);

  ws.sendJSON({ type: 'WELCOME', playerId });

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    const meta = clientMeta.get(ws);
    if (!meta) return;

    // Allow client reconnect with stable playerId if provided during CREATE/JOIN
    if (msg.type === 'CREATE_ROOM') {
      const code = genRoomCode();
      const room = new GameRoom(code, broadcastRoom, null, { pacing: true });
      rooms.set(code, room);
      meta.roomCode = code;
      room.addPlayer({ id: meta.playerId, name: msg.name || '海火子', avatar: msg.avatar || 'cmd_red' });
      ws.sendJSON({ type: 'JOINED', roomCode: code, playerId: meta.playerId });
      return;
    }

    if (msg.type === 'JOIN_ROOM') {
      const code = String(msg.roomCode || '').trim();
      const room = rooms.get(code);
      if (!room) { sendError(ws, `未找到房间 #${code}，请核对房间号`); return; }
      const res = room.addPlayer({ id: meta.playerId, name: msg.name || '星际指挥官', avatar: msg.avatar });
      if (res.error) { sendError(ws, res.error); return; }
      meta.roomCode = code;
      ws.sendJSON({ type: 'JOINED', roomCode: code, playerId: meta.playerId });
      return;
    }

    const room = meta.roomCode ? rooms.get(meta.roomCode) : null;
    if (!room) { sendError(ws, '请先创建或加入一个房间'); return; }

    let res;
    switch (msg.type) {
      case 'UPDATE_PROFILE':
        room.updateProfile(meta.playerId, msg);
        break;
      case 'ADD_AI': {
        if (meta.playerId !== room.hostId) { sendError(ws, '仅房主可添加 AI 机器人'); return; }
        const aiNames = ['AI·雷霆领航', 'AI·幽影元帅', 'AI·耀日女皇', 'AI·赤焰先锋'];
        const aiAvatars = ['cmd_blue', 'cmd_green', 'cmd_yellow', 'cmd_red'];
        const idx = room.players.length % 4;
        res = room.addPlayer({
          id: `ai_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          name: aiNames[idx],
          avatar: aiAvatars[idx],
          isAI: true,
          preferredSeat: msg.seat || null
        });
        if (res.error) sendError(ws, res.error);
        break;
      }
      case 'REMOVE_PLAYER':
        room.removePlayer(meta.playerId, msg.targetId);
        break;
      case 'START_GAME':
        res = room.startGame(meta.playerId);
        if (res?.error) sendError(ws, res.error);
        break;
      case 'CONFIRM_PREP_READY':
        res = room.confirmPrepReady(meta.playerId);
        if (res?.error) sendError(ws, res.error);
        break;
      case 'RETURN_LOBBY':
        if (meta.playerId === room.hostId) {
          room.phase = 'LOBBY';
          room.sync();
        }
        break;
      case 'SKIP_SKILL':
        room.skipSkillAsk(meta.playerId);
        break;
      case 'BEGIN_SKILL_PICK':
        room.beginSkillPick(meta.playerId);
        break;
      case 'PLAY_CARD':
        res = room.playActiveCard(meta.playerId, msg.cardUid, msg.params || {});
        if (res?.error) sendError(ws, res.error);
        break;
      case 'CLAIM_IMMUNE':
        res = room.claimGlobalImmune(meta.playerId);
        if (res?.error) sendError(ws, res.error);
        break;
      case 'ROLL_DICE':
        res = room.rollDice(meta.playerId);
        if (res?.error) sendError(ws, res.error);
        break;
      case 'USE_WHEEL':
        res = room.useQuantumWheel(meta.playerId);
        if (res?.error) sendError(ws, res.error);
        break;
      case 'WHEEL_CHOOSE':
        room.chooseWheelCustomValue(meta.playerId, msg.value);
        break;
      case 'MOVE_PIECE':
        res = room.executeMove(meta.playerId, msg.pieceId, false);
        if (res?.error) sendError(ws, res.error);
        break;
      case 'MOVE_CARD_STEP':
        res = room.executeMoveCardSegment(meta.playerId, msg.steps, msg.pieceId || null);
        if (res?.error) sendError(ws, res.error);
        break;
      case 'BOMB_DEFENSE':
        res = room.respondPrivateBombDefense(meta.playerId, msg.defenseId, msg.choice);
        if (res?.error) sendError(ws, res.error);
        break;
      case 'CHAT':
        room.sendChat(meta.playerId, msg.text);
        break;
      case 'EMOTE':
        room.sendEmote(meta.playerId, msg.emote);
        break;
    }
  });

  ws.on('close', () => {
    const meta = clientMeta.get(ws);
    if (meta) {
      playerSockets.delete(meta.playerId);
      const room = meta.roomCode ? rooms.get(meta.roomCode) : null;
      if (room) {
        const p = room.getPlayerById(meta.playerId);
        if (p) {
          p.connected = false;
          room.addLog(`⚠️ 【${p.name}】暂时离线`, '#f59e0b');
          room.sync();
        }
        // Clean up empty rooms
        const anyHuman = room.players.some(x => !x.isAI && x.connected);
        if (!anyHuman) rooms.delete(meta.roomCode);
      }
      clientMeta.delete(ws);
    }
  });
});

// Authoritative server heartbeat (250ms for crisp turn handoffs) & AI pacing loop
setInterval(() => {
  for (const room of rooms.values()) {
    room.tick();
  }
}, 250);

setInterval(() => {
  for (const room of rooms.values()) {
    stepAIBots(room);
  }
}, 600);

server.listen(PORT, '0.0.0.0', () => {
  const lan = getLanIPs();
  console.log(`\n🚀 超能力飞行棋 · 局域网联机服务端已启动!`);
  console.log(`   电脑本机打开：http://localhost:${PORT}`);
  if (lan.length > 0) {
    for (const item of lan) {
      console.log(`   📱 手机/平板同Wi-Fi打开（${item.name}）：http://${item.ip}:${PORT}`);
    }
  } else {
    console.log(`   📱 手机/平板同Wi-Fi打开：http://<你的电脑局域网IP>:${PORT}`);
  }
  console.log(`   （游玩期间请勿关闭此窗口）\n`);
});
