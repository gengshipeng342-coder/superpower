// Authentic 13x13 Classic Aeroplane Chess Renderer + Hit Testing
// Exact geometry matching classic Aeroplane Chess:
// - 52 outer tiles mapped cleanly onto 13x13 grid (zero extra/redundant corner blocks!)
// - The 4 inner corners ([3,3], [9,3], [9,9], [3,9]) ARE the actual shortcut start/end tiles split diagonally into 2 big 45° triangles
// - 8 outer corners chamfered at 45° (with classic takeoff arrows tucked right inside each faction's 45° corner notch)
// - 4 unmistakable direct flying shortcut lanes with directional mini-planes & start->end arrows
// - 4 continuous home corridors aligned so home tile #3 sits squarely on the crossed shortcut flight path
import {
  FACTION_META, OUTER_COLOR_CYCLE, PREV_FACTION
} from './shared/constants.js';

const SIZE = 780;
const CELL = 56; // 13 * 56 = 728
const PAD = (SIZE - 13 * CELL) / 2; // 26
const MID = SIZE / 2; // 390
const BAY_W = 2.86 * CELL; // fits neatly inside each 3x3 corner!

// Exact 52-tile visual definitions on 13x13 grid (idx 0..51 matches gameEngine OUTER_PATH 1-to-1!)
// shape: 'rect' | 'cut-tl' | 'cut-tr' | 'cut-br' | 'cut-bl' | 'tri-tl' | 'tri-tr' | 'tri-br' | 'tri-bl'
const VISUAL_OUTER = [
  /* 0  */ { c: 6,  r: 0,  shape: 'rect',   homeArrow: 180 }, // blue home entry (DOWN)
  /* 1  */ { c: 7,  r: 0,  shape: 'rect'   },
  /* 2  */ { c: 8,  r: 0,  shape: 'rect'   },
  /* 3  */ { c: 9,  r: 0,  shape: 'cut-tr' }, // blue FIRST_OUTER_IDX
  /* 4  */ { c: 9,  r: 1,  shape: 'rect'   },
  /* 5  */ { c: 9,  r: 2,  shape: 'rect'   },
  /* 6  */ { c: 9,  r: 3,  shape: 'tri-tl', scRole: 'end',   scAngle: 90  }, // yellow shortcut LANDING
  /* 7  */ { c: 9,  r: 3,  shape: 'tri-br', scRole: 'start', scAngle: 180 }, // green shortcut START
  /* 8  */ { c: 10, r: 3,  shape: 'rect'   },
  /* 9  */ { c: 11, r: 3,  shape: 'rect'   },
  /* 10 */ { c: 12, r: 3,  shape: 'cut-tr' },
  /* 11 */ { c: 12, r: 4,  shape: 'rect'   },
  /* 12 */ { c: 12, r: 5,  shape: 'rect'   },
  /* 13 */ { c: 12, r: 6,  shape: 'rect',   homeArrow: 270 }, // red home entry (LEFT)
  /* 14 */ { c: 12, r: 7,  shape: 'rect'   },
  /* 15 */ { c: 12, r: 8,  shape: 'rect'   },
  /* 16 */ { c: 12, r: 9,  shape: 'cut-br' }, // red FIRST_OUTER_IDX
  /* 17 */ { c: 11, r: 9,  shape: 'rect'   },
  /* 18 */ { c: 10, r: 9,  shape: 'rect'   },
  /* 19 */ { c: 9,  r: 9,  shape: 'tri-tr', scRole: 'end',   scAngle: 180 }, // green shortcut LANDING
  /* 20 */ { c: 9,  r: 9,  shape: 'tri-bl', scRole: 'start', scAngle: 270 }, // blue shortcut START
  /* 21 */ { c: 9,  r: 10, shape: 'rect'   },
  /* 22 */ { c: 9,  r: 11, shape: 'rect'   },
  /* 23 */ { c: 9,  r: 12, shape: 'cut-br' },
  /* 24 */ { c: 8,  r: 12, shape: 'rect'   },
  /* 25 */ { c: 7,  r: 12, shape: 'rect'   },
  /* 26 */ { c: 6,  r: 12, shape: 'rect',   homeArrow: 0   }, // yellow home entry (UP)
  /* 27 */ { c: 5,  r: 12, shape: 'rect'   },
  /* 28 */ { c: 4,  r: 12, shape: 'rect'   },
  /* 29 */ { c: 3,  r: 12, shape: 'cut-bl' }, // yellow FIRST_OUTER_IDX
  /* 30 */ { c: 3,  r: 11, shape: 'rect'   },
  /* 31 */ { c: 3,  r: 10, shape: 'rect'   },
  /* 32 */ { c: 3,  r: 9,  shape: 'tri-br', scRole: 'end',   scAngle: 270 }, // blue shortcut LANDING
  /* 33 */ { c: 3,  r: 9,  shape: 'tri-tl', scRole: 'start', scAngle: 0   }, // red shortcut START
  /* 34 */ { c: 2,  r: 9,  shape: 'rect'   },
  /* 35 */ { c: 1,  r: 9,  shape: 'rect'   },
  /* 36 */ { c: 0,  r: 9,  shape: 'cut-bl' },
  /* 37 */ { c: 0,  r: 8,  shape: 'rect'   },
  /* 38 */ { c: 0,  r: 7,  shape: 'rect'   },
  /* 39 */ { c: 0,  r: 6,  shape: 'rect',   homeArrow: 90  }, // green home entry (RIGHT)
  /* 40 */ { c: 0,  r: 5,  shape: 'rect'   },
  /* 41 */ { c: 0,  r: 4,  shape: 'rect'   },
  /* 42 */ { c: 0,  r: 3,  shape: 'cut-tl' }, // green FIRST_OUTER_IDX
  /* 43 */ { c: 1,  r: 3,  shape: 'rect'   },
  /* 44 */ { c: 2,  r: 3,  shape: 'rect'   },
  /* 45 */ { c: 3,  r: 3,  shape: 'tri-bl', scRole: 'end',   scAngle: 0   }, // red shortcut LANDING
  /* 46 */ { c: 3,  r: 3,  shape: 'tri-tr', scRole: 'start', scAngle: 90  }, // yellow shortcut START
  /* 47 */ { c: 3,  r: 2,  shape: 'rect'   },
  /* 48 */ { c: 3,  r: 1,  shape: 'rect'   },
  /* 49 */ { c: 3,  r: 0,  shape: 'cut-tl' },
  /* 50 */ { c: 4,  r: 0,  shape: 'rect'   },
  /* 51 */ { c: 5,  r: 0,  shape: 'rect'   }
];

// Home lane tile centers on 13x13 grid (5 tiles per lane; homeIdx=2 sits squarely on shortcut line; homeIdx=4 clears center box!)
const HOME_STEPS = [1.0, 2.0, 3.0, 3.82, 4.60]; // distance from outer edge (0..12) toward center (6)
function getHomeCellCenter(seat, homeIdx) {
  const s = HOME_STEPS[Math.min(4, Math.max(0, homeIdx))];
  if (seat === 'blue')   return { x: PAD + 6.5 * CELL,       y: PAD + (s + 0.5) * CELL };
  if (seat === 'red')    return { x: PAD + (12.5 - s) * CELL, y: PAD + 6.5 * CELL };
  if (seat === 'yellow') return { x: PAD + 6.5 * CELL,       y: PAD + (12.5 - s) * CELL };
  return                        { x: PAD + (s + 0.5) * CELL, y: PAD + 6.5 * CELL }; // green
}

// 4 Corner Airport Bases + Takeoff Launch Pads tucked cleanly inside each color's 45° outer corner notch!
const BAY_LAYOUT = {
  green:  { bx: PAD + 2,                   by: PAD + 2,                   tx: PAD + 0.28 * CELL,  ty: PAD + 3.28 * CELL,  launchAngle: 135, baseRot: 90  },
  blue:   { bx: PAD + 13 * CELL - BAY_W - 2, by: PAD + 2,                 tx: PAD + 9.72 * CELL,  ty: PAD + 0.28 * CELL,  launchAngle: 225, baseRot: 180 },
  yellow: { bx: PAD + 2,                   by: PAD + 13 * CELL - BAY_W - 2, tx: PAD + 3.28 * CELL, ty: PAD + 12.72 * CELL, launchAngle: 45,  baseRot: 0   },
  red:    { bx: PAD + 13 * CELL - BAY_W - 2, by: PAD + 13 * CELL - BAY_W - 2, tx: PAD + 12.72 * CELL, ty: PAD + 9.72 * CELL, launchAngle: 315, baseRot: 270 }
};

const HANGAR_SLOTS = [
  [0.29, 0.29, '01'],
  [0.71, 0.29, '02'],
  [0.29, 0.71, '03'],
  [0.71, 0.71, '04']
];

const HOME_ROT = { blue: 180, red: 270, yellow: 0, green: 90 };

// 4 Direct Flying Shortcut Corridors (connecting the exact split-triangle inner corners across open airspace!)
const SHORTCUT_LANES = [
  { seat: 'yellow', x1: PAD + 4.0 * CELL, y1: PAD + 3.5 * CELL, x2: PAD + 9.0 * CELL, y2: PAD + 3.5 * CELL, angle: 90,  label: '黄直飞 ▶' },
  { seat: 'green',  x1: PAD + 9.5 * CELL, y1: PAD + 4.0 * CELL, x2: PAD + 9.5 * CELL, y2: PAD + 9.0 * CELL, angle: 180, label: '绿直飞 ▼' },
  { seat: 'blue',   x1: PAD + 9.0 * CELL, y1: PAD + 9.5 * CELL, x2: PAD + 4.0 * CELL, y2: PAD + 9.5 * CELL, angle: 270, label: '◀ 蓝直飞' },
  { seat: 'red',    x1: PAD + 3.5 * CELL, y1: PAD + 9.0 * CELL, x2: PAD + 3.5 * CELL, y2: PAD + 4.0 * CELL, angle: 0,   label: '▲ 红直飞' }
];

function getOuterTileCenter(idx) {
  const t = VISUAL_OUTER[idx];
  const x = PAD + t.c * CELL;
  const y = PAD + t.r * CELL;
  if (t.shape === 'tri-tl') return { x: x + CELL * 0.30, y: y + CELL * 0.30 };
  if (t.shape === 'tri-tr') return { x: x + CELL * 0.70, y: y + CELL * 0.30 };
  if (t.shape === 'tri-br') return { x: x + CELL * 0.70, y: y + CELL * 0.70 };
  if (t.shape === 'tri-bl') return { x: x + CELL * 0.30, y: y + CELL * 0.70 };
  if (t.shape === 'cut-tl') return { x: x + CELL * 0.58, y: y + CELL * 0.58 };
  if (t.shape === 'cut-tr') return { x: x + CELL * 0.42, y: y + CELL * 0.58 };
  if (t.shape === 'cut-br') return { x: x + CELL * 0.42, y: y + CELL * 0.42 };
  if (t.shape === 'cut-bl') return { x: x + CELL * 0.58, y: y + CELL * 0.42 };
  return { x: x + CELL * 0.50, y: y + CELL * 0.50 };
}

function rrect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function getPositionPixel(pos, seat, slot) {
  const bay = BAY_LAYOUT[seat];
  if (pos.zone === 'hangar') {
    const [sx, sy] = HANGAR_SLOTS[slot % 4];
    return { x: bay.bx + sx * BAY_W, y: bay.by + sy * BAY_W, rot: bay.baseRot };
  }
  if (pos.zone === 'takeoff') {
    return { x: bay.tx, y: bay.ty, rot: bay.launchAngle };
  }
  if (pos.zone === 'outer' && pos.outerIdx >= 0) {
    const cur = getOuterTileCenter(pos.outerIdx);
    const nxt = getOuterTileCenter((pos.outerIdx + 1) % 52);
    const rot = Math.atan2(nxt.y - cur.y, nxt.x - cur.x) * 180 / Math.PI + 90;
    return { x: cur.x, y: cur.y, rot };
  }
  if (pos.zone === 'home' && pos.homeIdx >= 0) {
    const lane = pos.homeLane || seat;
    const c = getHomeCellCenter(lane, pos.homeIdx);
    return { x: c.x, y: c.y, rot: HOME_ROT[lane] };
  }
  // Finished pieces park neatly in their finish quadrant
  const finOffset = { blue: [0, -34], red: [34, 0], yellow: [0, 34], green: [-34, 0] }[seat];
  const spread = (slot - 1.5) * 12;
  const x = MID + finOffset[0] + (finOffset[0] === 0 ? spread : 0);
  const y = MID + finOffset[1] + (finOffset[1] === 0 ? spread : 0);
  return { x, y, rot: HOME_ROT[seat] };
}

export class BoardRenderer {
  constructor() {
    this.canvas = null;
    this.ctx = null;
    this.rafId = null;
    this.gameState = null;
    this.myPlayerId = null;
    this.targetMode = null;
    this.moveCardSelectedPieceId = null;
    this.animPositions = new Map();
    this.animQueues = new Map(); // pieceId -> [{ x, y, rot, holdUntil }]
    this.lastTrailSeq = 0;
    this.renderedPieces = [];
  }

  attach(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    if (this.rafId) cancelAnimationFrame(this.rafId);
    const loop = (now) => {
      this.draw(now);
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  detach() {
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.rafId = null;
    this.canvas = null;
  }

  update(gameState, myPlayerId, targetMode, moveCardSelectedPieceId = null) {
    this.gameState = gameState;
    this.myPlayerId = myPlayerId;
    this.targetMode = targetMode;
    this.moveCardSelectedPieceId = moveCardSelectedPieceId;

    // Queue visible multi-hop waypoints (walk -> land on same-color -> jump +4 / fly shortcut!)
    const tr = gameState?.lastMoveTrail;
    if (tr && tr.seq > this.lastTrailSeq && Array.isArray(tr.waypoints) && tr.waypoints.length >= 3) {
      this.lastTrailSeq = tr.seq;
      const pts = tr.waypoints.slice(1).map(wp => getPositionPixel(wp, tr.seat, tr.slot));
      this.animQueues.set(tr.pieceId, pts);
    }
  }

  hitTestPiece(clientX, clientY) {
    if (!this.canvas) return null;
    const rect = this.canvas.getBoundingClientRect();
    const x = ((clientX - rect.left) / rect.width) * SIZE;
    const y = ((clientY - rect.top) / rect.height) * SIZE;
    let best = null, bestDist = 48;
    for (const item of this.renderedPieces) {
      const d = Math.hypot(x - item.x, y - item.y);
      const bonus = item.selectable ? -14 : 0;
      if (d <= item.r && (d + bonus) < bestDist) {
        bestDist = d + bonus;
        best = item.piece;
      }
    }
    return best;
  }

  draw(now) {
    if (!this.canvas || !this.ctx) return;
    const ctx = this.ctx;
    const t = now * 0.001;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (this.canvas.width !== SIZE * dpr || this.canvas.height !== SIZE * dpr) {
      this.canvas.width = SIZE * dpr;
      this.canvas.height = SIZE * dpr;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, SIZE, SIZE);

    const st = this.gameState;
    const tm = this.targetMode;
    const isSwapMode = tm && tm.cardId === 'swap';

    // 1. Luxury Framed Square Classic Aeroplane Chess Board Chassis
    this._drawBoardFrame(ctx);

    // 2. 4 Corner Colored Airport Bases + Corner-Notch Takeoff Launch Pads
    for (const seat of ['green', 'blue', 'yellow', 'red']) {
      this._drawAirportBase(ctx, BAY_LAYOUT[seat], seat, isSwapMode, t);
    }

    // 3. 52 Authentic Outer Track Tiles (including the 4 exact split-triangle inner corners & 8 chamfered outer corners!)
    VISUAL_OUTER.forEach((tile, idx) => {
      const seat = OUTER_COLOR_CYCLE[idx % 4];
      this._drawOuterTile(ctx, tile, seat, t);
    });

    // 4. 20 Home-Stretch Colored Corridors (5 tiles per color, home tile #3 squarely aligned with shortcut path!)
    const convertedLanes = new Set();
    if (st) {
      for (const p of st.players) {
        if (p.portalConverted) convertedLanes.add(PREV_FACTION[p.seat]);
      }
    }
    for (const laneKey of ['blue', 'red', 'yellow', 'green']) {
      const portalGlow = convertedLanes.has(laneKey);
      this._drawHomeCorridor(ctx, laneKey, portalGlow, isSwapMode);
    }

    // 5. 4 UNMISTAKABLE FLYING SHORTCUT FLIGHT LANES (straight from inner triangle to inner triangle!)
    for (const lane of SHORTCUT_LANES) {
      this._drawShortcutFlightLane(ctx, lane, t);
    }

    // 6. Classic 4-Arrowhead Center Finish Core
    this._drawCenterFinishCore(ctx, t);

    // 7. Alliance Energy Tethers
    if (st && st.alliances && st.alliances.length > 0) {
      for (const al of st.alliances) {
        const b1 = BAY_LAYOUT[al.a], b2 = BAY_LAYOUT[al.b];
        if (!b1 || !b2) continue;
        const x1 = b1.bx + BAY_W / 2, y1 = b1.by + BAY_W / 2;
        const x2 = b2.bx + BAY_W / 2, y2 = b2.by + BAY_W / 2;
        const mm = Math.floor(al.remainingSec / 60), ss = String(al.remainingSec % 60).padStart(2, '0');
        this._drawBeam(ctx, x1, y1, x2, y2, '#34d399', `🤝 结盟 ${mm}:${ss}`, t);
      }
    }

    // 8. Draw All Live Pieces
    this.renderedPieces = [];
    if (!st) return;

    const legalSet = new Set(st.legalMovePieceIds || []);
    const allPieces = [];
    for (const p of st.players) {
      for (const pc of p.pieces) allPieces.push(pc);
    }

    const tileBuckets = new Map();
    for (const pc of allPieces) {
      if (pc.zone === 'takeoff') {
        const k = `t_${pc.seat}`;
        if (!tileBuckets.has(k)) tileBuckets.set(k, []);
        tileBuckets.get(k).push(pc.id);
      } else if (pc.zone === 'outer') {
        const k = `o_${pc.outerIdx}`;
        if (!tileBuckets.has(k)) tileBuckets.set(k, []);
        tileBuckets.get(k).push(pc.id);
      } else if (pc.zone === 'home') {
        const k = `h_${pc.homeLane}_${pc.homeIdx}`;
        if (!tileBuckets.has(k)) tileBuckets.set(k, []);
        tileBuckets.get(k).push(pc.id);
      }
    }

    // Rewind preview arrows
    if (tm && tm.cardId === 'rewind' && tm.chosenIds.length > 0) {
      for (const pid of tm.chosenIds) {
        const pc = allPieces.find(x => x.id === pid);
        if (pc && pc.lastPos) {
          const curP = getPositionPixel(pc, pc.seat, pc.slot);
          const dstP = getPositionPixel(pc.lastPos, pc.seat, pc.slot);
          this._drawBeam(ctx, curP.x, curP.y, dstP.x, dstP.y, '#2dd4bf', '', t);
        }
      }
    }

    // Swap preview beam
    if (tm && tm.cardId === 'swap' && tm.chosenIds.length === 2) {
      const p1 = allPieces.find(x => x.id === tm.chosenIds[0]);
      const p2 = allPieces.find(x => x.id === tm.chosenIds[1]);
      if (p1 && p2) {
        const c1 = getPositionPixel(p1, p1.seat, p1.slot);
        const c2 = getPositionPixel(p2, p2.seat, p2.slot);
        this._drawBeam(ctx, c1.x, c1.y, c2.x, c2.y, '#e879f9', '🌀 确认互换', t);
      }
    }

    for (const pc of allPieces) {
      const target = getPositionPixel(pc, pc.seat, pc.slot);
      let ox = 0, oy = 0;
      const bKey = pc.zone === 'takeoff' ? `t_${pc.seat}` : (pc.zone === 'outer' ? `o_${pc.outerIdx}` : (pc.zone === 'home' ? `h_${pc.homeLane}_${pc.homeIdx}` : null));
      if (bKey && tileBuckets.get(bKey).length > 1) {
        const arr = tileBuckets.get(bKey);
        const idx = arr.indexOf(pc.id);
        const angle = (idx / arr.length) * Math.PI * 2;
        const spreadR = pc.zone === 'takeoff' ? 12 : 10;
        ox = Math.cos(angle) * spreadR;
        oy = Math.sin(angle) * spreadR;
      }
      const finalTx = target.x + ox, finalTy = target.y + oy;

      // Multi-hop waypoint animation (so players VISIBLY see walk -> pause -> same-color jump / shortcut!)
      let goalX = finalTx, goalY = finalTy, goalRot = target.rot;
      const q = this.animQueues.get(pc.id);
      if (q && q.length > 1) {
        goalX = q[0].x; goalY = q[0].y; goalRot = q[0].rot;
      }

      let cur = this.animPositions.get(pc.id);
      if (!cur) {
        cur = { x: finalTx, y: finalTy, rot: target.rot };
        this.animPositions.set(pc.id, cur);
      } else {
        cur.x += (goalX - cur.x) * 0.24;
        cur.y += (goalY - cur.y) * 0.24;
        cur.rot = goalRot;
        if (q && q.length > 1 && Math.hypot(goalX - cur.x, goalY - cur.y) < 4) {
          if (!q[0].arrivedAt) q[0].arrivedAt = now;
          if (now - q[0].arrivedAt > 200) q.shift();
        }
      }

      let selectable = false;
      let hlColor = '#38bdf8';
      let label = '';
      const isChosen = tm && tm.chosenIds && tm.chosenIds.includes(pc.id);

      if (tm) {
        if (tm.cardId === 'move' && pc.ownerId === this.myPlayerId && pc.zone !== 'hangar' && pc.zone !== 'finished') {
          selectable = true; hlColor = '#38bdf8';
          if (isChosen) label = '已选·11步';
        } else if (tm.cardId === 'swap' && pc.zone === 'outer') {
          selectable = true; hlColor = '#e879f9';
          if (isChosen) label = `已选${tm.chosenIds.indexOf(pc.id) + 1}/2`;
        } else if (tm.cardId === 'rewind' && pc.zone !== 'finished' && pc.lastPos) {
          selectable = true; hlColor = '#2dd4bf';
          label = isChosen ? `已选${tm.chosenIds.indexOf(pc.id) + 1}/3` : (pc.zone === 'hangar' ? '可复活' : '');
        } else if (tm.cardId === 'titan' && pc.ownerId === this.myPlayerId && pc.zone !== 'finished' && !pc.isTitan) {
          selectable = true; hlColor = '#facc15';
          if (isChosen) label = '已选进化';
        } else if (tm.cardId === 'launch' && pc.ownerId === this.myPlayerId && pc.zone === 'hangar' && !pc.evenLaunch) {
          selectable = true; hlColor = '#22d3ee';
          if (isChosen) label = '已选偶飞';
        } else if (tm.cardId === 'immune' && pc.isTitan && pc.ownerId !== this.myPlayerId) {
          selectable = true; hlColor = '#60a5fa';
          label = isChosen ? '已选驱散' : '可驱散';
        }
      } else if (st.phase === 'MOVE_CARD_STEP' && st.currentPlayerId === this.myPlayerId && pc.ownerId === this.myPlayerId && pc.zone !== 'hangar' && pc.zone !== 'finished') {
        const activePid = this.moveCardSelectedPieceId || st.moveCardPieceId;
        selectable = true;
        if (pc.id === activePid) {
          hlColor = '#fde047';
          label = `已选·剩${st.moveCardRemaining}步`;
        } else {
          hlColor = '#38bdf8';
          label = '点我切换';
        }
      } else if (legalSet.has(pc.id)) {
        selectable = true;
        hlColor = '#38bdf8';
        label = pc.zone === 'hangar' ? '点我起飞' : '点我走棋';
      }

      this._drawJet(ctx, cur.x, cur.y, cur.rot, pc.seat, {
        isTitan: pc.isTitan,
        hasEven: pc.evenLaunch,
        highlight: selectable || isChosen,
        hlColor: isChosen ? '#fde047' : hlColor,
        mini: pc.zone === 'finished',
        label
      }, t);

      this.renderedPieces.push({ piece: pc, x: cur.x, y: cur.y, r: pc.isTitan ? 42 : 34, selectable });
    }
  }

  // ==================== 1. LUXURY ORBITAL TITANIUM FRAME + TACTICAL RADAR DECK ====================
  _drawBoardFrame(ctx) {
    ctx.save();
    // Outer brushed silver-titanium armored bezel (matches AAA orbital command table!)
    rrect(ctx, 5, 5, SIZE - 10, SIZE - 10, 22);
    const frameGrad = ctx.createLinearGradient(0, 0, SIZE, SIZE);
    frameGrad.addColorStop(0, '#475569');
    frameGrad.addColorStop(0.28, '#1e293b');
    frameGrad.addColorStop(0.52, '#334155');
    frameGrad.addColorStop(0.78, '#0f172a');
    frameGrad.addColorStop(1, '#3b4c63');
    ctx.fillStyle = frameGrad;
    ctx.fill();
    ctx.strokeStyle = 'rgba(186, 220, 255, 0.72)';
    ctx.lineWidth = 2.4;
    ctx.stroke();

    // Inner recessed trim groove
    rrect(ctx, 13, 13, SIZE - 26, SIZE - 26, 17);
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.9)';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Inner deep orbital tactical playing surface
    rrect(ctx, PAD - 6, PAD - 6, 13 * CELL + 12, 13 * CELL + 12, 14);
    const deckGrad = ctx.createRadialGradient(MID, MID, 30, MID, MID, SIZE * 0.56);
    deckGrad.addColorStop(0, '#162d4d');
    deckGrad.addColorStop(0.58, '#0d1d34');
    deckGrad.addColorStop(1, '#07101f');
    ctx.fillStyle = deckGrad;
    ctx.fill();
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.42)';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Subtle tactical radar rings, concentric range arcs & degree ticks inside the cross!
    ctx.save();
    rrect(ctx, PAD - 5, PAD - 5, 13 * CELL + 10, 13 * CELL + 10, 13);
    ctx.clip();

    // Fine coordinate grid lines
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.065)';
    ctx.lineWidth = 1;
    for (let i = 1; i < 13; i++) {
      const p = PAD + i * CELL;
      ctx.beginPath(); ctx.moveTo(p, PAD); ctx.lineTo(p, PAD + 13 * CELL); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(PAD, p); ctx.lineTo(PAD + 13 * CELL, p); ctx.stroke();
    }

    // Concentric orbital radar rings centered at MID
    for (const r of [118, 186, 254, 318]) {
      ctx.strokeStyle = r === 254 ? 'rgba(125, 211, 252, 0.19)' : 'rgba(125, 211, 252, 0.11)';
      ctx.lineWidth = r === 254 ? 1.4 : 1;
      ctx.beginPath(); ctx.arc(MID, MID, r, 0, Math.PI * 2); ctx.stroke();
    }

    // Radial degree ticks around outer radar ring (254px)
    for (let i = 0; i < 72; i++) {
      const a = (i / 72) * Math.PI * 2;
      const major = i % 6 === 0;
      ctx.strokeStyle = major ? 'rgba(186, 230, 253, 0.28)' : 'rgba(125, 211, 252, 0.12)';
      ctx.lineWidth = major ? 1.4 : 0.9;
      ctx.beginPath();
      ctx.moveTo(MID + Math.cos(a) * (major ? 243 : 248), MID + Math.sin(a) * (major ? 243 : 248));
      ctx.lineTo(MID + Math.cos(a) * 254, MID + Math.sin(a) * 254);
      ctx.stroke();
    }

    // Subtle 45° diagonal radar hairlines
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.08)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(PAD, PAD); ctx.lineTo(SIZE - PAD, SIZE - PAD);
    ctx.moveTo(SIZE - PAD, PAD); ctx.lineTo(PAD, SIZE - PAD);
    ctx.stroke();

    ctx.restore();
    ctx.restore();
  }

  // ==================== 2. 4 CORNER COLORED AIRPORT BASES ====================
  _drawAirportBase(ctx, bay, seat, lockHangar, t) {
    const f = FACTION_META[seat];
    const { bx, by, tx, ty, launchAngle } = bay;
    const bcx = bx + BAY_W / 2, bcy = by + BAY_W / 2;

    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.48)';
    rrect(ctx, bx + 4, by + 5, BAY_W, BAY_W, 12); ctx.fill();

    const hullGrad = ctx.createLinearGradient(bx, by, bx + BAY_W, by + BAY_W);
    hullGrad.addColorStop(0, f.main);
    hullGrad.addColorStop(0.58, f.mid);
    hullGrad.addColorStop(1, f.deep);
    rrect(ctx, bx, by, BAY_W, BAY_W, 12);
    ctx.fillStyle = hullGrad;
    ctx.fill();
    ctx.strokeStyle = f.hi;
    ctx.lineWidth = 2.6;
    ctx.stroke();

    // 4 Crisp White-Rimmed Circular Aircraft Parking Pads
    HANGAR_SLOTS.forEach(([sx, sy, num]) => {
      const px = bx + sx * BAY_W, py = by + sy * BAY_W;
      ctx.fillStyle = 'rgba(2,6,23,0.42)';
      ctx.beginPath(); ctx.arc(px + 2, py + 2, 24, 0, Math.PI * 2); ctx.fill();

      const pg = ctx.createRadialGradient(px - 4, py - 4, 2, px, py, 24);
      pg.addColorStop(0, '#ffffff');
      pg.addColorStop(0.78, '#e2e8f0');
      pg.addColorStop(1, '#94a3b8');
      ctx.fillStyle = pg;
      ctx.beginPath(); ctx.arc(px, py, 23.5, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = f.deep;
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = 'rgba(15,23,42,0.82)';
      ctx.beginPath(); ctx.arc(px, py, 18.5, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = f.main + 'aa';
      ctx.lineWidth = 1.4;
      ctx.stroke();

      ctx.fillStyle = 'rgba(255,255,255,0.34)';
      ctx.font = 'bold 8.5px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(num, px, py + 15);
    });

    // Faction Label Badge
    ctx.fillStyle = 'rgba(2,6,23,0.88)';
    ctx.strokeStyle = f.hi;
    ctx.lineWidth = 1.2;
    rrect(ctx, bcx - 34, by + BAY_W - 16, 68, 15, 7.5);
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 9.5px "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(f.cn + '基地', bcx, by + BAY_W - 5);

    // Classic Takeoff Launch Pad tucked cleanly in the 45° outer corner notch!
    ctx.save();
    ctx.translate(tx, ty);
    const pulse = 1 + 0.06 * Math.sin(t * 4);
    ctx.fillStyle = '#0f172a';
    ctx.strokeStyle = f.hi;
    ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.arc(0, 0, 15, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

    const tpg = ctx.createRadialGradient(-2, -2, 2, 0, 0, 13);
    tpg.addColorStop(0, f.hi);
    tpg.addColorStop(0.6, f.main);
    tpg.addColorStop(1, f.mid);
    ctx.fillStyle = tpg;
    ctx.beginPath(); ctx.arc(0, 0, 12, 0, Math.PI * 2); ctx.fill();

    ctx.save();
    ctx.rotate(launchAngle * Math.PI / 180);
    ctx.scale(pulse, pulse);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(0, -8); ctx.lineTo(6, 2); ctx.lineTo(2.4, 2); ctx.lineTo(2.4, 7);
    ctx.lineTo(-2.4, 7); ctx.lineTo(-2.4, 2); ctx.lineTo(-6, 2); ctx.closePath();
    ctx.fill();
    ctx.restore();
    ctx.restore();

    if (lockHangar) {
      ctx.fillStyle = 'rgba(127,29,29,0.94)';
      ctx.strokeStyle = '#f87171';
      ctx.lineWidth = 1.6;
      rrect(ctx, bcx - 40, bcy - 12, 80, 24, 12);
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#fecaca';
      ctx.font = '900 10.5px "PingFang SC", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('🔒 基地禁换', bcx, bcy + 4);
    }
    ctx.restore();
  }

  // ==================== 3. 52 CLASSIC OUTER TILES (INCLUDING EXACT SPLIT INNER CORNERS!) ====================
  _drawOuterTile(ctx, tile, seat, t) {
    const f = FACTION_META[seat];
    const x = PAD + tile.c * CELL;
    const y = PAD + tile.r * CELL;
    const p = 1.6;
    const tx = x + p, ty = y + p, tw = CELL - p * 2;
    const shape = tile.shape;

    ctx.save();
    ctx.beginPath();
    if (shape === 'tri-tl') {
      // Upper-left 45° triangle of square (diag top-right to bottom-left)
      ctx.moveTo(tx, ty); ctx.lineTo(tx + tw, ty); ctx.lineTo(tx, ty + tw);
    } else if (shape === 'tri-tr') {
      // Upper-right 45° triangle of square (diag top-left to bottom-right)
      ctx.moveTo(tx, ty); ctx.lineTo(tx + tw, ty); ctx.lineTo(tx + tw, ty + tw);
    } else if (shape === 'tri-br') {
      // Lower-right 45° triangle of square (diag top-right to bottom-left)
      ctx.moveTo(tx + tw, ty); ctx.lineTo(tx + tw, ty + tw); ctx.lineTo(tx, ty + tw);
    } else if (shape === 'tri-bl') {
      // Lower-left 45° triangle of square (diag top-left to bottom-right)
      ctx.moveTo(tx, ty); ctx.lineTo(tx + tw, ty + tw); ctx.lineTo(tx, ty + tw);
    } else if (shape === 'cut-tl') {
      // Outer 45° corner triangle (cut off top-left half)
      ctx.moveTo(tx + tw, ty); ctx.lineTo(tx + tw, ty + tw); ctx.lineTo(tx, ty + tw);
    } else if (shape === 'cut-tr') {
      // Outer 45° corner triangle (cut off top-right half)
      ctx.moveTo(tx, ty); ctx.lineTo(tx + tw, ty + tw); ctx.lineTo(tx, ty + tw);
    } else if (shape === 'cut-br') {
      // Outer 45° corner triangle (cut off bottom-right half)
      ctx.moveTo(tx, ty); ctx.lineTo(tx + tw, ty); ctx.lineTo(tx, ty + tw);
    } else if (shape === 'cut-bl') {
      // Outer 45° corner triangle (cut off bottom-left half)
      ctx.moveTo(tx, ty); ctx.lineTo(tx + tw, ty); ctx.lineTo(tx + tw, ty + tw);
    } else {
      rrect(ctx, tx, ty, tw, tw, 6);
    }
    ctx.closePath();

    const g = ctx.createLinearGradient(tx, ty, tx + tw, ty + tw);
    g.addColorStop(0, f.hi);
    g.addColorStop(0.28, f.main);
    g.addColorStop(1, f.mid);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = tile.scRole ? '#ffffff' : 'rgba(15,23,42,0.92)';
    ctx.lineWidth = tile.scRole ? 2.1 : 1.8;
    ctx.stroke();

    // Glossy sheen
    ctx.save();
    ctx.clip();
    const sheen = ctx.createLinearGradient(tx, ty, tx, ty + tw * 0.45);
    sheen.addColorStop(0, 'rgba(255,255,255,0.34)');
    sheen.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = sheen;
    ctx.fillRect(tx, ty, tw, tw * 0.45);
    ctx.restore();

    // Compute pad center (strictly aligned with piece landing center!)
    let tcx = x + CELL * 0.5, tcy = y + CELL * 0.5;
    let padR = 16.5;
    if (shape === 'tri-tl')      { tcx = x + CELL * 0.30; tcy = y + CELL * 0.30; padR = 11.5; }
    else if (shape === 'tri-tr') { tcx = x + CELL * 0.70; tcy = y + CELL * 0.30; padR = 11.5; }
    else if (shape === 'tri-br') { tcx = x + CELL * 0.70; tcy = y + CELL * 0.70; padR = 11.5; }
    else if (shape === 'tri-bl') { tcx = x + CELL * 0.30; tcy = y + CELL * 0.70; padR = 11.5; }
    else if (shape === 'cut-tl') { tcx = x + CELL * 0.64; tcy = y + CELL * 0.64; padR = 13.5; }
    else if (shape === 'cut-tr') { tcx = x + CELL * 0.36; tcy = y + CELL * 0.64; padR = 13.5; }
    else if (shape === 'cut-br') { tcx = x + CELL * 0.36; tcy = y + CELL * 0.36; padR = 13.5; }
    else if (shape === 'cut-bl') { tcx = x + CELL * 0.64; tcy = y + CELL * 0.36; padR = 13.5; }

    // Classic Crisp White Landing Circle!
    ctx.fillStyle = 'rgba(248,250,252,0.95)';
    ctx.beginPath(); ctx.arc(tcx, tcy, padR, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = f.deep;
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Home-stretch turn-in arrow
    if (tile.homeArrow !== undefined) {
      this._drawSmallArrow(ctx, tcx, tcy, tile.homeArrow, 9.5, f.mid);
    }

    // Shortcut START/END arrow right inside the inner split-triangle tile (EXACTLY like reference image!)
    if (tile.scRole) {
      if (tile.scRole === 'start') {
        ctx.save();
        ctx.strokeStyle = '#fde047';
        ctx.lineWidth = 2;
        ctx.globalAlpha = 0.8 + 0.2 * Math.sin(t * 5);
        ctx.beginPath(); ctx.arc(tcx, tcy, padR + 2.2, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
      }
      this._drawSmallArrow(ctx, tcx, tcy, tile.scAngle, 7.6, tile.scRole === 'start' ? f.mid : f.deep);
    }
    ctx.restore();
  }

  // ==================== 4. CONTINUOUS HOME-STRETCH CORRIDORS ====================
  _drawHomeCorridor(ctx, laneKey, portalGlow, locked) {
    const f = FACTION_META[laneKey];
    const c0 = getHomeCellCenter(laneKey, 0);
    const c4 = getHomeCellCenter(laneKey, 4);
    const isVert = (laneKey === 'blue' || laneKey === 'yellow');
    const padHalf = CELL * 0.46;

    const x = isVert ? (c0.x - padHalf) : (Math.min(c0.x, c4.x) - padHalf);
    const y = isVert ? (Math.min(c0.y, c4.y) - padHalf) : (c0.y - padHalf);
    const w = isVert ? (padHalf * 2) : (Math.abs(c4.x - c0.x) + padHalf * 2);
    const h = isVert ? (Math.abs(c4.y - c0.y) + padHalf * 2) : (padHalf * 2);

    ctx.save();
    rrect(ctx, x, y, w, h, 8);
    const g = ctx.createLinearGradient(x, y, x + w, y + h);
    if (portalGlow) { g.addColorStop(0, '#818cf8'); g.addColorStop(1, '#312e81'); }
    else            { g.addColorStop(0, f.main); g.addColorStop(1, f.mid); }
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = portalGlow ? '#c7d2fe' : f.hi;
    ctx.lineWidth = 2.2;
    ctx.stroke();

    for (let i = 0; i < 5; i++) {
      const c = getHomeCellCenter(laneKey, i);
      ctx.fillStyle = 'rgba(248,250,252,0.95)';
      ctx.beginPath(); ctx.arc(c.x, c.y, 14.5, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = portalGlow ? '#312e81' : f.deep;
      ctx.lineWidth = 1.6;
      ctx.stroke();

      this._drawSmallArrow(ctx, c.x, c.y, HOME_ROT[laneKey], 5.6, portalGlow ? '#4f46e5' : f.main + '66');

      if (locked) {
        ctx.fillStyle = 'rgba(127,29,29,0.88)';
        ctx.beginPath(); ctx.arc(c.x, c.y, 10, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#fecaca';
        ctx.font = 'bold 10px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('🔒', c.x, c.y + 3.5);
      }
    }
    ctx.restore();
  }

  // ==================== 5. 4 UNMISTAKABLE FLYING SHORTCUT FLIGHT LANES ====================
  _drawShortcutFlightLane(ctx, lane, t) {
    const f = FACTION_META[lane.seat];
    const { x1, y1, x2, y2, angle, label } = lane;
    const dx = x2 - x1, dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    const ux = dx / len, uy = dy / len;

    ctx.save();
    // Dark contrast backing so the dotted flight line stands out cleanly even over the crossed home tile!
    ctx.strokeStyle = 'rgba(2, 6, 23, 0.72)';
    ctx.lineWidth = 11;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x1 + ux * 4, y1 + uy * 4); ctx.lineTo(x2 - ux * 10, y2 - uy * 10); ctx.stroke();

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = `rgba(${f.rgb[0]},${f.rgb[1]},${f.rgb[2]},0.48)`;
    ctx.lineWidth = 9;
    ctx.beginPath(); ctx.moveTo(x1 + ux * 4, y1 + uy * 4); ctx.lineTo(x2 - ux * 10, y2 - uy * 10); ctx.stroke();
    ctx.restore();

    // Animated dashed flight track marching strictly from START triangle -> LANDING triangle!
    ctx.strokeStyle = f.hi;
    ctx.lineWidth = 4.4;
    ctx.setLineDash([9, 6]);
    ctx.lineDashOffset = -t * 36;
    ctx.beginPath(); ctx.moveTo(x1 + ux * 4, y1 + uy * 4); ctx.lineTo(x2 - ux * 10, y2 - uy * 10); ctx.stroke();
    ctx.setLineDash([]);

    // Crisp Arrival Arrowhead pointing directly into the exact landing triangle!
    ctx.save();
    ctx.translate(x2 - ux * 5, y2 - uy * 5);
    ctx.rotate(angle * Math.PI / 180);
    ctx.fillStyle = f.hi;
    ctx.strokeStyle = '#020617';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(0, -10); ctx.lineTo(8.5, 5); ctx.lineTo(0, 2); ctx.lineTo(-8.5, 5); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.restore();

    // TWO classic directional mini-planes flying along the left/right (or top/bottom) open airspace!
    for (const frac of [0.24, 0.74]) {
      this._drawShortcutMiniPlane(ctx, x1 + dx * frac, y1 + dy * frac, angle, f);
    }

    // Crisp micro-tag showing which color flies along this route
    const isHoriz = (angle === 90 || angle === 270);
    const labelOffX = isHoriz ? 0 : (lane.seat === 'green' ? 28 : -28);
    const labelOffY = isHoriz ? (lane.seat === 'yellow' ? -20 : 20) : 0;
    const lx = x1 + dx * 0.24 + labelOffX;
    const ly = y1 + dy * 0.24 + labelOffY;
    ctx.fillStyle = 'rgba(2,6,23,0.92)';
    ctx.strokeStyle = f.main;
    ctx.lineWidth = 1.3;
    rrect(ctx, lx - 26, ly - 9, 52, 18, 9);
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = f.hi;
    ctx.font = '900 10px "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(label, lx, ly + 3.5);
    ctx.restore();
  }

  _drawShortcutMiniPlane(ctx, x, y, angleDeg, f) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angleDeg * Math.PI / 180);

    ctx.fillStyle = 'rgba(2,6,23,0.78)';
    ctx.beginPath(); ctx.arc(0, 0, 13.5, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = f.hi;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = f.main;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(0, -10.5); ctx.lineTo(2.5, -3); ctx.lineTo(10, 2.5); ctx.lineTo(10, 5.2);
    ctx.lineTo(2.5, 3.2); ctx.lineTo(4.4, 8.8); ctx.lineTo(0, 7); ctx.lineTo(-4.4, 8.8);
    ctx.lineTo(-2.5, 3.2); ctx.lineTo(-10, 5.2); ctx.lineTo(-10, 2.5); ctx.lineTo(-2.5, -3);
    ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.restore();
  }

  _drawSmallArrow(ctx, x, y, angleDeg, size, color) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angleDeg * Math.PI / 180);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, -size);
    ctx.lineTo(size * 0.78, size * 0.25);
    ctx.lineTo(size * 0.28, size * 0.25);
    ctx.lineTo(size * 0.28, size * 0.9);
    ctx.lineTo(-size * 0.28, size * 0.9);
    ctx.lineTo(-size * 0.28, size * 0.25);
    ctx.lineTo(-size * 0.78, size * 0.25);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // ==================== 6. CLASSIC 4-ARROWHEAD CENTER FINISH CORE ====================
  _drawCenterFinishCore(ctx, t) {
    const ew = 2.08 * CELL; // ~116.5px crisp center finish core — leaves clean gap before 5th home circle!
    const ex = MID - ew / 2, ey = MID - ew / 2;
    ctx.save();

    rrect(ctx, ex, ey, ew, ew, 10);
    ctx.fillStyle = '#0f172a';
    ctx.fill();
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 2.6;
    ctx.stroke();

    const quads = [
      { pts: [[ex + 3, ey + 3], [ex + ew - 3, ey + 3], [MID, MID]],           seat: 'blue',   ax: MID,          ay: ey + 18,      ang: 180 },
      { pts: [[ex + ew - 3, ey + 3], [ex + ew - 3, ey + ew - 3], [MID, MID]], seat: 'red',    ax: ex + ew - 18, ay: MID,          ang: 270 },
      { pts: [[ex + ew - 3, ey + ew - 3], [ex + 3, ey + ew - 3], [MID, MID]], seat: 'yellow', ax: MID,          ay: ey + ew - 18, ang: 0   },
      { pts: [[ex + 3, ey + ew - 3], [ex + 3, ey + 3], [MID, MID]],           seat: 'green',  ax: ex + 18,      ay: MID,          ang: 90  }
    ];
    for (const q of quads) {
      const f = FACTION_META[q.seat];
      ctx.beginPath();
      ctx.moveTo(q.pts[0][0], q.pts[0][1]);
      ctx.lineTo(q.pts[1][0], q.pts[1][1]);
      ctx.lineTo(q.pts[2][0], q.pts[2][1]);
      ctx.closePath();
      const g = ctx.createLinearGradient(q.pts[0][0], q.pts[0][1], MID, MID);
      g.addColorStop(0, f.main); g.addColorStop(1, f.mid);
      ctx.fillStyle = g; ctx.fill();
      ctx.strokeStyle = '#0f172a'; ctx.lineWidth = 2; ctx.stroke();

      ctx.fillStyle = 'rgba(255,255,255,0.94)';
      ctx.beginPath(); ctx.arc(q.ax, q.ay, 9.5, 0, Math.PI * 2); ctx.fill();
      this._drawSmallArrow(ctx, q.ax, q.ay, q.ang, 6, f.mid);
    }

    const cg = ctx.createRadialGradient(MID, MID, 4, MID, MID, 25);
    cg.addColorStop(0, '#e0f2fe'); cg.addColorStop(0.4, '#0284c7'); cg.addColorStop(1, '#082f49');
    ctx.fillStyle = cg;
    ctx.beginPath(); ctx.arc(MID, MID, 24, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#bae6fd'; ctx.lineWidth = 2.2; ctx.stroke();

    ctx.save(); ctx.translate(MID, MID); ctx.rotate(t * 0.7);
    ctx.strokeStyle = 'rgba(224,242,254,0.8)'; ctx.lineWidth = 1.5; ctx.setLineDash([7, 5]);
    ctx.beginPath(); ctx.arc(0, 0, 19, 0, Math.PI * 2); ctx.stroke(); ctx.restore();

    ctx.fillStyle = '#ffffff';
    ctx.font = '900 12px "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('终点', MID, MID + 4);
    ctx.restore();
  }

  // ==================== 7. ENERGY BEAMS ====================
  _drawBeam(ctx, x1, y1, x2, y2, col, labelText, t) {
    const mx = (x1 + x2) / 2, my = (y1 + y2) / 2 - 36;
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = col; ctx.lineWidth = 9; ctx.globalAlpha = 0.28;
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.quadraticCurveTo(mx, my, x2, y2); ctx.stroke();
    ctx.globalAlpha = 0.95; ctx.lineWidth = 3; ctx.setLineDash([10, 7]); ctx.lineDashOffset = -t * 42;
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.quadraticCurveTo(mx, my, x2, y2); ctx.stroke();
    ctx.setLineDash([]); ctx.restore();
    if (labelText) {
      ctx.fillStyle = 'rgba(2,6,23,0.94)'; ctx.strokeStyle = col; ctx.lineWidth = 1.6;
      const w = labelText.length * 11 + 24;
      rrect(ctx, mx - w / 2, my - 13, w, 26, 13); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#ffffff'; ctx.font = '900 11px "PingFang SC", sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(labelText, mx, my + 4);
    }
  }

  // ==================== 8. 3D-SHADED TOP-DOWN FIGHTER JETS & TITAN DREADNOUGHT FLAGSHIP ====================
  _drawJet(ctx, x, y, rotDeg, seat, opts, t) {
    const { isTitan = false, hasEven = false, highlight = false, hlColor = '#38bdf8', mini = false, label = '' } = opts;
    const f = FACTION_META[seat];

    ctx.save(); ctx.translate(x, y);

    // Selection / move highlight ring
    if (highlight) {
      const r = (isTitan ? 41 : 25) * (0.94 + 0.08 * Math.sin(t * 7));
      ctx.save(); ctx.strokeStyle = hlColor; ctx.lineWidth = isTitan ? 3.8 : 3.2; ctx.setLineDash([7, 4]);
      ctx.shadowColor = hlColor; ctx.shadowBlur = 16;
      ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
    }

    if (isTitan) {
      // ==================== UNMISTAKABLE HEAVY ARMORED TITAN DREADNOUGHT FLAGSHIP ====================
      const sc = mini ? 0.68 : 1.38;
      const pulse = 0.5 + 0.5 * Math.sin(t * 5.2);

      // 1) Radiant golden-faction invincible aura underneath the warship (visible from across the screen!)
      if (!mini) {
        ctx.save();
        const auraR = 36 + pulse * 3.5;
        const aura = ctx.createRadialGradient(0, 0, 8, 0, 0, auraR);
        aura.addColorStop(0, 'rgba(254,240,138,0.42)');
        aura.addColorStop(0.55, `rgba(${f.rgb[0]},${f.rgb[1]},${f.rgb[2]},0.36)`);
        aura.addColorStop(0.84, 'rgba(250,204,21,0.58)');
        aura.addColorStop(1, 'rgba(250,204,21,0)');
        ctx.fillStyle = aura;
        ctx.beginPath(); ctx.arc(0, 0, auraR, 0, Math.PI * 2); ctx.fill();

        // Bold solid + pulsing golden invincible perimeter ring
        ctx.strokeStyle = `rgba(254,240,138,${0.72 + pulse * 0.28})`;
        ctx.lineWidth = 2.6;
        ctx.shadowColor = '#facc15';
        ctx.shadowBlur = 12;
        ctx.beginPath(); ctx.arc(0, 0, 32, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
      }

      // 2) Heavy Dreadnought Drop Shadow
      ctx.save(); ctx.translate(7.5, 9.5); ctx.rotate(rotDeg * Math.PI / 180); ctx.scale(sc, sc);
      ctx.fillStyle = 'rgba(2,6,18,0.72)';
      ctx.beginPath();
      ctx.moveTo(0, -23); ctx.lineTo(7, -15); ctx.lineTo(11, -17); ctx.lineTo(14, -7);
      ctx.lineTo(24, 2); ctx.lineTo(23, 11); ctx.lineTo(13, 10); ctx.lineTo(12, 17);
      ctx.lineTo(5, 14); ctx.lineTo(0, 17); ctx.lineTo(-5, 14); ctx.lineTo(-12, 17);
      ctx.lineTo(-13, 10); ctx.lineTo(-23, 11); ctx.lineTo(-24, 2); ctx.lineTo(-14, -7);
      ctx.lineTo(-11, -17); ctx.lineTo(-7, -15);
      ctx.closePath(); ctx.fill(); ctx.restore();

      // 3) Armored Twin-Hull Dreadnought Hull (faction-colored heavy armor + thick gold fortress trim!)
      ctx.save(); ctx.rotate(rotDeg * Math.PI / 180); ctx.scale(sc, sc);

      // 4 Roaring Golden-Plasma Quad Afterburners
      const fl = 12 + Math.sin(t * 30 + x) * 3.2;
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      [-10.5, -4.5, 4.5, 10.5].forEach(nx => {
        const fg = ctx.createLinearGradient(nx, 14, nx, 14 + fl);
        fg.addColorStop(0, '#ffffff');
        fg.addColorStop(0.35, '#fde047');
        fg.addColorStop(0.75, '#f59e0b');
        fg.addColorStop(1, 'rgba(250,204,21,0)');
        ctx.fillStyle = fg;
        ctx.beginPath(); ctx.ellipse(nx, 14 + fl * 0.48, 2.5, fl * 0.58, 0, 0, Math.PI * 2); ctx.fill();
      });
      ctx.restore();

      // Twin Forward Heavy Laser Cannons (pure gleaming gold + glowing tips)
      ctx.fillStyle = '#fde047'; ctx.strokeStyle = '#78350f'; ctx.lineWidth = 0.9;
      rrect(ctx, -11.8, -19.5, 3.2, 11, 1.2); ctx.fill(); ctx.stroke();
      rrect(ctx, 8.6, -19.5, 3.2, 11, 1.2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(-10.2, -19.5, 1.6, 0, Math.PI * 2); ctx.arc(10.2, -19.5, 1.6, 0, Math.PI * 2); ctx.fill();

      // Wide Heavy Swept Fortress Wings (Gold Outer Armor Plate)
      const goldGrad = ctx.createLinearGradient(-23, -10, 23, 12);
      goldGrad.addColorStop(0, '#fef08a');
      goldGrad.addColorStop(0.35, '#facc15');
      goldGrad.addColorStop(0.7, '#d97706');
      goldGrad.addColorStop(1, '#fef08a');
      ctx.beginPath();
      ctx.moveTo(0, -22); ctx.lineTo(8, -13); ctx.lineTo(13.5, -7);
      ctx.lineTo(23.5, 1.5); ctx.lineTo(22.5, 10.5); ctx.lineTo(13, 9.5); ctx.lineTo(12, 16);
      ctx.lineTo(5, 13.5); ctx.lineTo(0, 16.5); ctx.lineTo(-5, 13.5); ctx.lineTo(-12, 16);
      ctx.lineTo(-13, 9.5); ctx.lineTo(-22.5, 10.5); ctx.lineTo(-23.5, 1.5);
      ctx.lineTo(-13.5, -7); ctx.lineTo(-8, -13);
      ctx.closePath();
      ctx.fillStyle = goldGrad; ctx.fill();
      ctx.strokeStyle = '#451a03'; ctx.lineWidth = 1.4; ctx.stroke();

      // Heavy Faction-Colored Core Armor Deck (unmistakable Red / Blue / Green / Yellow identity!)
      const gL = ctx.createLinearGradient(-17, -16, 0, 14);
      gL.addColorStop(0, f.hi); gL.addColorStop(0.45, f.main); gL.addColorStop(1, f.mid);
      const gR = ctx.createLinearGradient(0, -16, 17, 14);
      gR.addColorStop(0, f.main); gR.addColorStop(0.55, f.mid); gR.addColorStop(1, f.deep);

      ctx.beginPath();
      ctx.moveTo(0, -18.5); ctx.lineTo(-5.8, -11); ctx.lineTo(-10.5, -5);
      ctx.lineTo(-19.5, 2.5); ctx.lineTo(-18.8, 8); ctx.lineTo(-9.5, 6.5);
      ctx.lineTo(-9, 12.8); ctx.lineTo(-4, 11); ctx.lineTo(0, 13.5);
      ctx.closePath();
      ctx.fillStyle = gL; ctx.fill();
      ctx.strokeStyle = '#fef08a'; ctx.lineWidth = 1.1; ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(0, -18.5); ctx.lineTo(5.8, -11); ctx.lineTo(10.5, -5);
      ctx.lineTo(19.5, 2.5); ctx.lineTo(18.8, 8); ctx.lineTo(9.5, 6.5);
      ctx.lineTo(9, 12.8); ctx.lineTo(4, 11); ctx.lineTo(0, 13.5);
      ctx.closePath();
      ctx.fillStyle = gR; ctx.fill();
      ctx.strokeStyle = '#facc15'; ctx.lineWidth = 1.1; ctx.stroke();

      // Bold Golden Chevrons on Wings (mark of 2x Speed Dreadnought!)
      ctx.strokeStyle = '#fef9c3'; ctx.lineWidth = 2.0; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-16.5, 4.5); ctx.lineTo(-10, -0.5);
      ctx.moveTo(16.5, 4.5); ctx.lineTo(10, -0.5);
      ctx.stroke();

      // Twin Armored Vertical Stabilizers
      ctx.fillStyle = '#0f172a'; ctx.strokeStyle = '#fde047'; ctx.lineWidth = 1.0;
      ctx.beginPath(); ctx.moveTo(-6, 4); ctx.lineTo(-8.5, 13.5); ctx.lineTo(-4.5, 13.5); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(6, 4); ctx.lineTo(8.5, 13.5); ctx.lineTo(4.5, 13.5); ctx.closePath(); ctx.fill(); ctx.stroke();

      // Armored Golden-Crystal Command Bridge Dome
      const cg = ctx.createRadialGradient(-1, -7.5, 1, 0, -5.5, 7);
      cg.addColorStop(0, '#ffffff');
      cg.addColorStop(0.35, '#fef08a');
      cg.addColorStop(0.75, '#f59e0b');
      cg.addColorStop(1, '#78350f');
      ctx.fillStyle = cg;
      ctx.beginPath(); ctx.ellipse(0, -5.5, 3.8, 6.8, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.0; ctx.stroke();

      // Central Energy Reactor Core
      ctx.fillStyle = '#e0f2fe';
      ctx.beginPath(); ctx.arc(0, 4.5, 2.8, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#fde047'; ctx.lineWidth = 1.1; ctx.stroke();
      ctx.restore();

      // 4) Rotating Golden Hexagonal Invincible Fortress Shield + 6 Orbiting Energy Nodes!
      if (!mini) {
        ctx.save();
        ctx.rotate(t * 0.85);
        ctx.strokeStyle = 'rgba(254,240,138,0.95)';
        ctx.lineWidth = 2.2;
        ctx.shadowColor = '#facc15';
        ctx.shadowBlur = 10;
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
          const a = (i * 60) * Math.PI / 180;
          const hx = Math.cos(a) * 33.5, hy = Math.sin(a) * 33.5;
          if (i === 0) ctx.moveTo(hx, hy); else ctx.lineTo(hx, hy);
        }
        ctx.closePath(); ctx.stroke();

        // 6 Glowing Golden Shield Nodes at Hex Vertices
        ctx.fillStyle = '#ffffff';
        for (let i = 0; i < 6; i++) {
          const a = (i * 60) * Math.PI / 180;
          ctx.beginPath();
          ctx.arc(Math.cos(a) * 33.5, Math.sin(a) * 33.5, 2.7, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();

        // 5) High-Contrast Crown Pill Badge: Faction Color + Gold Trim + "👑 红·替身×2"
        const shortColor = { red: '红', blue: '蓝', green: '绿', yellow: '黄' }[seat] || '';
        ctx.save();
        ctx.shadowColor = 'rgba(0,0,0,0.9)'; ctx.shadowBlur = 6; ctx.shadowOffsetY = 2;
        ctx.fillStyle = f.deep;
        ctx.strokeStyle = '#fde047';
        ctx.lineWidth = 2.0;
        rrect(ctx, -38, -48, 76, 18, 9);
        ctx.fill(); ctx.stroke();
        ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
        ctx.fillStyle = '#fef08a';
        ctx.font = '900 10.5px "PingFang SC", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(`👑${shortColor}·替身×2`, 0, -35.5);
        ctx.restore();
      }
    } else {
      // ==================== STANDARD SLEEK INTERCEPTOR FIGHTER JET ====================
      const sc = mini ? 0.62 : 1.04;

      ctx.save(); ctx.translate(4.5, 5.5); ctx.rotate(rotDeg * Math.PI / 180); ctx.scale(sc, sc);
      ctx.fillStyle = 'rgba(2,6,18,0.62)';
      ctx.beginPath(); ctx.moveTo(0, -18); ctx.lineTo(5, -6); ctx.lineTo(18, 5); ctx.lineTo(18, 10); ctx.lineTo(6, 7); ctx.lineTo(9, 15); ctx.lineTo(0, 12); ctx.lineTo(-9, 15); ctx.lineTo(-6, 7); ctx.lineTo(-18, 10); ctx.lineTo(-18, 5); ctx.lineTo(-5, -6); ctx.closePath(); ctx.fill(); ctx.restore();

      ctx.save(); ctx.rotate(rotDeg * Math.PI / 180); ctx.scale(sc, sc);
      const fl = 8 + Math.sin(t * 28 + x) * 2.2;
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      [-3.8, 3.8].forEach(nx => {
        const fg = ctx.createLinearGradient(nx, 12, nx, 12 + fl);
        fg.addColorStop(0, '#ffffff'); fg.addColorStop(0.35, f.hi); fg.addColorStop(1, 'rgba(56,189,248,0)');
        ctx.fillStyle = fg; ctx.beginPath(); ctx.ellipse(nx, 12 + fl * 0.45, 1.9, fl * 0.52, 0, 0, Math.PI * 2); ctx.fill();
      });
      ctx.restore();

      const gL = ctx.createLinearGradient(-16, -14, 0, 14), gR = ctx.createLinearGradient(0, -14, 16, 14);
      gL.addColorStop(0, f.hi); gL.addColorStop(0.42, f.main); gL.addColorStop(1, f.mid);
      gR.addColorStop(0, f.main); gR.addColorStop(0.5, f.mid); gR.addColorStop(1, f.deep);

      ctx.beginPath(); ctx.moveTo(0, -19); ctx.lineTo(-3.5, -10); ctx.lineTo(-6, -5); ctx.lineTo(-18, 4.5); ctx.lineTo(-17.5, 9.5); ctx.lineTo(-7, 6.5); ctx.lineTo(-5.5, 11); ctx.lineTo(-10, 14.5); ctx.lineTo(-9.5, 16.5); ctx.lineTo(-3.5, 14); ctx.lineTo(0, 15); ctx.closePath();
      ctx.fillStyle = gL; ctx.fill(); ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 0.9; ctx.stroke();

      ctx.beginPath(); ctx.moveTo(0, -19); ctx.lineTo(3.5, -10); ctx.lineTo(6, -5); ctx.lineTo(18, 4.5); ctx.lineTo(17.5, 9.5); ctx.lineTo(7, 6.5); ctx.lineTo(5.5, 11); ctx.lineTo(10, 14.5); ctx.lineTo(9.5, 16.5); ctx.lineTo(3.5, 14); ctx.lineTo(0, 15); ctx.closePath();
      ctx.fillStyle = gR; ctx.fill(); ctx.strokeStyle = 'rgba(2,6,23,0.85)'; ctx.lineWidth = 0.9; ctx.stroke();

      ctx.fillStyle = '#0f172a'; ctx.fillRect(-5.8, -4.5, 2.2, 8.5); ctx.fillRect(3.6, -4.5, 2.2, 8.5);
      ctx.strokeStyle = 'rgba(255,255,255,0.82)'; ctx.lineWidth = 1.3;
      ctx.beginPath(); ctx.moveTo(-14.5, 4.5); ctx.lineTo(-7.5, -0.5); ctx.moveTo(14.5, 4.5); ctx.lineTo(7.5, -0.5); ctx.stroke();

      ctx.fillStyle = '#1e293b'; ctx.strokeStyle = f.hi; ctx.lineWidth = 0.7;
      ctx.beginPath(); ctx.moveTo(-4, 5); ctx.lineTo(-6.2, 13.5); ctx.lineTo(-3.2, 13.5); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(4, 5); ctx.lineTo(6.2, 13.5); ctx.lineTo(3.2, 13.5); ctx.closePath(); ctx.fill(); ctx.stroke();

      const cg = ctx.createLinearGradient(-2.5, -11, 2.5, -2);
      cg.addColorStop(0, '#e0f2fe'); cg.addColorStop(0.45, '#0284c7'); cg.addColorStop(1, '#082f49');
      ctx.fillStyle = cg; ctx.beginPath(); ctx.ellipse(0, -6.8, 2.5, 5.4, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#bae6fd'; ctx.lineWidth = 0.7; ctx.stroke();
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.ellipse(-0.8, -8.5, 0.8, 2.1, -0.2, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }

    if (hasEven && !mini) {
      const ex = isTitan ? 24 : 15, ey = isTitan ? -22 : -14;
      ctx.fillStyle = '#083344'; ctx.strokeStyle = '#22d3ee'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(ex, ey, 9, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#67e8f9'; ctx.font = '900 9.5px "PingFang SC", sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('偶', ex, ey + 3);
    }

    if (label && !mini) {
      const ly = isTitan ? 32 : 22;
      ctx.fillStyle = 'rgba(2,6,23,0.94)'; ctx.strokeStyle = hlColor; ctx.lineWidth = 1.2;
      const tw = Math.max(54, label.length * 10.5 + 14);
      rrect(ctx, -tw / 2, ly, tw, 17, 8.5); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#ffffff'; ctx.font = 'bold 9.5px "PingFang SC", sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(label, 0, ly + 11.5);
    }
    ctx.restore();
  }
}
