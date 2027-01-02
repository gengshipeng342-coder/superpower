// Superpower Aeroplane Chess — Mobile App (APK / PWA) + Web Multiplayer Client
// Supports BOTH 100% Offline Solo vs Smart AI AND Online 2~4P WebSocket Multiplayer!
import {
  FACTION_META, CARD_DEFS, CARD_LIST, COMMANDERS, WHEEL_SECTORS, QUICK_EMOTES
} from './shared/constants.js';
import { BoardRenderer } from './boardRenderer.js';
import { GameRoom } from './engine/gameEngine.js';
import { stepAIBots } from './engine/aiBot.js';
import { sound } from './soundEngine.js';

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
  lastSoundTrailSeq: 0,
  lastBombDefId: null,
  lastTickSec: null,
  latestBroadcastText: '欢迎来到超能力飞行棋 · 支持单机离线AI与真人联机！',
  latestBroadcastColor: '#facc15',

  inspectCardUid: null,
  prepFocusCardId: null,
  skillPickUnlocked: false,
  moveCardSelectedPieceId: null,
  targetMode: null,
  showChat: true,
  showMobileChat: false,
  showEmotes: false,
  codexOpen: false,
  codexCardId: 'move',
  wheelAnimAngle: 0,
  wheelAnimating: false,
  diceAnimating: false,
  clockOffset: 0,
  lanUrl: ''
};

fetch('./api/lan').then(r => r.json()).then(d => {
  if (d && Array.isArray(d.urls) && d.urls.length > 0) {
    ui.lanUrl = d.urls[0];
    if (!ui.gameState || ui.gameState.phase === 'LOBBY') render();
  }
}).catch(() => {});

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
  ui.lastSoundTrailSeq = 0;
  ui.lastBombDefId = null;

  const room = new GameRoom('单机', (rm) => {
    handleStateUpdate(rm.getStateForPlayer(ui.myPlayerId));
  }, null, { pacing: true });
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

  ui.localTickTimer = setInterval(() => { if (ui.localRoom) ui.localRoom.tick(); }, 250);
  ui.localAITimer = setInterval(() => { if (ui.localRoom) stepAIBots(ui.localRoom); }, 600);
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
      case 'BEGIN_SKILL_PICK': r.beginSkillPick(pid); break;
      case 'PLAY_CARD': res = r.playActiveCard(pid, payload.cardUid, payload.params || {}); break;
      case 'CLAIM_IMMUNE': res = r.claimGlobalImmune(pid); break;
      case 'ROLL_DICE': res = r.rollDice(pid); break;
      case 'USE_WHEEL': res = r.useQuantumWheel(pid); break;
      case 'WHEEL_CHOOSE': r.chooseWheelCustomValue(pid, payload.value); break;
      case 'MOVE_PIECE': res = r.executeMove(pid, payload.pieceId, false); break;
      case 'MOVE_CARD_STEP': res = r.executeMoveCardSegment(pid, payload.steps, payload.pieceId || null); break;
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
      case 'CONFIRM_PREP_READY':
        r.confirmPrepReady(pid);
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
  if (st && st.serverTime) ui.clockOffset = st.serverTime - Date.now();
  const prevPhase = ui.gameState?.phase;
  const prevTurnId = ui.gameState?.currentPlayerId;
  ui.gameState = st;

  // Reset right-hand skill card unlock whenever turn changes or leaves SKILL_ASK
  const inMySkillAsk = st.currentPlayerId === ui.myPlayerId && st.phase === 'SKILL_ASK';
  if (!inMySkillAsk || prevTurnId !== st.currentPlayerId || prevPhase !== 'SKILL_ASK') {
    if (!inMySkillAsk || prevTurnId !== st.currentPlayerId) {
      ui.skillPickUnlocked = false;
    }
  }

  // Only clear card modal / target picker when turn leaves us or we've moved past SKILL_ASK!
  const canStillUseSkill = inMySkillAsk && ui.skillPickUnlocked;
  if (!canStillUseSkill) {
    if (ui.targetMode) ui.targetMode = null;
    if (ui.inspectCardUid && st.currentPlayerId === ui.myPlayerId && st.phase === 'SKILL_ASK') {
      ui.inspectCardUid = null;
    }
  }

  // 1. Movement SFX & crisp one-shot voice cues (never double-speak if a major broadcast/bomb also fires!)
  const hasMajorEvent = Boolean(st.latestEvent && st.latestEvent.seq > ui.lastEventSeq && ['BOMB_HIT', 'BROADCAST', 'TACTICAL_PAUSE'].includes(st.latestEvent.type));
  let spokeEvent = false;
  if (st.lastMoveTrail && st.lastMoveTrail.seq > ui.lastSoundTrailSeq) {
    ui.lastSoundTrailSeq = st.lastMoveTrail.seq;
    const tr = st.lastMoveTrail;
    if (tr.finished) {
      sound.playFinish();
      if (!hasMajorEvent) { sound.speak(`${tr.playerName}一架战机抵达终点`, false); spokeEvent = true; }
    } else if (tr.shortcut) {
      sound.playShortcut();
      if (!hasMajorEvent) { sound.speak('飞跃直飞航线', false); spokeEvent = true; }
    } else if (tr.jumped) {
      sound.playJump();
    } else if (tr.action === 'takeoff') {
      sound.playTakeoff();
    } else {
      sound.playStep();
    }
  }

  // 2. Private 5s Bomb Defense alert (SFX only — NEVER voice so nobody nearby hears your Reflect card!)
  if (st.myBombDefense && st.myBombDefense.id !== ui.lastBombDefId) {
    ui.lastBombDefId = st.myBombDefense.id;
    sound.playSecretAlert();
  }

  // 3. Global Broadcast, Dice, Wheel, Bomb, Pause, Emote SFX + Concise One-Shot Chinese Voice!
  if (st.latestEvent && st.latestEvent.seq > ui.lastEventSeq) {
    ui.lastEventSeq = st.latestEvent.seq;
    const ev = st.latestEvent;
    if (ev.type === 'BROADCAST') {
      showBigBroadcast(ev.title, ev.subtitle, ev.color || '#38bdf8', ev.img || '');
      const tStr = String(ev.title || '');
      if (tStr.includes('冠军')) {
        sound.playVictory();
        sound.speak(tStr, true);
      } else if (tStr.includes('抵达终点')) {
        sound.playFinish();
        sound.speak(tStr, false);
      } else if (tStr.includes('正式开战')) {
        sound.playGameStart();
        sound.speak('星际超能力飞行棋，正式开战', false);
      } else if (tStr.includes('抢先发动') || tStr.includes('套娃') || tStr.includes('彻底失效')) {
        sound.playImmuneAlarm();
        sound.speak(tStr, true);
      } else if (tStr.includes('没有人使用免疫卡') || tStr.includes('激活【转盘卡】') || tStr.includes('开启 11 步') || tStr.includes('黄金无畏舰降临') || tStr.includes('空间折跃') || tStr.includes('偶数出行绑定')) {
        // Already announced once when card was played -> play crisp SFX only, DO NOT repeat voice!
        sound.playSkillCast();
      } else {
        sound.playSkillCast();
        sound.speak(tStr, false);
      }
      spokeEvent = true;
    } else if (ev.type === 'DICE_ROLLED') {
      playFullDiceAnimation(ev.playerName, ev.value, ev.extraRoll);
      spokeEvent = true;
    } else if (ev.type === 'WHEEL_SPUN') {
      playFullWheelAnimation(ev.playerName, ev.sectorIdx, ev.value, ev.playerId === ui.myPlayerId);
      spokeEvent = true;
    } else if (ev.type === 'BOMB_HIT') {
      showBigBroadcast(`💥 轰炸击落！`, `【${ev.attackerName}】击落了【${ev.victimName}】的战机！`, '#fb7185');
      sound.playBomb();
      sound.speak(`${ev.attackerName}轰炸击落了${ev.victimName}`, true);
      spokeEvent = true;
    } else if (ev.type === 'CHAT') {
      showBigBroadcast(`💬 【${ev.playerName}】`, ev.text, FACTION_META[ev.seat]?.main || '#38bdf8');
      sound.playEmote();
      sound.speak(`${ev.playerName}说，${ev.text}`, false);
      spokeEvent = true;
    } else if (ev.type === 'EMOTE') {
      showBigBroadcast(`💬 【${ev.playerName}】`, ev.emote, FACTION_META[ev.seat]?.main || '#38bdf8');
      sound.playEmote();
      sound.speak(`${ev.playerName}，${ev.emote}`, false);
      spokeEvent = true;
    } else if (ev.type === 'TACTICAL_PAUSE') {
      showBigBroadcast(ev.title, ev.subtitle, ev.color || '#fb7185', ev.img || '');
      sound.playReflectPause();
      sound.speak(ev.title, true);
      spokeEvent = true;
    }
  }

  // 4. Subtle chime only when turn reaches you (no repetitive nagging voice!)
  const newlyMyTurn = st.currentPlayerId === ui.myPlayerId && prevTurnId !== ui.myPlayerId;
  if (newlyMyTurn && !spokeEvent && (st.phase === 'SKILL_ASK' || st.phase === 'ROLL_WAIT' || st.phase === 'ROLL_CHOICE')) {
    sound.playClick();
  }

  if (st.phase === 'MOVE_CARD_STEP' && st.currentPlayerId === ui.myPlayerId) {
    const legalMap = st.moveCardLegalMap || {};
    if (!ui.moveCardSelectedPieceId || !legalMap[ui.moveCardSelectedPieceId]) {
      ui.moveCardSelectedPieceId = (st.moveCardPieceId && legalMap[st.moveCardPieceId])
        ? st.moveCardPieceId
        : (Object.keys(legalMap)[0] || null);
    }
  } else {
    ui.moveCardSelectedPieceId = null;
  }

  renderPauseOverlay(st);
  boardRenderer.update(st, ui.myPlayerId, ui.targetMode, ui.moveCardSelectedPieceId);
  render();
}

// ==================== NON-BLOCKING TOP-BAR BROADCAST (NEVER COVERS BOARD!) ====================
let bcFlashTimer = null;
function showBigBroadcast(title, subtitle = '', accentColor = '#facc15', _imgKey = '') {
  ui.latestBroadcastText = subtitle ? `${title} · ${subtitle}` : title;
  ui.latestBroadcastColor = accentColor || '#facc15';

  // Ensure the old board-covering banner stays permanently hidden
  const oldBig = document.getElementById('bigBroadcast');
  if (oldBig) oldBig.classList.add('hidden');

  // Update the top-bar broadcast strip in-place with a crisp color flash (ZERO DOM rebuild, ZERO board overlap!)
  const strip = document.getElementById('topBroadcastStrip');
  const txt = document.getElementById('topBroadcastText');
  if (txt) txt.textContent = ui.latestBroadcastText;
  if (strip) {
    strip.style.borderColor = ui.latestBroadcastColor;
    strip.classList.remove('broadcast-pulse');
    void strip.offsetWidth;
    strip.classList.add('broadcast-pulse');
    clearTimeout(bcFlashTimer);
    bcFlashTimer = setTimeout(() => strip.classList.remove('broadcast-pulse'), 1400);
  }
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

let diceStepTimer = null;
let diceCloseTimer = null;
function playFullDiceAnimation(playerName, finalVal, extraRoll) {
  const modal = document.getElementById('diceModal');
  if (!modal) return;
  clearTimeout(diceStepTimer);
  clearTimeout(diceCloseTimer);
  ui.diceAnimating = true;
  modal.classList.remove('hidden');

  let tick = 0;
  const delays = [55, 60, 65, 70, 80, 95, 115, 145, 185];
  function step() {
    if (tick < delays.length) {
      sound.playDiceTick();
      const face = ((tick * 2 + Math.floor(Math.random() * 5)) % 6) + 1;
      modal.innerHTML = `
        <div class="hud-panel" style="border-radius:26px;padding:24px 30px;max-width:340px;width:100%;border:2px solid #38bdf8;text-align:center;">
          <div style="font-size:12px;font-weight:900;letter-spacing:0.2em;color:#7dd3fc;margin-bottom:10px;">🎲 全息骰子高速翻滚中...</div>
          <div style="height:118px;display:flex;align-items:center;justify-content:center;perspective:500px;">${diceFaceSVG(face, 94, 'dice-spin-3d')}</div>
          <div style="font-size:14px;font-weight:800;color:#e2e8f0;margin-top:8px;">【${escapeHtml(playerName)}】正在掷骰...</div>
        </div>`;
      tick++;
      diceStepTimer = setTimeout(step, delays[tick - 1]);
    } else {
      sound.playDiceLand(finalVal);
      sound.speak(`${playerName}掷出${finalVal}点${extraRoll ? '，再掷一次' : ''}`, false);
      modal.innerHTML = `
        <div class="hud-panel" style="border-radius:26px;padding:24px 30px;max-width:360px;width:100%;border:2px solid ${finalVal === 6 ? '#facc15' : '#38bdf8'};box-shadow:0 0 60px ${finalVal === 6 ? 'rgba(250,204,21,0.55)' : 'rgba(56,189,248,0.55)'};text-align:center;">
          <div style="font-size:12px;font-weight:900;letter-spacing:0.18em;color:${finalVal === 6 ? '#fde047' : '#7dd3fc'};margin-bottom:6px;">${finalVal === 6 ? '🔥 掷出 6 点 · 奖励连续再掷！' : '✨ 落点锁定 · 全员同步'}</div>
          <div style="height:114px;display:flex;align-items:center;justify-content:center;">${diceFaceSVG(finalVal, 96, 'impact-pop')}</div>
          <div style="font-size:26px;font-weight:900;color:#fff;margin-top:6px;">【${escapeHtml(playerName)}】掷出 <span style="color:${finalVal === 6 ? '#facc15' : '#38bdf8'}">${finalVal}</span> 点！</div>
        </div>`;
      diceCloseTimer = setTimeout(() => {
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
  sound.playSkillCast();

  modal.innerHTML = `
    <div class="hud-panel" style="border-radius:22px;padding:16px 20px;max-width:440px;width:92vw;max-height:92dvh;overflow-y:auto;border:2px solid #f59e0b;box-shadow:0 0 60px rgba(245,158,11,0.4);text-align:center;">
      <div style="display:inline-block;padding:3px 12px;border-radius:99px;background:rgba(245,158,11,0.2);border:1px solid rgba(250,204,21,0.6);color:#fde047;font-size:12px;font-weight:900;margin-bottom:6px;">🎡 【${escapeHtml(playerName)}】使用转盘技能卡</div>
      <div style="position:relative;width:min(230px,52dvh);height:min(230px,52dvh);margin:8px auto;">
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
    if (peg !== lastPeg) { lastPeg = peg; kick = -25; sound.playWheelPeg(); } else { kick *= 0.82; }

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
      sound.playWheelWin();
      sound.speak(`${playerName}转盘停在${resultVal === 'choose' ? '任意自选一到六点' : `${resultVal}点`}！`, false);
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
function secLeft(deadline) { return deadline ? Math.max(0, Math.ceil((deadline - (Date.now() + ui.clockOffset)) / 1000)) : 0; }

function renderCardDetailPanel(cardId, cardUid, canUseNow) {
  const card = CARD_DEFS[cardId];
  if (!card) return '';
  return `
    <div class="modal-backdrop" onclick="if(event.target===this)window.__cancelInspect()">
      <div class="card-detail-modal hud-panel" style="border-color:${card.color};box-shadow:0 0 42px ${card.color}66,0 18px 44px rgba(0,0,0,0.92);">
        <div class="detail-grid">
          <div style="display:flex;flex-direction:column;justify-content:space-between;background:rgba(2,6,23,0.75);border-radius:12px;padding:10px;border:1px solid rgba(255,255,255,0.1);">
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
              <div style="background:rgba(2,6,23,0.65);border:1px solid rgba(255,255,255,0.08);border-radius:9px;padding:7px 9px;font-size:11.5px;margin-bottom:8px;line-height:1.5;">
                <div><span style="color:#94a3b8;">发动时机：</span><strong style="color:#bae6fd;">${card.timing}</strong></div>
                <div><span style="color:#94a3b8;">作用目标：</span><strong style="color:#fde68a;">${card.target}</strong></div>
              </div>
              <div style="display:flex;flex-direction:column;gap:5px;">
                ${card.bullets.map((b, i) => `
                  <div style="display:flex;align-items:flex-start;gap:6px;font-size:11.5px;color:#f1f5f9;line-height:1.45;">
                    <span style="width:16px;height:16px;border-radius:50%;background:${card.color};color:#020617;font-size:10px;font-weight:900;display:flex;align-items:center;justify-content:center;flex-shrink:0;margin-top:2px;">${i + 1}</span>
                    <span>${b}</span>
                  </div>
                `).join('')}
              </div>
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
        <div class="hud-panel landing-card">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
            <span style="font-size:14px;font-weight:900;color:#7dd3fc;">🎖️ 指挥官形象与代号</span>
            <div style="display:flex;gap:5px;">
              <button class="btn btn-dark btn-sm js-audio-btn" onclick="window.__toggleAudio()">${sound.getModeLabel()}</button>
              <button class="btn btn-dark btn-sm" onclick="window.__toggleServerConfig()">⚙️ 服务器设置</button>
            </div>
          </div>

          ${ui.showServerConfig ? `
            <div style="background:rgba(8,47,73,0.65);border:1px solid #38bdf8;border-radius:10px;padding:8px;font-size:11.5px;">
              <div style="font-weight:900;color:#bae6fd;margin-bottom:5px;">🌐 联机服务器地址（手机 APK 填云端网址或电脑局域网地址）</div>
              <div style="display:flex;gap:6px;">
                <input id="srvUrlInput" class="sci-input" style="font-size:11.5px;padding:5px 8px;" value="${escapeHtml(ui.serverUrl)}" placeholder="留空自动连当前网站，或填 https://xxx.onrender.com"/>
                <button class="btn btn-cyan btn-sm" onclick="window.__saveServerUrl()">保存重连</button>
              </div>
            </div>
          ` : ''}

          <div class="profile-row">
            <img src="./assets/${ui.myAvatar}.jpg" class="profile-avatar"/>
            <div style="flex:1;min-width:0;">
              <label style="font-size:10.5px;color:#94a3b8;display:block;margin-bottom:3px;">自定义游戏昵称</label>
              <input class="sci-input" value="${escapeHtml(ui.myName)}" maxlength="12" oninput="window.__setName(this.value)" placeholder="输入你的指挥官代号"/>
            </div>
          </div>
          <div class="avatar-grid">
            ${COMMANDERS.map(c => `
              <button class="avatar-item ${ui.myAvatar === c.id ? 'active' : ''}" onclick="window.__setAvatar('${c.id}')">
                <img src="./assets/${c.id}.jpg"/>
                <div style="font-size:10.5px;font-weight:800;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${c.name}</div>
              </button>
            `).join('')}
          </div>
        </div>

        <div class="hud-panel landing-card landing-right">
          <div style="display:flex;flex-direction:column;gap:8px;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
              <span style="font-size:10.5px;font-weight:900;letter-spacing:0.18em;color:#38bdf8;">SUPERPOWER AEROPLANE CHESS</span>
              <span style="font-size:10.5px;padding:2px 8px;border-radius:99px;white-space:nowrap;background:${ui.connected ? 'rgba(16,185,129,0.2)' : 'rgba(245,158,11,0.2)'};color:${ui.connected ? '#6ee7b7' : '#fde68a'};border:1px solid ${ui.connected ? '#34d399' : '#f59e0b'};">${ui.connected ? '● 联机服务器已连接' : '○ 离线单机随时可玩'}</span>
            </div>
            <h1 class="landing-title">超能力飞行棋 · 星际舰队</h1>

            <!-- OFFLINE SOLO AI SECTION (Works inside Android APK with ZERO internet/PC!) -->
            <div class="offline-box">
              <div style="font-size:13px;font-weight:900;color:#6ee7b7;margin-bottom:3px;">🤖 手机离线单机模式（免服务器 · 秒开 10 卡对战）</div>
              <div style="font-size:11px;color:#cbd5e1;margin-bottom:8px;">无需开电脑、断网也能玩！智能 AI 自动出超能力卡、掷转盘与轰炸：</div>
              <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;">
                <button class="btn btn-green" onclick="window.__startOffline(2)">2人对决 (各8张)</button>
                <button class="btn btn-green" onclick="window.__startOffline(3)">3人混战 (各6张)</button>
                <button class="btn btn-gold" onclick="window.__startOffline(4)">4人星际局 (各5张)</button>
              </div>
            </div>

            <!-- ONLINE MULTIPLAYER SECTION -->
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
              <div class="online-subbox" style="border-color:rgba(56,189,248,0.35);">
                <div>
                  <div style="font-size:13px;font-weight:900;color:#7dd3fc;">🚀 联机创建房间</div>
                  <div style="font-size:10.5px;color:#94a3b8;margin-top:2px;">生成 4 位房号约好友开黑</div>
                </div>
                <button class="btn btn-cyan" style="width:100%;" ${ui.connected ? '' : 'disabled'} onclick="window.__createRoom()">创建联机房间</button>
              </div>
              <div class="online-subbox" style="border-color:rgba(250,204,21,0.35);">
                <div>
                  <div style="font-size:13px;font-weight:900;color:#fde047;">🔑 输入房号加入</div>
                  <div style="font-size:10.5px;color:#94a3b8;margin-top:2px;">填好友 4 位房号直接进房</div>
                </div>
                <div style="display:flex;gap:5px;">
                  <input class="sci-input" style="text-align:center;letter-spacing:0.15em;padding:5px;" maxlength="4" value="${escapeHtml(ui.joinCodeInput)}" oninput="window.__setJoinCode(this.value)" placeholder="4位房号"/>
                  <button class="btn btn-gold btn-sm" ${ui.connected ? '' : 'disabled'} onclick="window.__joinRoom()">加入</button>
                </div>
              </div>
            </div>
          </div>

          <div style="display:flex;justify-content:space-between;align-items:center;padding-top:8px;border-top:1px solid rgba(56,189,248,0.2);">
            <span style="font-size:11px;color:#94a3b8;">共 10 种超能力 · 26 张牌库 · 15×15 俯视豪华棋盘</span>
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
                <div style="font-size:11.5px;color:#94a3b8;">好友输入房号 #${st.roomCode} 加入，缺人可添加 AI${ui.lanUrl ? ` · 📱 手机/平板同Wi-Fi浏览器打开 <strong style="color:#fde047;">${escapeHtml(ui.lanUrl)}</strong>` : ''}</div>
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
  if (!p) return `<div class="hud-panel cmd-card" style="opacity:0.38;border-color:${f.main}55;"><div style="font-size:10.5px;font-weight:800;color:${f.hi};">${f.cn}·空</div></div>`;
  const isTurn = st.currentPlayerId === p.id, isMe = p.id === ui.myPlayerId;
  const myAl = st.alliances.find(a => a.a === p.seat || a.b === p.seat);
  const hasTitan = p.pieces.some(pc => pc.isTitan);
  const mm = myAl ? Math.floor(myAl.remainingSec / 60) : 0, ss = myAl ? String(myAl.remainingSec % 60).padStart(2, '0') : '00';
  return `
    <div class="hud-panel cmd-card ${isTurn ? 'active' : ''}" style="border-color:${isTurn ? '#f6cf78' : f.main + '99'};">
      <div class="cmd-row">
        <div class="cmd-avatar" style="border-color:${f.main};"><img src="./assets/${p.avatar}.jpg"/>${isTurn ? `<div class="cmd-tag">行动</div>` : ''}</div>
        <div style="flex:1;min-width:0;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:2px;"><span style="font-size:10.5px;font-weight:900;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(p.name)}</span>${isMe ? `<span style="padding:0 4px;border-radius:4px;background:#e14d68;color:#fff;font-size:8.5px;font-weight:900;flex-shrink:0;">我</span>` : ''}</div>
          <div class="prog-bars">${[0, 1, 2, 3].map(i => `<div class="prog-seg" style="${i < p.finishedCount ? `background:${f.main};` : ''}"></div>`).join('')}</div>
          <div style="display:flex;justify-content:space-between;font-size:9.5px;"><span style="color:#cbd5e1;font-weight:700;">🃏${p.handCount}</span><span style="color:${f.hi};font-weight:800;">🏁${p.finishedCount}/4</span></div>
        </div>
      </div>
      ${(myAl || hasTitan || p.wheelCharges > 0 || p.portalConverted) ? `<div style="margin-top:3px;padding-top:2px;border-top:1px solid rgba(255,255,255,0.08);display:flex;flex-wrap:wrap;gap:3px;">${myAl ? `<span style="padding:0 4px;border-radius:4px;background:rgba(16,185,129,0.22);border:1px solid rgba(52,211,153,0.6);color:#6ee7b7;font-size:8.5px;font-weight:800;">🤝<span class="js-ally-cd" data-expires="${myAl.expiresAt || 0}">${mm}:${ss}</span></span>` : ''}${hasTitan ? `<span style="padding:0 4px;border-radius:4px;background:rgba(250,204,21,0.22);border:1px solid rgba(250,204,21,0.6);color:#fef08a;font-size:8.5px;font-weight:800;">👑替身</span>` : ''}${p.wheelCharges > 0 ? `<span style="padding:0 4px;border-radius:4px;background:rgba(245,158,11,0.22);border:1px solid rgba(245,158,11,0.6);color:#fde68a;font-size:8.5px;font-weight:800;">🎡×${p.wheelCharges}</span>` : ''}${p.portalConverted ? `<span style="padding:0 4px;border-radius:4px;background:rgba(129,140,248,0.25);border:1px solid #818cf8;color:#c7d2fe;font-size:8.5px;font-weight:800;">🌌改道</span>` : ''}</div>` : ''}
    </div>`;
}

function renderDecisionHub(st) {
  const me = st.players.find(p => p.id === ui.myPlayerId);
  const isMyTurn = st.currentPlayerId === ui.myPlayerId;
  const curP = st.players.find(p => p.id === st.currentPlayerId);
  const left = secLeft(st.phaseDeadline);
  const canRollNow = isMyTurn && (st.phase === 'ROLL_WAIT' || st.phase === 'ROLL_CHOICE' || st.phase === 'SKILL_ASK');

  // 1. Private 5s Bomb Defense (highest priority!)
  if (st.myBombDefense) {
    const def = st.myBombDefense;
    const dLeft = secLeft(def.expiresAt);
    return `
      <div class="hud-panel decision-hub hub-urgent-rose">
        <div class="hub-top">
          <span class="hub-badge" style="background:rgba(244,63,94,0.28);border-color:#fb7185;color:#fda4af;">🔒 仅你可见 · 反击</span>
          <span class="hub-timer">⏱ <span class="js-countdown" data-deadline="${def.expiresAt}">${dLeft}</span>s</span>
        </div>
        <div class="hub-title" style="color:#fda4af;">⚠️ 你已被【${escapeHtml(def.attackerName)}】轰炸！</div>
        <div class="hub-desc">放弃则无事发生不泄密；发动将瞬间<strong>全场暂停</strong>强力反击！</div>
        <div class="hub-actions">
          ${def.hasReflect ? `<button class="btn btn-rose hub-btn" onclick="window.__bombDef('${def.id}','reflect')">⚡ 发动【反弹卡】反炸</button>` : ''}
          ${def.hasImmune ? `<button class="btn btn-cyan hub-btn" onclick="window.__bombDef('${def.id}','immune')">🛡️ 发动【免疫卡】抵挡</button>` : ''}
          <button class="btn btn-dark hub-btn" onclick="window.__bombDef('${def.id}','skip')">放弃隐藏（不暴露手牌）</button>
        </div>
      </div>`;
  }

  // 2. Global 5s Immune Speed-Race Window
  if (st.phase === 'IMMUNE_WINDOW' && st.pendingCardPlay) {
    const play = st.pendingCardPlay;
    const iLeft = secLeft(play.expiresAt);
    const stackLen = play.immuneStack.length;
    const def = CARD_DEFS[play.cardId];
    return `
      <div class="hud-panel decision-hub hub-urgent-cyan">
        <div class="hub-top">
          <span class="hub-badge" style="background:rgba(56,189,248,0.24);border-color:#38bdf8;color:#7dd3fc;">${stackLen === 0 ? '⚡ 5秒免疫抢答' : `🔁 免疫套娃第${stackLen + 1}层`}</span>
          <span class="hub-timer">⏱ <span class="js-countdown" data-deadline="${play.expiresAt}">${iLeft}</span>s</span>
        </div>
        <div style="display:flex;align-items:center;gap:8px;margin:4px 0;">
          <img src="./assets/${def.img}.jpg" style="width:42px;height:42px;border-radius:9px;object-fit:cover;border:2px solid ${def.color};flex-shrink:0;"/>
          <div class="hub-desc" style="margin:0;"><strong style="color:${FACTION_META[play.seat].hi};">【${escapeHtml(play.playerName)}】</strong>发动了<strong style="color:${def.color};">【${play.cardName}】</strong>！</div>
        </div>
        <div class="hub-actions">
          ${st.canClaimGlobalImmune
            ? `<button class="btn btn-cyan hub-btn" onclick="window.__claimImmune()">🛡️ 抢先发动【免疫卡】！</button>`
            : `<div class="hub-desc" style="text-align:center;color:#94a3b8;">等待持卡玩家响应（<span class="js-countdown" data-deadline="${play.expiresAt}">${iLeft}</span>秒后结算）</div>`}
        </div>
      </div>`;
  }

  // 3. Superpower Card Target / Step Selection & Confirmation
  if (ui.targetMode) {
    const tm = ui.targetMode;
    const def = CARD_DEFS[tm.cardId];
    let bodyHTML = '';
    if (tm.cardId === 'move') {
      bodyHTML = `
        <div class="hub-desc">${tm.chosenIds.length === 1 ? '✅ 已选中己方战机！发动后将获得 <strong>11 步</strong>，可自由分段前进触发同色跳格与直飞（须走完 11 步，全程免炸）' : '👆 请直接点击棋盘上带发光圈的己方 1 颗战机'}</div>
        <div class="hub-actions-row">
          <button class="btn btn-gold hub-btn" ${tm.chosenIds.length === 1 ? '' : 'disabled'} onclick="window.__submitTargetCard()">✅ 确认发动 (11步分段走)</button>
          <button class="btn btn-dark" onclick="window.__cancelTargetMode()">取消</button>
        </div>`;
    } else if (tm.cardId === 'swap') {
      bodyHTML = `
        <div class="hub-desc">👆 点击棋盘外圈任意 2 颗战机（已选 <strong style="color:#fde047;">${tm.chosenIds.length}/2</strong>）</div>
        <div class="hub-actions-row">
          <button class="btn btn-gold hub-btn" ${tm.chosenIds.length === 2 ? '' : 'disabled'} onclick="window.__submitTargetCard()">✅ 确认互换</button>
          <button class="btn btn-dark" onclick="window.__cancelTargetMode()">取消</button>
        </div>`;
    } else if (tm.cardId === 'rewind') {
      bodyHTML = `
        <div class="hub-desc">👆 点击棋盘上 1~3 颗战机回到上次位置（已选 <strong style="color:#fde047;">${tm.chosenIds.length}/3</strong>）</div>
        <div class="hub-actions-row">
          <button class="btn btn-gold hub-btn" ${tm.chosenIds.length >= 1 ? '' : 'disabled'} onclick="window.__submitTargetCard()">✅ 确认倒流</button>
          <button class="btn btn-dark" onclick="window.__cancelTargetMode()">取消</button>
        </div>`;
    } else if (tm.cardId === 'titan') {
      bodyHTML = `
        <div class="hub-desc">👆 点击棋盘上己方 1 颗战机进化为无敌黄金替身（已选 <strong style="color:#fde047;">${tm.chosenIds.length}/1</strong>）</div>
        <div class="hub-actions-row">
          <button class="btn btn-gold hub-btn" ${tm.chosenIds.length === 1 ? '' : 'disabled'} onclick="window.__submitTargetCard()">✅ 确认进化</button>
          <button class="btn btn-dark" onclick="window.__cancelTargetMode()">取消</button>
        </div>`;
    } else if (tm.cardId === 'launch') {
      bodyHTML = `
        <div class="hub-desc">👆 点击己方基地内 1 颗战机永久绑定偶数起飞（已选 <strong style="color:#fde047;">${tm.chosenIds.length}/1</strong>）</div>
        <div class="hub-actions-row">
          <button class="btn btn-cyan hub-btn" ${tm.chosenIds.length === 1 ? '' : 'disabled'} onclick="window.__submitTargetCard()">✅ 确认绑定</button>
          <button class="btn btn-dark" onclick="window.__cancelTargetMode()">取消</button>
        </div>`;
    } else if (tm.cardId === 'ally') {
      const cands = st.players.filter(p => p.seat !== me.seat && !st.alliances.some(a => (a.a === me.seat && a.b === p.seat) || (a.b === me.seat && a.a === p.seat)));
      bodyHTML = `
        <div class="hub-desc">👇 请选择要结盟 15 分钟的指挥官：</div>
        <div class="hub-actions">${cands.map(op => `<button class="btn ${tm.targetSeat === op.seat ? 'btn-green' : 'btn-dark'} hub-btn" onclick="window.__pickAllySeat('${op.seat}')">🤝 ${escapeHtml(op.name)}</button>`).join('')}</div>
        <div class="hub-actions-row" style="margin-top:4px;">
          <button class="btn btn-gold hub-btn" ${tm.targetSeat ? '' : 'disabled'} onclick="window.__submitTargetCard()">✅ 确认结盟</button>
          <button class="btn btn-dark" onclick="window.__cancelTargetMode()">取消</button>
        </div>`;
    } else if (tm.cardId === 'immune') {
      bodyHTML = `
        <div class="hub-desc">👆 点击棋盘上敌方黄金替身机，或下方选择拆散结盟：</div>
        <div class="hub-actions">${st.alliances.map(a => `<button class="btn ${tm.targetAllianceId === a.id ? 'btn-cyan' : 'btn-dark'} hub-btn" onclick="window.__pickDispelAlly('${a.id}')">拆散 ${escapeHtml(a.nameA)}×${escapeHtml(a.nameB)}</button>`).join('')}</div>
        <div class="hub-actions-row" style="margin-top:4px;">
          <button class="btn btn-gold hub-btn" ${(tm.chosenIds.length === 1 || tm.targetAllianceId) ? '' : 'disabled'} onclick="window.__submitTargetCard()">✅ 确认驱散</button>
          <button class="btn btn-dark" onclick="window.__cancelTargetMode()">取消</button>
        </div>`;
    }
    return `
      <div class="hud-panel decision-hub" style="border-color:${def.color};box-shadow:0 0 26px ${def.color}55;">
        <div class="hub-top">
          <span class="hub-badge" style="background:${def.color}28;border-color:${def.color};color:${def.color};">🎯 目标选择与确认</span>
        </div>
        <div class="hub-title" style="color:${def.color};">【${def.name}】</div>
        ${bodyHTML}
      </div>`;
  }

  // 4. SKILL_ASK — Clean 2-choice prompt: "使用技能卡" (unlocks right hand) OR "直接掷骰子"!
  if (st.phase === 'SKILL_ASK' && isMyTurn) {
    if (!ui.skillPickUnlocked) {
      return `
        <div class="hud-panel decision-hub hub-urgent-gold">
          <div class="hub-top">
            <span class="hub-badge" style="background:rgba(250,204,21,0.24);border-color:#facc15;color:#fde047;">⚡ 是否使用技能</span>
            <span class="hub-timer">⏱ <span class="js-countdown" data-deadline="${st.phaseDeadline}">${left}</span>s</span>
          </div>
          <div class="hub-title" style="color:#fde047;">是否使用超能力技能？</div>
          <div class="hub-desc">点击「使用技能卡」解锁右侧手牌进行选择，或直接掷骰子行动：</div>
          <div class="hub-actions">
            <button class="btn btn-gold hub-btn" onclick="window.__unlockSkillPick()">⚡ 使用技能卡</button>
            ${me && me.wheelCharges > 0 ? `<button class="btn btn-green hub-btn" onclick="window.__useWheel()">🎡 直接启动转盘 (×${me.wheelCharges})</button>` : ''}
            <button class="btn btn-cyan hub-btn" onclick="window.__rollDice()">🎲 直接掷骰子</button>
          </div>
        </div>`;
    }
    return `
      <div class="hud-panel decision-hub hub-urgent-gold">
        <div class="hub-top">
          <span class="hub-badge" style="background:rgba(16,185,129,0.24);border-color:#34d399;color:#6ee7b7;">🃏 已解锁选牌</span>
          <span class="hub-timer">⏱ <span class="js-countdown" data-deadline="${st.phaseDeadline}">${left}</span>s</span>
        </div>
        <div class="hub-title" style="color:#6ee7b7;">请在右侧选择技能卡！</div>
        <div class="hub-desc">👉 右侧亮起「可用」的超能力卡已解锁，点击即可查看并发动；临时不想出牌也可直接掷骰：</div>
        <div class="hub-actions">
          ${me && me.wheelCharges > 0 ? `<button class="btn btn-gold hub-btn" onclick="window.__useWheel()">🎡 改用量子转盘 (×${me.wheelCharges})</button>` : ''}
          <button class="btn btn-dark hub-btn" onclick="window.__rollDice()">🎲 改为主动掷骰子</button>
        </div>
      </div>`;
  }

  // 5. ROLL_CHOICE (Normal Dice vs Quantum Wheel)
  if (st.phase === 'ROLL_CHOICE' && isMyTurn) {
    return `
      <div class="hud-panel decision-hub hub-urgent-gold">
        <div class="hub-top">
          <span class="hub-badge" style="background:rgba(245,158,11,0.25);border-color:#f59e0b;color:#fde68a;">🎡 行动选择</span>
          <span class="hub-timer" style="color:#fde68a;">×${me?.wheelCharges || 0}</span>
        </div>
        <div class="hub-title" style="color:#fde68a;">选择掷骰子或量子转盘</div>
        <div class="hub-desc">你拥有量子转盘次数，本回合可自由二选一：</div>
        <div class="hub-actions">
          <button class="btn btn-gold hub-btn" onclick="window.__useWheel()">🎡 启动量子转盘 (高收益7~12/自选)</button>
          <button class="btn btn-cyan hub-btn" onclick="window.__rollDice()">🎲 掷普通骰子</button>
        </div>
      </div>`;
  }

  // 6. ROLL_WAIT (My turn to roll)
  if (st.phase === 'ROLL_WAIT' && isMyTurn) {
    return `
      <div class="hud-panel decision-hub hub-urgent-cyan">
        <div class="hub-top">
          <span class="hub-badge" style="background:rgba(56,189,248,0.24);border-color:#38bdf8;color:#7dd3fc;">🎲 轮到你掷骰</span>
        </div>
        <div class="hub-title" style="color:#7dd3fc;">请掷骰子行动！</div>
        <div class="hub-desc">点击下方按钮掷出骰子（掷出 6 点可无限连掷）：</div>
        <div class="hub-actions">
          <button class="btn btn-cyan hub-btn" style="padding:10px 12px;font-size:14px;" onclick="window.__rollDice()">🎲 点击掷骰子</button>
        </div>
      </div>`;
  }

  // 7. WHEEL_CHOOSE (Custom 1~6)
  if (st.phase === 'WHEEL_CHOOSE' && isMyTurn) {
    return `
      <div class="hud-panel decision-hub hub-urgent-gold">
        <div class="hub-top">
          <span class="hub-badge" style="background:rgba(250,204,21,0.24);border-color:#facc15;color:#fde047;">🎯 量子转盘自选</span>
        </div>
        <div class="hub-title" style="color:#fde047;">请选择精确点数 (1~6)</div>
        <div class="hub-desc">选 6 点同样可以起飞并触发连掷奖励！</div>
        <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin-top:4px;">
          ${[1, 2, 3, 4, 5, 6].map(n => `<button class="btn btn-gold" style="padding:8px;font-size:15px;" onclick="window.__chooseWheelVal(${n})">${n}</button>`).join('')}
        </div>
      </div>`;
  }

  // 7b. MOVE_CARD_STEP (Segmented 11-step Move Card — split freely across ANY own on-board pieces!)
  if (st.phase === 'MOVE_CARD_STEP' && isMyTurn) {
    const rem = st.moveCardRemaining || 0;
    const legalMap = st.moveCardLegalMap || {};
    const selPid = (ui.moveCardSelectedPieceId && legalMap[ui.moveCardSelectedPieceId])
      ? ui.moveCardSelectedPieceId
      : (st.moveCardPieceId && legalMap[st.moveCardPieceId] ? st.moveCardPieceId : Object.keys(legalMap)[0]);
    const selPc = (me?.pieces || []).find(p => p.id === selPid);
    const legalStepSet = new Set(legalMap[selPid] || []);
    const onBoardCount = Object.keys(legalMap).length;
    return `
      <div class="hud-panel decision-hub hub-urgent-cyan">
        <div class="hub-top">
          <span class="hub-badge" style="background:rgba(56,189,248,0.24);border-color:#38bdf8;color:#7dd3fc;">⚡ 移动卡分段行进</span>
          <span class="hub-timer" style="color:#7dd3fc;">剩 ${rem}/11 步</span>
        </div>
        <div class="hub-title" style="color:#7dd3fc;">当前选中：${selPc ? `${selPc.slot + 1}号战机` : '己方战机'}</div>
        <div class="hub-desc">${onBoardCount > 1 ? '👆 <strong>直接点棋盘上其他己方发光战机即可切换分配步数！</strong>' : ''}可分段前进触发同色跳格/直飞，须走完 11 步（全程免炸）：</div>
        <div class="hub-step-grid">
          ${Array.from({ length: rem }, (_, i) => i + 1).map(n => `
            <button class="btn btn-cyan btn-sm" ${legalStepSet.has(n) ? '' : 'disabled'} onclick="window.__moveCardStep(${n})">${n}步</button>
          `).join('')}
        </div>
      </div>`;
  }

  // 8. MOVE_SELECT (Direct board click — clean prompt only, no extra piece buttons!)
  if (st.phase === 'MOVE_SELECT' && isMyTurn) {
    return `
      <div class="hud-panel decision-hub hub-urgent-cyan">
        <div class="hub-top">
          <span class="hub-badge" style="background:rgba(56,189,248,0.24);border-color:#38bdf8;color:#7dd3fc;">✈️ 请选择棋子</span>
          <span class="hub-timer" style="color:#7dd3fc;">${st.pendingSteps}点</span>
        </div>
        <div class="hub-title" style="color:#7dd3fc;">掷出 ${st.pendingSteps} 点 · 请选棋子走棋！</div>
        <div class="hub-desc">👆 请直接点击棋盘上带发光圈的己方战机即可行动${st.pendingSteps === 6 ? '（掷出 6 点可任选基地内战机起飞或移动场上战机）' : ''}。</div>
      </div>`;
  }

  // 8b. TURN_HOLD (Strictly waiting for current player's animation & voice to complete before next turn!)
  if (st.phase === 'TURN_HOLD') {
    return `
      <div class="hud-panel decision-hub hub-idle">
        <div class="hub-top">
          <span class="hub-badge" style="background:rgba(56,189,248,0.18);border-color:rgba(56,189,248,0.45);color:#bae6fd;">⏳ 回合结算中</span>
        </div>
        <div class="hub-title" style="color:${curP ? FACTION_META[curP.seat].hi : '#e2e8f0'};">${curP ? escapeHtml(curP.name) : ''} 行动结算...</div>
        <div class="hub-desc">等待本轮动画与语音播报结束后，再进入下一位指挥官回合。</div>
      </div>`;
  }

  // 9. Opponent's turn (calm waiting card)
  return `
    <div class="hud-panel decision-hub hub-idle">
      <div class="hub-top">
        <span class="hub-badge" style="background:rgba(148,163,184,0.16);border-color:rgba(148,163,184,0.35);color:#cbd5e1;">⏳ 等待回合</span>
      </div>
      <div class="hub-title" style="color:${curP ? FACTION_META[curP.seat].hi : '#e2e8f0'};">${curP ? escapeHtml(curP.name) : '系统'} 行动中...</div>
      <div class="hub-desc">点击右侧任意手牌可随时提前查看完整技能说明。</div>
    </div>`;
}

function renderPrepReadyModal(st) {
  if (st.phase !== 'PREP_READY') return '';
  const me = st.players.find(p => p.id === ui.myPlayerId);
  const myHand = me?.hand || [];
  const focusId = (ui.prepFocusCardId && myHand.some(c => c.cardId === ui.prepFocusCardId))
    ? ui.prepFocusCardId
    : (myHand[0]?.cardId || null);
  const focusCard = focusId ? CARD_DEFS[focusId] : null;
  const readyCount = st.players.filter(p => p.prepReady).length;

  return `
    <div class="modal-backdrop">
      <div class="hud-panel prep-ready-modal">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;padding-bottom:8px;border-bottom:1px solid rgba(56,189,248,0.28);">
          <div>
            <div style="font-size:17px;font-weight:900;color:#fde047;">🃏 开局记忆你的超能力手牌（共 ${myHand.length} 张）</div>
            <div style="font-size:11.5px;color:#bae6fd;margin-top:2px;">点击下方任意手牌可立即查看完整技能说明，<strong>所有玩家都点「准备好了」才会正式开局！</strong></div>
          </div>
          <div style="padding:4px 10px;border-radius:99px;background:rgba(56,189,248,0.18);border:1px solid #38bdf8;font-size:12px;font-weight:900;color:#7dd3fc;">已准备 ${readyCount} / ${st.players.length} 人</div>
        </div>

        <div class="prep-cards-row">
          ${myHand.map(item => {
            const c = CARD_DEFS[item.cardId];
            const active = focusId === item.cardId;
            return `
              <div class="prep-card ${active ? 'active' : ''}" style="border-color:${active ? '#fde047' : c.color + 'cc'};" onclick="window.__pickPrepCard('${item.cardId}')">
                <div style="display:flex;justify-content:space-between;font-size:9.5px;font-weight:900;margin-bottom:3px;">
                  <span style="color:${c.color};">${c.type}</span>
                  <span style="color:#94a3b8;">${c.active ? '主动' : '被动'}</span>
                </div>
                <img src="./assets/${c.img}.jpg" style="width:100%;height:54px;border-radius:6px;object-fit:cover;display:block;margin-bottom:4px;"/>
                <div style="font-size:11.5px;font-weight:900;color:#fff;text-align:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${c.name}</div>
                <div style="font-size:9.5px;color:#cbd5e1;text-align:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${c.short}</div>
              </div>`;
          }).join('')}
        </div>

        ${focusCard ? `
          <div class="prep-card-explain" style="border-color:${focusCard.color}aa;">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:4px;">
              <strong style="font-size:13.5px;color:${focusCard.color};">📖 【${focusCard.name}】完整说明</strong>
              <span style="font-size:11px;color:#bae6fd;">时机：${focusCard.timing}</span>
            </div>
            <div style="display:flex;flex-direction:column;gap:3px;">
              ${focusCard.bullets.map((b, i) => `<div style="font-size:11.5px;color:#f1f5f9;line-height:1.4;"><strong style="color:${focusCard.color};">${i + 1}.</strong> ${b}</div>`).join('')}
            </div>
          </div>` : ''}

        <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;padding-top:8px;border-top:1px solid rgba(56,189,248,0.22);">
          <div style="display:flex;flex-wrap:wrap;gap:6px;">
            ${st.players.map(p => `
              <div style="display:flex;align-items:center;gap:6px;padding:4px 9px;border-radius:99px;background:rgba(2,6,23,0.72);border:1px solid ${p.prepReady ? '#34d399' : '#f59e0b'};font-size:11.5px;">
                <img src="./assets/${p.avatar}.jpg" style="width:20px;height:20px;border-radius:50%;object-fit:cover;"/>
                <strong style="color:#fff;">${escapeHtml(p.name)}</strong>
                <span style="font-weight:900;color:${p.prepReady ? '#6ee7b7' : '#fde68a'};">${p.prepReady ? '✅ 已准备' : '⏳ 记牌中'}</span>
              </div>
            `).join('')}
          </div>
          ${me?.prepReady
            ? `<div style="padding:8px 16px;border-radius:10px;background:rgba(16,185,129,0.2);border:1.5px solid #34d399;color:#6ee7b7;font-size:13px;font-weight:900;">✅ 你已准备好！等待其他玩家确认...</div>`
            : `<button class="btn btn-gold" style="padding:10px 24px;font-size:14.5px;" onclick="window.__confirmPrepReady()">✅ 我已记住手牌，准备好了！</button>`}
        </div>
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
  const waitingSkillChoice = isMyTurn && st.phase === 'SKILL_ASK' && !ui.skillPickUnlocked;
  const canPickRightCard = isMyTurn && st.phase === 'SKILL_ASK' && ui.skillPickUnlocked;
  const inspectedCard = ui.inspectCardUid ? myHand.find(c => c.uid === ui.inspectCardUid) : null;

  return `
    <div class="battle-shell">
      <!-- ROW 1: COMPACT SINGLE-LINE TOP BAR -->
      <header class="battle-header">
        <div class="hud-panel header-left">
          <span style="width:7px;height:7px;border-radius:50%;background:#34d399;flex-shrink:0;"></span>
          <strong style="color:#bae6fd;font-size:11.5px;">${ui.mode === 'offline' ? '单机' : '#' + st.roomCode}·第${st.round}轮</strong>
          <button class="btn btn-dark btn-sm js-audio-btn" onclick="window.__toggleAudio()">${sound.getModeLabel()}</button>
          <button class="btn btn-dark btn-sm" onclick="window.__openCodex()">📖图鉴</button>
          <button class="btn btn-dark btn-sm" onclick="window.__toggleMobileChat()">💬战报</button>
          <button class="btn btn-dark btn-sm" onclick="window.__returnLobby()">退出</button>
        </div>

        <div id="topBroadcastStrip" class="hud-panel broadcast-strip" style="border-color:${ui.latestBroadcastColor || 'rgba(250, 204, 21, 0.8)'};">
          <div style="display:flex;align-items:center;gap:7px;min-width:0;">
            <span style="padding:2px 7px;border-radius:6px;background:#facc15;color:#020617;font-size:10.5px;font-weight:900;flex-shrink:0;">📢播报</span>
            <span id="topBroadcastText" class="broadcast-text">${escapeHtml(ui.latestBroadcastText)}</span>
          </div>
          ${st.lastDice ? `<span style="font-size:11.5px;font-weight:900;color:#7dd3fc;flex-shrink:0;">🎲${st.lastDice}点</span>` : ''}
        </div>
      </header>

      <!-- ROW 2: STRICT 3-COLUMN NON-OVERLAPPING ARENA -->
      <div class="battle-body">
        <!-- COL 1: LEFT — PLAYERS ON TOP + BIG CENTRALIZED COMMAND DECISION HUB BELOW! -->
        <aside class="col-left">
          <div class="players-stack">
            ${st.players.map(p => renderCommanderCard(st, p.seat)).join('')}
          </div>
          <div class="decision-slot">
            ${renderDecisionHub(st)}
          </div>
        </aside>

        <!-- COL 2: CENTER — FULL-HEIGHT SQUARE CLASSIC AEROPLANE CHESS BOARD (ZERO OVERLAYS!) -->
        <section class="col-center">
          <div class="board-box"><canvas id="boardCanvas"></canvas></div>
        </section>

        <!-- COL 3: RIGHT — CLEAN 2-COLUMN SUPERPOWER CARDS HAND -->
        <aside class="hud-panel col-right" style="${canPickRightCard ? 'border-color:rgba(250,204,21,0.78);box-shadow:0 0 22px rgba(250,204,21,0.22);' : ''}">
          <div class="right-title">
            <span>🃏 超能力手牌 (${myHand.length})</span>
            ${waitingSkillChoice
              ? `<span style="font-size:10px;color:#fbbf24;font-weight:800;">🔒 先点左侧「使用」</span>`
              : (canPickRightCard
                  ? `<span style="font-size:10px;color:#6ee7b7;font-weight:800;">✨ 点亮牌发动</span>`
                  : `<span style="font-size:10px;color:#94a3b8;">点牌看详解</span>`)}
          </div>

          <div class="hand-grid">
            ${myHand.length === 0
              ? `<div style="grid-column:span 2;padding:18px 8px;text-align:center;font-size:11.5px;color:#64748b;">本局超能力卡已全部使用完毕</div>`
              : myHand.map((item) => {
                  const c = CARD_DEFS[item.cardId];
                  const isSel = ui.inspectCardUid === item.uid;
                  const usable = canPickRightCard && usableSet.has(item.cardId);
                  const dimmed = waitingSkillChoice || (canPickRightCard && !usable && c.active);
                  return `<div class="sp-card ${isSel ? 'selected' : ''} ${dimmed ? 'disabled-card' : ''}" style="border-color:${isSel ? '#fde047' : (usable ? '#facc15' : c.color + '88')};" onclick="window.__clickHandCard('${item.uid}')">
                    <div style="display:flex;justify-content:space-between;align-items:center;">
                      <span style="padding:1px 4px;border-radius:4px;font-size:9px;font-weight:900;background:${c.color}28;color:${c.color};">${c.type}</span>
                      <span style="font-size:9px;font-weight:800;color:${usable ? '#fde047' : '#94a3b8'};">${usable ? '可用' : (waitingSkillChoice ? '锁定' : (c.active ? '待机' : '被动'))}</span>
                    </div>
                    <div class="sp-card-art"><img src="./assets/${c.img}.jpg"/></div>
                    <div style="font-size:11px;font-weight:900;color:#fff;text-align:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${c.name}</div>
                  </div>`;
                }).join('')}
          </div>
        </aside>
      </div>
    </div>

    <!-- SLIDE-OVER CHAT & BATTLE LOG DRAWER -->
    ${ui.showMobileChat ? `
      <div class="hud-panel chat-drawer">
        <div style="padding:8px 12px;border-bottom:1px solid rgba(56,189,248,0.25);display:flex;justify-content:space-between;align-items:center;background:rgba(8,47,73,0.85);">
          <span style="font-size:12.5px;font-weight:900;color:#7dd3fc;">📡 完整战报 & 频道聊天</span>
          <button class="btn btn-dark btn-sm" onclick="window.__toggleMobileChat()">关闭 ✕</button>
        </div>
        <div id="chatLogBox" class="chat-log">${st.logs.map(l => `<div class="log-item"><span style="color:#64748b;font-size:10px;margin-right:4px;">${l.time}</span><span style="color:${l.color};">${escapeHtml(l.text)}</span></div>`).join('')}</div>
        ${ui.showEmotes ? `<div class="emote-grid">${QUICK_EMOTES.map(e => `<button class="emote-btn" onclick="window.__sendEmote('${e}')">${e}</button>`).join('')}</div>` : ''}
        <div style="padding:7px;border-top:1px solid rgba(56,189,248,0.25);background:rgba(2,6,23,0.94);display:flex;gap:6px;">
          <button class="btn btn-dark btn-sm" onclick="window.__toggleEmotes()">😎</button>
          <input id="mobileChatInput" class="sci-input" style="padding:5px 8px;font-size:12px;" placeholder="聊天发言..." onkeydown="if(event.key==='Enter')window.__sendChat('mobileChatInput')"/>
          <button class="btn btn-cyan btn-sm" onclick="window.__sendChat('mobileChatInput')">发</button>
        </div>
      </div>` : ''}

    ${inspectedCard ? renderCardDetailPanel(inspectedCard.cardId, inspectedCard.uid, canPickRightCard && usableSet.has(inspectedCard.cardId)) : ''}
    ${renderPrepReadyModal(st)}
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

function fitBoardSquare() {
  const center = document.querySelector('.col-center');
  const box = document.querySelector('.board-box');
  if (!center || !box) return;
  const bar = center.querySelector('.target-bar-float');
  const barH = bar ? (bar.offsetHeight + 6) : 0;
  const availH = Math.max(160, center.clientHeight - barH - 2);
  const availW = Math.max(160, center.clientWidth - 2);
  const side = Math.floor(Math.min(availW, availH));
  box.style.width = `${side}px`;
  box.style.height = `${side}px`;
}
window.addEventListener('resize', fitBoardSquare);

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
    fitBoardSquare();
    const canvas = document.getElementById('boardCanvas');
    if (canvas) {
      boardRenderer.attach(canvas);
      boardRenderer.update(st, ui.myPlayerId, ui.targetMode, ui.moveCardSelectedPieceId);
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

  if (st.phase === 'MOVE_CARD_STEP' && st.currentPlayerId === ui.myPlayerId) {
    const legalMap = st.moveCardLegalMap || {};
    if (piece.ownerId === ui.myPlayerId && legalMap[piece.id]) {
      sound.playClick();
      ui.moveCardSelectedPieceId = piece.id;
      boardRenderer.update(st, ui.myPlayerId, ui.targetMode, ui.moveCardSelectedPieceId);
      render();
    } else if (piece.ownerId === ui.myPlayerId) {
      showBigBroadcast('⚠️ 该战机无法移动', '基地内或已到终点的战机不可用移动卡', '#f59e0b');
    }
    return;
  }

  if (st.phase === 'MOVE_SELECT' && st.currentPlayerId === ui.myPlayerId) {
    if (st.legalMovePieceIds.includes(piece.id)) dispatchAction({ type: 'MOVE_PIECE', pieceId: piece.id });
    else if (piece.ownerId === ui.myPlayerId) showBigBroadcast('⚠️ 该战机不可行动', '请点发光高亮的己方战机', '#f59e0b');
  }
}

// ==================== GLOBAL HANDLERS ====================
window.__startOffline = (n) => { sound.unlock(); startOfflineSoloMatch(n); };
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
window.__toggleAudio = () => {
  sound.cycleMode();
  document.querySelectorAll('.js-audio-btn').forEach(b => { b.textContent = sound.getModeLabel(); });
};
window.__skipSkill = () => { sound.playClick(); ui.skillPickUnlocked = false; ui.inspectCardUid = null; ui.targetMode = null; dispatchAction({ type: 'SKIP_SKILL' }); };
window.__unlockSkillPick = () => {
  sound.unlock();
  sound.playCardSelect();
  ui.skillPickUnlocked = true;
  dispatchAction({ type: 'BEGIN_SKILL_PICK' });
  render();
};
window.__moveCardStep = (steps) => {
  sound.playClick();
  dispatchAction({ type: 'MOVE_CARD_STEP', steps, pieceId: ui.moveCardSelectedPieceId });
};
window.__pickPrepCard = (cardId) => { sound.playCardSelect(); ui.prepFocusCardId = cardId; render(); };
window.__confirmPrepReady = () => { sound.unlock(); sound.playPrepReady(); dispatchAction({ type: 'CONFIRM_PREP_READY' }); };
window.__rollDice = () => { sound.unlock(); sound.playClick(); ui.skillPickUnlocked = false; ui.inspectCardUid = null; ui.targetMode = null; dispatchAction({ type: 'ROLL_DICE' }); };
window.__useWheel = () => { sound.unlock(); sound.playClick(); ui.skillPickUnlocked = false; ui.inspectCardUid = null; ui.targetMode = null; dispatchAction({ type: 'USE_WHEEL' }); };
window.__chooseWheelVal = (n) => { sound.playClick(); document.getElementById('wheelModal')?.classList.add('hidden'); dispatchAction({ type: 'WHEEL_CHOOSE', value: n }); };
window.__clickHandCard = (uid) => {
  const st = ui.gameState;
  if (st && st.currentPlayerId === ui.myPlayerId && st.phase === 'SKILL_ASK' && !ui.skillPickUnlocked) {
    sound.playClick();
    showBigBroadcast('🔒 请先点击左侧【⚡ 使用技能卡】', '点击「使用技能卡」后才能选择右侧手牌，或点「直接掷骰子」行动！', '#facc15');
    return;
  }
  sound.playCardSelect();
  ui.inspectCardUid = (ui.inspectCardUid === uid) ? null : uid;
  ui.targetMode = null;
  render();
};
window.__cancelInspect = () => { sound.playClick(); ui.inspectCardUid = null; render(); };
window.__confirmCard = (cardUid, cardId) => {
  sound.playClick();
  ui.inspectCardUid = null;
  if (cardId === 'wheel' || cardId === 'move') { dispatchAction({ type: 'PLAY_CARD', cardUid, params: {} }); return; }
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
  if (tm.cardId === 'move') params = { pieceId: tm.chosenIds[0] };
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

// Lightweight in-place countdown updater: NEVER rebuilds DOM so tablet/phone taps NEVER get dropped!
setInterval(() => {
  let minUrgent = null;
  document.querySelectorAll('.js-countdown').forEach(el => {
    const dl = Number(el.getAttribute('data-deadline'));
    if (dl) {
      const s = secLeft(dl);
      el.textContent = String(s);
      if (s >= 1 && s <= 3 && (minUrgent === null || s < minUrgent)) minUrgent = s;
    }
  });
  if (minUrgent !== null && minUrgent !== ui.lastTickSec) {
    ui.lastTickSec = minUrgent;
    sound.playCountdownTick(minUrgent <= 2);
  } else if (minUrgent === null) {
    ui.lastTickSec = null;
  }
  document.querySelectorAll('.js-ally-cd').forEach(el => {
    const ex = Number(el.getAttribute('data-expires'));
    if (!ex) return;
    const rem = secLeft(ex);
    const mm = Math.floor(rem / 60), ss = String(rem % 60).padStart(2, '0');
    el.textContent = `${mm}:${ss}`;
  });
}, 250);

connectWS();
render();
