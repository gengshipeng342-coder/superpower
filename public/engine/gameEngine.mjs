// Authoritative Server Game Engine for Superpower Aeroplane Chess (瓒呰兘鍔涢琛屾)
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
  constructor(roomCode, onBroadcast, onPrivate) {
    this.roomCode = roomCode;
    this.onBroadcast = onBroadcast; // (room) => void
    this.onPrivate = onPrivate;     // (playerId, event) => void
    this.phase = 'LOBBY'; // LOBBY | SKILL_ASK | ROLL_CHOICE | ROLL_WAIT | WHEEL_CHOOSE | MOVE_SELECT | MOVE_CARD_STEP | TARGET_SELECT | IMMUNE_WINDOW | PAUSED_VFX | FINISHED
    this.hostId = null;
    this.players = []; // [{ id, seat, name, avatar, isAI, connected, ready, hand:[], wheelCharges:0, portalConverted:false, pieces:[], stats }]
    this.turnIdx = 0;
    this.round = 1;
    this.lastDice = null;
    this.lastRollSource = 'dice'; // 'dice' | 'wheel'
    this.pendingSteps = 0;
    this.extraRollEarned = false;
    this.skillUsedThisTurn = false;
    this.pendingCardPlay = null; // { cardId, playerId, params, immuneStack:[], expiresAt }
    this.activeCardSelection = null; // { playerId, cardId, step, chosenPieces:[], moveSteps }
    this.alliances = []; // [{ id, a, b, expiresAt }]
    this.pendingBombDefenses = []; // [{ id, victimId, attackerId, victimPieceId, attackerPieceId, victimPrevPos, attackerPrevPos, expiresAt }]
    this.pauseState = null; // { resumePhase, resumeAt, title, subtitle, color, img }
    this.phaseDeadline = null;
    this.logs = [];
    this.latestEvent = null; // Triggers huge broadcast / dice / wheel animation on clients
    this.eventSeq = 0;
    this.winnerSeat = null;
    this.rankings = [];
    this.createdAt = Date.now();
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
    if (this.phase !== 'LOBBY') return { error: '娓告垙宸茬粡寮€濮嬶紝鏃犳硶涓€斿姞鍏? };
    if (this.players.length >= 4) return { error: '鎴块棿宸叉弧锛堟渶澶?4 浜猴級' };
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
      name: (name || `鎸囨尌瀹?{this.players.length + 1}`).slice(0, 12),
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
    this.addLog(`銆愮郴缁熴€?{player.name}锛?{FACTION_META[seat].cn}锛夊姞鍏ヤ簡浣滄垬瀹, '#38bdf8');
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
    this.addLog(`銆愮郴缁熴€?{target.name} 绂诲紑浜嗕綔鎴樺`, '#94a3b8');
    this.sync();
  }

  // ==================== START GAME & ONE-TIME DEALING ====================
  startGame(requesterId) {
    if (this.phase !== 'LOBBY') return { error: '娓告垙宸插湪杩涜涓? };
    if (requesterId !== this.hostId) return { error: '浠呮埧涓诲彲浠ュ紑濮嬫父鎴? };
    if (this.players.length < 2) return { error: '鑷冲皯闇€瑕?2 鍚嶇帺瀹讹紙鍙坊鍔?AI 鏈哄櫒浜猴級' };

    // Sort players into clockwise seat order
    const orderMap = { red: 0, yellow: 1, green: 2, blue: 3 };
    this.players.sort((a, b) => orderMap[a.seat] - orderMap[b.seat]);

    // Build 26-card deck (remove 缁撶洘鍗?in 2-player game!)
    const n = this.players.length;
    const handSize = getInitialHandSize(n);
    const deck = [];
    for (const def of Object.values(CARD_DEFS)) {
      if (def.id === 'ally' && n <= 2) continue;
      for (let i = 0; i < def.qty; i++) deck.push(def.id);
    }
    const shuffled = shuffle(deck);

    // Enforce 4-player rule: max 1 缁堢偣杞崲鍗?per player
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
    this.pauseState = null;
    this.winnerSeat = null;
    this.rankings = [];

    this.addLog(`銆愮郴缁熴€?{n}浜烘槦闄呭鎴樻寮忓紑濮嬶紒姣忎汉宸蹭竴娆℃€у彂鏀?${handSize} 寮犺秴鑳藉姏鍗?{n <= 2 ? '锛?浜哄眬宸茬Щ闄ょ粨鐩熷崱锛? : ''}`, '#facc15');
    this.emitEvent('BROADCAST', {
      title: `馃殌 ${n} 浜烘槦闄呰秴鑳藉姏椋炶妫嬫寮忓紑鎴橈紒`,
      subtitle: `姣忎汉宸蹭竴娆℃€у彂鏀?${handSize} 寮犺秴鑳藉姏鍗★紝绁濆悇浣嶆寚鎸ュ畼鍒堕湼鏄熼棬锛乣,
      color: '#38bdf8'
    });

    this.beginTurn(false);
    return { ok: true };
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
    this.activeCardSelection = null;

    // Ask skill card before rolling (only if not extra-roll and player has usable active cards!)
    if (!isExtraRoll && this.getUsableActiveCards(cur).length > 0) {
      this.phase = 'SKILL_ASK';
      this.phaseDeadline = Date.now() + SKILL_ASK_MS;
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
    this.sync();
  }

  skipSkillAsk(playerId) {
    const cur = this.getCurrentPlayer();
    if (!cur || cur.id !== playerId || this.phase !== 'SKILL_ASK') return;
    this.addLog(`銆?{cur.name}銆戞湰杞斁寮冧娇鐢ㄦ妧鑳藉崱`, '#94a3b8');
    this.enterRollPhase();
  }

  // ==================== DICE & QUANTUM WHEEL ====================
  rollDice(playerId) {
    const cur = this.getCurrentPlayer();
    if (!cur || cur.id !== playerId) return { error: '杩樻病杞埌浣犺鍔? };
    if (this.phase !== 'ROLL_WAIT' && this.phase !== 'ROLL_CHOICE' && this.phase !== 'SKILL_ASK') {
      return { error: '褰撳墠闃舵涓嶈兘鎺烽瀛? };
    }
    const val = Math.floor(Math.random() * 6) + 1;
    this.lastDice = val;
    this.lastRollSource = 'dice';
    this.pendingSteps = val;
    if (val === 6) {
      this.extraRollEarned = true;
      cur.stats.sixes++;
    }
    this.addLog(`馃幉 銆?{cur.name}銆戞幏鍑轰簡 ${val} 鐐癸紒${val === 6 ? '馃敟 濂栧姳杩炵画鍐嶆幏锛? : ''}`, FACTION_META[cur.seat].glow);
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
    if (!cur || cur.id !== playerId) return { error: '杩樻病杞埌浣犺鍔? };
    if (cur.wheelCharges <= 0) return { error: '浣犳病鏈夊彲鐢ㄧ殑杞洏娆℃暟' };
    if (this.phase !== 'ROLL_CHOICE' && this.phase !== 'ROLL_WAIT' && this.phase !== 'SKILL_ASK') {
      return { error: '褰撳墠闃舵鏃犳硶浣跨敤杞洏' };
    }
    cur.wheelCharges--;
    const sectorIdx = Math.floor(Math.random() * WHEEL_SECTORS.length);
    const sector = WHEEL_SECTORS[sectorIdx];
    this.lastRollSource = 'wheel';
    this.addLog(`馃帯 銆?{cur.name}銆戜娇鐢ㄨ浆鐩樻妧鑳藉崱锛侊紙鍓╀綑杞洏娆℃暟 ${cur.wheelCharges}锛塦, '#f59e0b');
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
      this.sync();
    } else {
      this.lastDice = sector.val;
      this.pendingSteps = sector.val;
      this.addLog(`馃帯 銆?{cur.name}銆戦噺瀛愯浆鐩樺仠鍦ㄣ€?{sector.val} 鐐广€戯紒`, '#facc15');
      this.afterStepsDetermined(cur, sector.val, false);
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
    this.addLog(`馃幆 銆?{cur.name}銆戦€氳繃杞洏鑷€変簡 ${n} 鐐癸紒${n === 6 ? '馃敟 杩炴幏濂栧姳锛? : ''}`, '#facc15');
    this.emitEvent('BROADCAST', {
      title: `馃幆 銆?{cur.name}銆戣浆鐩樿嚜閫変簡 ${n} 鐐癸紒`,
      subtitle: n === 6 ? '馃敟 绮惧噯閫?6锛屽彲璧烽骞跺啀鎺蜂竴娆★紒' : `绔嬪嵆閫夋嫨鎴樻満鍓嶈繘 ${n} 姝,
      color: '#facc15',
      img: 'card_wheel'
    });
    this.afterStepsDetermined(cur, n, false);
  }

  afterStepsDetermined(player, steps, isMoveCard) {
    const legal = this.getLegalMoves(player, steps, isMoveCard);
    if (legal.length === 0) {
      this.addLog(`銆?{player.name}銆戠偣鏁?${steps} 鏃犲彲绉诲姩妫嬪瓙锛屽洖鍚堢粨鏉焋, '#94a3b8');
      this.finishTurnStep();
      return;
    }
    this.phase = 'MOVE_SELECT';
    this.phaseDeadline = Date.now() + 20000;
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
      const canLaunch = (rawSteps === 6) || (rawSteps >= 7) || (piece.evenLaunch && rawSteps % 2 === 0);
      if (!canLaunch) return null;
      if (this.hasOwnPieceAt(piece.seat, 'takeoff', -1, null, -1, piece.id)) return null;
      return {
        pieceId: piece.id,
        action: 'takeoff',
        finalPos: { zone: 'takeoff', progress: 0, outerIdx: -1, homeLane: piece.seat, homeIdx: -1 },
        pathCoords: [],
        jumped: false,
        shortcut: false,
        shortcutCross: null
      };
    }

    // 2. Effective steps (Titan 2x before entering final 6 tiles!)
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
          // If Titan entered final 6 tiles mid-move, remaining steps count 1-for-1 (cap bonus nicely)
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
            // Exceeded finish -> bounce back!
            dir = -1;
            homeIdx = 4;
          }
        } else if (homeIdx < 0) {
          // Bounced all the way back to entrance -> go forward again
          dir = 1;
          homeIdx = 1;
        }
      }
    }

    let outerIdx = (zone === 'outer') ? getOuterIndex(piece.seat, progress) : -1;
    let jumped = false;
    let shortcut = false;
    let shortcutCross = null;

    // 4. Same-color jump (+4) & Flying Shortcut (18 -> 30) on outer track!
    if (zone === 'outer' && progress < entryProgress) {
      const tileCol = getTileColor(outerIdx);
      if (tileCol === piece.seat) {
        if (progress === 18 && entryProgress > 30) {
          // Direct Flying Shortcut!
          progress = 30;
          outerIdx = getOuterIndex(piece.seat, progress);
          shortcut = true;
          shortcutCross = SHORTCUT_CROSS_HOME[piece.seat];
        } else if (progress === 14 && entryProgress > 30) {
          // Classic double chain: +4 jump to 18 -> fly shortcut to 30!
          progress = 30;
          outerIdx = getOuterIndex(piece.seat, progress);
          jumped = true;
          shortcut = true;
          shortcutCross = SHORTCUT_CROSS_HOME[piece.seat];
        } else if (progress + 4 <= entryProgress) {
          // Standard +4 same-color jump (avoid self-stacking!)
          const candProg = progress + 4;
          const candOuter = getOuterIndex(piece.seat, candProg);
          if (!this.hasOwnPieceAt(piece.seat, 'outer', candOuter, null, -1, piece.id)) {
            progress = candProg;
            outerIdx = candOuter;
            jumped = true;
          }
        }
      }
    }

    // 5. Enforce rule: 宸辨柟涓嶅厑璁稿彔鏈?(cannot land on own piece!)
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
      jumped,
      shortcut,
      shortcutCross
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
    if (!cur || cur.id !== playerId) return { error: '杩樻病杞埌浣犺鍔? };
    if (!isMoveCard && this.phase !== 'MOVE_SELECT') return { error: '褰撳墠涓嶈兘绉诲姩妫嬪瓙' };

    const piece = cur.pieces.find(pc => pc.id === pieceId);
    if (!piece) return { error: '鏃犳晥妫嬪瓙' };
    const steps = isMoveCard ? customSteps : this.pendingSteps;
    const sim = this.simulatePieceMove(piece, steps, isMoveCard);
    if (!sim) return { error: '璇ユ瀛愭棤娉曟墽琛屾姝ユ暟锛堝彲鑳借Е鍙戝繁鏂逛笉鍙彔鏈烘垨鏈揪璧烽鏉′欢锛? };

    // Save previous position for 鏃跺厜鍊掓祦鍗?    const prevPos = clonePosition(piece);
    piece.lastPos = prevPos;

    // Apply destination
    Object.assign(piece, sim.finalPos);

    let extraNotes = [];
    if (sim.action === 'takeoff') extraNotes.push('寮瑰皠璧烽');
    if (sim.jumped) extraNotes.push('鍚岃壊璺虫牸+4');
    if (sim.shortcut) extraNotes.push('椋炶穬鏄熼檯鎹峰緞');
    if (piece.zone === 'finished') extraNotes.push('馃弫 鎶佃揪鏄熼棬缁堢偣锛?);

    this.addLog(`鉁堬笍 銆?{cur.name}銆?{sim.action === 'takeoff' ? '璧烽' : `绉诲姩 ${sim.effectiveSteps || steps} 鏍糮}${extraNotes.length ? '锛? + extraNotes.join(' 路 ') + '锛? : ''}`, FACTION_META[cur.seat].glow);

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

    // Check 缁堢偣杞崲鍗?auto-trigger when reaching 2 finished pieces!
    if (piece.zone === 'finished') {
      const finCount = cur.pieces.filter(x => x.zone === 'finished').length;
      if (finCount === 2 && !cur.portalConverted) {
        const portalIdx = cur.hand.findIndex(c => c.cardId === 'portal');
        if (portalIdx !== -1) {
          cur.hand.splice(portalIdx, 1);
          cur.portalConverted = true;
          cur.stats.skillsUsed++;
          const prevFac = FACTION_META[PREV_FACTION[cur.seat]].cn;
          this.addLog(`馃寣 銆愯嚜鍔ㄨЕ鍙戙€?{cur.name} 宸叉湁 2 瀛愬埌杈剧粓鐐癸紝鑷姩鍙戝姩銆愮粓鐐硅浆鎹㈠崱銆戯紒鍓╀綑妫嬪瓙缁堢偣鏀归亾鑷炽€?{prevFac}銆戠粓鐐癸紒`, '#818cf8');
          this.emitEvent('BROADCAST', {
            title: `馃寣 鑷姩瑙﹀彂锛併€?{cur.name}銆戝彂鍔ㄣ€愮粓鐐硅浆鎹㈠崱銆戯紒`,
            subtitle: `2 瀛愬埌杈剧粓鐐癸紒鍓╀綑鎴樻満缁堢偣鎻愬墠鑷炽€?{prevFac}銆戠粓鐐瑰叆鍙ｏ紝杩涘叆缁堢偣 6 鏍煎悗鍙屾柟鍏卞瓨鍏嶇偢锛乣,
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
    }

    this.finishTurnStep();
    return { ok: true };
  }

  attemptBomb(attackerPlayer, attackerPiece, attackerPrevPos, victimPiece) {
    const victimPlayer = this.getPlayerById(victimPiece.ownerId);
    if (!victimPlayer) return;

    // Immunity checks: Titan or Alliance
    if (victimPiece.isTitan) {
      this.addLog(`馃洝锔?銆?{victimPlayer.name}銆戠殑榛勯噾鏇胯韩鏃犵晱鑸版棤鏁屽厤鐤簡銆?{attackerPlayer.name}銆戠殑杞扮偢锛乣, '#facc15');
      this.emitEvent('BROADCAST', {
        title: `馃洝锔?鏇胯韩鏃犳晫鍏嶇柅杞扮偢锛乣,
        subtitle: `銆?{victimPlayer.name}銆戠殑榛勯噾鏇胯韩鎴樿埌姣彂鏃犱激锛屽弻鏂瑰拰骞冲叡瀛橈紒`,
        color: '#facc15',
        img: 'card_titan'
      });
      return;
    }
    if (this.isAllied(attackerPlayer.seat, victimPlayer.seat)) {
      this.addLog(`馃 銆?{attackerPlayer.name}銆戜笌銆?{victimPlayer.name}銆戝浜庣粨鐩熺姸鎬侊紝鍜屽钩鍏卞瓨鏈桨鐐竊, '#34d399');
      return;
    }

    // Perform bomb: send victim back to hangar (saving lastPos so 鏃跺厜鍊掓祦鍗?can revive it!)
    const victimPreBombPos = clonePosition(victimPiece);
    victimPiece.lastPos = victimPreBombPos;
    victimPiece.zone = 'hangar';
    victimPiece.progress = -1;
    victimPiece.outerIdx = -1;
    victimPiece.homeIdx = -1;
    attackerPlayer.stats.bombs++;

    this.addLog(`馃挜 銆?{attackerPlayer.name}銆戣桨鐐稿嚮钀戒簡銆?{victimPlayer.name}銆戠殑鎴樻満锛乣, '#fb7185');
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
    if (idx === -1) return { error: '鍝嶅簲宸茶秴鏃舵垨澶辨晥' };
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
    if (!victim || !attacker || !victimPiece || !attackerPiece) return { error: '鐘舵€佸紓甯? };

    const cardId = choice === 'reflect' ? 'reflect' : 'immune';
    const cardIdx = victim.hand.findIndex(c => c.cardId === cardId);
    if (cardIdx === -1) return { error: '鎵嬬墝涓病鏈夎鍝嶅簲鍗? };
    victim.hand.splice(cardIdx, 1);
    victim.stats.skillsUsed++;

    // Restore victim's piece to pre-bomb position!
    Object.assign(victimPiece, rec.victimPreBombPos);

    let title, subtitle, color, img;
    if (choice === 'reflect') {
      // Reflect bomb back onto attacker (unless attacker is Titan!)
      if (attackerPiece.isTitan) {
        title = `鈿?娓告垙鏆傚仠锛併€?{victim.name}銆戝彂鍔ㄣ€愬弽寮瑰崱銆戯紒`;
        subtitle = `淇濅綇宸辨柟鎴樻満锛屼絾銆?{attacker.name}銆戠殑榛勯噾鏇胯韩鏃犵晱鑸版棤鏁屽厤鐤弽鐐革紒`;
      } else {
        attackerPiece.lastPos = clonePosition(attackerPiece);
        attackerPiece.zone = 'hangar';
        attackerPiece.progress = -1;
        attackerPiece.outerIdx = -1;
        attackerPiece.homeIdx = -1;
        victim.stats.bombs++;
        title = `鈿?娓告垙鏆傚仠锛併€?{victim.name}銆戝彂鍔ㄣ€愬弽寮瑰崱銆戯紒`;
        subtitle = `杞扮偢宸插畬鍏ㄥ弽寮逛綔鐢ㄤ簬銆?{attacker.name}銆戯紝鏀诲嚮鑰呮垬鏈鸿鍙嶇偢鍥炲熀鍦帮紒`;
      }
      color = '#fb7185'; img = 'card_reflect';
    } else {
      title = `馃洝锔?娓告垙鏆傚仠锛併€?{victim.name}銆戝彂鍔ㄣ€愬厤鐤崱銆戯紒`;
      subtitle = `鎴愬姛鍏嶇柅浜嗐€?{attacker.name}銆戠殑鏈杞扮偢鏀诲嚮锛屾垬鏈哄畨鐒舵棤鎭欙紒`;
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

  finishTurnStep() {
    if (this.phase === 'FINISHED') return;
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
    this.addLog(`馃弳 鎭枩銆?{winner.name}銆? 鏋舵垬鏈哄叏閮ㄦ姷杈炬槦闂ㄧ粓鐐癸紝璧㈠緱鏈眬鑳滃埄锛乣, '#facc15');
    this.emitEvent('BROADCAST', {
      title: `馃弳 鎭枩銆?{winner.name}銆戣耽寰楁槦闄呰秴鑳藉姏椋炶妫嬪啝鍐涳紒`,
      subtitle: '4 鏋剁帇鐗屾垬鏈哄叏閮ㄨ繘椹绘槦闂ㄧ粓鐐癸紒',
      color: '#facc15'
    });
    this.sync();
  }

  // ==================== SUPERPOWER CARD PLAY + GLOBAL 5s IMMUNE SPEED RACE ====================
  playActiveCard(playerId, cardUid, params = {}) {
    const cur = this.getCurrentPlayer();
    if (!cur || cur.id !== playerId) return { error: '杩樻病杞埌浣犺鍔? };
    if (this.phase !== 'SKILL_ASK' && this.phase !== 'ROLL_WAIT' && this.phase !== 'ROLL_CHOICE') {
      return { error: '褰撳墠闃舵鏃犳硶鎵撳嚭涓诲姩鎶€鑳藉崱' };
    }
    if (this.skillUsedThisTurn) return { error: '鏈洖鍚堝凡浣跨敤杩囦富鍔ㄨ秴鑳藉姏鍗? };

    const cIdx = cur.hand.findIndex(c => c.uid === cardUid || c.cardId === cardUid);
    if (cIdx === -1) return { error: '浣犳病鏈夎繖寮犳妧鑳藉崱' };
    const cardObj = cur.hand[cIdx];
    const cardId = cardObj.cardId;
    if (!this.canPlayerUseCardNow(cur, cardId)) return { error: '褰撳墠鍦轰笂涓嶆弧瓒宠鎶€鑳藉崱浣跨敤鏉′欢' };

    // Validate parameters strictly on server before opening global 5s immune window!
    const valid = this.validateCardParams(cur, cardId, params);
    if (valid.error) return valid;

    // Consume card immediately & mark skill used this turn
    cur.hand.splice(cIdx, 1);
    cur.stats.skillsUsed++;
    this.skillUsedThisTurn = true;

    const def = CARD_DEFS[cardId];
    this.addLog(`鈿?銆?{cur.name}銆戞墦鍑轰簡銆?{def.name}銆戯紒杩涘叆 5 绉掑叏灞€鍏嶇柅鎵嬮€熸姠绛旂獥...`, def.color);
    this.emitEvent('BROADCAST', {
      title: `鈿?銆?{cur.name}銆戝彂鍔ㄣ€?{def.name}銆戯紒`,
      subtitle: '鍏ㄥ眬 5 绉掑厤鐤墜閫熷搷搴旂獥寮€鍚紙浠呴檺 1 浜烘姠鍏堜娇鐢ㄥ厤鐤崱锛?,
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
    this.sync();
    return { ok: true };
  }

  validateCardParams(player, cardId, params) {
    switch (cardId) {
      case 'move': {
        const pc = player.pieces.find(x => x.id === params.pieceId);
        const steps = Number(params.steps);
        if (!pc || pc.zone === 'hangar' || pc.zone === 'finished') return { error: '璇烽€夋嫨宸辨柟鍦轰笂 1 棰楁瀛? };
        if (!Number.isInteger(steps) || steps < 1 || steps > 11) return { error: '姝ユ暟蹇呴』鍦?1~11 涔嬮棿' };
        if (!this.simulatePieceMove(pc, steps, true)) return { error: '璇ユ鏁拌惤鐐瑰凡鏈夊繁鏂规瀛愶紙涓嶅彲鍙犳満锛? };
        return { ok: true };
      }
      case 'wheel':
        return { ok: true };
      case 'swap': {
        const p1 = this.getPieceById(params.pieceId1);
        const p2 = this.getPieceById(params.pieceId2);
        if (!p1 || !p2 || p1.id === p2.id) return { error: '璇烽€夋嫨 2 棰椾笉鍚岀殑妫嬪瓙' };
        if (p1.zone !== 'outer' || p2.zone !== 'outer') return { error: '鏇挎崲鍗′粎闄愪富璧涢亾锛堝鍦堬級涓婄殑妫嬪瓙锛屽熀鍦颁笌缁堢偣瀹夊叏鍖虹鎹紒' };
        return { ok: true };
      }
      case 'rewind': {
        const ids = Array.isArray(params.pieceIds) ? [...new Set(params.pieceIds)] : [];
        if (ids.length < 1 || ids.length > 3) return { error: '璇烽€夋嫨 1~3 棰楁瀛? };
        for (const id of ids) {
          const pc = this.getPieceById(id);
          if (!pc || pc.zone === 'finished' || !pc.lastPos) return { error: '鎵€閫夋瀛愬凡鍒扮粓鐐规垨灏氭棤涓婃浣嶇疆璁板綍' };
        }
        return { ok: true };
      }
      case 'titan': {
        const pc = player.pieces.find(x => x.id === params.pieceId);
        if (!pc || pc.zone === 'finished' || pc.isTitan) return { error: '璇烽€夋嫨宸辨柟 1 棰楅潪鏇胯韩涓旀湭鍒拌揪缁堢偣鐨勬瀛? };
        return { ok: true };
      }
      case 'ally': {
        if (this.players.length < 3) return { error: '2浜哄眬涓嶅彲缁撶洘' };
        const target = this.getPlayerBySeat(params.targetSeat);
        if (!target || target.seat === player.seat) return { error: '璇烽€夋嫨 1 鍚嶅鎵嬬粨鐩? };
        if (this.isAllied(player.seat, target.seat)) return { error: '浣犱滑宸茬粡缁撶洘浜? };
        return { ok: true };
      }
      case 'launch': {
        const pc = player.pieces.find(x => x.id === params.pieceId);
        if (!pc || pc.zone !== 'hangar' || pc.evenLaunch) return { error: '璇烽€夋嫨鍋滄満鍧唴 1 棰楁湭缁戝畾鐨勫繁鏂规瀛? };
        return { ok: true };
      }
      case 'immune': {
        // Active dispel: either targetPieceId (Titan) or targetAllianceId
        if (params.dispelType === 'titan') {
          const pc = this.getPieceById(params.targetPieceId);
          if (!pc || !pc.isTitan) return { error: '璇烽€夋嫨鍦轰笂 1 棰楀浜庢浛韬姸鎬佺殑鎴樻満' };
          return { ok: true };
        }
        if (params.dispelType === 'ally') {
          const al = this.alliances.find(x => x.id === params.targetAllianceId);
          if (!al) return { error: '璇烽€夋嫨 1 缁勬鍦ㄧ敓鏁堢殑缁撶洘鐘舵€? };
          return { ok: true };
        }
        return { error: '璇烽€夋嫨瑕侀┍鏁ｇ殑鏇胯韩鎴栫粨鐩熺洰鏍? };
      }
      default:
        return { error: '璇ュ崱涓嶅彲涓诲姩鎵撳嚭' };
    }
  }

  // Global 5s Speed-Race Immune Click (first click per layer wins, supports Immune-counters-Immune chain!)
  claimGlobalImmune(playerId) {
    if (this.phase !== 'IMMUNE_WINDOW' || !this.pendingCardPlay) return { error: '褰撳墠涓嶅湪鍏嶇柅鍝嶅簲绐? };
    const p = this.getPlayerById(playerId);
    if (!p) return { error: '鐜╁涓嶅瓨鍦? };

    // Prevent the caster of the top-most stack item from immuning their own card directly
    const stack = this.pendingCardPlay.immuneStack;
    const topCasterId = stack.length === 0 ? this.pendingCardPlay.playerId : stack[stack.length - 1].playerId;
    if (p.id === topCasterId) return { error: '涓嶈兘瀵硅嚜宸卞垰鎵撳嚭鐨勫崱浣跨敤鍏嶇柅' };

    const cIdx = p.hand.findIndex(c => c.cardId === 'immune');
    if (cIdx === -1) return { error: '浣犳墜鐗屼腑娌℃湁鍏嶇柅鍗? };

    // First-click atomic claim!
    p.hand.splice(cIdx, 1);
    p.stats.skillsUsed++;
    stack.push({ playerId: p.id, playerName: p.name, seat: p.seat });

    // Open fresh 5s window for next layer of "鍏嶇柅鎶垫秷鍏嶇柅"濂楀▋!
    this.pendingCardPlay.expiresAt = Date.now() + IMMUNE_WINDOW_MS;
    this.phaseDeadline = this.pendingCardPlay.expiresAt;

    const negated = stack.length % 2 === 1;
    const title = stack.length === 1
      ? `馃洝锔?銆?{p.name}銆戞姠鍏堝彂鍔ㄣ€愬厤鐤崱銆戯紒`
      : `馃攣 濂楀▋鍙嶅埗锛併€?{p.name}銆戝彂鍔ㄧ ${stack.length} 寮犮€愬厤鐤崱銆戯紒`;
    const subtitle = negated
      ? `銆?{this.pendingCardPlay.cardName}銆戝綋鍓嶈鎶垫秷锛佸叾浠栫帺瀹舵湁 5 绉掑彲鍐嶅嚭鍏嶇柅鍗″濞僠
      : `鎶垫秷浜嗕笂涓€寮犲厤鐤崱锛併€?{this.pendingCardPlay.cardName}銆戞仮澶嶇敓鏁堬紒锛?绉掑濞冪獥锛塦;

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
      this.addLog(`馃摙 鏈疆娌℃湁浜轰娇鐢ㄥ厤鐤崱锛屻€?{play.cardName}銆戠珛鍗崇敓鏁堬紒`, '#94a3b8');
      this.emitEvent('BROADCAST', {
        title: `馃摙 鏈疆娌℃湁浜轰娇鐢ㄥ厤鐤崱`,
        subtitle: `銆?{play.playerName}銆戠殑銆?{play.cardName}銆戠珛鍗崇敓鏁堬紒`,
        color: CARD_DEFS[play.cardId].color,
        img: CARD_DEFS[play.cardId].img
      });
    } else if (stackLen % 2 === 1) {
      // Odd number of Immunes -> Card is NEGATED!
      this.addLog(`鉂?銆?{play.playerName}銆戞墦鍑虹殑銆?{play.cardName}銆戝凡琚€愬厤鐤崱銆戝交搴曞け鏁堬紒`, '#60a5fa');
      this.emitEvent('BROADCAST', {
        title: `馃洝锔?銆?{play.cardName}銆戝凡褰诲簳澶辨晥锛乣,
        subtitle: `鍏嶇柅鎶垫秷缁撶畻瀹屾瘯锛屻€?{play.playerName}銆戣繘鍏ユ幏楠伴樁娈礰,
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
      // Move 1 own piece 1..11 steps with NO bombing (can trigger jump/shortcut!)
      this.executeMove(actor.id, params.pieceId, true, Number(params.steps));
      return;
    }

    if (cardId === 'wheel') {
      actor.wheelCharges += 2;
      this.addLog(`馃帯 銆?{actor.name}銆戞縺娲汇€愯浆鐩樺崱銆戯紝鑾峰緱 2 娆￠噺瀛愯浆鐩樻満浼氾紙鍒嗕袱鍥炲悎闅忔椂浣跨敤锛夛紒`, '#f59e0b');
      this.emitEvent('BROADCAST', {
        title: `馃帯 銆?{actor.name}銆戞縺娲汇€愯浆鐩樺崱銆懨?娆★紒`,
        subtitle: '鐜板湪鍗冲彲閫夋嫨浣跨敤杞洏锛屾垨鐣欏緟鍚庣画鍥炲悎浣跨敤锛?,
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
        // Recompute progress relative to each piece's own faction start so they keep walking properly!
        p1.outerIdx = pos2.outerIdx;
        p1.progress = ((pos2.outerIdx - FIRST_OUTER_IDX[p1.seat] + 52) % 52) + 1;
        p2.outerIdx = pos1.outerIdx;
        p2.progress = ((pos1.outerIdx - FIRST_OUTER_IDX[p2.seat] + 52) % 52) + 1;
        const n1 = this.getPlayerById(p1.ownerId)?.name || p1.seat;
        const n2 = this.getPlayerById(p2.ownerId)?.name || p2.seat;
        this.addLog(`馃寑 銆?{actor.name}銆戝彂鍔ㄣ€愭浛鎹㈠崱銆戯紝鐬棿浜掓崲浜嗐€?{n1}銆戜笌銆?{n2}銆戠殑鎴樻満浣嶇疆锛乣, '#c084fc');
        this.emitEvent('BROADCAST', {
          title: `馃寑 绌洪棿鎶樿穬锛併€?{actor.name}銆戜簰鎹簡涓ゆ灦鎴樻満锛乣,
          subtitle: `銆?{n1}銆戜笌銆?{n2}銆戠殑澶栧湀鎴樻満宸插畬鎴愪綅缃氦鎹紒`,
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
          names.push(wasHangar ? `${ownName}(澶嶆椿)` : ownName);
        }
      }
      this.addLog(`鈴?銆?{actor.name}銆戝彂鍔ㄣ€愭椂鍏夊€掓祦鍗°€戯紝${names.join('銆?)} 鍥炲埌涓婃浣嶇疆锛乣, '#2dd4bf');
      this.emitEvent('BROADCAST', {
        title: `鈴?鏃跺厜鍊掓祦锛併€?{actor.name}銆戝洖婧簡 ${names.length} 棰楁垬鏈猴紒`,
        subtitle: `鍙楀奖鍝嶆垬鏈猴細${names.join('銆?)}锛堝拰骞冲叡瀛樹笉瑙﹀彂杞扮偢锛塦,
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
        this.addLog(`馃憫 銆?{actor.name}銆戝彂鍔ㄣ€愭浛韬崱銆戯紝${pc.slot + 1}鍙锋垬鏈烘案涔呭寲韬棤鏁岄粍閲戞棤鐣忚埌锛?鏍煎綋2鏍艰蛋锛夛紒`, '#facc15');
        this.emitEvent('BROADCAST', {
          title: `馃憫 榛勯噾鏃犵晱鑸伴檷涓达紒銆?{actor.name}銆戝彂鍔ㄣ€愭浛韬崱銆戯紒`,
          subtitle: '璇ユ垬鏈烘案涔呮棤鏁屽厤鐤桨鐐革紝缁堢偣 6 鏍煎墠姝ユ暟鍏ㄩ儴缈诲€嶏紒',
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
        this.addLog(`馃 銆?{actor.name}銆戜笌銆?{target.name}銆戠粨鐩熺敓鏁堬紒15 鍒嗛挓鍐呭弻鏂逛簰涓嶈桨鐐革紒`, '#34d399');
        this.emitEvent('BROADCAST', {
          title: `馃 缁撶洘鎴愮珛锛併€?{actor.name}銆懨椼€?{target.name}銆慲,
          subtitle: '鐢熸晥 15 鍒嗛挓锛佹湡闂村弻鏂规墍鏈夋垬鏈虹浉閬囦簰涓嶈桨鐐革紝鍒版湡鍏紑澶辨晥锛?,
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
        this.addLog(`馃殌 銆?{actor.name}銆戝彂鍔ㄣ€愬嚭琛屽崱銆戯紝${pc.slot + 1}鍙锋垬鏈烘案涔呰幏寰楀伓鏁拌捣椋炶兘鍔涳紒`, '#22d3ee');
        this.emitEvent('BROADCAST', {
          title: `馃殌 鍋舵暟鍑鸿缁戝畾锛併€?{actor.name}銆戝彂鍔ㄣ€愬嚭琛屽崱銆慲,
          subtitle: `${pc.slot + 1} 鍙锋垬鏈烘鍚庢幏鍑?2/4/6 鍧囧彲璧烽锛堣鐐稿洖鍩哄湴浠嶄繚鐣欙級锛乣,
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
          this.addLog(`馃洝锔?銆?{actor.name}銆戜富鍔ㄤ娇鐢ㄣ€愬厤鐤崱銆戯紝鎷嗘帀浜嗐€?{own}銆戞垬鏈虹殑銆愭浛韬€戞棤鏁岀姸鎬侊紒`, '#60a5fa');
          this.emitEvent('BROADCAST', {
            title: `馃洝锔?涓诲姩椹辨暎锛併€?{actor.name}銆戞媶闄や簡銆?{own}銆戠殑鏇胯韩锛乣,
            subtitle: '璇ラ粍閲戞棤鐣忚埌宸插彉鍥炴櫘閫氭垬鏈猴紝澶卞幓鏃犳晫涓庡弻鍊嶉€燂紒',
            color: '#60a5fa',
            img: 'card_immune'
          });
        }
      } else if (params.dispelType === 'ally') {
        const idx = this.alliances.findIndex(a => a.id === params.targetAllianceId);
        if (idx !== -1) {
          const al = this.alliances.splice(idx, 1)[0];
          this.addLog(`馃洝锔?銆?{actor.name}銆戜富鍔ㄤ娇鐢ㄣ€愬厤鐤崱銆戯紝寮鸿鎷嗘暎浜嗐€?{al.nameA}銆戜笌銆?{al.nameB}銆戠殑缁撶洘锛乣, '#60a5fa');
          this.emitEvent('BROADCAST', {
            title: `馃洝锔?缁撶洘琚媶鏁ｏ紒銆?{actor.name}銆戜富鍔ㄩ┍鏁ｇ粨鐩燂紒`,
            subtitle: `銆?{al.nameA}銆戜笌銆?{al.nameB}銆戠粨鐩熺珛鍗冲け鏁堬紒`,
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
    this.addLog(`馃挰 銆?{p.name}銆戣锛氣€?{clean}鈥漙, '#e2e8f0');
    this.sync();
  }

  sendEmote(playerId, emote) {
    const p = this.getPlayerById(playerId);
    if (!p || !emote) return;
    this.addLog(`馃槑 銆?{p.name}銆戝彂閫佽〃鎯咃細${emote}`, FACTION_META[p.seat].hi);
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
        this.addLog(`鈴?銆?{al.nameA}銆戝拰銆?{al.nameB}銆戠粨鐩熸弧 15 鍒嗛挓锛岀粨鐩熷け鏁堬紒`, '#fbbf24');
        this.emitEvent('BROADCAST', {
          title: `鈴?缁撶洘澶辨晥閫氱煡`,
          subtitle: `銆?{al.nameA}銆戝拰銆?{al.nameB}銆戠殑 15 鍒嗛挓缁撶洘宸插埌鏈熷け鏁堬紒`,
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
      changed = true;
    }

    // 4. Phase Deadlines (10s SKILL_ASK, 5s IMMUNE_WINDOW, 15s WHEEL_CHOOSE)
    if (this.phase === 'SKILL_ASK' && this.phaseDeadline && now >= this.phaseDeadline) {
      const cur = this.getCurrentPlayer();
      if (cur) this.addLog(`鈴?銆?{cur.name}銆?0 绉掓湭閫夋妧鑳藉崱锛岃嚜鍔ㄦ斁寮冭繘鍏ユ幏楠癭, '#94a3b8');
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

