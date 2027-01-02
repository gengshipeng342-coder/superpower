// Authoritative Server Game Engine for Superpower Aeroplane Chess (超能力飞行棋)
import {
  SEAT_ORDER, FACTION_META, CARD_DEFS, WHEEL_SECTORS,
  FIRST_OUTER_IDX, PREV_FACTION, SHORTCUT_CROSS_HOME,
  getOuterIndex, getTileColor, getInitialHandSize
} from '../shared/constants.mjs';

const SKILL_ASK_MS = 10000;
const IMMUNE_WINDOW_MS = 5000;
const BOMB_DEFENSE_MS = 5000;
const ALLIANCE_DURATION_MS = 15 * 60 * 1000; // 15 minutes

function nowTimeStr() {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function clonePosition(piece) {
  return {
    zone: piece.zone,
    progress: piece.progress,
    outerIdx: piece.outerIdx,
    homeLane: piece.homeLane,
    homeIdx: piece.homeIdx
  };
}

export class GameRoom {
  constructor(roomCode, onBroadcast, onPrivate, opts = {}) {
    this.roomCode = roomCode;
    this.onBroadcast = onBroadcast; // (room) => void
    this.onPrivate = onPrivate;     // (playerId, event) => void
    this.pacing = Boolean(opts && opts.pacing); // Strict visual/voice turn pacing for live play!
    this.phase = 'LOBBY'; // LOBBY | PREP_READY | SKILL_ASK | ROLL_CHOICE | ROLL_WAIT | WHEEL_CHOOSE | MOVE_SELECT | MOVE_CARD_STEP | TURN_HOLD | IMMUNE_WINDOW | PAUSED_VFX | FINISHED
    this.hostId = null;
    this.players = [];
    this.turnIdx = 0;
    this.round = 1;
    this.lastDice = null;
    this.lastRollSource = 'dice'; // 'dice' | 'wheel'
    this.pendingSteps = 0;
    this.moveCardRemaining = 0;
    this.moveCardPieceId = null;
    this.lastMoveTrail = null;
    this.extraRollEarned = false;
    this.skillUsedThisTurn = false;
    this.pendingCardPlay = null;
    this.activeCardSelection = null;
    this.alliances = [];
    this.pendingBombDefenses = [];
    this.pauseState = null;
    this.phaseDeadline = null;
    this.pendingAdvanceAt = 0; // Turn-hold timestamp before passing turn to next player
    this.aiReadyAt = 0;        // Earliest timestamp AI is allowed to act (natural thinking delay!)
    this.logs = [];
    this.latestEvent = null;
    this.eventSeq = 0;
    this.winnerSeat = null;
    this.rankings = [];
    this.createdAt = Date.now();
  }

  _delayAI(ms) {
    if (!this.pacing) return;
    this.aiReadyAt = Math.max(this.aiReadyAt, Date.now() + ms);
  }

  emitEvent(type, payload = {}) {
    this.eventSeq++;
    this.latestEvent = { seq: this.eventSeq, type, ts: Date.now(), ...payload };
  }

  addLog(text, color = '#e2e8f0') {
    this.logs.push({ id: this.logs.length + 1, time: nowTimeStr(), color, text });
    if (this.logs.length > 80) this.logs.shift();
  }

  getPlayerById(id) { return this.players.find(p => p.id === id); }
  getPlayerBySeat(seat) { return this.players.find(p => p.seat === seat); }
  getCurrentPlayer() { return this.players[this.turnIdx] || null; }

  getAllPieces() {
    const out = [];
    for (const p of this.players) {
      for (const pc of p.pieces) out.push(pc);
    }
    return out;
  }

  getPieceById(pieceId) {
    for (const p of this.players) {
      const pc = p.pieces.find(x => x.id === pieceId);
      if (pc) return pc;
    }
    return null;
  }

  // ==================== LOBBY MANAGEMENT ====================
  addPlayer({ id, name, avatar, isAI = false, preferredSeat = null }) {
    if (this.phase !== 'LOBBY') return { error: '游戏已经开始，无法中途加入' };
    if (this.players.length >= 4) return { error: '房间已满（最多 4 人）' };
    const existing = this.getPlayerById(id);
    if (existing) {
      existing.connected = true;
      return { player: existing };
    }

    const usedSeats = new Set(this.players.map(p => p.seat));
    // For 2-player feel, prefer opposite corners (red <-> green or blue <-> yellow) when adding 2nd player
    const seatPriority = preferredSeat && !usedSeats.has(preferredSeat)
      ? [preferredSeat]
      : (this.players.length === 1 && usedSeats.has('red') ? ['green', 'blue', 'yellow'] : SEAT_ORDER);
    const seat = seatPriority.find(s => !usedSeats.has(s));

    const defaultAvatars = { red: 'cmd_red', blue: 'cmd_blue', green: 'cmd_green', yellow: 'cmd_yellow' };
    const player = {
      id,
      seat,
      name: (name || `指挥官${this.players.length + 1}`).slice(0, 12),
      avatar: avatar || defaultAvatars[seat],
      isAI,
      connected: true,
      ready: true,
      hand: [],
      wheelCharges: 0,
      portalConverted: false,
      pieces: [],
      stats: { bombs: 0, skillsUsed: 0, sixes: 0 }
    };
    this.players.push(player);
    if (!this.hostId && !isAI) this.hostId = id;
    this.addLog(`【系统】${player.name}（${FACTION_META[seat].cn}）加入了作战室`, '#38bdf8');
    this.sync();
    return { player };
  }

  updateProfile(playerId, { name, avatar, seat }) {
    const p = this.getPlayerById(playerId);
    if (!p) return;
    if (name && name.trim()) p.name = name.trim().slice(0, 12);
    if (avatar) p.avatar = avatar;
    if (seat && this.phase === 'LOBBY' && SEAT_ORDER.includes(seat)) {
      if (!this.players.some(x => x.seat === seat && x.id !== playerId)) {
        p.seat = seat;
      }
    }
    this.sync();
  }

  removePlayer(requesterId, targetId) {
    if (this.phase !== 'LOBBY') return;
    if (requesterId !== this.hostId && requesterId !== targetId) return;
    const target = this.getPlayerById(targetId);
    if (!target || target.id === this.hostId) return;
    this.players = this.players.filter(p => p.id !== targetId);
    this.addLog(`【系统】${target.name} 离开了作战室`, '#94a3b8');
    this.sync();
  }

  // ==================== START GAME & ONE-TIME DEALING ====================
  startGame(requesterId) {
    if (this.phase !== 'LOBBY') return { error: '游戏已在进行中' };
    if (requesterId !== this.hostId) return { error: '仅房主可以开始游戏' };
    if (this.players.length < 2) return { error: '至少需要 2 名玩家（可添加 AI 机器人）' };

    // Sort players into clockwise seat order
    const orderMap = { red: 0, yellow: 1, green: 2, blue: 3 };
    this.players.sort((a, b) => orderMap[a.seat] - orderMap[b.seat]);

    // Build 26-card deck (remove 结盟卡 in 2-player game!)
    const n = this.players.length;
    const handSize = getInitialHandSize(n);
    const deck = [];
    for (const def of Object.values(CARD_DEFS)) {
      if (def.id === 'ally' && n <= 2) continue;
      for (let i = 0; i < def.qty; i++) deck.push(def.id);
    }
    const shuffled = shuffle(deck);

    // Enforce 4-player rule: max 1 终点转换卡 per player
    const hands = this.players.map(() => []);
    const portalCounts = this.players.map(() => 0);
    const deferredPortals = [];
    let deckIdx = 0;

    for (let r = 0; r < handSize; r++) {
      for (let pi = 0; pi < n; pi++) {
        while (deckIdx < shuffled.length) {
          const cid = shuffled[deckIdx++];
          if (cid === 'portal' && n === 4 && portalCounts[pi] >= 1) {
            deferredPortals.push(cid);
            continue;
          }
          if (cid === 'portal') portalCounts[pi]++;
          hands[pi].push({ uid: `c_${pi}_${r}_${Math.random().toString(36).slice(2, 6)}`, cardId: cid });
          break;
        }
      }
    }
    // If any hand fell short due to portal deferrals, fill from deferred safely
    for (let pi = 0; pi < n; pi++) {
      while (hands[pi].length < handSize && deferredPortals.length > 0) {
        hands[pi].push({ uid: `c_${pi}_x_${Math.random().toString(36).slice(2, 6)}`, cardId: deferredPortals.pop() });
      }
    }

    // Initialize 4 pieces per player in hangar
    this.players.forEach((p, idx) => {
      p.hand = hands[idx];
      p.prepReady = Boolean(p.isAI);
      p.wheelCharges = 0;
      p.portalConverted = false;
      p.stats = { bombs: 0, skillsUsed: 0, sixes: 0 };
      p.pieces = [0, 1, 2, 3].map(slot => ({
        id: `${p.seat}_${slot}`,
        ownerId: p.id,
        seat: p.seat,
        slot,
        zone: 'hangar', // hangar | takeoff | outer | home | finished
        progress: -1,
        outerIdx: -1,
        homeLane: p.seat,
        homeIdx: -1,
        isTitan: false,
        evenLaunch: false,
        lastPos: null
      }));
    });

    this.turnIdx = 0;
    this.round = 1;
    this.alliances = [];
    this.pendingBombDefenses = [];
    this.pendingCardPlay = null;
    this.activeCardSelection = null;
    this.moveCardRemaining = 0;
    this.moveCardPieceId = null;
    this.lastMoveTrail = null;
    this.pauseState = null;
    this.pendingAdvanceAt = 0;
    this.aiReadyAt = 0;
    this.winnerSeat = null;
    this.rankings = [];

    this.addLog(`【系统】${n}人星际对战已发牌！每人已发放 ${handSize} 张超能力卡，请先记忆手牌并点击「准备好了」`, '#facc15');
    this.phase = 'PREP_READY';
    this.phaseDeadline = null;
    this.sync();
    return { ok: true };
  }

  confirmPrepReady(playerId) {
    if (this.phase !== 'PREP_READY') return { ok: true };
    const p = this.getPlayerById(playerId);
    if (!p) return { error: '玩家不存在' };
    if (!p.prepReady) {
      p.prepReady = true;
      this.addLog(`✅ 【${p.name}】已记住手牌，准备就绪！`, '#34d399');
    }
    const allReady = this.players.every(x => x.prepReady);
    if (allReady) {
      const n = this.players.length;
      const handSize = getInitialHandSize(n);
      this.addLog(`🚀 全员准备就绪，${n}人星际超能力飞行棋正式开战！`, '#38bdf8');
      this.emitEvent('BROADCAST', {
        title: `🚀 ${n} 人星际超能力飞行棋正式开战！`,
        subtitle: `全员准备就绪（每人 ${handSize} 张超能力卡），祝各位指挥官制霸星门！`,
        color: '#38bdf8'
      });
      this.beginTurn(false);
    } else {
      this.sync();
    }
    return { ok: true, allReady };
  }

  // ==================== TURN STATE MACHINE ====================
  isAllied(seatA, seatB) {
    if (seatA === seatB) return true;
    const now = Date.now();
    return this.alliances.some(al =>
      al.expiresAt > now && ((al.a === seatA && al.b === seatB) || (al.a === seatB && al.b === seatA))
    );
  }

  getUsableActiveCards(player) {
    if (this.skillUsedThisTurn) return [];
    const usable = new Set();
    for (const c of player.hand) {
      if (this.canPlayerUseCardNow(player, c.cardId)) usable.add(c.cardId);
    }
    return [...usable];
  }

  canPlayerUseCardNow(player, cardId) {
    const def = CARD_DEFS[cardId];
    if (!def || !def.active) return false;
    const allPieces = this.getAllPieces();
    switch (cardId) {
      case 'move':
        return player.pieces.some(pc => pc.zone === 'takeoff' || pc.zone === 'outer' || pc.zone === 'home');
      case 'wheel':
        return true;
      case 'swap':
        return allPieces.filter(pc => pc.zone === 'outer').length >= 2;
      case 'rewind':
        return allPieces.some(pc => pc.zone !== 'finished' && pc.lastPos !== null);
      case 'titan':
        return player.pieces.some(pc => pc.zone !== 'finished' && !pc.isTitan);
      case 'ally':
        return this.players.length >= 3 && this.players.some(op => op.seat !== player.seat && !this.isAllied(player.seat, op.seat));
      case 'launch':
        return player.pieces.some(pc => pc.zone === 'hangar' && !pc.evenLaunch);
      case 'immune':
        // Active dispel: enemy has active Titan OR any active Alliance exists
        return allPieces.some(pc => pc.isTitan && pc.seat !== player.seat) || this.alliances.length > 0;
      default:
        return false;
    }
  }

  beginTurn(isExtraRoll = false) {
    if (this.phase === 'FINISHED') return;
    const cur = this.getCurrentPlayer();
    if (!cur) return;

    if (!isExtraRoll) {
      this.skillUsedThisTurn = false;
    }
    this.extraRollEarned = false;
    this.pendingSteps = 0;
    this.moveCardRemaining = 0;
    this.moveCardPieceId = null;
    this.activeCardSelection = null;

    // Ask skill card before rolling (only if not extra-roll and player has usable active cards!)
    if (!isExtraRoll && this.getUsableActiveCards(cur).length > 0) {
      this.phase = 'SKILL_ASK';
      this.phaseDeadline = Date.now() + SKILL_ASK_MS;
      this._delayAI(1800); // Natural AI reaction/thinking time before skill decision!
      this.sync();
      return;
    }

    this.enterRollPhase();
  }

  enterRollPhase() {
    const cur = this.getCurrentPlayer();
    if (!cur) return;
    if (cur.wheelCharges > 0) {
      this.phase = 'ROLL_CHOICE';
      this.phaseDeadline = Date.now() + 15000;
    } else {
      this.phase = 'ROLL_WAIT';
      this.phaseDeadline = Date.now() + 20000;
    }
    this._delayAI(1600); // Natural AI thinking pause before rolling dice/wheel!
    this.sync();
  }

  skipSkillAsk(playerId) {
    const cur = this.getCurrentPlayer();
    if (!cur || cur.id !== playerId || this.phase !== 'SKILL_ASK') return;
    this.addLog(`【${cur.name}】本轮放弃使用技能卡`, '#94a3b8');
    this.enterRollPhase();
  }

  beginSkillPick(playerId) {
    const cur = this.getCurrentPlayer();
    if (!cur || cur.id !== playerId || this.phase !== 'SKILL_ASK') return;
    this.phaseDeadline = Date.now() + 25000;
    this.sync();
  }

  // ==================== DICE & QUANTUM WHEEL ====================
  rollDice(playerId) {
    const cur = this.getCurrentPlayer();
    if (!cur || cur.id !== playerId) return { error: '还没轮到你行动' };
    if (this.phase !== 'ROLL_WAIT' && this.phase !== 'ROLL_CHOICE' && this.phase !== 'SKILL_ASK') {
      return { error: '当前阶段不能掷骰子' };
    }
    const val = Math.floor(Math.random() * 6) + 1;
    this.lastDice = val;
    this.lastRollSource = 'dice';
    this.pendingSteps = val;
    if (val === 6) {
      this.extraRollEarned = true;
      cur.stats.sixes++;
    }
    this.addLog(`🎲 【${cur.name}】掷出了 ${val} 点！${val === 6 ? '🔥 奖励连续再掷！' : ''}`, FACTION_META[cur.seat].glow);
    this.emitEvent('DICE_ROLLED', {
      playerId: cur.id,
      playerName: cur.name,
      seat: cur.seat,
      value: val,
      extraRoll: val === 6
    });
    this.afterStepsDetermined(cur, val, false);
    return { ok: true, value: val };
  }

  useQuantumWheel(playerId) {
    const cur = this.getCurrentPlayer();
    if (!cur || cur.id !== playerId) return { error: '还没轮到你行动' };
    if (cur.wheelCharges <= 0) return { error: '你没有可用的转盘次数' };
    if (this.phase !== 'ROLL_CHOICE' && this.phase !== 'ROLL_WAIT' && this.phase !== 'SKILL_ASK') {
      return { error: '当前阶段无法使用转盘' };
    }
    cur.wheelCharges--;
    const sectorIdx = Math.floor(Math.random() * WHEEL_SECTORS.length);
    const sector = WHEEL_SECTORS[sectorIdx];
    this.lastRollSource = 'wheel';
    this.addLog(`🎡 【${cur.name}】使用转盘技能卡！（剩余转盘次数 ${cur.wheelCharges}）`, '#f59e0b');
    this.emitEvent('WHEEL_SPUN', {
      playerId: cur.id,
      playerName: cur.name,
      seat: cur.seat,
      sectorIdx,
      sectorLabel: sector.label,
      value: sector.val
    });

    if (sector.val === 'choose') {
      this.phase = 'WHEEL_CHOOSE';
      this.phaseDeadline = Date.now() + 15000;
      this._delayAI(4600); // Wait for full wheel spin animation before AI picks 1..6!
      this.sync();
    } else {
      this.lastDice = sector.val;
      this.pendingSteps = sector.val;
      this.addLog(`🎡 【${cur.name}】量子转盘停在【${sector.val} 点】！`, '#facc15');
      this.afterStepsDetermined(cur, sector.val, false, 4600);
    }
    return { ok: true, sectorIdx, value: sector.val };
  }

  chooseWheelCustomValue(playerId, val) {
    const cur = this.getCurrentPlayer();
    if (!cur || cur.id !== playerId || this.phase !== 'WHEEL_CHOOSE') return;
    const n = Math.max(1, Math.min(6, Math.round(Number(val) || 6)));
    this.lastDice = n;
    this.pendingSteps = n;
    if (n === 6) this.extraRollEarned = true;
    this.addLog(`🎯 【${cur.name}】通过转盘自选了 ${n} 点！${n === 6 ? '🔥 连掷奖励！' : ''}`, '#facc15');
    this.emitEvent('BROADCAST', {
      title: `🎯 【${cur.name}】转盘自选了 ${n} 点！`,
      subtitle: n === 6 ? '🔥 精准选 6，可起飞并再掷一次！' : `立即选择战机前进 ${n} 步`,
      color: '#facc15',
      img: 'card_wheel'
    });
    this.afterStepsDetermined(cur, n, false, 1600);
  }

  afterStepsDetermined(player, steps, isMoveCard, animHoldMs = 2400) {
    const legal = this.getLegalMoves(player, steps, isMoveCard);
    if (legal.length === 0) {
      this.addLog(`【${player.name}】点数 ${steps} 无可移动棋子，回合结束`, '#94a3b8');
      this.finishTurnStep(animHoldMs);
      return;
    }
    this.phase = 'MOVE_SELECT';
    this.phaseDeadline = Date.now() + 20000;
    this._delayAI(animHoldMs + 400); // Wait for full dice/wheel animation + brief thinking before AI picks piece!
    this.sync();
  }

  // ==================== MOVEMENT & LEGALITY ENGINE ====================
  hasOwnPieceAt(seat, zone, outerIdx, homeLane, homeIdx, excludePieceId) {
    const owner = this.getPlayerBySeat(seat);
    if (!owner) return false;
    return owner.pieces.some(pc => {
      if (pc.id === excludePieceId) return false;
      if (zone === 'takeoff') return pc.zone === 'takeoff';
      if (zone === 'outer') return pc.zone === 'outer' && pc.outerIdx === outerIdx;
      if (zone === 'home') return pc.zone === 'home' && pc.homeLane === homeLane && pc.homeIdx === homeIdx;
      return false;
    });
  }

  simulatePieceMove(piece, rawSteps, isMoveCard = false) {
    const owner = this.getPlayerById(piece.ownerId);
    if (!owner || piece.zone === 'finished') return null;

    // 1. Takeoff from hangar
    if (piece.zone === 'hangar') {
      if (isMoveCard) return null; // Move card applies to on-board pieces
      // Strictly ONLY 6 launches normal pieces (even from Quantum Wheel! >6 CANNOT launch);
      // 出行卡 (evenLaunch) allows 2, 4, or 6!
      const canLaunch = (rawSteps === 6) || (piece.evenLaunch && (rawSteps === 2 || rawSteps === 4 || rawSteps === 6));
      if (!canLaunch) return null;
      // Rolling 6 ALWAYS allows choosing ANY hangar piece to launch onto the takeoff pad!
      return {
        pieceId: piece.id,
        action: 'takeoff',
        finalPos: { zone: 'takeoff', progress: 0, outerIdx: -1, homeLane: piece.seat, homeIdx: -1 },
        waypoints: [{ zone: 'takeoff', progress: 0, outerIdx: -1, homeLane: piece.seat, homeIdx: -1 }],
        jumped: false,
        shortcut: false,
        shortcutCross: null,
        jumpBlocked: false
      };
    }

    // 2. Effective steps (Titan 2x before entering final 6 tiles, except Move Card which uses exact 11 steps!)
    const isBeforeFinal6 = (piece.zone === 'takeoff' || piece.zone === 'outer');
    let steps = rawSteps;
    if (piece.isTitan && isBeforeFinal6 && !isMoveCard) {
      steps = rawSteps * 2;
    }

    // 3. Step-by-step walk
    const entryProgress = owner.portalConverted && piece.progress <= 37 ? 37 : 50;
    const targetHomeLane = (entryProgress === 37) ? PREV_FACTION[piece.seat] : piece.seat;

    let zone = piece.zone;
    let progress = piece.progress;
    let homeLane = piece.homeLane || piece.seat;
    let homeIdx = piece.homeIdx;
    let dir = 1; // +1 forward, -1 bounceback in home lane

    for (let s = 0; s < steps; s++) {
      if (zone === 'takeoff') {
        zone = 'outer';
        progress = 1;
      } else if (zone === 'outer') {
        if (progress === entryProgress) {
          zone = 'home';
          homeLane = targetHomeLane;
          homeIdx = 0;
        } else {
          progress += 1;
        }
      } else if (zone === 'home') {
        homeIdx += dir;
        if (homeIdx === 5) {
          if (s === steps - 1) {
            zone = 'finished';
            progress = 56;
          } else {
            // Reached finish with leftover steps -> reverse direction so the NEXT step bounces 5 -> 4 (exact 1-for-1!)
            dir = -1;
          }
        } else if (homeIdx === 0 && dir === -1 && s < steps - 1) {
          // Reached start of home lane while bouncing back -> reverse forward so next step goes 0 -> 1
          dir = 1;
        }
      }
    }

    const computeOuter = (prog) => ((FIRST_OUTER_IDX[piece.seat] + prog - 1) % 52 + 52) % 52;
    let outerIdx = (zone === 'outer') ? computeOuter(progress) : -1;
    const waypoints = [{ zone, progress, outerIdx, homeLane, homeIdx }];
    let jumped = false;
    let shortcut = false;
    let shortcutCross = null;
    let jumpBlocked = false;

    // 4. Same-color jump (+4) & Flying Shortcut (18 -> 30 -> +4 to 34) on outer track!
    if (zone === 'outer' && progress >= 1 && progress < entryProgress) {
      const tileCol = getTileColor(outerIdx);
      if (tileCol === piece.seat) {
        if (progress === 18 && entryProgress > 30) {
          // Direct Flying Shortcut 18 -> 30, then classic +4 jump 30 -> 34!
          progress = 30;
          outerIdx = computeOuter(progress);
          shortcut = true;
          shortcutCross = SHORTCUT_CROSS_HOME[piece.seat];
          waypoints.push({ zone, progress, outerIdx, homeLane, homeIdx });
          if (progress + 4 <= entryProgress) {
            const candProg = progress + 4;
            const candOuter = computeOuter(candProg);
            if (!this.hasOwnPieceAt(piece.seat, 'outer', candOuter, null, -1, piece.id)) {
              progress = candProg;
              outerIdx = candOuter;
              jumped = true;
              waypoints.push({ zone, progress, outerIdx, homeLane, homeIdx });
            } else {
              jumpBlocked = true;
            }
          }
        } else if (progress === 14 && entryProgress > 30) {
          // Classic double chain: +4 jump 14 -> 18 -> fly shortcut 18 -> 30!
          const midOuter = computeOuter(18);
          waypoints.push({ zone, progress: 18, outerIdx: midOuter, homeLane, homeIdx });
          progress = 30;
          outerIdx = computeOuter(progress);
          jumped = true;
          shortcut = true;
          shortcutCross = SHORTCUT_CROSS_HOME[piece.seat];
          waypoints.push({ zone, progress, outerIdx, homeLane, homeIdx });
        } else if (progress + 4 <= entryProgress) {
          // Standard +4 same-color jump (avoid self-stacking!)
          const candProg = progress + 4;
          const candOuter = computeOuter(candProg);
          if (!this.hasOwnPieceAt(piece.seat, 'outer', candOuter, null, -1, piece.id)) {
            progress = candProg;
            outerIdx = candOuter;
            jumped = true;
            waypoints.push({ zone, progress, outerIdx, homeLane, homeIdx });
          } else {
            jumpBlocked = true;
          }
        }
      }
    }

    // 5. Enforce rule: 己方不允许叠机 (cannot land on own piece!)
    if (zone !== 'finished') {
      if (this.hasOwnPieceAt(piece.seat, zone, outerIdx, homeLane, homeIdx, piece.id)) {
        return null;
      }
    }

    return {
      pieceId: piece.id,
      action: 'move',
      effectiveSteps: steps,
      finalPos: { zone, progress, outerIdx, homeLane, homeIdx },
      waypoints,
      jumped,
      shortcut,
      shortcutCross,
      jumpBlocked
    };
  }

  getLegalMoves(player, steps, isMoveCard = false) {
    const moves = [];
    for (const pc of player.pieces) {
      const sim = this.simulatePieceMove(pc, steps, isMoveCard);
      if (sim) moves.push(sim);
    }
    return moves;
  }

  executeMove(playerId, pieceId, isMoveCard = false, customSteps = null) {
    const cur = this.getCurrentPlayer();
    if (!cur || cur.id !== playerId) return { error: '还没轮到你行动' };
    if (!isMoveCard && this.phase !== 'MOVE_SELECT') return { error: '当前不能移动棋子' };

    const piece = cur.pieces.find(pc => pc.id === pieceId);
    if (!piece) return { error: '无效棋子' };
    const steps = isMoveCard ? customSteps : this.pendingSteps;
    const sim = this.simulatePieceMove(piece, steps, isMoveCard);
    if (!sim) return { error: '该棋子无法执行此步数（可能触发己方不可叠机或未达起飞条件）' };

    // Save previous position for 时光倒流卡
    const prevPos = clonePosition(piece);
    piece.lastPos = prevPos;

    // Apply destination + record visible multi-hop trail for client animation & SFX
    Object.assign(piece, sim.finalPos);
    this.lastMoveTrail = {
      seq: ++this.eventSeq,
      pieceId: piece.id,
      seat: piece.seat,
      slot: piece.slot,
      playerName: cur.name,
      action: sim.action,
      jumped: Boolean(sim.jumped),
      shortcut: Boolean(sim.shortcut),
      finished: piece.zone === 'finished',
      waypoints: [prevPos, ...(sim.waypoints || [sim.finalPos])]
    };

    let extraNotes = [];
    if (sim.action === 'takeoff') extraNotes.push('弹射起飞');
    if (sim.jumped) extraNotes.push('同色跳格+4');
    if (sim.shortcut) extraNotes.push('飞跃直飞航线');
    if (sim.jumpBlocked) extraNotes.push('前方同色格有己机停留');
    if (piece.zone === 'finished') extraNotes.push('🏁 抵达星门终点！');

    this.addLog(`✈️ 【${cur.name}】${sim.action === 'takeoff' ? '起飞' : `移动 ${sim.effectiveSteps || steps} 格`}${extraNotes.length ? '（' + extraNotes.join(' · ') + '）' : ''}`, FACTION_META[cur.seat].glow);

    // Check bombing (NOT allowed during Move Card, NOT allowed in shared home lane, NOT against Titan or Allied!)
    if (!isMoveCard && piece.zone !== 'finished') {
      const victims = [];
      // 1) Destination outer tile bombing
      if (piece.zone === 'outer') {
        for (const other of this.getAllPieces()) {
          if (other.seat === piece.seat) continue;
          if (other.zone === 'outer' && other.outerIdx === piece.outerIdx) {
            victims.push(other);
          }
        }
      }
      // 2) Flying shortcut crosses enemy home lane tile #2
      if (sim.shortcut && sim.shortcutCross) {
        for (const other of this.getAllPieces()) {
          if (other.seat === piece.seat) continue;
          if (other.zone === 'home' && other.homeLane === sim.shortcutCross.lane && other.homeIdx === sim.shortcutCross.homeIdx) {
            victims.push(other);
          }
        }
      }

      for (const v of victims) {
        this.attemptBomb(cur, piece, prevPos, v);
      }
    }

    // Check 终点转换卡 auto-trigger & Piece Finish Broadcast!
    if (piece.zone === 'finished') {
      const finCount = cur.pieces.filter(x => x.zone === 'finished').length;
      let portalTriggered = false;
      if (finCount === 2 && !cur.portalConverted) {
        const portalIdx = cur.hand.findIndex(c => c.cardId === 'portal');
        if (portalIdx !== -1) {
          cur.hand.splice(portalIdx, 1);
          cur.portalConverted = true;
          cur.stats.skillsUsed++;
          portalTriggered = true;
          const prevFac = FACTION_META[PREV_FACTION[cur.seat]].cn;
          this.addLog(`🌌 【自动触发】${cur.name} 已有 2 子到达终点，自动发动【终点转换卡】！剩余棋子终点改道至【${prevFac}】终点！`, '#818cf8');
          this.emitEvent('BROADCAST', {
            title: `🌌 【${cur.name}】第 2 架战机抵达终点，自动触发终点转换卡！`,
            subtitle: `剩余战机终点提前至【${prevFac}】终点入口，进入终点 6 格后双方共存免炸！`,
            color: '#818cf8',
            img: 'card_portal'
          });
        }
      }

      // Check Victory (all 4 pieces finished!)
      if (finCount >= 4) {
        this.declareWinner(cur);
        return { ok: true };
      }

      // Announce 1st / 2nd / 3rd finished piece aloud + top broadcast!
      if (!portalTriggered) {
        this.emitEvent('BROADCAST', {
          title: `🏁 恭喜【${cur.name}】第 ${finCount} 架战机抵达终点！`,
          subtitle: `当前进度 ${finCount}/4，距离星门制霸更进一步！`,
          color: '#facc15'
        });
      }
    }

    if (!isMoveCard) {
      const holdMs = (sim.shortcut || sim.jumped) ? 2100 : 1500;
      this.finishTurnStep(holdMs);
    }
    return { ok: true, sim };
  }

  // ==================== SEGMENTED 11-STEP MOVE CARD EXECUTION (ANY OWN ON-BOARD PIECES!) ====================
  getMoveCardLegalMap(player) {
    if (this.phase !== 'MOVE_CARD_STEP' || this.moveCardRemaining <= 0) return {};
    const map = {};
    for (const pc of player.pieces) {
      if (pc.zone === 'hangar' || pc.zone === 'finished') continue;
      const legal = [];
      for (let s = 1; s <= this.moveCardRemaining; s++) {
        if (this.simulatePieceMove(pc, s, true)) legal.push(s);
      }
      if (legal.length > 0) map[pc.id] = legal;
    }
    return map;
  }

  getMoveCardLegalSteps(player, pieceId = null) {
    const map = this.getMoveCardLegalMap(player);
    const pid = pieceId || this.moveCardPieceId;
    if (pid && map[pid]) return map[pid];
    const firstKey = Object.keys(map)[0];
    return firstKey ? map[firstKey] : [];
  }

  executeMoveCardSegment(playerId, rawSteps, pieceId = null) {
    const cur = this.getCurrentPlayer();
    if (!cur || cur.id !== playerId) return { error: '还没轮到你行动' };
    if (this.phase !== 'MOVE_CARD_STEP' || this.moveCardRemaining <= 0) return { error: '当前不在移动卡分段行进阶段' };

    const steps = Math.round(Number(rawSteps));
    if (!Number.isInteger(steps) || steps < 1 || steps > this.moveCardRemaining) {
      return { error: `分段步数必须在 1~${this.moveCardRemaining} 之间` };
    }

    const chosenId = pieceId || this.moveCardPieceId;
    let piece = cur.pieces.find(x => x.id === chosenId && x.zone !== 'hangar' && x.zone !== 'finished');
    if (!piece) {
      piece = cur.pieces.find(x => x.zone !== 'hangar' && x.zone !== 'finished');
    }
    if (!piece) {
      this.moveCardRemaining = 0;
      this.moveCardPieceId = null;
      this.finishTurnStep(1400);
      return { ok: true };
    }

    this.moveCardPieceId = piece.id;
    const res = this.executeMove(playerId, piece.id, true, steps);
    if (res.error) return res;
    if (this.phase === 'FINISHED') return { ok: true };

    this.moveCardRemaining -= steps;

    // Check remaining legal moves across ALL own on-board pieces!
    const nextMap = this.getMoveCardLegalMap(cur);
    const nextKeys = Object.keys(nextMap);
    if (this.moveCardRemaining <= 0 || nextKeys.length === 0) {
      this.addLog(`✅ 【${cur.name}】移动卡 11 步全部支配完毕！`, '#38bdf8');
      this.moveCardRemaining = 0;
      this.moveCardPieceId = null;
      this.finishTurnStep(1500);
      return { ok: true, remaining: 0 };
    }

    // If current piece reached Finish (or has no legal move), auto-switch focus to another own on-board piece!
    if (!nextMap[this.moveCardPieceId]) {
      this.moveCardPieceId = nextKeys[0];
    }

    this.addLog(`⚡ 【${cur.name}】移动卡剩余 ${this.moveCardRemaining} 步，可继续分段或切换其他己方战机！`, '#7dd3fc');
    this._delayAI(1500);
    this.sync();
    return { ok: true, remaining: this.moveCardRemaining };
  }

  attemptBomb(attackerPlayer, attackerPiece, attackerPrevPos, victimPiece) {
    const victimPlayer = this.getPlayerById(victimPiece.ownerId);
    if (!victimPlayer) return;

    // Immunity checks: Titan or Alliance
    if (victimPiece.isTitan) {
      this.addLog(`🛡️ 【${victimPlayer.name}】的黄金替身无畏舰无敌免疫了【${attackerPlayer.name}】的轰炸！`, '#facc15');
      this.emitEvent('BROADCAST', {
        title: `🛡️ 替身无敌免疫轰炸！`,
        subtitle: `【${victimPlayer.name}】的黄金替身战舰毫发无伤，双方和平共存！`,
        color: '#facc15',
        img: 'card_titan'
      });
      return;
    }
    if (this.isAllied(attackerPlayer.seat, victimPlayer.seat)) {
      this.addLog(`🤝 【${attackerPlayer.name}】与【${victimPlayer.name}】处于结盟状态，和平共存未轰炸`, '#34d399');
      return;
    }

    // Perform bomb: send victim back to hangar (saving lastPos so 时光倒流卡 can revive it!)
    const victimPreBombPos = clonePosition(victimPiece);
    victimPiece.lastPos = victimPreBombPos;
    victimPiece.zone = 'hangar';
    victimPiece.progress = -1;
    victimPiece.outerIdx = -1;
    victimPiece.homeIdx = -1;
    attackerPlayer.stats.bombs++;

    this.addLog(`💥 【${attackerPlayer.name}】轰炸击落了【${victimPlayer.name}】的战机！`, '#fb7185');
    this.emitEvent('BOMB_HIT', {
      attackerName: attackerPlayer.name,
      victimName: victimPlayer.name,
      attackerSeat: attackerPlayer.seat,
      victimSeat: victimPlayer.seat
    });

    // SECRET 5-SECOND PRIVATE RESPONSE WINDOW (ONLY VISIBLE TO VICTIM!)
    const hasReflect = victimPlayer.hand.some(c => c.cardId === 'reflect');
    const hasImmune = victimPlayer.hand.some(c => c.cardId === 'immune');
    if (hasReflect || hasImmune) {
      const defRec = {
        id: `bd_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        victimId: victimPlayer.id,
        attackerId: attackerPlayer.id,
        attackerName: attackerPlayer.name,
        victimPieceId: victimPiece.id,
        attackerPieceId: attackerPiece.id,
        victimPreBombPos,
        attackerPrevPos,
        hasReflect,
        hasImmune,
        expiresAt: Date.now() + BOMB_DEFENSE_MS
      };
      this.pendingBombDefenses.push(defRec);
      // Notice: We DO NOT pause the game! Next turn proceeds normally so others don't know victim has a card!
    }
  }

  respondPrivateBombDefense(playerId, defenseId, choice) {
    // choice: 'reflect' | 'immune' | 'skip'
    const idx = this.pendingBombDefenses.findIndex(d => d.id === defenseId && d.victimId === playerId);
    if (idx === -1) return { error: '响应已超时或失效' };
    const rec = this.pendingBombDefenses[idx];
    this.pendingBombDefenses.splice(idx, 1);

    if (choice === 'skip' || Date.now() > rec.expiresAt) {
      this.sync();
      return { ok: true };
    }

    const victim = this.getPlayerById(rec.victimId);
    const attacker = this.getPlayerById(rec.attackerId);
    const victimPiece = this.getPieceById(rec.victimPieceId);
    const attackerPiece = this.getPieceById(rec.attackerPieceId);
    if (!victim || !attacker || !victimPiece || !attackerPiece) return { error: '状态异常' };

    const cardId = choice === 'reflect' ? 'reflect' : 'immune';
    const cardIdx = victim.hand.findIndex(c => c.cardId === cardId);
    if (cardIdx === -1) return { error: '手牌中没有该响应卡' };
    victim.hand.splice(cardIdx, 1);
    victim.stats.skillsUsed++;

    // Restore victim's piece to pre-bomb position!
    Object.assign(victimPiece, rec.victimPreBombPos);

    let title, subtitle, color, img;
    if (choice === 'reflect') {
      // Reflect bomb back onto attacker (unless attacker is Titan!)
      if (attackerPiece.isTitan) {
        title = `⚡ 游戏暂停！【${victim.name}】发动【反弹卡】！`;
        subtitle = `保住己方战机，但【${attacker.name}】的黄金替身无畏舰无敌免疫反炸！`;
      } else {
        attackerPiece.lastPos = clonePosition(attackerPiece);
        attackerPiece.zone = 'hangar';
        attackerPiece.progress = -1;
        attackerPiece.outerIdx = -1;
        attackerPiece.homeIdx = -1;
        victim.stats.bombs++;
        title = `⚡ 游戏暂停！【${victim.name}】发动【反弹卡】！`;
        subtitle = `轰炸已完全反弹作用于【${attacker.name}】，攻击者战机被反炸回基地！`;
      }
      color = '#fb7185'; img = 'card_reflect';
    } else {
      title = `🛡️ 游戏暂停！【${victim.name}】发动【免疫卡】！`;
      subtitle = `成功免疫了【${attacker.name}】的本次轰炸攻击，战机安然无恙！`;
      color = '#60a5fa'; img = 'card_immune';
    }

    this.addLog(`${title} ${subtitle}`, color);

    // SUDDEN GLOBAL TACTICAL PAUSE (2.8 seconds) then auto-resume seamlessly!
    const resumePhase = this.phase === 'PAUSED_VFX' && this.pauseState ? this.pauseState.resumePhase : this.phase;
    this.pauseState = {
      resumePhase,
      resumeAt: Date.now() + 2800,
      title, subtitle, color, img
    };
    this.phase = 'PAUSED_VFX';
    this.emitEvent('TACTICAL_PAUSE', { title, subtitle, color, img });
    this.sync();
    return { ok: true };
  }

  finishTurnStep(holdMs = 1500) {
    if (this.phase === 'FINISHED') return;
    if (this.pacing && holdMs > 0) {
      // Strictly wait for current player's dice/move animation & voice to finish before passing turn!
      this.phase = 'TURN_HOLD';
      this.phaseDeadline = null;
      this.pendingAdvanceAt = Date.now() + holdMs;
      this.sync();
      return;
    }
    this._completeTurnStep();
  }

  _completeTurnStep() {
    if (this.phase === 'FINISHED') return;
    this.pendingAdvanceAt = 0;
    if (this.extraRollEarned) {
      this.beginTurn(true);
      return;
    }
    this.turnIdx = (this.turnIdx + 1) % this.players.length;
    if (this.turnIdx === 0) this.round++;
    this.beginTurn(false);
  }

  declareWinner(winner) {
    this.phase = 'FINISHED';
    this.winnerSeat = winner.seat;
    this.rankings = this.players.slice().sort((a, b) => {
      const fa = a.pieces.filter(x => x.zone === 'finished').length;
      const fb = b.pieces.filter(x => x.zone === 'finished').length;
      if (fb !== fa) return fb - fa;
      return b.stats.bombs - a.stats.bombs;
    }).map((p, idx) => ({
      rank: idx + 1,
      seat: p.seat,
      name: p.name,
      avatar: p.avatar,
      finished: p.pieces.filter(x => x.zone === 'finished').length,
      bombs: p.stats.bombs,
      skillsUsed: p.stats.skillsUsed
    }));
    this.addLog(`🏆 恭喜【${winner.name}】4 架战机全部抵达星门终点，赢得本局胜利！`, '#facc15');
    this.emitEvent('BROADCAST', {
      title: `🏆 恭喜【${winner.name}】赢得星际超能力飞行棋冠军！`,
      subtitle: '4 架王牌战机全部进驻星门终点！',
      color: '#facc15'
    });
    this.sync();
  }

  // ==================== SUPERPOWER CARD PLAY + GLOBAL 5s IMMUNE SPEED RACE ====================
  playActiveCard(playerId, cardUid, params = {}) {
    const cur = this.getCurrentPlayer();
    if (!cur || cur.id !== playerId) return { error: '还没轮到你行动' };
    if (this.phase !== 'SKILL_ASK' && this.phase !== 'ROLL_WAIT' && this.phase !== 'ROLL_CHOICE') {
      return { error: '当前阶段无法打出主动技能卡' };
    }
    if (this.skillUsedThisTurn) return { error: '本回合已使用过主动超能力卡' };

    const cIdx = cur.hand.findIndex(c => c.uid === cardUid || c.cardId === cardUid);
    if (cIdx === -1) return { error: '你没有这张技能卡' };
    const cardObj = cur.hand[cIdx];
    const cardId = cardObj.cardId;
    if (!this.canPlayerUseCardNow(cur, cardId)) return { error: '当前场上不满足该技能卡使用条件' };

    // Validate parameters strictly on server before opening global 5s immune window!
    const valid = this.validateCardParams(cur, cardId, params);
    if (valid.error) return valid;

    // Consume card immediately & mark skill used this turn
    cur.hand.splice(cIdx, 1);
    cur.stats.skillsUsed++;
    this.skillUsedThisTurn = true;

    const def = CARD_DEFS[cardId];
    this.addLog(`⚡ 【${cur.name}】打出了【${def.name}】！进入 5 秒全局免疫手速抢答窗...`, def.color);
    this.emitEvent('BROADCAST', {
      title: `⚡ 【${cur.name}】发动【${def.name}】！`,
      subtitle: '全局 5 秒免疫手速响应窗开启（仅限 1 人抢先使用免疫卡）',
      color: def.color,
      img: def.img
    });

    // Enter Global 5-second Immune Speed-Race Window!
    this.pendingCardPlay = {
      id: `play_${Date.now()}`,
      playerId: cur.id,
      playerName: cur.name,
      seat: cur.seat,
      cardId,
      cardName: def.name,
      params,
      immuneStack: [], // [{ playerId, playerName, seat }]
      expiresAt: Date.now() + IMMUNE_WINDOW_MS
    };
    this.phase = 'IMMUNE_WINDOW';
    this.phaseDeadline = this.pendingCardPlay.expiresAt;
    this._delayAI(1400); // AI waits at least 1.4s before reacting to immune window!
    this.sync();
    return { ok: true };
  }

  validateCardParams(player, cardId, params) {
    switch (cardId) {
      case 'move': {
        let anyLegal = false;
        for (const pc of player.pieces) {
          if (pc.zone === 'hangar' || pc.zone === 'finished') continue;
          for (let s = 1; s <= 11; s++) {
            if (this.simulatePieceMove(pc, s, true)) { anyLegal = true; break; }
          }
          if (anyLegal) break;
        }
        if (!anyLegal) return { error: '你场上目前没有可移动的战机' };
        return { ok: true };
      }
      case 'wheel':
        return { ok: true };
      case 'swap': {
        const p1 = this.getPieceById(params.pieceId1);
        const p2 = this.getPieceById(params.pieceId2);
        if (!p1 || !p2 || p1.id === p2.id) return { error: '请选择 2 颗不同的棋子' };
        if (p1.zone !== 'outer' || p2.zone !== 'outer') return { error: '替换卡仅限主赛道（外圈）上的棋子，基地与终点安全区禁换！' };
        return { ok: true };
      }
      case 'rewind': {
        const ids = Array.isArray(params.pieceIds) ? [...new Set(params.pieceIds)] : [];
        if (ids.length < 1 || ids.length > 3) return { error: '请选择 1~3 颗棋子' };
        for (const id of ids) {
          const pc = this.getPieceById(id);
          if (!pc || pc.zone === 'finished' || !pc.lastPos) return { error: '所选棋子已到终点或尚无上次位置记录' };
        }
        return { ok: true };
      }
      case 'titan': {
        const pc = player.pieces.find(x => x.id === params.pieceId);
        if (!pc || pc.zone === 'finished' || pc.isTitan) return { error: '请选择己方 1 颗非替身且未到达终点的棋子' };
        return { ok: true };
      }
      case 'ally': {
        if (this.players.length < 3) return { error: '2人局不可结盟' };
        const target = this.getPlayerBySeat(params.targetSeat);
        if (!target || target.seat === player.seat) return { error: '请选择 1 名对手结盟' };
        if (this.isAllied(player.seat, target.seat)) return { error: '你们已经结盟了' };
        return { ok: true };
      }
      case 'launch': {
        const pc = player.pieces.find(x => x.id === params.pieceId);
        if (!pc || pc.zone !== 'hangar' || pc.evenLaunch) return { error: '请选择停机坪内 1 颗未绑定的己方棋子' };
        return { ok: true };
      }
      case 'immune': {
        // Active dispel: either targetPieceId (Titan) or targetAllianceId
        if (params.dispelType === 'titan') {
          const pc = this.getPieceById(params.targetPieceId);
          if (!pc || !pc.isTitan) return { error: '请选择场上 1 颗处于替身状态的战机' };
          return { ok: true };
        }
        if (params.dispelType === 'ally') {
          const al = this.alliances.find(x => x.id === params.targetAllianceId);
          if (!al) return { error: '请选择 1 组正在生效的结盟状态' };
          return { ok: true };
        }
        return { error: '请选择要驱散的替身或结盟目标' };
      }
      default:
        return { error: '该卡不可主动打出' };
    }
  }

  // Global 5s Speed-Race Immune Click (first click per layer wins, supports Immune-counters-Immune chain!)
  claimGlobalImmune(playerId) {
    if (this.phase !== 'IMMUNE_WINDOW' || !this.pendingCardPlay) return { error: '当前不在免疫响应窗' };
    const p = this.getPlayerById(playerId);
    if (!p) return { error: '玩家不存在' };

    // Prevent the caster of the top-most stack item from immuning their own card directly
    const stack = this.pendingCardPlay.immuneStack;
    const topCasterId = stack.length === 0 ? this.pendingCardPlay.playerId : stack[stack.length - 1].playerId;
    if (p.id === topCasterId) return { error: '不能对自己刚打出的卡使用免疫' };

    const cIdx = p.hand.findIndex(c => c.cardId === 'immune');
    if (cIdx === -1) return { error: '你手牌中没有免疫卡' };

    // First-click atomic claim!
    p.hand.splice(cIdx, 1);
    p.stats.skillsUsed++;
    stack.push({ playerId: p.id, playerName: p.name, seat: p.seat });

    // Open fresh 5s window for next layer of "免疫抵消免疫"套娃!
    this.pendingCardPlay.expiresAt = Date.now() + IMMUNE_WINDOW_MS;
    this.phaseDeadline = this.pendingCardPlay.expiresAt;

    const negated = stack.length % 2 === 1;
    const title = stack.length === 1
      ? `🛡️ 【${p.name}】抢先发动【免疫卡】！`
      : `🔁 套娃反制！【${p.name}】发动第 ${stack.length} 张【免疫卡】！`;
    const subtitle = negated
      ? `【${this.pendingCardPlay.cardName}】当前被抵消！其他玩家有 5 秒可再出免疫卡套娃`
      : `抵消了上一张免疫卡！【${this.pendingCardPlay.cardName}】恢复生效！（5秒套娃窗）`;

    this.addLog(`${title} ${subtitle}`, '#60a5fa');
    this.emitEvent('BROADCAST', { title, subtitle, color: '#60a5fa', img: 'card_immune' });
    this.sync();
    return { ok: true };
  }

  resolveImmuneWindow() {
    if (this.phase !== 'IMMUNE_WINDOW' || !this.pendingCardPlay) return;
    const play = this.pendingCardPlay;
    this.pendingCardPlay = null;

    const stackLen = play.immuneStack.length;
    if (stackLen === 0) {
      this.addLog(`📢 本轮没有人使用免疫卡，【${play.cardName}】立即生效！`, '#94a3b8');
      this.emitEvent('BROADCAST', {
        title: `📢 本轮没有人使用免疫卡`,
        subtitle: `【${play.playerName}】的【${play.cardName}】立即生效！`,
        color: CARD_DEFS[play.cardId].color,
        img: CARD_DEFS[play.cardId].img
      });
    } else if (stackLen % 2 === 1) {
      // Odd number of Immunes -> Card is NEGATED!
      this.addLog(`❌ 【${play.playerName}】打出的【${play.cardName}】已被【免疫卡】彻底失效！`, '#60a5fa');
      this.emitEvent('BROADCAST', {
        title: `🛡️ 【${play.cardName}】已彻底失效！`,
        subtitle: `免疫抵消结算完毕，【${play.playerName}】进入掷骰阶段`,
        color: '#60a5fa',
        img: 'card_immune'
      });
      this.enterRollPhase();
      return;
    }

    // Execute the card effect!
    this.executeCardEffect(play);
  }

  executeCardEffect(play) {
    const actor = this.getPlayerById(play.playerId);
    const { cardId, params } = play;

    if (cardId === 'move') {
      // Enter segmented 11-step MOVE_CARD_STEP phase (any own on-board pieces, split freely until 11 spent, NO bombing!)
      this.phase = 'MOVE_CARD_STEP';
      this.moveCardRemaining = 11;
      const defaultPc = (params.pieceId && actor.pieces.find(x => x.id === params.pieceId && x.zone !== 'hangar' && x.zone !== 'finished'))
        || actor.pieces.find(x => x.zone !== 'hangar' && x.zone !== 'finished');
      this.moveCardPieceId = defaultPc ? defaultPc.id : null;
      this.phaseDeadline = null;
      this.addLog(`⚡ 【${actor.name}】的【移动卡】生效！共 11 步可分段分配给己方任意场上战机（全程免炸）！`, '#38bdf8');
      this.emitEvent('BROADCAST', {
        title: `⚡ 【${actor.name}】开启 11 步分段移动！`,
        subtitle: '可分段并随时切换己方不同战机，须走完 11 步（全程免炸）',
        color: '#38bdf8',
        img: 'card_move'
      });
      this._delayAI(1800);
      this.sync();
      return;
    }

    if (cardId === 'wheel') {
      actor.wheelCharges += 2;
      this.addLog(`🎡 【${actor.name}】激活【转盘卡】，获得 2 次量子转盘机会（分两回合随时使用）！`, '#f59e0b');
      this.emitEvent('BROADCAST', {
        title: `🎡 【${actor.name}】激活【转盘卡】×2次！`,
        subtitle: '现在即可选择使用转盘，或留待后续回合使用！',
        color: '#f59e0b',
        img: 'card_wheel'
      });
      this.enterRollPhase();
      return;
    }

    if (cardId === 'swap') {
      const p1 = this.getPieceById(params.pieceId1);
      const p2 = this.getPieceById(params.pieceId2);
      if (p1 && p2 && p1.zone === 'outer' && p2.zone === 'outer') {
        const pos1 = clonePosition(p1), pos2 = clonePosition(p2);
        p1.lastPos = pos1; p2.lastPos = pos2;
        // Recompute progress relative to each piece's own faction start (wrap >50 safely so jumps & home entry never break!)
        p1.outerIdx = pos2.outerIdx;
        let pr1 = ((pos2.outerIdx - FIRST_OUTER_IDX[p1.seat] + 52) % 52) + 1;
        if (pr1 > 50) pr1 -= 52;
        p1.progress = pr1;
        p2.outerIdx = pos1.outerIdx;
        let pr2 = ((pos1.outerIdx - FIRST_OUTER_IDX[p2.seat] + 52) % 52) + 1;
        if (pr2 > 50) pr2 -= 52;
        p2.progress = pr2;
        const n1 = this.getPlayerById(p1.ownerId)?.name || p1.seat;
        const n2 = this.getPlayerById(p2.ownerId)?.name || p2.seat;
        this.addLog(`🌀 【${actor.name}】发动【替换卡】，瞬间互换了【${n1}】与【${n2}】的战机位置！`, '#c084fc');
        this.emitEvent('BROADCAST', {
          title: `🌀 空间折跃！【${actor.name}】互换了两架战机！`,
          subtitle: `【${n1}】与【${n2}】的外圈战机已完成位置交换！`,
          color: '#c084fc',
          img: 'card_swap'
        });
      }
      this.enterRollPhase();
      return;
    }

    if (cardId === 'rewind') {
      const names = [];
      for (const pid of (params.pieceIds || []).slice(0, 3)) {
        const pc = this.getPieceById(pid);
        if (pc && pc.zone !== 'finished' && pc.lastPos) {
          const wasHangar = pc.zone === 'hangar';
          const prev = clonePosition(pc);
          Object.assign(pc, pc.lastPos);
          pc.lastPos = prev;
          const ownName = this.getPlayerById(pc.ownerId)?.name || pc.seat;
          names.push(wasHangar ? `${ownName}(复活)` : ownName);
        }
      }
      this.addLog(`⏳ 【${actor.name}】发动【时光倒流卡】，${names.join('、')} 回到上次位置！`, '#2dd4bf');
      this.emitEvent('BROADCAST', {
        title: `⏳ 时光倒流！【${actor.name}】回溯了 ${names.length} 颗战机！`,
        subtitle: `受影响战机：${names.join('、')}（和平共存不触发轰炸）`,
        color: '#2dd4bf',
        img: 'card_rewind'
      });
      this.enterRollPhase();
      return;
    }

    if (cardId === 'titan') {
      const pc = actor.pieces.find(x => x.id === params.pieceId);
      if (pc) {
        pc.isTitan = true;
        this.addLog(`👑 【${actor.name}】发动【替身卡】，${pc.slot + 1}号战机永久化身无敌黄金无畏舰（1格当2格走）！`, '#facc15');
        this.emitEvent('BROADCAST', {
          title: `👑 黄金无畏舰降临！【${actor.name}】发动【替身卡】！`,
          subtitle: '该战机永久无敌免疫轰炸，终点 6 格前步数全部翻倍！',
          color: '#facc15',
          img: 'card_titan'
        });
      }
      this.enterRollPhase();
      return;
    }

    if (cardId === 'ally') {
      const target = this.getPlayerBySeat(params.targetSeat);
      if (target) {
        this.alliances.push({
          id: `al_${Date.now()}`,
          a: actor.seat,
          b: target.seat,
          nameA: actor.name,
          nameB: target.name,
          expiresAt: Date.now() + ALLIANCE_DURATION_MS
        });
        this.addLog(`🤝 【${actor.name}】与【${target.name}】结盟生效！15 分钟内双方互不轰炸！`, '#34d399');
        this.emitEvent('BROADCAST', {
          title: `🤝 结盟成立！【${actor.name}】×【${target.name}】`,
          subtitle: '生效 15 分钟！期间双方所有战机相遇互不轰炸，到期公开失效！',
          color: '#34d399',
          img: 'card_ally'
        });
      }
      this.enterRollPhase();
      return;
    }

    if (cardId === 'launch') {
      const pc = actor.pieces.find(x => x.id === params.pieceId);
      if (pc) {
        pc.evenLaunch = true;
        this.addLog(`🚀 【${actor.name}】发动【出行卡】，${pc.slot + 1}号战机永久获得偶数起飞能力！`, '#22d3ee');
        this.emitEvent('BROADCAST', {
          title: `🚀 偶数出行绑定！【${actor.name}】发动【出行卡】`,
          subtitle: `${pc.slot + 1} 号战机此后掷出 2/4/6 均可起飞（被炸回基地仍保留）！`,
          color: '#22d3ee',
          img: 'card_launch'
        });
      }
      this.enterRollPhase();
      return;
    }

    if (cardId === 'immune') {
      // Active Dispel!
      if (params.dispelType === 'titan') {
        const pc = this.getPieceById(params.targetPieceId);
        if (pc && pc.isTitan) {
          pc.isTitan = false;
          const own = this.getPlayerById(pc.ownerId)?.name || pc.seat;
          this.addLog(`🛡️ 【${actor.name}】主动使用【免疫卡】，拆掉了【${own}】战机的【替身】无敌状态！`, '#60a5fa');
          this.emitEvent('BROADCAST', {
            title: `🛡️ 主动驱散！【${actor.name}】拆除了【${own}】的替身！`,
            subtitle: '该黄金无畏舰已变回普通战机，失去无敌与双倍速！',
            color: '#60a5fa',
            img: 'card_immune'
          });
        }
      } else if (params.dispelType === 'ally') {
        const idx = this.alliances.findIndex(a => a.id === params.targetAllianceId);
        if (idx !== -1) {
          const al = this.alliances.splice(idx, 1)[0];
          this.addLog(`🛡️ 【${actor.name}】主动使用【免疫卡】，强行拆散了【${al.nameA}】与【${al.nameB}】的结盟！`, '#60a5fa');
          this.emitEvent('BROADCAST', {
            title: `🛡️ 结盟被拆散！【${actor.name}】主动驱散结盟！`,
            subtitle: `【${al.nameA}】与【${al.nameB}】结盟立即失效！`,
            color: '#60a5fa',
            img: 'card_immune'
          });
        }
      }
      this.enterRollPhase();
    }
  }

  // ==================== CHAT & EMOTES ====================
  sendChat(playerId, text) {
    const p = this.getPlayerById(playerId);
    if (!p || !text || !text.trim()) return;
    const clean = text.trim().slice(0, 80);
    this.addLog(`💬 【${p.name}】说：“${clean}”`, '#e2e8f0');
    this.emitEvent('CHAT', { seat: p.seat, playerName: p.name, text: clean });
    this.sync();
  }

  sendEmote(playerId, emote) {
    const p = this.getPlayerById(playerId);
    if (!p || !emote) return;
    this.addLog(`😎 【${p.name}】发送表情：${emote}`, FACTION_META[p.seat].hi);
    this.emitEvent('EMOTE', { seat: p.seat, playerName: p.name, emote });
    this.sync();
  }

  // ==================== 1-SECOND SERVER HEARTBEAT TICK ====================
  tick() {
    const now = Date.now();
    let changed = false;

    // 1. Check 15-minute Alliance Expiry
    for (let i = this.alliances.length - 1; i >= 0; i--) {
      const al = this.alliances[i];
      if (now >= al.expiresAt) {
        this.alliances.splice(i, 1);
        this.addLog(`⏰ 【${al.nameA}】和【${al.nameB}】结盟满 15 分钟，结盟失效！`, '#fbbf24');
        this.emitEvent('BROADCAST', {
          title: `⏰ 结盟失效通知`,
          subtitle: `【${al.nameA}】和【${al.nameB}】的 15 分钟结盟已到期失效！`,
          color: '#fbbf24',
          img: 'card_ally'
        });
        changed = true;
      }
    }

    // 2. Clean up expired Private Bomb Defense Windows (silently, ZERO leak!)
    const prevDefLen = this.pendingBombDefenses.length;
    this.pendingBombDefenses = this.pendingBombDefenses.filter(d => now < d.expiresAt);
    if (this.pendingBombDefenses.length !== prevDefLen) changed = true;

    // 3. Resume from Tactical Pause VFX
    if (this.phase === 'PAUSED_VFX' && this.pauseState && now >= this.pauseState.resumeAt) {
      this.phase = this.pauseState.resumePhase;
      this.pauseState = null;
      if (this.phase === 'TURN_HOLD') this.pendingAdvanceAt = Math.max(this.pendingAdvanceAt, now + 900);
      this._delayAI(1200);
      changed = true;
    }

    // 3b. Complete sequential TURN_HOLD handoff once current player's animation & voice finish!
    if (this.phase === 'TURN_HOLD' && this.pendingAdvanceAt && now >= this.pendingAdvanceAt) {
      this._completeTurnStep();
      return;
    }

    // 4. Phase Deadlines (10s SKILL_ASK, 5s IMMUNE_WINDOW, 15s WHEEL_CHOOSE)
    if (this.phase === 'SKILL_ASK' && this.phaseDeadline && now >= this.phaseDeadline) {
      const cur = this.getCurrentPlayer();
      if (cur) this.addLog(`⏱ 【${cur.name}】10 秒未选技能卡，自动放弃进入掷骰`, '#94a3b8');
      this.enterRollPhase();
      return;
    }

    if (this.phase === 'IMMUNE_WINDOW' && this.pendingCardPlay && now >= this.pendingCardPlay.expiresAt) {
      this.resolveImmuneWindow();
      return;
    }

    if (this.phase === 'WHEEL_CHOOSE' && this.phaseDeadline && now >= this.phaseDeadline) {
      const cur = this.getCurrentPlayer();
      if (cur) this.chooseWheelCustomValue(cur.id, 6);
      return;
    }

    if (changed) this.sync();
  }

  // ==================== SANITIZED PER-PLAYER VIEW (ANTI-CHEAT + SECRET PRIVACY!) ====================
  getStateForPlayer(viewerId) {
    const cur = this.getCurrentPlayer();
    const viewer = this.getPlayerById(viewerId);
    const now = Date.now();

    // Only include legal move pieceIds for active player in MOVE_SELECT
    let legalMovePieceIds = [];
    if (this.phase === 'MOVE_SELECT' && cur && cur.id === viewerId) {
      legalMovePieceIds = this.getLegalMoves(cur, this.pendingSteps, false).map(m => m.pieceId);
    }

    // Private Bomb Defense visible ONLY to the bombed victim!
    const myBombDefense = this.pendingBombDefenses.find(d => d.victimId === viewerId && d.expiresAt > now) || null;

    // Usable active cards for viewer if it's their turn
    const myUsableCardIds = (viewer && cur && viewer.id === cur.id && (this.phase === 'SKILL_ASK' || this.phase === 'ROLL_WAIT' || this.phase === 'ROLL_CHOICE'))
      ? this.getUsableActiveCards(viewer)
      : [];

    // Can viewer claim global immune right now?
    let canClaimGlobalImmune = false;
    if (this.phase === 'IMMUNE_WINDOW' && this.pendingCardPlay && viewer) {
      const stack = this.pendingCardPlay.immuneStack;
      const topCasterId = stack.length === 0 ? this.pendingCardPlay.playerId : stack[stack.length - 1].playerId;
      canClaimGlobalImmune = viewer.id !== topCasterId && viewer.hand.some(c => c.cardId === 'immune');
    }

    return {
      roomCode: this.roomCode,
      serverTime: now,
      phase: this.phase,
      hostId: this.hostId,
      round: this.round,
      currentPlayerId: cur ? cur.id : null,
      currentSeat: cur ? cur.seat : null,
      phaseDeadline: this.phaseDeadline,
      lastDice: this.lastDice,
      lastRollSource: this.lastRollSource,
      pendingSteps: this.pendingSteps,
      moveCardRemaining: this.moveCardRemaining,
      moveCardPieceId: this.moveCardPieceId,
      moveCardLegalMap: (viewer && cur && viewer.id === cur.id && this.phase === 'MOVE_CARD_STEP') ? this.getMoveCardLegalMap(cur) : {},
      moveCardLegalSteps: (viewer && cur && viewer.id === cur.id && this.phase === 'MOVE_CARD_STEP') ? this.getMoveCardLegalSteps(cur) : [],
      lastMoveTrail: this.lastMoveTrail,
      extraRollEarned: this.extraRollEarned,
      skillUsedThisTurn: this.skillUsedThisTurn,
      legalMovePieceIds,
      myUsableCardIds,
      canClaimGlobalImmune,
      pendingCardPlay: this.pendingCardPlay ? {
        playerName: this.pendingCardPlay.playerName,
        seat: this.pendingCardPlay.seat,
        cardId: this.pendingCardPlay.cardId,
        cardName: this.pendingCardPlay.cardName,
        immuneStack: this.pendingCardPlay.immuneStack,
        expiresAt: this.pendingCardPlay.expiresAt
      } : null,
      myBombDefense, // STRICTLY PRIVATE TO VICTIM!
      pauseState: this.pauseState,
      alliances: this.alliances.map(a => ({ ...a, remainingSec: Math.max(0, Math.ceil((a.expiresAt - now) / 1000)) })),
      players: this.players.map(p => ({
        id: p.id,
        seat: p.seat,
        name: p.name,
        avatar: p.avatar,
        isAI: p.isAI,
        connected: p.connected,
        ready: p.ready,
        prepReady: Boolean(p.prepReady),
        handCount: p.hand.length,
        hand: p.id === viewerId ? p.hand : undefined, // ANTI-CHEAT: Never leak opponents' cards!
        wheelCharges: p.wheelCharges,
        portalConverted: p.portalConverted,
        finishedCount: p.pieces.filter(x => x.zone === 'finished').length,
        pieces: p.pieces,
        stats: p.stats
      })),
      logs: this.logs,
      latestEvent: this.latestEvent,
      winnerSeat: this.winnerSeat,
      rankings: this.rankings
    };
  }

  sync() {
    if (this.onBroadcast) this.onBroadcast(this);
  }
}
