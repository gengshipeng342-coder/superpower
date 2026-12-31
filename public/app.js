// Superpower Aeroplane Chess — Mobile App (APK / PWA) + Web Multiplayer Client
// Supports BOTH 100% Offline Solo vs Smart AI AND Online 2~4P WebSocket Multiplayer!
import {
  FACTION_META, CARD_DEFS, CARD_LIST, COMMANDERS, WHEEL_SECTORS, QUICK_EMOTES
} from './shared/constants.js';
import { BoardRenderer } from './boardRenderer.js';
import { GameRoom } from './engine/gameEngine.js';
import { stepAIBots } from './engine/aiBot.js';

const boardRenderer = new BoardRenderer();

// Detect if running bundled inside Android Capacitor APK (capacitor:// or localhost without our API)
const isNativeCapacitor = Boolean(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
const DEFAULT_SERVER = isNativeCapacitor ? (localStorage.getItem('sl_server') || 'http://10.240.38.184:3088') : (localStorage.getItem('sl_server') || '');

// ==================== CLIENT STATE ====================
const ui = {
  mode: 'online', // 'online' | 'offline'
  ws: null,
  connected: false,
  serverUrl: DEFAULT_SERVER,
  showServerConfig: false,

  // Offline local room (runs right inside phone APK with zero server needed!)
  localRoom: null,
  localTickTimer: null,
  localAITimer: null,

  myPlayerId: null,
  myName: localStorage.getItem('sl_name') || '海火子',
  myAvatar: localStorage.getItem('sl_avatar') || 'cmd_red',
  joinCodeInput: '',
  gameState: null,
  lastEventSeq: 0,
  latestBroadcastText: '欢迎来到超能力飞行棋 · 支持单机离线AI与真人联机！',

  inspectCardUid: null,
  targetMode: null,
  showChat: true,
  showMobileChat: false,
  showEmotes: false,
  codexOpen: false,
  codexCardId: 'move',
  wheelAnimAngle: 0,
  wheelAnimating: false,
  diceAnimating: false
};

// ==================== OFFLINE SOLO AI ENGINE (RUNS INSIDE ANDROID APK!) ====================
function stopOfflineRoom() {
  if (ui.localTickTimer) clearInterval(ui.localTickTimer);
  if (ui.localAITimer) clearInterval(ui.localAITimer);
  ui.localTickTimer = null;
  ui.localAITimer = null;
  ui.localRoom = null;
}

function startOfflineSoloMatch(totalPlayers = 4) {
  stopOfflineRoom();
  ui.mode = 'offline';
  ui.myPlayerId = 'local_human';
  ui.lastEventSeq = 0;

  const room = new GameRoom('单机', (rm) => {
    handleStateUpdate(rm.getStateForPlayer(ui.myPlayerId));
  });
  ui.localRoom = room;
  room.addPlayer({ id: ui.myPlayerId, name: ui.myName || '海火子', avatar: ui.myAvatar || 'cmd_red', isAI: false });
  const aiRoster = [
    { name: 'AI·雷霆司令', avatar: 'cmd_blue' },
    { name: 'AI·幽影元帅', avatar: 'cmd_green' },
    { name: 'AI·耀日女皇', avatar: 'cmd_yellow' }
  ];
  for (let i = 0; i < totalPlayers - 1; i++) {
    room.addPlayer({ id: `ai_${i + 1}`, name: aiRoster[i].name, avatar: aiRoster[i].avatar, isAI: true });
  }
  room.startGame(ui.myPlayerId);

  ui.localTickTimer = setInterval(() => { if (ui.localRoom) ui.localRoom.tick(); }, 500);
  ui.localAITimer = setInterval(() => { if (ui.localRoom) stepAIBots(ui.localRoom); }, 1350);
}

// ==================== WEBSOCKET ONLINE CONNECTION ====================
function buildWebSocketURL() {
  const custom = (ui.serverUrl || '').trim();
  if (custom) {
    let cleaned = custom.replace(/\/+$/, '');
    if (cleaned.startsWith('https://')) return 'wss://' + cleaned.slice(8);
    if (cleaned.startsWith('http://')) return 'ws://' + cleaned.slice(7);
    if (cleaned.startsWith('ws://') || cleaned.startsWith('wss://')) return cleaned;
    return 'ws://' + cleaned;
  }
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${location.host}`;
}

let reconnectTimer = null;
function connectWS() {
  if (ui.ws) {
    try { ui.ws.onclose = null; ui.ws.close(); } catch {}
  }
  const wsUrl = buildWebSocketURL();
  let ws;
  try {
    ws = new WebSocket(wsUrl);
  } catch {
    ui.connected = false; render(); return;
  }
  ui.ws = ws;

  ws.onopen = () => {
    const changed = !ui.connected;
    ui.connected = true;
    if (changed && ui.mode !== 'offline') render();
  };

  ws.onmessage = (ev) => {
    if (ui.mode === 'offline') return;
    let msg;
    try { msg = JSON.parse(ev.data); } catch { return; }
    if (msg.type === 'WELCOME') {
      ui.myPlayerId = msg.playerId;
      render();
    } else if (msg.type === 'JOINED') {
      ui.myPlayerId = msg.playerId;
    } else if (msg.type === 'ERROR') {
      showBigBroadcast('⚠️ 操作提示', msg.message, '#f43f5e');
    } else if (msg.type === 'STATE') {
      handleStateUpdate(msg.state);
    }
  };

  ws.onclose = () => {
    const wasConnected = ui.connected;
    ui.connected = false;
    if (wasConnected && ui.mode !== 'offline') render();
    clearTimeout(reconnectTimer);
    if (ui.mode !== 'offline') {
      reconnectTimer = setTimeout(connectWS, 5000);
    }
  };
}

// Unified action dispatcher (routes seamlessly to Offline Local Engine OR Online WebSocket!)
function dispatchAction(payload) {
  if (ui.mode === 'offline' && ui.localRoom) {
    const r = ui.localRoom;
    const pid = ui.myPlayerId;
    let res;
    switch (payload.type) {
      case 'SKIP_SKILL': r.skipSkillAsk(pid); break;
      case 'PLAY_CARD': res = r.playActiveCard(pid, payload.cardUid, payload.params || {}); break;
      case 'CLAIM_IMMUNE': res = r.claimGlobalImmune(pid); break;
      case 'ROLL_DICE': res = r.rollDice(pid); break;
      case 'USE_WHEEL': res = r.useQuantumWheel(pid); break;
      case 'WHEEL_CHOOSE': r.chooseWheelCustomValue(pid, payload.value); break;
      case 'MOVE_PIECE': res = r.executeMove(pid, payload.pieceId, false); break;
      case 'BOMB_DEFENSE': res = r.respondPrivateBombDefense(pid, payload.defenseId, payload.choice); break;
      case 'CHAT': r.sendChat(pid, payload.text); break;
      case 'EMOTE': r.sendEmote(pid, payload.emote); break;
      case 'RETURN_LOBBY':
        stopOfflineRoom();
        ui.mode = 'online';
        ui.gameState = null;
        render();
        return;
      case 'START_GAME':
        startOfflineSoloMatch(r.players.length);
        return;
    }
    if (res?.error) showBigBroadcast('⚠️ 操作提示', res.error, '#f43f5e');
    return;
  }

  if (ui.ws && ui.ws.readyState === WebSocket.OPEN) {
    ui.ws.send(JSON.stringify(payload));
  } else {
    showBigBroadcast('⚠️ 未连接到联机服务器', '请先配置正确的服务器地址，或直接使用【单机AI模式】离线畅玩！', '#f59e0b');
  }
}

// ==================== STATE SYNC & CINEMATIC TRIGGERS ====================
function handleStateUpdate(st) {
  const prevPhase = ui.gameState?.phase;
  ui.gameState = st;

  if (st.currentPlayerId !== ui.myPlayerId || (st.phase !== 'SKILL_ASK' && st.phase !== 'ROLL_WAIT' && st.phase !== 'ROLL_CHOICE')) {
    if (ui.targetMode) ui.targetMode = null;
    if (st.phase !== 'SKILL_ASK' && prevPhase === 'SKILL_ASK') ui.inspectCardUid = null;
  }

  if (st.latestEvent && st.latestEvent.seq > ui.lastEventSeq) {
    ui.lastEventSeq = st.latestEvent.seq;
    const ev = st.latestEvent;
    if (ev.type === 'BROADCAST') {
      showBigBroadcast(ev.title, ev.subtitle, ev.color || '#38bdf8', ev.img || '');
    } else if (ev.type === 'DICE_ROLLED') {
      playFullDiceAnimation(ev.playerName, ev.value, ev.extraRoll);
    } else if (ev.type === 'WHEEL_SPUN') {
      playFullWheelAnimation(ev.playerName, ev.sectorIdx, ev.value, ev.playerId === ui.myPlayerId);
    } else if (ev.type === 'BOMB_HIT') {
      showBigBroadcast(`💥 轰炸击落！`, `【${ev.attackerName}】击落了【${ev.victimName}】的战机！`, '#fb7185');
    } else if (ev.type === 'EMOTE') {
      showBigBroadcast(`💬 【${ev.playerName}】`, ev.emote, FACTION_META[ev.seat]?.main || '#38bdf8');
    } else if (ev.type === 'TACTICAL_PAUSE') {
      showBigBroadcast(ev.title, ev.subtitle, ev.color || '#fb7185', ev.img || '');
    }
  }

  renderPauseOverlay(st);
  boardRenderer.update(st, ui.myPlayerId, ui.targetMode);
  render();
}

// ==================== HUGE CINEMATIC GLOBAL BROADCAST ====================
let bcTimer = null;
function showBigBroadcast(title, subtitle = '', accentColor = '#38bdf8', imgKey = '') {
  ui.latestBroadcastText = subtitle ? `${title} · ${subtitle}` : title;
  const el = document.getElementById('bigBroadcast');
  if (!el) return;
  el.classList.remove('hidden', 'broadcast-slam');
  void el.offsetWidth;
  el.innerHTML = `
    <div class="shine-bar" style="display:flex;align-items:center;justify-content:center;gap:14px;padding:14px 20px;border-radius:18px;border:2px solid ${accentColor};background:linear-gradient(135deg,rgba(6,16,36,0.97),rgba(15,28,58,0.97));box-shadow:0 0 46px ${accentColor}77,0 18px 48px rgba(0,0,0,0.88);">
      ${imgKey ? `<img src="./assets/${imgKey}.jpg" style="width:58px;height:58px;border-radius:12px;object-fit:cover;border:2px solid ${accentColor};flex-shrink:0;" />` : `<div style="width:50px;height:50px;border-radius:14px;display:flex;align-items:center;justify-content:center;font-size:26px;flex-shrink:0;background:${accentColor}26;border:2px solid ${accentColor};">📢</div>`}
      <div style="text-align:left;min-width:0;">
        <div style="font-size:10.5px;font-weight:900;letter-spacing:0.22em;color:${accentColor};margin-bottom:2px;">★ 全场公开播报 ★</div>
        <div style="font-size:19px;font-weight:900;color:#ffffff;line-height:1.2;">${escapeHtml(title)}</div>
        ${subtitle ? `<div style="font-size:12.5px;font-weight:700;color:#e2e8f0;margin-top:4px;">${escapeHtml(subtitle)}</div>` : ''}
      </div>
    </div>
  `;
  el.classList.add('broadcast-slam');
  clearTimeout(bcTimer);
  bcTimer = setTimeout(() => el.classList.add('hidden'), 3350);
}

// ==================== FULL DICE ROLLING PROCESS ====================
function diceFaceSVG(val, size = 96, extraCls = '') {
  const dots = {
    1: [[50, 50]], 2: [[28, 28], [72, 72]], 3: [[28, 28], [50, 50], [72, 72]],
    4: [[28, 28], [72, 28], [28, 72], [72, 72]], 5: [[28, 28], [72, 28], [50, 50], [28, 72], [72, 72]],
    6: [[28, 24], [72, 24], [28, 50], [72, 50], [28, 76], [72, 76]]
  }[val] || [];
  return `<svg viewBox="0 0 100 100" width="${size}" height="${size}" class="${extraCls}" style="filter:drop-shadow(0 0 20px rgba(56,189,248,0.85))">
    <defs><linearGradient id="dgLive" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#38bdf8"/><stop offset="48%" stop-color="#1d4ed8"/><stop offset="100%" stop-color="#0f172a"/></linearGradient></defs>
    <rect x="5" y="5" width="90" height="90" rx="22" fill="url(#dgLive)" stroke="#bae6fd" stroke-width="4.5"/>
    <rect x="14" y="14" width="72" height="72" rx="14" fill="rgba(2,6,23,0.4)" stroke="rgba(186,230,253,0.45)" stroke-width="1.5"/>
    ${dots.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="9" fill="${val === 6 || val === 1 ? '#fde047' : '#ffffff'}"/>`).join('')}
  </svg>`;
}

function playFullDiceAnimation(playerName, finalVal, extraRoll) {
  const modal = document.getElementById('diceModal');
  if (!modal) return;
  ui.diceAnimating = true;
  modal.classList.remove('hidden');

  let tick = 0;
  const delays = [55, 60, 65, 70, 80, 95, 115, 145, 185];
  function step() {
    if (tick < delays.length) {
      const face = ((tick * 2 + Math.floor(Math.random() * 5)) % 6) + 1;
      modal.innerHTML = `
        <div class="hud-panel" style="border-radius:26px;padding:24px 30px;max-width:340px;width:100%;border:2px solid #38bdf8;text-align:center;">
          <div style="font-size:12px;font-weight:900;letter-spacing:0.2em;color:#7dd3fc;margin-bottom:10px;">🎲 全息骰子高速翻滚中...</div>
          <div style="height:118px;display:flex;align-items:center;justify-content:center;perspective:500px;">${diceFaceSVG(face, 94, 'dice-spin-3d')}</div>
          <div style="font-size:14px;font-weight:800;color:#e2e8f0;margin-top:8px;">【${escapeHtml(playerName)}】正在掷骰...</div>
        </div>`;
      tick++;
      setTimeout(step, delays[tick - 1]);
    } else {
      modal.innerHTML = `
        <div class="hud-panel" style="border-radius:26px;padding:24px 30px;max-width:360px;width:100%;border:2px solid ${finalVal === 6 ? '#facc15' : '#38bdf8'};box-shadow:0 0 60px ${finalVal === 6 ? 'rgba(250,204,21,0.55)' : 'rgba(56,189,248,0.55)'};text-align:center;">
          <div style="font-size:12px;font-weight:900;letter-spacing:0.18em;color:${finalVal === 6 ? '#fde047' : '#7dd3fc'};margin-bottom:6px;">${finalVal === 6 ? '🔥 掷出 6 点 · 奖励连续再掷！' : '✨ 落点锁定 · 全员同步'}</div>
          <div style="height:114px;display:flex;align-items:center;justify-content:center;">${diceFaceSVG(finalVal, 96, 'impact-pop')}</div>
          <div style="font-size:26px;font-weight:900;color:#fff;margin-top:6px;">【${escapeHtml(playerName)}】掷出 <span style="color:${finalVal === 6 ? '#facc15' : '#38bdf8'}">${finalVal}</span> 点！</div>
        </div>`;
      setTimeout(() => {
        modal.classList.add('hidden');
        ui.diceAnimating = false;
        showBigBroadcast(
          `🎲 【${playerName}】掷出了 ${finalVal} 点！`,
          extraRoll ? '🔥 触发掷 6 连掷奖励（无限累加）！' : `全员可见：请移动战机前进 ${finalVal} 步`,
          finalVal === 6 ? '#facc15' : '#38bdf8'
        );
      }, 920);
    }
  }
  step();
}

// ==================== FULL PHYSICS QUANTUM WHEEL ====================
function playFullWheelAnimation(playerName, targetIdx, resultVal, isMe) {
  const modal = document.getElementById('wheelModal');
  if (!modal) return;
  ui.wheelAnimating = true;
  modal.classList.remove('hidden');

  showBigBroadcast(`🎡 【${playerName}】发动【转盘技能卡】！`, '高收益 8 扇区量子转盘启动，全员实时观战！', '#f59e0b', 'card_wheel');

  modal.innerHTML = `
    <div class="hud-panel" style="border-radius:26px;padding:22px;max-width:440px;width:100%;border:2px solid #f59e0b;box-shadow:0 0 60px rgba(245,158,11,0.4);text-align:center;">
      <div style="display:inline-block;padding:4px 12px;border-radius:99px;background:rgba(245,158,11,0.2);border:1px solid rgba(250,204,21,0.6);color:#fde047;font-size:12px;font-weight:900;margin-bottom:8px;">🎡 【${escapeHtml(playerName)}】使用转盘技能卡</div>
      <div style="position:relative;width:246px;height:246px;margin:10px auto;">
        <div id="liveWheelPtr" style="position:absolute;top:-14px;left:50%;transform:translateX(-50%);transform-origin:top center;z-index:20;display:flex;flex-direction:column;align-items:center;">
          <div style="width:14px;height:14px;border-radius:50%;background:#fde047;border:2px solid #0f172a;"></div>
          <div style="width:0;height:0;margin-top:-3px;border-left:12px solid transparent;border-right:12px solid transparent;border-top:22px solid #facc15;filter:drop-shadow(0 0 10px #facc15);"></div>
        </div>
        <svg id="liveWheelSvg" viewBox="0 0 260 260" style="width:100%;height:100%;transform:rotate(${ui.wheelAnimAngle}deg);filter:drop-shadow(0 0 24px rgba(56,189,248,0.45));">
          <circle cx="130" cy="130" r="124" fill="#0f172a" stroke="#facc15" stroke-width="4"/>
          ${WHEEL_SECTORS.map((s, i) => {
            const a0 = (i * 45 - 90) * Math.PI / 180, a1 = ((i + 1) * 45 - 90) * Math.PI / 180;
            const x1 = 130 + 114 * Math.cos(a0), y1 = 130 + 114 * Math.sin(a0);
            const x2 = 130 + 114 * Math.cos(a1), y2 = 130 + 114 * Math.sin(a1);
            const mid = (a0 + a1) / 2, tx = 130 + 74 * Math.cos(mid), ty = 130 + 74 * Math.sin(mid), deg = i * 45 + 22.5;
            const px = 130 + 116 * Math.cos(a0), py = 130 + 116 * Math.sin(a0);
            return `<path d="M130,130 L${x1},${y1} A114,114 0 0,1 ${x2},${y2} Z" fill="${s.color}" stroke="#0f172a" stroke-width="2.5"/>
                    <text x="${tx}" y="${ty + 5}" text-anchor="middle" font-size="${s.val === 'choose' ? 12 : 20}" font-weight="900" fill="#ffffff" transform="rotate(${deg},${tx},${ty})">${s.label}</text>
                    <circle cx="${px}" cy="${py}" r="4.5" fill="#fef08a" stroke="#78350f" stroke-width="1.5"/>`;
          }).join('')}
          <circle cx="130" cy="130" r="30" fill="#0f172a" stroke="#fde047" stroke-width="3.5"/>
          <text x="130" y="134" text-anchor="middle" font-size="11.5" font-weight="900" fill="#fde047">量子轮盘</text>
        </svg>
      </div>
      <div id="liveWheelReadout" style="font-size:15px;font-weight:900;color:#bae6fd;margin-top:8px;">高速加速旋转中...</div>
      <div id="liveWheelChooseBox" style="margin-top:12px;"></div>
    </div>
  `;

  const startAngle = ui.wheelAnimAngle;
  const sectorCenter = targetIdx * 45 + 22.5 + (Math.random() * 14 - 7);
  const delta = 360 * 6 + (360 - (startAngle % 360)) + (360 - sectorCenter);
  const duration = 3400;
  const t0 = performance.now();
  let lastPeg = Math.floor(startAngle / 45);
  let kick = 0;

  function stepWheel(now) {
    const p = Math.min(1, (now - t0) / duration);
    const ease = 1 - Math.pow(1 - p, 4.2);
    ui.wheelAnimAngle = startAngle + delta * ease;
    const norm = ((360 - (ui.wheelAnimAngle % 360)) + 360) % 360;
    const passIdx = Math.floor(norm / 45) % 8;
    const peg = Math.floor(ui.wheelAnimAngle / 45);
    if (peg !== lastPeg) { lastPeg = peg; kick = -25; } else { kick *= 0.82; }

    const svgEl = document.getElementById('liveWheelSvg');
    const ptrEl = document.getElementById('liveWheelPtr');
    const rdEl = document.getElementById('liveWheelReadout');
    if (svgEl) svgEl.style.transform = `rotate(${ui.wheelAnimAngle}deg)`;
    if (ptrEl) ptrEl.style.transform = `translateX(-50%) rotate(${kick}deg)`;
    if (rdEl) rdEl.textContent = p < 1 ? `指针正经过：【${WHEEL_SECTORS[passIdx].label}】...` : `🎉 最终定格：【${WHEEL_SECTORS[targetIdx].label}】！`;

    if (p < 1) {
      requestAnimationFrame(stepWheel);
    } else {
      ui.wheelAnimating = false;
      const winText = resultVal === 'choose' ? '任意自选 1~6 点' : `${resultVal} 点`;
      showBigBroadcast(`🎡 【${playerName}】转盘停在【${winText}】！`, resultVal === 'choose' ? '正在精准选择 1~6 点步数！' : `立即选择战机前进 ${resultVal} 步！`, '#facc15', 'card_wheel');
      if (resultVal === 'choose' && isMe) {
        const box = document.getElementById('liveWheelChooseBox');
        if (box) {
          box.innerHTML = `
            <div style="padding:12px;border-radius:14px;background:rgba(250,204,21,0.16);border:1px solid #facc15;">
              <div style="font-size:12px;font-weight:900;color:#fde047;margin-bottom:8px;">🎉 请选择你想要的精确点数（选 6 还可连掷！）：</div>
              <div style="display:flex;justify-content:center;gap:8px;">
                ${[1, 2, 3, 4, 5, 6].map(n => `<button class="btn btn-gold" style="width:40px;height:40px;font-size:16px;" onclick="window.__chooseWheelVal(${n})">${n}</button>`).join('')}
              </div>
            </div>`;
        }
      } else {
        setTimeout(() => modal.classList.add('hidden'), 1200);
      }
    }
  }
  requestAnimationFrame(stepWheel);
}

function renderPauseOverlay(st) {
  const modal = document.getElementById('pauseModal');
  if (!modal) return;
  if (st.phase === 'PAUSED_VFX' && st.pauseState) {
    const ps = st.pauseState;
    modal.classList.remove('hidden');
    modal.innerHTML = `
      <div class="hud-panel" style="border-radius:26px;padding:26px;max-width:420px;width:100%;border:2px solid ${ps.color};box-shadow:0 0 65px ${ps.color}99;text-align:center;">
        <div style="font-size:12px;font-weight:900;letter-spacing:0.25em;color:${ps.color};margin-bottom:6px;">⚡ TACTICAL PAUSE · 游戏暂停 ⚡</div>
        <div style="font-size:21px;font-weight:900;color:#ffffff;margin-bottom:12px;">${escapeHtml(ps.title)}</div>
        ${ps.img ? `<img src="./assets/${ps.img}.jpg" style="width:92px;height:92px;border-radius:16px;object-fit:cover;border:2px solid ${ps.color};margin:0 auto 12px;display:block;" />` : ''}
        <div style="font-size:13px;color:#e2e8f0;line-height:1.6;">${escapeHtml(ps.subtitle)}</div>
      </div>`;
  } else {
    modal.classList.add('hidden');
  }
}

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
}
function secLeft(deadline) { return deadline ? Math.max(0, Math.ceil((deadline - Date.now()) / 1000)) : 0; }

function renderCardDetailPanel(cardId, cardUid, canUseNow) {
  const card = CARD_DEFS[cardId];
  if (!card) return '';
  return `
    <div class="card-detail-overlay hud-panel" style="border-color:${card.color};box-shadow:0 0 42px ${card.color}55,0 18px 44px rgba(0,0,0,0.9);">
      <div class="detail-grid">
        <div style="display:flex;flex-direction:column;justify-content:space-between;background:rgba(2,6,23,0.72);border-radius:12px;padding:10px;border:1px solid rgba(255,255,255,0.1);">
          <div>
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
              <span style="padding:2px 7px;border-radius:6px;font-size:10.5px;font-weight:900;background:${card.color}28;color:${card.color};border:1px solid ${card.color}77;">${card.type} · ${card.rarity}</span>
              <span style="font-size:11px;font-weight:800;color:#cbd5e1;">牌库 ×${card.qty}</span>
            </div>
            <div style="position:relative;height:96px;border-radius:9px;overflow:hidden;border:1px solid rgba(255,255,255,0.2);margin-bottom:8px;">
              <img src="./assets/${card.img}.jpg" style="width:100%;height:100%;object-fit:cover;"/>
              <div style="position:absolute;inset:auto 0 0 0;background:linear-gradient(to top,#020617,transparent);padding:5px 8px;">
                <div style="font-size:15px;font-weight:900;color:#fff;">${card.name}</div>
              </div>
            </div>
          </div>
          <div style="display:flex;flex-direction:column;gap:6px;">
            ${canUseNow ? `
              <div style="font-size:11px;text-align:center;font-weight:800;color:#fde047;">二次确认 · 确认使用或反悔重选</div>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
                <button class="btn btn-dark btn-sm" onclick="window.__cancelInspect()">反悔重选</button>
                <button class="btn btn-sm" style="background:${card.color};color:#020617;" onclick="window.__confirmCard('${cardUid}','${cardId}')">⚡ 确认使用</button>
              </div>
            ` : `
              <div style="font-size:11px;text-align:center;color:#94a3b8;">${card.active ? '当前未满足使用时机或条件' : '此卡为被动 / 自动触发卡'}</div>
              <button class="btn btn-dark btn-sm" onclick="window.__cancelInspect()">关闭详解</button>
            `}
          </div>
        </div>
        <div style="display:flex;flex-direction:column;justify-content:space-between;gap:8px;text-align:left;">
          <div>
            <div style="font-size:12px;font-weight:900;color:${card.color};margin-bottom:6px;">📖 完整技能说明</div>
            <div style="background:rgba(2,6,23,0.62);border:1px solid rgba(255,255,255,0.08);border-radius:9px;padding:7px 9px;font-size:11.5px;margin-bottom:8px;line-height:1.5;">
              <div><span style="color:#94a3b8;">发动时机：</span><strong style="color:#bae6fd;">${card.timing}</strong></div>
              <div><span style="color:#94a3b8;">作用目标：</span><strong style="color:#fde68a;">${card.target}</strong></div>
            </div>
            <div style="display:flex;flex-direction:column;gap:5px;">
              ${card.bullets.map((b, i) => `
                <div style="display:flex;align-items:flex-start;gap:6px;font-size:12px;color:#f1f5f9;line-height:1.45;">
                  <span style="width:16px;height:16px;border-radius:50%;background:${card.color};color:#020617;font-size:10px;font-weight:900;display:flex;align-items:center;justify-content:center;flex-shrink:0;margin-top:2px;">${i + 1}</span>
                  <span>${b}</span>
                </div>
              `).join('')}
            </div>
          </div>
        </div>
      </div>
    </div>
  `;
}

// ==================== SCREEN 1: HOME (OFFLINE SOLO AI + ONLINE MULTIPLAYER + SERVER CONFIG!) ====================
function renderLanding() {
  return `
    <div class="center-wrap">
      <div class="lobby-grid">
        <div class="hud-panel" style="border-radius:20px;padding:18px;display:flex;flex-direction:column;gap:12px;">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <span style="font-size:15px;font-weight:900;color:#7dd3fc;">🎖️ 指挥官形象与代号</span>
            <button class="btn btn-dark btn-sm" onclick="window.__toggleServerConfig()">⚙️ 服务器设置</button>
          </div>

          ${ui.showServerConfig ? `
            <div style="background:rgba(8,47,73,0.65);border:1px solid #38bdf8;border-radius:12px;padding:10px;font-size:12px;">
              <div style="font-weight:900;color:#bae6fd;margin-bottom:6px;">🌐 联机服务器地址（手机 APK 填云端网址或电脑局域网地址）</div>
              <div style="display:flex;gap:6px;">
                <input id="srvUrlInput" class="sci-input" style="font-size:12px;padding:6px 10px;" value="${escapeHtml(ui.serverUrl)}" placeholder="留空自动连当前网站，或填 https://xxx.onrender.com"/>
                <button class="btn btn-cyan btn-sm" onclick="window.__saveServerUrl()">保存重连</button>
              </div>
            </div>
          ` : ''}

          <div style="display:flex;align-items:center;gap:12px;background:rgba(2,6,23,0.68);padding:10px;border-radius:14px;border:1px solid rgba(56,189,248,0.28);">
            <img src="./assets/${ui.myAvatar}.jpg" style="width:60px;height:60px;border-radius:12px;object-fit:cover;border:2px solid #38bdf8;"/>
            <div style="flex:1;">
              <label style="font-size:11px;color:#94a3b8;display:block;margin-bottom:4px;">自定义游戏昵称</label>
              <input class="sci-input" value="${escapeHtml(ui.myName)}" maxlength="12" oninput="window.__setName(this.value)" placeholder="输入你的指挥官代号"/>
            </div>
          </div>
          <div class="avatar-grid">
            ${COMMANDERS.map(c => `
              <button class="avatar-item ${ui.myAvatar === c.id ? 'active' : ''}" onclick="window.__setAvatar('${c.id}')">
                <img src="./assets/${c.id}.jpg"/>
                <div style="font-size:11px;font-weight:800;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${c.name}</div>
              </button>
            `).join('')}
          </div>
        </div>

        <div class="hud-panel" style="border-radius:20px;padding:20px;display:flex;flex-direction:column;justify-content:space-between;gap:14px;">
          <div>
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
              <span style="font-size:11px;font-weight:900;letter-spacing:0.22em;color:#38bdf8;">SUPERPOWER AEROPLANE CHESS</span>
              <span style="font-size:11px;padding:2px 8px;border-radius:99px;background:${ui.connected ? 'rgba(16,185,129,0.2)' : 'rgba(245,158,11,0.2)'};color:${ui.connected ? '#6ee7b7' : '#fde68a'};border:1px solid ${ui.connected ? '#34d399' : '#f59e0b'};">${ui.connected ? '● 联机服务器已连接' : '○ 离线单机随时可玩'}</span>
            </div>
            <h1 style="margin:0 0 10px;font-size:24px;font-weight:900;color:#ffffff;">超能力飞行棋 · 星际舰队</h1>

            <!-- OFFLINE SOLO AI SECTION (Works inside Android APK with ZERO internet/PC!) -->
            <div style="background:linear-gradient(135deg,rgba(16,185,129,0.16),rgba(6,78,59,0.25));border:1.5px solid rgba(52,211,153,0.55);border-radius:16px;padding:14px;margin-bottom:12px;">
              <div style="font-size:14px;font-weight:900;color:#6ee7b7;margin-bottom:4px;">🤖 手机离线单机模式（免服务器 · 秒开 10 卡对战）</div>
              <div style="font-size:11.5px;color:#cbd5e1;margin-bottom:10px;">不需要开电脑、没网也能玩！智能 AI 机器人会自动出超能力卡、掷转盘和轰炸：</div>
              <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;">
                <button class="btn btn-green" onclick="window.__startOffline(2)">2人对决 (各8张)</button>
                <button class="btn btn-green" onclick="window.__startOffline(3)">3人混战 (各6张)</button>
                <button class="btn btn-gold" onclick="window.__startOffline(4)">4人星际局 (各5张)</button>
              </div>
            </div>

            <!-- ONLINE MULTIPLAYER SECTION -->
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
              <div style="background:rgba(2,6,23,0.62);border:1px solid rgba(56,189,248,0.35);border-radius:14px;padding:12px;display:flex;flex-direction:column;justify-content:space-between;gap:10px;">
                <div>
                  <div style="font-size:14px;font-weight:900;color:#7dd3fc;">🚀 联机创建房间</div>
                  <div style="font-size:11px;color:#94a3b8;margin-top:3px;">生成 4 位房号约好友同房开黑</div>
                </div>
                <button class="btn btn-cyan" style="width:100%;" ${ui.connected ? '' : 'disabled'} onclick="window.__createRoom()">创建联机房间</button>
              </div>
              <div style="background:rgba(2,6,23,0.62);border:1px solid rgba(250,204,21,0.35);border-radius:14px;padding:12px;display:flex;flex-direction:column;justify-content:space-between;gap:10px;">
                <div>
                  <div style="font-size:14px;font-weight:900;color:#fde047;">🔑 输入房号加入</div>
                  <div style="font-size:11px;color:#94a3b8;margin-top:3px;">填好友的 4 位房间号进房</div>
                </div>
                <div style="display:flex;gap:6px;">
                  <input class="sci-input" style="text-align:center;letter-spacing:0.15em;padding:6px;" maxlength="4" value="${escapeHtml(ui.joinCodeInput)}" oninput="window.__setJoinCode(this.value)" placeholder="4位房号"/>
                  <button class="btn btn-gold btn-sm" ${ui.connected ? '' : 'disabled'} onclick="window.__joinRoom()">加入</button>
                </div>
              </div>
            </div>
          </div>

          <div style="display:flex;justify-content:space-between;align-items:center;padding-top:10px;border-top:1px solid rgba(56,189,248,0.2);">
            <span style="font-size:11.5px;color:#94a3b8;">共 10 种超能力 · 26 张牌库</span>
            <button class="btn btn-dark btn-sm" onclick="window.__openCodex()">📖 10张超能力卡图鉴</button>
          </div>
        </div>
      </div>
    </div>
  `;
}

// ==================== SCREEN 2: ROOM LOBBY ====================
function renderLobby(st) {
  const isHost = st.hostId === ui.myPlayerId;
  const n = st.players.length;
  const dealTip = n <= 2 ? '2人局：每人 8 张（移出结盟卡）' : n === 3 ? '3人局：每人 6 张' : '4人局：每人 5 张（终点转换每人限1张）';
  return `
    <div class="center-wrap">
      <div class="lobby-grid">
        <div class="hud-panel" style="border-radius:20px;padding:18px;display:flex;flex-direction:column;justify-content:space-between;gap:12px;">
          <div>
            <div style="font-size:14px;font-weight:900;color:#7dd3fc;margin-bottom:10px;">🎖️ 修改我的代号与指挥官形象</div>
            <div style="display:flex;align-items:center;gap:12px;background:rgba(2,6,23,0.68);padding:10px;border-radius:12px;border:1px solid rgba(56,189,248,0.25);margin-bottom:10px;">
              <img src="./assets/${ui.myAvatar}.jpg" style="width:54px;height:54px;border-radius:10px;object-fit:cover;border:2px solid #38bdf8;"/>
              <div style="flex:1;"><input class="sci-input" value="${escapeHtml(ui.myName)}" maxlength="12" oninput="window.__setName(this.value, true)"/></div>
            </div>
            <div class="avatar-grid">
              ${COMMANDERS.map(c => `<button class="avatar-item ${ui.myAvatar === c.id ? 'active' : ''}" onclick="window.__setAvatar('${c.id}', true)"><img src="./assets/${c.id}.jpg"/><div style="font-size:10.5px;font-weight:800;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${c.name}</div></button>`).join('')}
            </div>
          </div>
          <div style="padding:10px;border-radius:12px;background:rgba(8,47,73,0.55);border:1px solid rgba(56,189,248,0.35);font-size:12px;color:#bae6fd;">
            <strong>发牌规则（${n}/4人）：</strong><strong style="color:#fde047;">${dealTip}</strong>
          </div>
        </div>

        <div class="hud-panel" style="border-radius:20px;padding:18px;display:flex;flex-direction:column;justify-content:space-between;gap:12px;">
          <div>
            <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;padding-bottom:10px;border-bottom:1px solid rgba(56,189,248,0.22);">
              <div>
                <div style="font-size:18px;font-weight:900;color:#fff;">联机作战室 <span style="color:#38bdf8;font-family:monospace;">#${st.roomCode}</span></div>
                <div style="font-size:11.5px;color:#94a3b8;">好友输入房号 #${st.roomCode} 加入，缺人可添加 AI</div>
              </div>
              <div style="display:flex;gap:6px;">
                <button class="btn btn-dark btn-sm" onclick="window.__copyRoom('${st.roomCode}')">📋 复制房号</button>
                ${isHost && n < 4 ? `<button class="btn btn-green btn-sm" onclick="window.__addAI()">🤖 +AI补位</button>` : ''}
              </div>
            </div>
            <div class="seat-grid">
              ${['red', 'blue', 'green', 'yellow'].map(seat => {
                const p = st.players.find(x => x.seat === seat), f = FACTION_META[seat];
                if (!p) return `<div style="border:1.5px dashed rgba(148,163,184,0.35);border-radius:12px;padding:12px;display:flex;align-items:center;justify-content:space-between;background:rgba(2,6,23,0.4);"><span style="font-size:12px;font-weight:800;color:${f.hi};">${f.cn}空闲</span><div style="display:flex;gap:5px;"><button class="btn btn-dark btn-sm" onclick="window.__pickSeat('${seat}')">换色</button>${isHost ? `<button class="btn btn-green btn-sm" onclick="window.__addAI('${seat}')">+AI</button>` : ''}</div></div>`;
                return `<div style="border:1.5px solid ${f.main}aa;border-radius:12px;padding:10px;display:flex;align-items:center;justify-content:space-between;gap:8px;background:rgba(2,6,23,0.72);"><div style="display:flex;align-items:center;gap:8px;min-width:0;"><img src="./assets/${p.avatar}.jpg" style="width:42px;height:42px;border-radius:9px;object-fit:cover;border:2px solid ${f.main};"/><div style="min-width:0;"><div style="font-size:12.5px;font-weight:900;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(p.name)}</div><div style="font-size:10.5px;color:${f.hi};">${f.cn} · ${p.isAI ? 'AI' : (p.id === st.hostId ? '房主' : '已准备')}</div></div></div>${isHost && p.id !== st.hostId ? `<button class="btn btn-dark btn-sm" onclick="window.__removePlayer('${p.id}')">移出</button>` : ''}</div>`;
              }).join('')}
            </div>
          </div>
          <div style="display:flex;justify-content:flex-end;padding-top:10px;border-top:1px solid rgba(56,189,248,0.22);">
            ${isHost ? `<button class="btn btn-cyan" style="padding:10px 22px;font-size:14px;" ${n < 2 ? 'disabled' : ''} onclick="window.__startGame()">🚀 开始对决 (${n}人)</button>` : `<span style="font-size:12px;color:#fde047;">等待房主开始游戏...</span>`}
          </div>
        </div>
      </div>
    </div>
  `;
}

// ==================== BATTLE ARENA COMPONENTS ====================
function renderCommanderCard(st, seat) {
  const p = st.players.find(x => x.seat === seat), f = FACTION_META[seat];
  if (!p) return `<div class="hud-panel hud-cut cmd-card" style="opacity:0.4;border-color:${f.main}55;"><div style="font-size:12px;font-weight:800;color:${f.hi};">${f.cn} · 未参战</div></div>`;
  const isTurn = st.currentPlayerId === p.id, isMe = p.id === ui.myPlayerId;
  const myAl = st.alliances.find(a => a.a === p.seat || a.b === p.seat);
  const hasTitan = p.pieces.some(pc => pc.isTitan);
  const mm = myAl ? Math.floor(myAl.remainingSec / 60) : 0, ss = myAl ? String(myAl.remainingSec % 60).padStart(2, '0') : '00';
  return `
    <div class="hud-panel hud-cut cmd-card ${isTurn ? 'active' : ''}" style="border-color:${f.main}bb;">
      <div class="cmd-row">
        <div class="cmd-avatar" style="border-color:${f.main};"><img src="./assets/${p.avatar}.jpg"/>${isTurn ? `<div class="cmd-tag">行动中</div>` : ''}</div>
        <div style="flex:1;min-width:0;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:4px;"><span style="font-size:12px;font-weight:900;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(p.name)}</span>${isMe ? `<span style="padding:1px 5px;border-radius:5px;background:#f43f5e;color:#fff;font-size:10px;font-weight:900;">我</span>` : ''}</div>
          <div class="prog-bars">${[0, 1, 2, 3].map(i => `<div class="prog-seg" style="${i < p.finishedCount ? `background:${f.main};` : ''}"></div>`).join('')}</div>
          <div style="display:flex;justify-content:space-between;font-size:11px;"><span style="color:#cbd5e1;font-weight:700;">🃏 ${p.handCount}张</span><span style="color:${f.hi};font-weight:800;">🏁 ${p.finishedCount}/4</span></div>
        </div>
      </div>
      ${(myAl || hasTitan || p.wheelCharges > 0 || p.portalConverted) ? `<div style="margin-top:5px;padding-top:4px;border-top:1px solid rgba(255,255,255,0.1);display:flex;flex-wrap:wrap;gap:4px;">${myAl ? `<span style="padding:1px 6px;border-radius:6px;background:rgba(16,185,129,0.22);border:1px solid rgba(52,211,153,0.6);color:#6ee7b7;font-size:10px;font-weight:800;">🤝 ${mm}:${ss}</span>` : ''}${hasTitan ? `<span style="padding:1px 6px;border-radius:6px;background:rgba(250,204,21,0.22);border:1px solid rgba(250,204,21,0.6);color:#fef08a;font-size:10px;font-weight:800;">👑 替身</span>` : ''}${p.wheelCharges > 0 ? `<span style="padding:1px 6px;border-radius:6px;background:rgba(245,158,11,0.22);border:1px solid rgba(245,158,11,0.6);color:#fde68a;font-size:10px;font-weight:800;">🎡×${p.wheelCharges}</span>` : ''}${p.portalConverted ? `<span style="padding:1px 6px;border-radius:6px;background:rgba(129,140,248,0.25);border:1px solid #818cf8;color:#c7d2fe;font-size:10px;font-weight:800;">🌌 改道</span>` : ''}</div>` : ''}
    </div>`;
}

function renderTargetModeBanner(st) {
  const tm = ui.targetMode; if (!tm) return '';
  const def = CARD_DEFS[tm.cardId];
  let controls = '';
  if (tm.cardId === 'move') {
    controls = `<span style="font-size:11.5px;font-weight:900;color:#7dd3fc;">⚡ 【移动卡】点己方1机并选步数：</span><div style="display:flex;gap:3px;flex-wrap:wrap;">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map(n => `<button class="btn btn-sm ${tm.stepCount === n ? 'btn-cyan' : 'btn-dark'}" style="padding:3px 7px;" onclick="window.__setMoveSteps(${n})">${n}</button>`).join('')}</div><button class="btn btn-gold btn-sm" ${tm.chosenIds.length === 1 ? '' : 'disabled'} onclick="window.__submitTargetCard()">确认走${tm.stepCount}步</button>`;
  } else if (tm.cardId === 'swap') {
    controls = `<span style="font-size:11.5px;font-weight:900;color:#e879f9;">🌀 【替换卡】点主赛道外圈 2 机（已选 ${tm.chosenIds.length}/2）</span><button class="btn btn-gold btn-sm" ${tm.chosenIds.length === 2 ? '' : 'disabled'} onclick="window.__submitTargetCard()">确认互换</button>`;
  } else if (tm.cardId === 'rewind') {
    controls = `<span style="font-size:11.5px;font-weight:900;color:#5eead4;">⏳ 【时光倒流】点 1~3 机回上次位置（已选 ${tm.chosenIds.length}/3）</span><button class="btn btn-gold btn-sm" ${tm.chosenIds.length >= 1 ? '' : 'disabled'} onclick="window.__submitTargetCard()">确认倒流</button>`;
  } else if (tm.cardId === 'titan') {
    controls = `<span style="font-size:11.5px;font-weight:900;color:#fde047;">👑 【替身卡】点己方 1 机永久无敌（${tm.chosenIds.length}/1）</span><button class="btn btn-gold btn-sm" ${tm.chosenIds.length === 1 ? '' : 'disabled'} onclick="window.__submitTargetCard()">确认进化</button>`;
  } else if (tm.cardId === 'launch') {
    controls = `<span style="font-size:11.5px;font-weight:900;color:#67e8f9;">🚀 【出行卡】点基地己方 1 机绑定偶飞（${tm.chosenIds.length}/1）</span><button class="btn btn-cyan btn-sm" ${tm.chosenIds.length === 1 ? '' : 'disabled'} onclick="window.__submitTargetCard()">确认绑定</button>`;
  } else if (tm.cardId === 'ally') {
    const me = st.players.find(p => p.id === ui.myPlayerId);
    const cands = st.players.filter(p => p.seat !== me.seat && !st.alliances.some(a => (a.a === me.seat && a.b === p.seat) || (a.b === me.seat && a.a === p.seat)));
    controls = `<span style="font-size:11.5px;font-weight:900;color:#6ee7b7;">🤝 【结盟卡】选结盟15分钟对象：</span>${cands.map(op => `<button class="btn btn-sm ${tm.targetSeat === op.seat ? 'btn-green' : 'btn-dark'}" onclick="window.__pickAllySeat('${op.seat}')">${escapeHtml(op.name)}</button>`).join('')}<button class="btn btn-gold btn-sm" ${tm.targetSeat ? '' : 'disabled'} onclick="window.__submitTargetCard()">确认结盟</button>`;
  } else if (tm.cardId === 'immune') {
    controls = `<span style="font-size:11.5px;font-weight:900;color:#93c5fd;">🛡️ 【免疫驱散】点敌方替身机或结盟：</span>${st.alliances.map(a => `<button class="btn btn-sm ${tm.targetAllianceId === a.id ? 'btn-cyan' : 'btn-dark'}" onclick="window.__pickDispelAlly('${a.id}')">拆${escapeHtml(a.nameA)}×${escapeHtml(a.nameB)}</button>`).join('')}<button class="btn btn-gold btn-sm" ${(tm.chosenIds.length === 1 || tm.targetAllianceId) ? '' : 'disabled'} onclick="window.__submitTargetCard()">确认驱散</button>`;
  }
  return `<div style="padding:0 8px 4px;display:flex;justify-content:center;z-index:35;"><div class="hud-panel" style="border-radius:14px;padding:6px 12px;border-color:${def.color};display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:6px;">${controls}<button class="btn btn-dark btn-sm" onclick="window.__cancelTargetMode()">取消</button></div></div>`;
}

function renderPhasePromptBanner(st) {
  if (ui.targetMode) return renderTargetModeBanner(st);
  const isMyTurn = st.currentPlayerId === ui.myPlayerId, curP = st.players.find(p => p.id === st.currentPlayerId), left = secLeft(st.phaseDeadline);
  if (st.phase === 'SKILL_ASK' && isMyTurn) return `<div style="padding:0 8px 3px;display:flex;justify-content:center;z-index:30;"><div class="hud-panel" style="border-radius:99px;padding:5px 14px;border-color:#facc15;display:flex;flex-wrap:wrap;align-items:center;gap:8px;"><span style="font-size:12px;font-weight:900;color:#fde047;">⚡ 技能询问(${left}s)：点下方手牌使用</span><button class="btn btn-dark btn-sm btn-pill" onclick="window.__skipSkill()">本轮不用</button></div></div>`;
  if (st.phase === 'ROLL_CHOICE' && isMyTurn) {
    const me = st.players.find(p => p.id === ui.myPlayerId);
    return `<div style="padding:0 8px 3px;display:flex;justify-content:center;z-index:30;"><div class="hud-panel" style="border-radius:99px;padding:5px 14px;border-color:#f59e0b;display:flex;flex-wrap:wrap;align-items:center;gap:8px;"><span style="font-size:12px;font-weight:900;color:#fde68a;">🎡 转盘×${me.wheelCharges}：</span><button class="btn btn-cyan btn-sm btn-pill" onclick="window.__rollDice()">🎲 掷骰子</button><button class="btn btn-gold btn-sm btn-pill" onclick="window.__useWheel()">🎡 启动转盘</button></div></div>`;
  }
  if (st.phase === 'MOVE_SELECT' && isMyTurn) return `<div style="padding:0 8px 3px;display:flex;justify-content:center;z-index:30;"><div class="hud-panel" style="border-radius:99px;padding:5px 14px;border-color:#38bdf8;font-size:12px;font-weight:900;color:#7dd3fc;">✈️ 点数 ${st.pendingSteps}：点击棋盘上发光的己方战机走棋！</div></div>`;
  if (st.phase === 'WHEEL_CHOOSE' && isMyTurn) return `<div style="padding:0 8px 3px;display:flex;justify-content:center;z-index:30;"><div class="hud-panel" style="border-radius:99px;padding:5px 12px;border-color:#facc15;display:flex;align-items:center;gap:6px;"><span style="font-size:11.5px;font-weight:900;color:#fde047;">🎯 自选1~6：</span>${[1, 2, 3, 4, 5, 6].map(n => `<button class="btn btn-gold btn-sm" onclick="window.__chooseWheelVal(${n})">${n}</button>`).join('')}</div></div>`;
  if (!isMyTurn && curP) return `<div style="padding:0 8px 2px;display:flex;justify-content:center;z-index:20;"><div class="hud-panel" style="border-radius:99px;padding:3px 12px;border-color:rgba(148,163,184,0.35);font-size:11px;color:#cbd5e1;">等待 <strong style="color:${FACTION_META[curP.seat].hi};">${escapeHtml(curP.name)}</strong> 行动...</div></div>`;
  return '';
}

function renderGlobalImmuneOverlay(st) {
  if (st.phase !== 'IMMUNE_WINDOW' || !st.pendingCardPlay) return '';
  const play = st.pendingCardPlay, left = secLeft(play.expiresAt), stackLen = play.immuneStack.length, def = CARD_DEFS[play.cardId];
  return `
    <div class="global-immune-box hud-panel">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
        <span style="font-size:12px;font-weight:900;color:#7dd3fc;">${stackLen === 0 ? '⚡ 全局 5 秒免疫手速窗（限1人先点先得！）' : `🔁 免疫套娃第 ${stackLen + 1} 层！`}</span>
        <span style="font-size:15px;font-family:monospace;font-weight:900;color:#fde047;">⏱ ${left}s</span>
      </div>
      <div style="display:flex;align-items:center;gap:10px;margin-bottom:10px;">
        <img src="./assets/${def.img}.jpg" style="width:48px;height:48px;border-radius:10px;object-fit:cover;border:2px solid ${def.color};"/>
        <div style="font-size:12px;color:#e2e8f0;"><strong style="color:${FACTION_META[play.seat].hi};">【${escapeHtml(play.playerName)}】</strong> 发动了 <strong style="color:${def.color};">【${play.cardName}】</strong>！</div>
      </div>
      <div style="display:flex;justify-content:flex-end;">
        ${st.canClaimGlobalImmune ? `<button class="btn btn-cyan" onclick="window.__claimImmune()">🛡️ 抢先发动【免疫卡】！</button>` : `<span style="font-size:11px;color:#94a3b8;">等待持卡玩家响应（${left}秒后自动结算）...</span>`}
      </div>
    </div>`;
}

function renderPrivateBombDefense(st) {
  const def = st.myBombDefense; if (!def) return '';
  const left = secLeft(def.expiresAt);
  return `
    <div class="private-defense-box hud-panel">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
        <span style="padding:2px 7px;border-radius:6px;background:rgba(244,63,94,0.24);border:1px solid #fb7185;color:#fda4af;font-size:10.5px;font-weight:900;">🔒 仅你可见 · 对手不知情</span>
        <span style="font-size:15px;font-family:monospace;font-weight:900;color:#fde047;">⏱ ${left}s</span>
      </div>
      <div style="font-size:14px;font-weight:900;color:#fff;margin-bottom:4px;">⚠️ 你已被【${escapeHtml(def.attackerName)}】轰炸！</div>
      <div style="font-size:11px;color:#cbd5e1;margin-bottom:10px;">放弃则无事发生不泄密；使用将瞬间<strong>全场暂停</strong>反击！</div>
      <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;">
        ${def.hasReflect ? `<button class="btn btn-rose btn-sm" onclick="window.__bombDef('${def.id}','reflect')">⚡ 发动反弹</button>` : '<div></div>'}
        ${def.hasImmune ? `<button class="btn btn-cyan btn-sm" onclick="window.__bombDef('${def.id}','immune')">🛡️ 发动免疫</button>` : '<div></div>'}
        <button class="btn btn-dark btn-sm" onclick="window.__bombDef('${def.id}','skip')">放弃隐藏</button>
      </div>
    </div>`;
}

function renderVictoryScreen(st) {
  const winner = st.rankings[0], isHost = st.hostId === ui.myPlayerId;
  return `
    <div class="center-wrap">
      <div class="hud-panel" style="border-radius:26px;padding:24px;max-width:540px;width:100%;border:2px solid #facc15;text-align:center;">
        <div style="font-size:12px;font-weight:900;letter-spacing:0.25em;color:#fde047;margin-bottom:6px;">🏆 VICTORY · 星际制空权确立 🏆</div>
        <h2 style="margin:0 0 16px;font-size:24px;font-weight:900;color:#fff;">恭喜【${escapeHtml(winner?.name || '')}】赢得冠军！</h2>
        <div style="display:flex;flex-direction:column;gap:8px;margin-bottom:18px;text-align:left;">
          ${st.rankings.map(r => `<div style="display:flex;align-items:center;justify-content:space-between;padding:10px 12px;border-radius:12px;background:${r.rank === 1 ? 'rgba(250,204,21,0.18)' : 'rgba(2,6,23,0.72)'};border:1px solid ${r.rank === 1 ? '#facc15' : 'rgba(255,255,255,0.1)'};"><div style="display:flex;align-items:center;gap:10px;"><span style="width:24px;height:24px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:900;font-size:12px;background:${r.rank === 1 ? '#facc15' : '#1e293b'};color:${r.rank === 1 ? '#020617' : '#cbd5e1'};">${r.rank}</span><img src="./assets/${r.avatar}.jpg" style="width:38px;height:38px;border-radius:9px;object-fit:cover;border:2px solid ${FACTION_META[r.seat].main};"/><div><div style="font-size:13px;font-weight:900;color:#fff;">${escapeHtml(r.name)}</div><div style="font-size:10.5px;color:#94a3b8;">到达 ${r.finished}/4 · 轰炸 ${r.bombs}次 · 技能 ${r.skillsUsed}次</div></div></div></div>`).join('')}
        </div>
        <div style="display:flex;justify-content:center;gap:10px;">
          ${isHost ? `<button class="btn btn-dark" onclick="window.__returnLobby()">返回主页</button><button class="btn btn-gold" onclick="window.__playAgain()">🔥 再来一局</button>` : `<span style="font-size:12px;color:#94a3b8;">等待房主开启下一局...</span>`}
        </div>
      </div>
    </div>`;
}

function renderBattle(st) {
  const me = st.players.find(p => p.id === ui.myPlayerId);
  const myHand = me?.hand || [];
  const isMyTurn = st.currentPlayerId === ui.myPlayerId;
  const usableSet = new Set(st.myUsableCardIds || []);
  const canRollNow = isMyTurn && (st.phase === 'ROLL_WAIT' || st.phase === 'ROLL_CHOICE' || st.phase === 'SKILL_ASK');
  const inspectedCard = ui.inspectCardUid ? myHand.find(c => c.uid === ui.inspectCardUid) : null;

  return `
    <div class="top-bar">
      <div class="hud-panel" style="padding:5px 10px;border-radius:10px;font-size:11.5px;display:flex;align-items:center;gap:6px;">
        <span style="width:7px;height:7px;border-radius:50%;background:#34d399;"></span>
        <strong style="color:#bae6fd;">${ui.mode === 'offline' ? '单机AI' : '#' + st.roomCode} · 第${st.round}轮</strong>
        <button class="btn btn-dark btn-sm" style="padding:2px 7px;" onclick="window.__openCodex()">📖图鉴</button>
        <button class="btn btn-dark btn-sm mobile-chat-btn" style="padding:2px 7px;" onclick="window.__toggleMobileChat()">💬战报</button>
        ${ui.mode === 'offline' ? `<button class="btn btn-dark btn-sm" style="padding:2px 7px;" onclick="window.__returnLobby()">退出</button>` : ''}
      </div>

      <div class="hud-panel broadcast-strip">
        <div style="display:flex;align-items:center;gap:6px;min-width:0;">
          <span style="padding:2px 7px;border-radius:6px;background:#facc15;color:#020617;font-size:10.5px;font-weight:900;flex-shrink:0;">📢播报</span>
          <span style="font-size:12.5px;font-weight:900;color:#fef08a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(ui.latestBroadcastText)}</span>
        </div>
        ${st.lastDice ? `<span style="font-size:11.5px;font-weight:900;color:#7dd3fc;flex-shrink:0;">🎲${st.lastDice}点</span>` : ''}
      </div>
    </div>

    <!-- COMPACT 4-PLAYER BAR FOR PHONE / TABLET -->
    <div class="mobile-players-bar">
      ${st.players.map(p => {
        const f = FACTION_META[p.seat], isTurn = st.currentPlayerId === p.id;
        return `<div class="hud-panel" style="display:flex;align-items:center;gap:5px;padding:3px 7px;border-radius:10px;border-color:${isTurn ? '#38bdf8' : f.main + '88'};box-shadow:${isTurn ? '0 0 12px rgba(56,189,248,0.55)' : 'none'};flex-shrink:0;">
          <img src="./assets/${p.avatar}.jpg" style="width:24px;height:24px;border-radius:6px;object-fit:cover;border:1.5px solid ${f.main};"/>
          <div style="font-size:10px;line-height:1.2;"><div style="font-weight:900;color:#fff;">${escapeHtml(p.name)}${p.id === ui.myPlayerId ? '(我)' : ''}</div><div style="color:${f.hi};">🏁${p.finishedCount}/4 🃏${p.handCount}</div></div>
        </div>`;
      }).join('')}
    </div>

    ${ui.showMobileChat ? `
      <div class="hud-panel chat-panel mobile-chat-sheet">
        <div style="padding:6px 10px;border-bottom:1px solid rgba(56,189,248,0.22);display:flex;justify-content:space-between;align-items:center;background:rgba(8,47,73,0.8);">
          <span style="font-size:12px;font-weight:900;color:#7dd3fc;">📡 战报 & 聊天表情</span>
          <button style="background:none;border:none;color:#cbd5e1;font-size:12px;cursor:pointer;" onclick="window.__toggleMobileChat()">关闭 ✕</button>
        </div>
        <div class="chat-log">${st.logs.map(l => `<div class="log-item"><span style="color:#64748b;font-size:10px;margin-right:4px;">${l.time}</span><span style="color:${l.color};">${escapeHtml(l.text)}</span></div>`).join('')}</div>
        ${ui.showEmotes ? `<div class="emote-grid">${QUICK_EMOTES.map(e => `<button class="emote-btn" onclick="window.__sendEmote('${e}')">${e}</button>`).join('')}</div>` : ''}
        <div style="padding:6px;border-top:1px solid rgba(56,189,248,0.22);background:rgba(2,6,23,0.92);display:flex;gap:5px;">
          <button class="btn btn-dark btn-sm" style="padding:4px 7px;" onclick="window.__toggleEmotes()">😎</button>
          <input id="mobileChatInput" class="sci-input" style="padding:4px 8px;font-size:12px;" placeholder="聊天发言..." onkeydown="if(event.key==='Enter')window.__sendChat('mobileChatInput')"/>
          <button class="btn btn-cyan btn-sm" onclick="window.__sendChat('mobileChatInput')">发</button>
        </div>
      </div>` : ''}

    ${renderPhasePromptBanner(st)}

    <div class="arena-row">
      <div class="side-col">
        ${renderCommanderCard(st, 'green')}
        ${renderCommanderCard(st, 'yellow')}
      </div>

      <div class="board-box"><canvas id="boardCanvas"></canvas></div>

      <div class="side-col" style="align-items:flex-end;">
        ${renderCommanderCard(st, 'blue')}
        ${ui.showChat ? `
          <div class="hud-panel chat-panel">
            <div style="padding:6px 10px;border-bottom:1px solid rgba(56,189,248,0.22);display:flex;justify-content:space-between;align-items:center;background:rgba(8,47,73,0.55);">
              <span style="font-size:11.5px;font-weight:900;color:#7dd3fc;">📡 战报 & 聊天表情</span>
              <button style="background:none;border:none;color:#94a3b8;font-size:11px;cursor:pointer;" onclick="window.__toggleChat()">收起 ✕</button>
            </div>
            <div id="chatLogBox" class="chat-log">${st.logs.map(l => `<div class="log-item"><span style="color:#64748b;font-size:10px;margin-right:4px;">${l.time}</span><span style="color:${l.color};">${escapeHtml(l.text)}</span></div>`).join('')}</div>
            ${ui.showEmotes ? `<div class="emote-grid">${QUICK_EMOTES.map(e => `<button class="emote-btn" onclick="window.__sendEmote('${e}')">${e}</button>`).join('')}</div>` : ''}
            <div style="padding:6px;border-top:1px solid rgba(56,189,248,0.22);background:rgba(2,6,23,0.85);display:flex;gap:5px;">
              <button class="btn btn-dark btn-sm" style="padding:4px 7px;" onclick="window.__toggleEmotes()">😎</button>
              <input id="chatInput" class="sci-input" style="padding:4px 8px;font-size:11.5px;" placeholder="聊天发言..." onkeydown="if(event.key==='Enter')window.__sendChat('chatInput')"/>
              <button class="btn btn-cyan btn-sm" onclick="window.__sendChat('chatInput')">发</button>
            </div>
          </div>` : `<button class="btn btn-dark btn-sm" onclick="window.__toggleChat()">💬 战报聊天</button>`}
        ${renderCommanderCard(st, 'red')}
      </div>
    </div>

    ${inspectedCard ? renderCardDetailPanel(inspectedCard.cardId, inspectedCard.uid, usableSet.has(inspectedCard.cardId)) : ''}
    ${renderGlobalImmuneOverlay(st)}
    ${renderPrivateBombDefense(st)}

    <!-- BOTTOM NATIVE MOBILE / DESKTOP HAND DOCK -->
    <div class="bottom-dock">
      <div class="dock-inner">
        <div class="mobile-action-row" style="display:flex;align-items:center;gap:8px;">
          ${st.phase === 'SKILL_ASK' && isMyTurn ? `<button class="btn btn-dark btn-sm" onclick="window.__skipSkill()">本轮不用技能</button>` : ''}
          ${me && me.wheelCharges > 0 && canRollNow ? `<button class="btn btn-gold btn-sm" onclick="window.__useWheel()">🎡 量子转盘×${me.wheelCharges}</button>` : ''}
          <button class="btn ${canRollNow ? 'btn-cyan' : 'btn-dark'}" style="padding:8px 18px;font-size:13px;" ${canRollNow ? '' : 'disabled'} onclick="window.__rollDice()">🎲 ${canRollNow ? '点击掷骰子' : '等待行动'}</button>
        </div>

        <div class="hand-fan">
          ${myHand.length === 0
            ? `<div style="padding:14px 20px;font-size:12px;color:#64748b;">本局超能力卡已全部使用完毕</div>`
            : myHand.map((item, idx) => {
                const c = CARD_DEFS[item.cardId];
                const mid = (myHand.length - 1) / 2, off = idx - mid;
                const rot = off * 2.2, ty = Math.abs(off) * 3;
                const isSel = ui.inspectCardUid === item.uid, usable = usableSet.has(item.cardId);
                return `<div class="sp-card ${isSel ? 'selected' : ''} ${isMyTurn && !usable && c.active ? 'disabled-card' : ''}" style="transform:rotate(${rot}deg) translateY(${ty}px);z-index:${10 + idx};border-color:${isSel ? '#38bdf8' : c.color + 'cc'};" onclick="window.__clickHandCard('${item.uid}')">
                  <div style="display:flex;justify-content:space-between;align-items:center;"><span style="padding:1px 4px;border-radius:4px;font-size:9px;font-weight:900;background:${c.color}28;color:${c.color};">${c.type}</span><span style="font-size:9px;font-weight:800;color:${usable ? '#fde047' : '#94a3b8'};">${usable ? '可用' : (c.active ? '待机' : '被动')}</span></div>
                  <div class="sp-card-art"><img src="./assets/${c.img}.jpg"/></div>
                  <div><div style="font-size:11px;font-weight:900;color:#fff;text-align:center;">${c.name}</div><div style="font-size:9px;color:#cbd5e1;text-align:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${c.short}</div></div>
                </div>`;
              }).join('')}
        </div>
      </div>
    </div>
  `;
}

function renderCodexModal() {
  const modal = document.getElementById('codexModal');
  if (!modal) return;
  if (!ui.codexOpen) { modal.classList.add('hidden'); return; }
  modal.classList.remove('hidden');
  const card = CARD_DEFS[ui.codexCardId] || CARD_LIST[0];
  modal.innerHTML = `
    <div class="hud-panel" style="border-radius:22px;padding:18px;max-width:980px;width:100%;max-height:90dvh;overflow-y:auto;border:2px solid #38bdf8;">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
        <div style="font-size:16px;font-weight:900;color:#fff;">📖 10 种超能力卡完整图鉴（26张）</div>
        <button class="btn btn-dark btn-sm" onclick="window.__closeCodex()">关闭 ✕</button>
      </div>
      <div style="margin-bottom:14px;padding:12px;border-radius:14px;background:rgba(2,6,23,0.78);border:1.5px solid ${card.color};">
        <div style="display:flex;align-items:center;gap:12px;margin-bottom:8px;">
          <img src="./assets/${card.img}.jpg" style="width:72px;height:72px;border-radius:10px;object-fit:cover;border:2px solid ${card.color};"/>
          <div>
            <div style="font-size:16px;font-weight:900;color:#fff;">${card.name} <span style="font-size:11px;color:${card.color};">×${card.qty} · ${card.type}</span></div>
            <div style="font-size:11.5px;color:#bae6fd;margin-top:3px;">${card.timing}</div>
          </div>
        </div>
        <div style="display:flex;flex-direction:column;gap:4px;">${card.bullets.map((b, i) => `<div style="font-size:12px;color:#e2e8f0;">${i + 1}. ${b}</div>`).join('')}</div>
      </div>
      <div class="codex-grid">${CARD_LIST.map(c => `<div onclick="window.__pickCodex('${c.id}')" style="cursor:pointer;border-radius:10px;padding:7px;background:rgba(2,6,23,0.75);border:2px solid ${ui.codexCardId === c.id ? '#38bdf8' : c.color + '77'};"><img src="./assets/${c.img}.jpg" style="width:100%;height:70px;border-radius:7px;object-fit:cover;margin-bottom:4px;"/><div style="display:flex;justify-content:space-between;"><strong style="font-size:12px;color:#fff;">${c.name}</strong><span style="font-size:10px;color:${c.color};font-weight:900;">×${c.qty}</span></div></div>`).join('')}</div>
    </div>`;
}

// ==================== MASTER RENDER ====================
function render() {
  const app = document.getElementById('app');
  const st = ui.gameState;
  const activeId = document.activeElement?.id;
  const activeVal = (activeId === 'chatInput' || activeId === 'mobileChatInput') ? document.activeElement.value : null;

  if (!st) {
    boardRenderer.detach();
    app.innerHTML = renderLanding();
  } else if (st.phase === 'LOBBY') {
    boardRenderer.detach();
    app.innerHTML = renderLobby(st);
  } else if (st.phase === 'FINISHED') {
    boardRenderer.detach();
    app.innerHTML = renderVictoryScreen(st);
  } else {
    app.innerHTML = renderBattle(st);
    const canvas = document.getElementById('boardCanvas');
    if (canvas) {
      boardRenderer.attach(canvas);
      boardRenderer.update(st, ui.myPlayerId, ui.targetMode);
      canvas.onclick = (e) => onBoardCanvasClick(e);
    }
    const logBox = document.getElementById('chatLogBox');
    if (logBox) logBox.scrollTop = logBox.scrollHeight;
    if (activeVal !== null) {
      const inp = document.getElementById(activeId);
      if (inp) { inp.value = activeVal; inp.focus(); }
    }
  }
  renderCodexModal();
}

function onBoardCanvasClick(e) {
  const st = ui.gameState; if (!st) return;
  const piece = boardRenderer.hitTestPiece(e.clientX, e.clientY);
  if (!piece) return;

  if (ui.targetMode) {
    const tm = ui.targetMode;
    if (tm.cardId === 'move') {
      if (piece.ownerId !== ui.myPlayerId || piece.zone === 'hangar' || piece.zone === 'finished') { showBigBroadcast('⚠️ 请点己方场上战机', '移动卡仅作用于己方赛道上的 1 颗棋子', '#f43f5e'); return; }
      tm.chosenIds = [piece.id];
    } else if (tm.cardId === 'swap') {
      if (piece.zone !== 'outer') { showBigBroadcast('🔒 禁区保护', '替换卡仅限主赛道外圈棋子，基地与终点6格禁换！', '#f43f5e'); return; }
      if (tm.chosenIds.includes(piece.id)) tm.chosenIds = tm.chosenIds.filter(x => x !== piece.id);
      else if (tm.chosenIds.length < 2) tm.chosenIds.push(piece.id);
      else tm.chosenIds = [tm.chosenIds[1], piece.id];
    } else if (tm.cardId === 'rewind') {
      if (piece.zone === 'finished' || !piece.lastPos) { showBigBroadcast('⚠️ 无法倒流', '已到终点或未移动过的棋子无法倒流', '#f43f5e'); return; }
      if (tm.chosenIds.includes(piece.id)) tm.chosenIds = tm.chosenIds.filter(x => x !== piece.id);
      else if (tm.chosenIds.length < 3) tm.chosenIds.push(piece.id);
    } else if (tm.cardId === 'titan') {
      if (piece.ownerId !== ui.myPlayerId || piece.zone === 'finished' || piece.isTitan) return;
      tm.chosenIds = [piece.id];
    } else if (tm.cardId === 'launch') {
      if (piece.ownerId !== ui.myPlayerId || piece.zone !== 'hangar' || piece.evenLaunch) return;
      tm.chosenIds = [piece.id];
    } else if (tm.cardId === 'immune') {
      if (!piece.isTitan || piece.ownerId === ui.myPlayerId) return;
      tm.chosenIds = [piece.id]; tm.dispelType = 'titan'; tm.targetAllianceId = null;
    }
    boardRenderer.update(st, ui.myPlayerId, ui.targetMode); render(); return;
  }

  if (st.phase === 'MOVE_SELECT' && st.currentPlayerId === ui.myPlayerId) {
    if (st.legalMovePieceIds.includes(piece.id)) dispatchAction({ type: 'MOVE_PIECE', pieceId: piece.id });
    else if (piece.ownerId === ui.myPlayerId) showBigBroadcast('⚠️ 该战机不可行动', '请点发光高亮的己方战机', '#f59e0b');
  }
}

// ==================== GLOBAL HANDLERS ====================
window.__startOffline = (n) => startOfflineSoloMatch(n);
window.__toggleServerConfig = () => { ui.showServerConfig = !ui.showServerConfig; render(); };
window.__saveServerUrl = () => {
  const el = document.getElementById('srvUrlInput');
  ui.serverUrl = (el?.value || '').trim();
  localStorage.setItem('sl_server', ui.serverUrl);
  ui.showServerConfig = false;
  connectWS();
  showBigBroadcast('⚙️ 服务器地址已保存', ui.serverUrl || '已恢复默认连接', '#38bdf8');
  render();
};
window.__setName = (v, syncRoom = false) => { ui.myName = v; localStorage.setItem('sl_name', v); if (syncRoom) dispatchAction({ type: 'UPDATE_PROFILE', name: v }); };
window.__setAvatar = (id, syncRoom = false) => { ui.myAvatar = id; localStorage.setItem('sl_avatar', id); if (syncRoom) dispatchAction({ type: 'UPDATE_PROFILE', avatar: id }); render(); };
window.__setJoinCode = (v) => { ui.joinCodeInput = v.replace(/\D/g, '').slice(0, 4); };
window.__createRoom = () => { stopOfflineRoom(); ui.mode = 'online'; dispatchAction({ type: 'CREATE_ROOM', name: ui.myName, avatar: ui.myAvatar }); };
window.__joinRoom = () => {
  if (ui.joinCodeInput.length < 4) { showBigBroadcast('⚠️ 请输入 4 位房间号', '', '#f43f5e'); return; }
  stopOfflineRoom(); ui.mode = 'online'; dispatchAction({ type: 'JOIN_ROOM', roomCode: ui.joinCodeInput, name: ui.myName, avatar: ui.myAvatar });
};
window.__copyRoom = (code) => { navigator.clipboard?.writeText(code).catch(() => {}); showBigBroadcast(`📋 已复制房间号 #${code}`, '发给好友输入此房间号即可同房联机！', '#38bdf8'); };
window.__pickSeat = (seat) => dispatchAction({ type: 'UPDATE_PROFILE', seat });
window.__addAI = (seat) => dispatchAction({ type: 'ADD_AI', seat });
window.__removePlayer = (targetId) => dispatchAction({ type: 'REMOVE_PLAYER', targetId });
window.__startGame = () => dispatchAction({ type: 'START_GAME' });
window.__returnLobby = () => dispatchAction({ type: 'RETURN_LOBBY' });
window.__playAgain = () => {
  if (ui.mode === 'offline') { dispatchAction({ type: 'START_GAME' }); return; }
  dispatchAction({ type: 'RETURN_LOBBY' }); setTimeout(() => dispatchAction({ type: 'START_GAME' }), 150);
};
window.__skipSkill = () => { ui.inspectCardUid = null; ui.targetMode = null; dispatchAction({ type: 'SKIP_SKILL' }); };
window.__rollDice = () => { ui.inspectCardUid = null; ui.targetMode = null; dispatchAction({ type: 'ROLL_DICE' }); };
window.__useWheel = () => { ui.inspectCardUid = null; ui.targetMode = null; dispatchAction({ type: 'USE_WHEEL' }); };
window.__chooseWheelVal = (n) => { document.getElementById('wheelModal')?.classList.add('hidden'); dispatchAction({ type: 'WHEEL_CHOOSE', value: n }); };
window.__clickHandCard = (uid) => { ui.inspectCardUid = (ui.inspectCardUid === uid) ? null : uid; ui.targetMode = null; render(); };
window.__cancelInspect = () => { ui.inspectCardUid = null; render(); };
window.__confirmCard = (cardUid, cardId) => {
  ui.inspectCardUid = null;
  if (cardId === 'wheel') { dispatchAction({ type: 'PLAY_CARD', cardUid, params: {} }); return; }
  ui.targetMode = { cardUid, cardId, chosenIds: [], stepCount: 6, targetSeat: null, dispelType: null, targetAllianceId: null };
  boardRenderer.update(ui.gameState, ui.myPlayerId, ui.targetMode); render();
};
window.__cancelTargetMode = () => { ui.targetMode = null; boardRenderer.update(ui.gameState, ui.myPlayerId, null); render(); };
window.__setMoveSteps = (n) => { if (ui.targetMode) { ui.targetMode.stepCount = n; render(); } };
window.__pickAllySeat = (seat) => { if (ui.targetMode) { ui.targetMode.targetSeat = seat; render(); } };
window.__pickDispelAlly = (alId) => { if (ui.targetMode) { ui.targetMode.targetAllianceId = alId; ui.targetMode.dispelType = 'ally'; ui.targetMode.chosenIds = []; render(); } };
window.__submitTargetCard = () => {
  const tm = ui.targetMode; if (!tm) return;
  let params = {};
  if (tm.cardId === 'move') params = { pieceId: tm.chosenIds[0], steps: tm.stepCount };
  else if (tm.cardId === 'swap') params = { pieceId1: tm.chosenIds[0], pieceId2: tm.chosenIds[1] };
  else if (tm.cardId === 'rewind') params = { pieceIds: tm.chosenIds };
  else if (tm.cardId === 'titan' || tm.cardId === 'launch') params = { pieceId: tm.chosenIds[0] };
  else if (tm.cardId === 'ally') params = { targetSeat: tm.targetSeat };
  else if (tm.cardId === 'immune') params = tm.targetAllianceId ? { dispelType: 'ally', targetAllianceId: tm.targetAllianceId } : { dispelType: 'titan', targetPieceId: tm.chosenIds[0] };
  ui.targetMode = null;
  dispatchAction({ type: 'PLAY_CARD', cardUid: tm.cardUid, params });
};
window.__claimImmune = () => dispatchAction({ type: 'CLAIM_IMMUNE' });
window.__bombDef = (defenseId, choice) => dispatchAction({ type: 'BOMB_DEFENSE', defenseId, choice });
window.__toggleChat = () => { ui.showChat = !ui.showChat; render(); };
window.__toggleMobileChat = () => { ui.showMobileChat = !ui.showMobileChat; render(); };
window.__toggleEmotes = () => { ui.showEmotes = !ui.showEmotes; render(); };
window.__sendEmote = (e) => { ui.showEmotes = false; dispatchAction({ type: 'EMOTE', emote: e }); render(); };
window.__sendChat = (inputId = 'chatInput') => {
  const el = document.getElementById(inputId); if (!el || !el.value.trim()) return;
  dispatchAction({ type: 'CHAT', text: el.value.trim() }); el.value = '';
};
window.__openCodex = () => { ui.codexOpen = true; renderCodexModal(); };
window.__closeCodex = () => { ui.codexOpen = false; renderCodexModal(); };
window.__pickCodex = (id) => { ui.codexCardId = id; renderCodexModal(); };

setInterval(() => {
  const st = ui.gameState;
  if (!st || st.phase === 'LOBBY' || st.phase === 'FINISHED') return;
  if (st.phase === 'SKILL_ASK' || st.phase === 'IMMUNE_WINDOW' || st.myBombDefense) render();
}, 500);

connectWS();
render();
