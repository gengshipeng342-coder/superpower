// Authentic Classic Aeroplane Chess (15x15) Top-Down Luxury Tactical Renderer + Hit Testing
// Matches classic Aeroplane Chess geometry: 45° chamfered corners, split inner shortcut triangles,
// unmistakable directional flying-shortcut flight lanes (start -> mini-planes -> crossing -> landing),
// crisp circular white landing pads, home-entry arrows, takeoff double-arrows, and 4-arrowhead finish core!
import {
  FACTION_META, OUTER_PATH, OUTER_COLOR_CYCLE, HOME_LANES, PREV_FACTION
} from './shared/constants.js';

const SIZE = 780;
const CELL = 48; // 15 * 48 = 720
const PAD = (SIZE - 15 * CELL) / 2; // 30
const MID = SIZE / 2;
const BAY_W = 3.72 * CELL;

// 4 Corner Airport Hangars + Takeoff Launch Pads (pointing directly onto FIRST_OUTER_IDX)
const BAY_LAYOUT = {
  green:  { bx: PAD + 2,                  by: PAD + 2,                  tx: PAD + 0.5 * CELL,  ty: PAD + 3.56 * CELL, launchAngle: 180, baseRot: 90  },
  blue:   { bx: PAD + 15 * CELL - BAY_W - 2, by: PAD + 2,               tx: PAD + 11.44 * CELL, ty: PAD + 0.5 * CELL, launchAngle: 270, baseRot: 180 },
  yellow: { bx: PAD + 2,                  by: PAD + 15 * CELL - BAY_W - 2, tx: PAD + 3.56 * CELL, ty: PAD + 14.5 * CELL, launchAngle: 90,  baseRot: 0   },
  red:    { bx: PAD + 15 * CELL - BAY_W - 2, by: PAD + 15 * CELL - BAY_W - 2, tx: PAD + 14.5 * CELL, ty: PAD + 11.44 * CELL, launchAngle: 0, baseRot: 270 }
};

const HANGAR_SLOTS = [
  [0.29, 0.30, '01'],
  [0.71, 0.30, '02'],
  [0.29, 0.71, '03'],
  [0.71, 0.71, '04']
];

const HOME_ROT = { blue: 180, red: 270, yellow: 0, green: 90 };

// 8 Outer 45° Chamfered Corner Tiles (key = OUTER_PATH index, value = which corner gets chamfered)
const OUTER_CHAMFER_CORNERS = {
  49: 'tl', // [4,0]
  3:  'tr', // [10,0]
  10: 'tr', // [14,4]
  16: 'br', // [14,10]
  23: 'br', // [10,14]
  29: 'bl', // [4,14]
  36: 'bl', // [0,10]
  42: 'tl'  // [0,4]
};

// 4 Home-Entry Outer Tiles (with bold turn-in arrow pointing into home stretch)
const HOME_ENTRY_ARROWS = {
  0:  { angle: 180, seat: 'blue'   }, // [7,0]  -> DOWN into blue home
  13: { angle: 270, seat: 'red'    }, // [14,7] -> LEFT into red home
  26: { angle: 0,   seat: 'yellow' }, // [7,14] -> UP into yellow home
  39: { angle: 90,  seat: 'green'  }  // [0,7]  -> RIGHT into green home
};

// 4 Exact Flying Shortcut Flight Lanes (100% synced with gameEngine progress 18 -> 30!)
// angle: 0=UP, 90=RIGHT, 180=DOWN, 270=LEFT
const SHORTCUT_LANES = [
  { seat: 'yellow', startIdx: 46, endIdx: 6,  start: [4, 3],   end: [10, 3],  cross: [7, 3],  angle: 90,  label: '黄直飞 ▶' },
  { seat: 'green',  startIdx: 7,  endIdx: 19, start: [11, 4],  end: [11, 10], cross: [11, 7], angle: 180, label: '绿直飞 ▼' },
  { seat: 'blue',   startIdx: 20, endIdx: 32, start: [10, 11], end: [4, 11],  cross: [7, 11], angle: 270, label: '◀ 蓝直飞' },
  { seat: 'red',    startIdx: 33, endIdx: 45, start: [3, 10],  end: [3, 4],   cross: [3, 7],  angle: 0,   label: '▲ 红直飞' }
];

const SHORTCUT_TILE_MAP = new Map();
for (const sc of SHORTCUT_LANES) {
  SHORTCUT_TILE_MAP.set(sc.startIdx, { role: 'start', seat: sc.seat, angle: sc.angle });
  SHORTCUT_TILE_MAP.set(sc.endIdx,   { role: 'end',   seat: sc.seat, angle: sc.angle });
}

// 4 Inner Concave Split-Triangle Corners ([4,4], [10,4], [10,10], [4,10]) matching classic Aeroplane Chess
const INNER_SPLIT_CORNERS = [
  { col: 4,  row: 4,  diag: 'tl-br', triA: { seat: 'yellow', angle: 90,  pos: 'tr' }, triB: { seat: 'red',    angle: 0,   pos: 'bl' } },
  { col: 10, row: 4,  diag: 'tr-bl', triA: { seat: 'yellow', angle: 90,  pos: 'tl' }, triB: { seat: 'green',  angle: 180, pos: 'br' } },
  { col: 10, row: 10, diag: 'tl-br', triA: { seat: 'green',  angle: 180, pos: 'tr' }, triB: { seat: 'blue',   angle: 270, pos: 'bl' } },
  { col: 4,  row: 10, diag: 'tr-bl', triA: { seat: 'red',    angle: 0,   pos: 'tl' }, triB: { seat: 'blue',   angle: 270, pos: 'br' } }
];

function cx(col) { return PAD + col * CELL + CELL / 2; }
function cy(row) { return PAD + row * CELL + CELL / 2; }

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
    const [c, r] = OUTER_PATH[pos.outerIdx];
    const [nc, nr] = OUTER_PATH[(pos.outerIdx + 1) % 52];
    const dx = nc - c, dy = nr - r;
    const rot = Math.atan2(dy, dx) * 180 / Math.PI + 90;
    return { x: cx(c), y: cy(r), rot };
  }
  if (pos.zone === 'home' && pos.homeIdx >= 0) {
    const lane = HOME_LANES[pos.homeLane || seat];
    const [c, r] = lane[Math.min(4, Math.max(0, pos.homeIdx))];
    return { x: cx(c), y: cy(r), rot: HOME_ROT[pos.homeLane || seat] };
  }
  // Finished pieces park neatly in center finish quadrant
  const finOffset = { blue: [0, -38], red: [38, 0], yellow: [0, 38], green: [-38, 0] }[seat];
  const spread = (slot - 1.5) * 13;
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
    this.animPositions = new Map();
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

  update(gameState, myPlayerId, targetMode) {
    this.gameState = gameState;
    this.myPlayerId = myPlayerId;
    this.targetMode = targetMode;
  }

  hitTestPiece(clientX, clientY) {
    if (!this.canvas) return null;
    const rect = this.canvas.getBoundingClientRect();
    const x = ((clientX - rect.left) / rect.width) * SIZE;
    const y = ((clientY - rect.top) / rect.height) * SIZE;
    let best = null, bestDist = 46;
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

    // 1. Luxury Framed Square Aeroplane Chess Table Chassis
    this._drawBoardFrame(ctx);

    // 2. 4 Corner Colored Airport Bases + Takeoff Double-Arrows
    for (const seat of ['green', 'blue', 'yellow', 'red']) {
      this._drawAirportBase(ctx, BAY_LAYOUT[seat], seat, isSwapMode, t);
    }

    // 3. 4 Inner Split-Triangle Shortcut Corners ([4,4], [10,4], [10,10], [4,10])
    for (const sc of INNER_SPLIT_CORNERS) {
      this._drawInnerSplitCorner(ctx, sc);
    }

    // 4. 52 Classic Outer Track Tiles (with 45° chamfered corners, circular white pads & arrows!)
    OUTER_PATH.forEach(([col, row], idx) => {
      const seat = OUTER_COLOR_CYCLE[idx % 4];
      const chamfer = OUTER_CHAMFER_CORNERS[idx] || null;
      const homeArrow = HOME_ENTRY_ARROWS[idx] || null;
      const shortcutMeta = SHORTCUT_TILE_MAP.get(idx) || null;
      this._drawOuterTile(ctx, PAD + col * CELL, PAD + row * CELL, seat, {
        chamfer,
        homeArrow,
        shortcutMeta
      }, t);
    });

    // 5. 20 Home-Stretch Colored Corridors (5 tiles per color with crisp white circular landing pads!)
    const convertedLanes = new Set();
    if (st) {
      for (const p of st.players) {
        if (p.portalConverted) convertedLanes.add(PREV_FACTION[p.seat]);
      }
    }
    for (const laneKey of ['blue', 'red', 'yellow', 'green']) {
      const portalGlow = convertedLanes.has(laneKey);
      this._drawHomeCorridorBackdrop(ctx, laneKey, portalGlow);
      HOME_LANES[laneKey].forEach(([col, row]) => {
        this._drawHomeTile(ctx, PAD + col * CELL, PAD + row * CELL, laneKey, {
          portalGlow,
          locked: isSwapMode
        });
      });
    }

    // 6. 4 UNMISTAKABLE FLYING SHORTCUT FLIGHT LANES (Drawn across open gaps & crossing home tile #3!)
    for (const lane of SHORTCUT_LANES) {
      this._drawShortcutFlightLane(ctx, lane, t);
    }

    // 7. Classic 4-Arrowhead Center Finish Core (3x3)
    this._drawCenterFinishCore(ctx, t);

    // 8. Alliance Energy Tethers between Allied Bases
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

    // 9. Draw All Live Pieces
    this.renderedPieces = [];
    if (!st) return;

    const legalSet = new Set(st.legalMovePieceIds || []);
    const allPieces = [];
    for (const p of st.players) {
      for (const pc of p.pieces) allPieces.push(pc);
    }

    const tileBuckets = new Map();
    for (const pc of allPieces) {
      if (pc.zone === 'outer') {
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
      const bKey = pc.zone === 'outer' ? `o_${pc.outerIdx}` : (pc.zone === 'home' ? `h_${pc.homeLane}_${pc.homeIdx}` : null);
      if (bKey && tileBuckets.get(bKey).length > 1) {
        const arr = tileBuckets.get(bKey);
        const idx = arr.indexOf(pc.id);
        const angle = (idx / arr.length) * Math.PI * 2;
        ox = Math.cos(angle) * 10;
        oy = Math.sin(angle) * 10;
      }
      const tx = target.x + ox, ty = target.y + oy;

      let cur = this.animPositions.get(pc.id);
      if (!cur) {
        cur = { x: tx, y: ty, rot: target.rot };
        this.animPositions.set(pc.id, cur);
      } else {
        cur.x += (tx - cur.x) * 0.24;
        cur.y += (ty - cur.y) * 0.24;
        cur.rot = target.rot;
      }

      let selectable = false;
      let hlColor = '#38bdf8';
      let label = '';
      const isChosen = tm && tm.chosenIds && tm.chosenIds.includes(pc.id);

      if (tm) {
        if (tm.cardId === 'move' && pc.ownerId === this.myPlayerId && pc.zone !== 'hangar' && pc.zone !== 'finished') {
          selectable = true; hlColor = '#38bdf8';
          if (isChosen) label = `支配${tm.stepCount}步`;
        } else if (tm.cardId === 'swap' && pc.zone === 'outer') {
          selectable = true; hlColor = '#e879f9';
          if (isChosen) label = `已选${tm.chosenIds.indexOf(pc.id) + 1}/2`;
        } else if (tm.cardId === 'rewind' && pc.zone !== 'finished' && pc.lastPos) {
          selectable = true; hlColor = '#2dd4bf';
          label = isChosen ? `已选${tm.chosenIds.indexOf(pc.id) + 1}/3` : (pc.zone === 'hangar' ? '可复活' : '');
        } else if (tm.cardId === 'titan' && pc.ownerId === this.myPlayerId && pc.zone !== 'finished' && !pc.isTitan) {
          selectable = true; hlColor = '#facc15';
          if (isChosen) label = '进化替身';
        } else if (tm.cardId === 'launch' && pc.ownerId === this.myPlayerId && pc.zone === 'hangar' && !pc.evenLaunch) {
          selectable = true; hlColor = '#22d3ee';
          if (isChosen) label = '绑定偶飞';
        } else if (tm.cardId === 'immune' && pc.isTitan && pc.ownerId !== this.myPlayerId) {
          selectable = true; hlColor = '#60a5fa';
          label = isChosen ? '确认驱散' : '可驱散';
        }
      } else if (legalSet.has(pc.id)) {
        selectable = true;
        hlColor = '#38bdf8';
        label = pc.zone === 'hangar' ? '点击起飞' : '点击走棋';
      }

      this._drawJet(ctx, cur.x, cur.y, cur.rot, pc.seat, {
        isTitan: pc.isTitan,
        hasEven: pc.evenLaunch,
        highlight: selectable || isChosen,
        hlColor: isChosen ? '#fde047' : hlColor,
        mini: pc.zone === 'finished',
        label
      }, t);

      this.renderedPieces.push({ piece: pc, x: cur.x, y: cur.y, r: pc.isTitan ? 40 : 32, selectable });
    }
  }

  // ==================== 1. LUXURY SQUARE BOARD FRAME ====================
  _drawBoardFrame(ctx) {
    // Outer metallic armored bezel
    ctx.save();
    rrect(ctx, 6, 6, SIZE - 12, SIZE - 12, 24);
    const frameGrad = ctx.createLinearGradient(0, 0, SIZE, SIZE);
    frameGrad.addColorStop(0, '#334155');
    frameGrad.addColorStop(0.5, '#0f172a');
    frameGrad.addColorStop(1, '#1e293b');
    ctx.fillStyle = frameGrad;
    ctx.fill();
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2.6;
    ctx.stroke();

    // Inner bright tactical Aeroplane Chess playing surface
    rrect(ctx, PAD - 8, PAD - 8, 15 * CELL + 16, 15 * CELL + 16, 16);
    const deckGrad = ctx.createRadialGradient(MID, MID, 40, MID, MID, SIZE * 0.56);
    deckGrad.addColorStop(0, '#172a46');
    deckGrad.addColorStop(0.65, '#0f1e35');
    deckGrad.addColorStop(1, '#091325');
    ctx.fillStyle = deckGrad;
    ctx.fill();
    ctx.strokeStyle = 'rgba(125,211,252,0.45)';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Subtle radar grid on the 4 open airspace quadrants (so flight shortcut planes pop!)
    ctx.strokeStyle = 'rgba(148,163,184,0.08)';
    ctx.lineWidth = 1;
    for (let i = 1; i < 15; i++) {
      const p = PAD + i * CELL;
      ctx.beginPath(); ctx.moveTo(p, PAD); ctx.lineTo(p, PAD + 15 * CELL); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(PAD, p); ctx.lineTo(PAD + 15 * CELL, p); ctx.stroke();
    }

    // Highlighted light-tinted tactical airspace field inside the cross (classic Aeroplane Chess open field!)
    const innerBoxes = [
      [PAD + 5 * CELL, PAD + 1 * CELL, 5 * CELL, 5 * CELL],
      [PAD + 9 * CELL, PAD + 5 * CELL, 5 * CELL, 5 * CELL],
      [PAD + 5 * CELL, PAD + 9 * CELL, 5 * CELL, 5 * CELL],
      [PAD + 1 * CELL, PAD + 5 * CELL, 5 * CELL, 5 * CELL]
    ];
    ctx.fillStyle = 'rgba(226,232,240,0.065)';
    innerBoxes.forEach(([x, y, w, h]) => { rrect(ctx, x + 2, y + 2, w - 4, h - 4, 8); ctx.fill(); });
    ctx.restore();
  }

  // ==================== 2. CLASSIC COLOR-BLOCKED CORNER AIRPORT BASES ====================
  _drawAirportBase(ctx, bay, seat, lockHangar, t) {
    const f = FACTION_META[seat];
    const { bx, by, tx, ty, launchAngle } = bay;
    const bcx = bx + BAY_W / 2, bcy = by + BAY_W / 2;

    ctx.save();
    // Base drop shadow
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    rrect(ctx, bx + 4, by + 5, BAY_W, BAY_W, 14);
    ctx.fill();

    // Vivid classic faction-colored airport hull (unmistakably Aeroplane Chess!)
    const hullGrad = ctx.createLinearGradient(bx, by, bx + BAY_W, by + BAY_W);
    hullGrad.addColorStop(0, f.main);
    hullGrad.addColorStop(0.55, f.mid);
    hullGrad.addColorStop(1, f.deep);
    rrect(ctx, bx, by, BAY_W, BAY_W, 14);
    ctx.fillStyle = hullGrad;
    ctx.fill();
    ctx.strokeStyle = f.hi;
    ctx.lineWidth = 2.6;
    ctx.stroke();

    // Inner deck trim
    rrect(ctx, bx + 6, by + 6, BAY_W - 12, BAY_W - 12, 10);
    ctx.strokeStyle = 'rgba(255,255,255,0.28)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // 4 Classic Crisp White-Rimmed Circular Aircraft Parking Pads!
    HANGAR_SLOTS.forEach(([sx, sy, num]) => {
      const px = bx + sx * BAY_W, py = by + sy * BAY_W;
      ctx.fillStyle = 'rgba(2,6,23,0.45)';
      ctx.beginPath(); ctx.arc(px + 2, py + 2.5, 25, 0, Math.PI * 2); ctx.fill();

      const pg = ctx.createRadialGradient(px - 5, py - 5, 3, px, py, 25);
      pg.addColorStop(0, '#f8fafc');
      pg.addColorStop(0.76, '#dbeafe');
      pg.addColorStop(1, '#94a3b8');
      ctx.fillStyle = pg;
      ctx.beginPath(); ctx.arc(px, py, 24.5, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = f.deep;
      ctx.lineWidth = 2.2;
      ctx.stroke();

      // Inner dark ring so fighter jet silhouettes stand out sharply
      ctx.fillStyle = 'rgba(15,23,42,0.82)';
      ctx.beginPath(); ctx.arc(px, py, 19.5, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = f.main + 'aa';
      ctx.lineWidth = 1.4;
      ctx.stroke();

      ctx.fillStyle = 'rgba(255,255,255,0.34)';
      ctx.font = 'bold 8.5px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(num, px, py + 15.5);
    });

    // Faction Airport Name Badge
    ctx.fillStyle = 'rgba(2,6,23,0.86)';
    ctx.strokeStyle = f.hi;
    ctx.lineWidth = 1.2;
    rrect(ctx, bcx - 36, by + BAY_W - 18, 72, 16, 8);
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 9.5px "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(f.cn + '基地', bcx, by + BAY_W - 6.5);

    // Classic Takeoff Launch Pad + Directional Double-Arrow pointing straight onto FIRST_OUTER_IDX!
    ctx.save();
    ctx.translate(tx, ty);
    const pulse = 1 + 0.06 * Math.sin(t * 4);
    ctx.fillStyle = '#0f172a';
    ctx.strokeStyle = f.hi;
    ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.arc(0, 0, 17, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

    const tpg = ctx.createRadialGradient(-3, -3, 2, 0, 0, 14);
    tpg.addColorStop(0, f.hi);
    tpg.addColorStop(0.6, f.main);
    tpg.addColorStop(1, f.mid);
    ctx.fillStyle = tpg;
    ctx.beginPath(); ctx.arc(0, 0, 13.5, 0, Math.PI * 2); ctx.fill();

    // Directional takeoff arrow pointing toward first tile
    ctx.save();
    ctx.rotate(launchAngle * Math.PI / 180);
    ctx.scale(pulse, pulse);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(0, -9.5);
    ctx.lineTo(7, 2.5);
    ctx.lineTo(2.8, 2.5);
    ctx.lineTo(2.8, 8.5);
    ctx.lineTo(-2.8, 8.5);
    ctx.lineTo(-2.8, 2.5);
    ctx.lineTo(-7, 2.5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    ctx.restore();

    if (lockHangar) {
      ctx.fillStyle = 'rgba(127,29,29,0.94)';
      ctx.strokeStyle = '#f87171';
      ctx.lineWidth = 1.6;
      rrect(ctx, bcx - 42, bcy - 13, 84, 26, 13);
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#fecaca';
      ctx.font = '900 11px "PingFang SC", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('🔒 基地禁换', bcx, bcy + 4);
    }
    ctx.restore();
  }

  // ==================== 3. 4 INNER SPLIT-TRIANGLE SHORTCUT CORNERS ====================
  _drawInnerSplitCorner(ctx, sc) {
    const x = PAD + sc.col * CELL;
    const y = PAD + sc.row * CELL;
    const w = CELL;

    const drawTri = (pts, seat, arrowAngle, centroid) => {
      const f = FACTION_META[seat];
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      ctx.lineTo(pts[1][0], pts[1][1]);
      ctx.lineTo(pts[2][0], pts[2][1]);
      ctx.closePath();
      const g = ctx.createLinearGradient(x, y, x + w, y + w);
      g.addColorStop(0, f.main);
      g.addColorStop(1, f.mid);
      ctx.fillStyle = g;
      ctx.fill();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2;
      ctx.stroke();

      // White circular arrow badge inside the triangle (exact classic Aeroplane Chess look!)
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.beginPath(); ctx.arc(centroid[0], centroid[1], 8.5, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = f.deep;
      ctx.lineWidth = 1.2;
      ctx.stroke();
      this._drawSmallArrow(ctx, centroid[0], centroid[1], arrowAngle, 5.5, f.mid);
      ctx.restore();
    };

    if (sc.diag === 'tl-br') {
      // Upper-right triangle (triA) & Lower-left triangle (triB)
      drawTri([[x, y], [x + w, y], [x + w, y + w]], sc.triA.seat, sc.triA.angle, [x + w * 0.68, y + w * 0.32]);
      drawTri([[x, y], [x + w, y + w], [x, y + w]], sc.triB.seat, sc.triB.angle, [x + w * 0.32, y + w * 0.68]);
    } else {
      // Upper-left triangle (triA) & Lower-right triangle (triB)
      drawTri([[x, y], [x + w, y], [x, y + w]], sc.triA.seat, sc.triA.angle, [x + w * 0.32, y + w * 0.32]);
      drawTri([[x + w, y], [x + w, y + w], [x, y + w]], sc.triB.seat, sc.triB.angle, [x + w * 0.68, y + w * 0.68]);
    }
  }

  // ==================== 4. CLASSIC OUTER TILES (WITH 45° CHAMFERED CORNERS & WHITE PADS) ====================
  _drawOuterTile(ctx, x, y, seat, opts, t) {
    const { chamfer, homeArrow, shortcutMeta } = opts;
    const f = FACTION_META[seat];
    const p = 1.8;
    const tx = x + p, ty = y + p, tw = CELL - p * 2;
    const cut = tw * 0.48;

    ctx.save();
    // Build tile path (standard rounded rect OR classic 45° chamfered Aeroplane Chess corner!)
    if (chamfer) {
      ctx.beginPath();
      if (chamfer === 'tl') {
        ctx.moveTo(tx + cut, ty); ctx.lineTo(tx + tw, ty); ctx.lineTo(tx + tw, ty + tw); ctx.lineTo(tx, ty + tw); ctx.lineTo(tx, ty + cut);
      } else if (chamfer === 'tr') {
        ctx.moveTo(tx, ty); ctx.lineTo(tx + tw - cut, ty); ctx.lineTo(tx + tw, ty + cut); ctx.lineTo(tx + tw, ty + tw); ctx.lineTo(tx, ty + tw);
      } else if (chamfer === 'br') {
        ctx.moveTo(tx, ty); ctx.lineTo(tx + tw, ty); ctx.lineTo(tx + tw, ty + tw - cut); ctx.lineTo(tx + tw - cut, ty + tw); ctx.lineTo(tx, ty + tw);
      } else { // 'bl'
        ctx.moveTo(tx, ty); ctx.lineTo(tx + tw, ty); ctx.lineTo(tx + tw, ty + tw); ctx.lineTo(tx + cut, ty + tw); ctx.lineTo(tx, ty + tw - cut);
      }
      ctx.closePath();
    } else {
      rrect(ctx, tx, ty, tw, tw, 6);
    }

    const g = ctx.createLinearGradient(tx, ty, tx + tw, ty + tw);
    g.addColorStop(0, f.hi);
    g.addColorStop(0.28, f.main);
    g.addColorStop(1, f.mid);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = shortcutMeta ? '#ffffff' : 'rgba(15,23,42,0.92)';
    ctx.lineWidth = shortcutMeta ? 2.2 : 1.8;
    ctx.stroke();

    // Classic glossy top highlight
    ctx.save();
    ctx.clip();
    const sheen = ctx.createLinearGradient(tx, ty, tx, ty + tw * 0.45);
    sheen.addColorStop(0, 'rgba(255,255,255,0.34)');
    sheen.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = sheen;
    ctx.fillRect(tx, ty, tw, tw * 0.45);
    ctx.restore();

    // Shift circular pad slightly away from 45° chamfer edge so it sits visually centered
    let cxo = 0, cyo = 0;
    if (chamfer === 'tl') { cxo = 3.5; cyo = 3.5; }
    else if (chamfer === 'tr') { cxo = -3.5; cyo = 3.5; }
    else if (chamfer === 'br') { cxo = -3.5; cyo = -3.5; }
    else if (chamfer === 'bl') { cxo = 3.5; cyo = -3.5; }

    const tcx = x + CELL / 2 + cxo;
    const tcy = y + CELL / 2 + cyo;
    const padR = chamfer ? 12.5 : 14.5;

    // Classic Crisp White Landing Circle (instantly recognizable Aeroplane Chess pad!)
    ctx.fillStyle = 'rgba(248,250,252,0.92)';
    ctx.beginPath(); ctx.arc(tcx, tcy, padR, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = f.deep;
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Home-stretch turn-in arrow (progress 50 entry!)
    if (homeArrow) {
      this._drawSmallArrow(ctx, tcx, tcy, homeArrow.angle, 8.5, f.mid);
    }

    // Shortcut START or END unmistakable directional marker inside the tile!
    if (shortcutMeta) {
      const pulse = 0.85 + 0.15 * Math.sin(t * 5);
      ctx.save();
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 2.2;
      ctx.globalAlpha = pulse;
      ctx.beginPath(); ctx.arc(tcx, tcy, padR + 2.5, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();

      if (shortcutMeta.role === 'start') {
        // Bold solid takeoff arrow pointing straight down the flying shortcut!
        this._drawSmallArrow(ctx, tcx, tcy, shortcutMeta.angle, 9.2, f.mid);
      } else {
        // Landing target chevron + dot showing "LAND HERE!"
        this._drawSmallArrow(ctx, tcx, tcy, shortcutMeta.angle, 8.2, f.deep);
      }
    }

    ctx.restore();
  }

  // ==================== 5. CONTINUOUS HOME-STRETCH CORRIDORS ====================
  _drawHomeCorridorBackdrop(ctx, laneKey, portalGlow) {
    const f = FACTION_META[laneKey];
    const cells = HOME_LANES[laneKey];
    const c0 = cells[0], c4 = cells[4];
    const minC = Math.min(c0[0], c4[0]), maxC = Math.max(c0[0], c4[0]);
    const minR = Math.min(c0[1], c4[1]), maxR = Math.max(c0[1], c4[1]);
    const x = PAD + minC * CELL + 1.5;
    const y = PAD + minR * CELL + 1.5;
    const w = (maxC - minC + 1) * CELL - 3;
    const h = (maxR - minR + 1) * CELL - 3;

    ctx.save();
    rrect(ctx, x, y, w, h, 8);
    ctx.fillStyle = portalGlow ? '#4338ca' : f.mid;
    ctx.fill();
    ctx.strokeStyle = portalGlow ? '#a5b4fc' : f.hi;
    ctx.lineWidth = 2.2;
    ctx.stroke();
    ctx.restore();
  }

  _drawHomeTile(ctx, x, y, seat, opts = {}) {
    const { portalGlow = false, locked = false } = opts;
    const f = FACTION_META[seat];
    const tcx = x + CELL / 2, tcy = y + CELL / 2;

    ctx.save();
    const p = 3;
    rrect(ctx, x + p, y + p, CELL - p * 2, CELL - p * 2, 6);
    const g = ctx.createLinearGradient(x, y, x + CELL, y + CELL);
    if (portalGlow) {
      g.addColorStop(0, '#818cf8'); g.addColorStop(1, '#312e81');
    } else {
      g.addColorStop(0, f.hi); g.addColorStop(0.45, f.main); g.addColorStop(1, f.mid);
    }
    ctx.fillStyle = g;
    ctx.fill();

    // Crisp classic white circular landing pad
    ctx.fillStyle = 'rgba(248,250,252,0.94)';
    ctx.beginPath(); ctx.arc(tcx, tcy, 14.5, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = portalGlow ? '#312e81' : f.deep;
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Subtle directional chevron guiding toward finish core
    this._drawSmallArrow(ctx, tcx, tcy, HOME_ROT[seat], 5.5, portalGlow ? '#4f46e5' : f.main + '66');

    if (locked) {
      ctx.fillStyle = 'rgba(127,29,29,0.88)';
      ctx.beginPath(); ctx.arc(tcx, tcy, 10, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fecaca';
      ctx.font = 'bold 10px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('🔒', tcx, tcy + 3.5);
    }
    ctx.restore();
  }

  // ==================== 6. UNMISTAKABLE FLYING SHORTCUT FLIGHT LANES (起飞点 ━━✈━━✈━━▶ 落点!) ====================
  _drawShortcutFlightLane(ctx, lane, t) {
    const f = FACTION_META[lane.seat];
    const sx = cx(lane.start[0]), sy = cy(lane.start[1]);
    const ex = cx(lane.end[0]),   ey = cy(lane.end[1]);
    const dx = ex - sx, dy = ey - sy;
    const len = Math.hypot(dx, dy);
    const ux = dx / len, uy = dy / len;

    // Start & end right at the inner edges of the exact start tile and exact landing tile!
    const x1 = sx + ux * (CELL * 0.44);
    const y1 = sy + uy * (CELL * 0.44);
    const x2 = ex - ux * (CELL * 0.48);
    const y2 = ey - uy * (CELL * 0.48);

    ctx.save();
    // 1. Dark contrast backing strip so the dotted flight line pops cleanly even across the home lane!
    ctx.strokeStyle = 'rgba(2, 6, 23, 0.72)';
    ctx.lineWidth = 11;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();

    // 2. Glowing faction-colored aura
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = `rgba(${f.rgb[0]},${f.rgb[1]},${f.rgb[2]},0.48)`;
    ctx.lineWidth = 9;
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    ctx.restore();

    // 3. Classic Aeroplane Chess bold dashed flight track marching strictly from START -> END!
    ctx.strokeStyle = f.hi;
    ctx.lineWidth = 4.2;
    ctx.setLineDash([8, 6]);
    ctx.lineDashOffset = -t * 36;
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    ctx.setLineDash([]);

    // 4. Crisp Arrowhead pointing directly into the exact landing tile!
    ctx.save();
    ctx.translate(x2 + ux * 5, y2 + uy * 5);
    ctx.rotate(lane.angle * Math.PI / 180);
    ctx.fillStyle = f.hi;
    ctx.strokeStyle = '#020617';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(0, -10);
    ctx.lineTo(8.5, 5);
    ctx.lineTo(0, 2);
    ctx.lineTo(-8.5, 5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // 5. TWO iconic directional colored Mini-Planes along the two open stretches (just like the reference image!)
    for (const frac of [0.24, 0.74]) {
      const px = sx + dx * frac;
      const py = sy + dy * frac;
      this._drawShortcutMiniPlane(ctx, px, py, lane.angle, f);
    }

    // 6. Start-point "起飞" micro-badge & End-point "落点" ring cue so players instantly read "从哪飞到哪"!
    const isHoriz = (lane.angle === 90 || lane.angle === 270);
    const labelOffX = isHoriz ? 0 : (lane.seat === 'green' ? 25 : -25);
    const labelOffY = isHoriz ? (lane.seat === 'yellow' ? -18 : 18) : 0;
    const lx = sx + dx * 0.24 + labelOffX;
    const ly = sy + dy * 0.24 + labelOffY;
    ctx.fillStyle = 'rgba(2,6,23,0.9)';
    ctx.strokeStyle = f.main;
    ctx.lineWidth = 1.2;
    rrect(ctx, lx - 24, ly - 8.5, 48, 17, 8.5);
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = f.hi;
    ctx.font = '900 9.5px "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(lane.label, lx, ly + 3.2);

    ctx.restore();
  }

  _drawShortcutMiniPlane(ctx, x, y, angleDeg, f) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angleDeg * Math.PI / 180);

    // Shadow
    ctx.fillStyle = 'rgba(2,6,23,0.75)';
    ctx.beginPath(); ctx.arc(0, 0, 12.5, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = f.hi;
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // Crisp mini-fighter plane pointing strictly in flight direction (UP in local coords)
    ctx.fillStyle = f.main;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(0, -10);
    ctx.lineTo(2.4, -3);
    ctx.lineTo(9.5, 2.5);
    ctx.lineTo(9.5, 5.2);
    ctx.lineTo(2.4, 3.2);
    ctx.lineTo(4.2, 8.5);
    ctx.lineTo(0, 6.8);
    ctx.lineTo(-4.2, 8.5);
    ctx.lineTo(-2.4, 3.2);
    ctx.lineTo(-9.5, 5.2);
    ctx.lineTo(-9.5, 2.5);
    ctx.lineTo(-2.4, -3);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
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

  // ==================== 7. CLASSIC 4-ARROWHEAD CENTER FINISH CORE ====================
  _drawCenterFinishCore(ctx, t) {
    const ex = PAD + 6 * CELL, ey = PAD + 6 * CELL, ew = 3 * CELL;
    ctx.save();

    // Outer frame
    rrect(ctx, ex, ey, ew, ew, 10);
    ctx.fillStyle = '#0f172a';
    ctx.fill();
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 2.6;
    ctx.stroke();

    // 4 Iconic Colored Finish Triangles meeting cleanly at the center X!
    const quads = [
      { pts: [[ex + 3, ey + 3], [ex + ew - 3, ey + 3], [MID, MID]],           seat: 'blue',   ax: MID,      ay: ey + 24,      ang: 180 },
      { pts: [[ex + ew - 3, ey + 3], [ex + ew - 3, ey + ew - 3], [MID, MID]], seat: 'red',    ax: ex + ew - 24, ay: MID,      ang: 270 },
      { pts: [[ex + ew - 3, ey + ew - 3], [ex + 3, ey + ew - 3], [MID, MID]], seat: 'yellow', ax: MID,      ay: ey + ew - 24, ang: 0   },
      { pts: [[ex + 3, ey + ew - 3], [ex + 3, ey + 3], [MID, MID]],           seat: 'green',  ax: ex + 24,  ay: MID,          ang: 90  }
    ];
    for (const q of quads) {
      const f = FACTION_META[q.seat];
      ctx.beginPath();
      ctx.moveTo(q.pts[0][0], q.pts[0][1]);
      ctx.lineTo(q.pts[1][0], q.pts[1][1]);
      ctx.lineTo(q.pts[2][0], q.pts[2][1]);
      ctx.closePath();
      const g = ctx.createLinearGradient(q.pts[0][0], q.pts[0][1], MID, MID);
      g.addColorStop(0, f.main);
      g.addColorStop(1, f.mid);
      ctx.fillStyle = g;
      ctx.fill();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2;
      ctx.stroke();

      // White directional arrow inside each finish arrowhead (just like classic Aeroplane Chess!)
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.beginPath(); ctx.arc(q.ax, q.ay, 10, 0, Math.PI * 2); ctx.fill();
      this._drawSmallArrow(ctx, q.ax, q.ay, q.ang, 6.2, f.mid);
    }

    // Compact glowing Star-Gate center emblem so all 4 colored arrowheads remain prominent!
    const cg = ctx.createRadialGradient(MID, MID, 4, MID, MID, 28);
    cg.addColorStop(0, '#e0f2fe');
    cg.addColorStop(0.4, '#0284c7');
    cg.addColorStop(1, '#082f49');
    ctx.fillStyle = cg;
    ctx.beginPath(); ctx.arc(MID, MID, 26, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#bae6fd';
    ctx.lineWidth = 2.4;
    ctx.stroke();

    ctx.save();
    ctx.translate(MID, MID);
    ctx.rotate(t * 0.7);
    ctx.strokeStyle = 'rgba(224,242,254,0.8)';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([8, 6]);
    ctx.beginPath(); ctx.arc(0, 0, 21, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();

    ctx.fillStyle = '#ffffff';
    ctx.font = '900 12.5px "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.shadowColor = '#0284c7';
    ctx.shadowBlur = 8;
    ctx.fillText('终点', MID, MID + 4.5);
    ctx.shadowBlur = 0;
    ctx.restore();
  }

  // ==================== 8. ENERGY BEAMS (ALLIANCE / SWAP / REWIND) ====================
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

  // ==================== 9. 3D-SHADED TOP-DOWN FIGHTER JET PIECES ====================
  _drawJet(ctx, x, y, rotDeg, seat, opts, t) {
    const { isTitan = false, hasEven = false, highlight = false, hlColor = '#38bdf8', mini = false, label = '' } = opts;
    const f = FACTION_META[seat];
    const sc = mini ? 0.62 : (isTitan ? 1.48 : 1.06);

    ctx.save(); ctx.translate(x, y);
    if (highlight) {
      const r = (isTitan ? 35 : 24) * (0.94 + 0.08 * Math.sin(t * 7));
      ctx.save(); ctx.strokeStyle = hlColor; ctx.lineWidth = 3.2; ctx.setLineDash([6, 4]);
      ctx.shadowColor = hlColor; ctx.shadowBlur = 14;
      ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
    }

    // Offset floating shadow
    ctx.save(); ctx.translate(isTitan ? 7 : 4.5, isTitan ? 9 : 5.5); ctx.rotate(rotDeg * Math.PI / 180); ctx.scale(sc, sc);
    ctx.fillStyle = 'rgba(2,6,18,0.62)';
    ctx.beginPath(); ctx.moveTo(0, -18); ctx.lineTo(5, -6); ctx.lineTo(18, 5); ctx.lineTo(18, 10); ctx.lineTo(6, 7); ctx.lineTo(9, 15); ctx.lineTo(0, 12); ctx.lineTo(-9, 15); ctx.lineTo(-6, 7); ctx.lineTo(-18, 10); ctx.lineTo(-18, 5); ctx.lineTo(-5, -6); ctx.closePath(); ctx.fill(); ctx.restore();

    ctx.save(); ctx.rotate(rotDeg * Math.PI / 180); ctx.scale(sc, sc);
    const fl = 9 + Math.sin(t * 28 + x) * 2.5;
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    (isTitan ? [-8, -3.5, 3.5, 8] : [-3.8, 3.8]).forEach(nx => {
      const fg = ctx.createLinearGradient(nx, 12, nx, 12 + fl);
      fg.addColorStop(0, '#ffffff'); fg.addColorStop(0.35, isTitan ? '#fde047' : f.hi); fg.addColorStop(1, 'rgba(56,189,248,0)');
      ctx.fillStyle = fg; ctx.beginPath(); ctx.ellipse(nx, 12 + fl * 0.45, 2.0, fl * 0.55, 0, 0, Math.PI * 2); ctx.fill();
    });
    ctx.restore();

    const gL = ctx.createLinearGradient(-16, -14, 0, 14), gR = ctx.createLinearGradient(0, -14, 16, 14);
    if (isTitan) {
      gL.addColorStop(0, '#fef9c3'); gL.addColorStop(0.45, '#f59e0b'); gL.addColorStop(1, '#92400e');
      gR.addColorStop(0, '#fde047'); gR.addColorStop(0.5, '#b45309'); gR.addColorStop(1, '#451a03');
    } else {
      gL.addColorStop(0, f.hi); gL.addColorStop(0.42, f.main); gL.addColorStop(1, f.mid);
      gR.addColorStop(0, f.main); gR.addColorStop(0.5, f.mid); gR.addColorStop(1, f.deep);
    }

    ctx.beginPath(); ctx.moveTo(0, -19); ctx.lineTo(-3.5, -10); ctx.lineTo(-6, -5); ctx.lineTo(-18, 4.5); ctx.lineTo(-17.5, 9.5); ctx.lineTo(-7, 6.5); ctx.lineTo(-5.5, 11); ctx.lineTo(-10, 14.5); ctx.lineTo(-9.5, 16.5); ctx.lineTo(-3.5, 14); ctx.lineTo(0, 15); ctx.closePath();
    ctx.fillStyle = gL; ctx.fill(); ctx.strokeStyle = isTitan ? '#fef08a' : '#ffffff'; ctx.lineWidth = 0.9; ctx.stroke();

    ctx.beginPath(); ctx.moveTo(0, -19); ctx.lineTo(3.5, -10); ctx.lineTo(6, -5); ctx.lineTo(18, 4.5); ctx.lineTo(17.5, 9.5); ctx.lineTo(7, 6.5); ctx.lineTo(5.5, 11); ctx.lineTo(10, 14.5); ctx.lineTo(9.5, 16.5); ctx.lineTo(3.5, 14); ctx.lineTo(0, 15); ctx.closePath();
    ctx.fillStyle = gR; ctx.fill(); ctx.strokeStyle = 'rgba(2,6,23,0.85)'; ctx.lineWidth = 0.9; ctx.stroke();

    ctx.fillStyle = '#0f172a'; ctx.fillRect(-5.8, -4.5, 2.2, 8.5); ctx.fillRect(3.6, -4.5, 2.2, 8.5);
    ctx.strokeStyle = isTitan ? '#fef9c3' : 'rgba(255,255,255,0.82)'; ctx.lineWidth = 1.3;
    ctx.beginPath(); ctx.moveTo(-14.5, 4.5); ctx.lineTo(-7.5, -0.5); ctx.moveTo(14.5, 4.5); ctx.lineTo(7.5, -0.5); ctx.stroke();

    ctx.fillStyle = '#1e293b'; ctx.strokeStyle = isTitan ? '#fde047' : f.hi; ctx.lineWidth = 0.7;
    ctx.beginPath(); ctx.moveTo(-4, 5); ctx.lineTo(-6.2, 13.5); ctx.lineTo(-3.2, 13.5); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(4, 5); ctx.lineTo(6.2, 13.5); ctx.lineTo(3.2, 13.5); ctx.closePath(); ctx.fill(); ctx.stroke();

    const cg = ctx.createLinearGradient(-2.5, -11, 2.5, -2);
    cg.addColorStop(0, '#e0f2fe'); cg.addColorStop(0.45, '#0284c7'); cg.addColorStop(1, '#082f49');
    ctx.fillStyle = cg; ctx.beginPath(); ctx.ellipse(0, -6.8, 2.5, 5.4, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#bae6fd'; ctx.lineWidth = 0.7; ctx.stroke();
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.ellipse(-0.8, -8.5, 0.8, 2.1, -0.2, 0, Math.PI * 2); ctx.fill();
    ctx.restore();

    if (isTitan && !mini) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      const sg = ctx.createRadialGradient(-8, -8, 4, 0, 0, 32);
      sg.addColorStop(0, 'rgba(254,249,195,0.06)'); sg.addColorStop(0.72, 'rgba(250,204,21,0.18)'); sg.addColorStop(0.95, 'rgba(253,224,71,0.72)'); sg.addColorStop(1, 'rgba(250,204,21,0)');
      ctx.fillStyle = sg; ctx.beginPath(); ctx.arc(0, 0, 32, 0, Math.PI * 2); ctx.fill();
      ctx.rotate(t * 0.55); ctx.strokeStyle = 'rgba(253,224,71,0.85)'; ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (let i = 0; i < 6; i++) { const a = (i * 60) * Math.PI / 180; if (i === 0) ctx.moveTo(Math.cos(a) * 29, Math.sin(a) * 29); else ctx.lineTo(Math.cos(a) * 29, Math.sin(a) * 29); }
      ctx.closePath(); ctx.stroke(); ctx.restore();
      ctx.fillStyle = 'rgba(113,63,18,0.95)'; ctx.strokeStyle = '#fde047'; ctx.lineWidth = 1.2;
      rrect(ctx, -32, -44, 64, 16, 8); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#fef08a'; ctx.font = '900 9.5px "PingFang SC", sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('⚡ 替身无敌', 0, -33);
    }

    if (hasEven && !mini) {
      ctx.fillStyle = '#083344'; ctx.strokeStyle = '#22d3ee'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(15, -14, 9, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#67e8f9'; ctx.font = '900 9.5px "PingFang SC", sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('偶', 15, -11);
    }

    if (label && !mini) {
      ctx.fillStyle = 'rgba(2,6,23,0.94)'; ctx.strokeStyle = hlColor; ctx.lineWidth = 1.2;
      const tw = Math.max(54, label.length * 10.5 + 14);
      rrect(ctx, -tw / 2, 21, tw, 17, 8.5); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#ffffff'; ctx.font = 'bold 9.5px "PingFang SC", sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(label, 0, 32.5);
    }
    ctx.restore();
  }
}
