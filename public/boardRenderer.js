// Fixed Top-Down Luxury Sci-Fi Warship 15x15 Aeroplane Chess Renderer + Hit Testing
import {
  FACTION_META, OUTER_PATH, OUTER_COLOR_CYCLE, HOME_LANES, PREV_FACTION
} from './shared/constants.mjs';

const SIZE = 780;
const CELL = 46; // 15 * 46 = 690
const PAD = (SIZE - 15 * CELL) / 2; // 45
const MID = SIZE / 2;
const BAY_W = 3.55 * CELL;

const BAY_LAYOUT = {
  green:  { bx: PAD + 4,                by: PAD + 4,                tx: PAD + 20,          ty: PAD + 3.45 * CELL, baseRot: 90  },
  blue:   { bx: PAD + 15 * CELL - BAY_W - 4, by: PAD + 4,           tx: PAD + 11.55 * CELL,ty: PAD + 20,          baseRot: 180 },
  yellow: { bx: PAD + 4,                by: PAD + 15 * CELL - BAY_W - 4, tx: PAD + 3.45 * CELL, ty: PAD + 14.55 * CELL, baseRot: 0   },
  red:    { bx: PAD + 15 * CELL - BAY_W - 4, by: PAD + 15 * CELL - BAY_W - 4, tx: PAD + 14.55 * CELL, ty: PAD + 11.55 * CELL, baseRot: 270 }
};

const HANGAR_SLOTS = [
  [0.28, 0.30, '01'],
  [0.72, 0.30, '02'],
  [0.28, 0.72, '03'],
  [0.72, 0.72, '04']
];

const HOME_ROT = { blue: 180, red: 270, yellow: 0, green: 90 };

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

let metalPatternCanvas = null;
function getMetalPattern(ctx) {
  if (!metalPatternCanvas) {
    metalPatternCanvas = document.createElement('canvas');
    metalPatternCanvas.width = 96; metalPatternCanvas.height = 96;
    const mctx = metalPatternCanvas.getContext('2d');
    mctx.fillStyle = '#1e2c40'; mctx.fillRect(0, 0, 96, 96);
    for (let y = 0; y < 96; y += 2) {
      const v = 26 + ((y * 17) % 14);
      mctx.fillStyle = `rgba(${v + 30},${v + 48},${v + 74},0.22)`;
      mctx.fillRect(0, y, 96, 1);
    }
    mctx.strokeStyle = 'rgba(2,6,23,0.35)'; mctx.lineWidth = 1; mctx.strokeRect(0.5, 0.5, 95, 95);
    mctx.strokeStyle = 'rgba(148,163,184,0.12)';
    mctx.beginPath(); mctx.moveTo(1, 1); mctx.lineTo(95, 1); mctx.moveTo(1, 1); mctx.lineTo(1, 95); mctx.stroke();
  }
  return ctx.createPattern(metalPatternCanvas, 'repeat');
}

export function getPositionPixel(pos, seat, slot) {
  const bay = BAY_LAYOUT[seat];
  if (pos.zone === 'hangar') {
    const [sx, sy] = HANGAR_SLOTS[slot % 4];
    return { x: bay.bx + sx * BAY_W, y: bay.by + sy * BAY_W, rot: bay.baseRot };
  }
  if (pos.zone === 'takeoff') {
    return { x: bay.tx, y: bay.ty, rot: (bay.baseRot + 45) % 360 };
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
  // Finished pieces park neatly in center star-gate quadrant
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
    this.targetMode = null; // null | { cardId, chosenIds:[], stepCount }
    this.animPositions = new Map(); // pieceId -> { x, y, rot }
    this.renderedPieces = []; // [{ piece, x, y, r }] for accurate click hit-testing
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
    let best = null, bestDist = 34;
    // Prefer highlighted/selectable pieces first!
    for (const item of this.renderedPieces) {
      const d = Math.hypot(x - item.x, y - item.y);
      const bonus = item.selectable ? -10 : 0;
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

    // 1. Circular Brushed-Steel Warship Command Table
    const outerR = SIZE * 0.492;
    const tableGrad = ctx.createRadialGradient(MID - 90, MID - 90, 40, MID, MID, outerR);
    tableGrad.addColorStop(0, '#162c49');
    tableGrad.addColorStop(0.65, '#0b182c');
    tableGrad.addColorStop(0.88, '#16263d');
    tableGrad.addColorStop(0.95, '#334155');
    tableGrad.addColorStop(1, '#09101d');
    ctx.fillStyle = tableGrad;
    ctx.beginPath(); ctx.arc(MID, MID, outerR, 0, Math.PI * 2); ctx.fill();

    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = 'rgba(14,165,233,0.32)'; ctx.lineWidth = 14; ctx.beginPath(); ctx.arc(MID, MID, outerR - 14, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(56,189,248,0.85)'; ctx.lineWidth = 3.2; ctx.beginPath(); ctx.arc(MID, MID, outerR - 14, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(224,242,254,0.9)'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(MID, MID, outerR - 14, 0, Math.PI * 2); ctx.stroke();
    for (let i = 0; i < 72; i++) {
      const a = (i / 72) * Math.PI * 2, maj = i % 6 === 0;
      ctx.strokeStyle = maj ? 'rgba(125,211,252,0.75)' : 'rgba(56,189,248,0.28)';
      ctx.lineWidth = maj ? 2 : 1;
      ctx.beginPath();
      ctx.moveTo(MID + Math.cos(a) * (outerR - (maj ? 29 : 24)), MID + Math.sin(a) * (outerR - (maj ? 29 : 24)));
      ctx.lineTo(MID + Math.cos(a) * (outerR - 18), MID + Math.sin(a) * (outerR - 18));
      ctx.stroke();
    }
    ctx.restore();

    // 2. Heavy Brushed-Titanium Cross Chassis
    ctx.save(); ctx.fillStyle = 'rgba(0,0,0,0.68)'; ctx.filter = 'blur(10px)';
    rrect(ctx, PAD + 4 * CELL - 2, PAD, 7 * CELL + 16, 15 * CELL + 16, 22); ctx.fill();
    rrect(ctx, PAD - 2, PAD + 4 * CELL, 15 * CELL + 16, 7 * CELL + 16, 22); ctx.fill();
    ctx.restore();

    ctx.save(); ctx.fillStyle = getMetalPattern(ctx);
    rrect(ctx, PAD + 4 * CELL - 8, PAD - 8, 7 * CELL + 16, 15 * CELL + 16, 20); ctx.fill();
    rrect(ctx, PAD - 8, PAD + 4 * CELL - 8, 15 * CELL + 16, 7 * CELL + 16, 20); ctx.fill();
    ctx.strokeStyle = '#64748b'; ctx.lineWidth = 2.5;
    rrect(ctx, PAD + 4 * CELL - 8, PAD - 8, 7 * CELL + 16, 15 * CELL + 16, 20); ctx.stroke();
    rrect(ctx, PAD - 8, PAD + 4 * CELL - 8, 15 * CELL + 16, 7 * CELL + 16, 20); ctx.stroke();
    ctx.restore();

    // 3. 4 Glowing Flying Shortcut Conduits
    [
      { x1: cx(4.5), y1: cy(3),   x2: cx(9.5), y2: cy(3),   f: FACTION_META.yellow },
      { x1: cx(11),  y1: cy(4.5), x2: cx(11),  y2: cy(9.5), f: FACTION_META.green  },
      { x1: cx(9.5), y1: cy(11),  x2: cx(4.5), y2: cy(11),  f: FACTION_META.blue   },
      { x1: cx(3),   y1: cy(9.5), x2: cx(3),   y2: cy(4.5), f: FACTION_META.red    }
    ].forEach(s => {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = `rgba(${s.f.rgb[0]},${s.f.rgb[1]},${s.f.rgb[2]},0.30)`; ctx.lineWidth = 10; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(s.x1, s.y1); ctx.lineTo(s.x2, s.y2); ctx.stroke();
      ctx.strokeStyle = s.f.hi; ctx.lineWidth = 3; ctx.setLineDash([9, 7]); ctx.lineDashOffset = -t * 32;
      ctx.beginPath(); ctx.moveTo(s.x1, s.y1); ctx.lineTo(s.x2, s.y2); ctx.stroke();
      ctx.setLineDash([]); ctx.restore();
    });

    // 4. 4 Corner Aircraft Carrier Hangars
    for (const seat of ['green', 'blue', 'yellow', 'red']) {
      this._drawCarrierBay(ctx, BAY_LAYOUT[seat], seat, isSwapMode, t);
    }

    // 5. 52 Outer Luxury Armored Glass Tiles
    OUTER_PATH.forEach(([col, row], idx) => {
      this._drawTile(ctx, PAD + col * CELL, PAD + row * CELL, OUTER_COLOR_CYCLE[idx % 4], {});
    });

    // 6. 20 Home-Stretch Tiles (with Portal Conversion & Swap Lock cues!)
    const convertedLanes = new Set();
    if (st) {
      for (const p of st.players) {
        if (p.portalConverted) convertedLanes.add(PREV_FACTION[p.seat]);
      }
    }
    for (const laneKey of ['blue', 'red', 'yellow', 'green']) {
      const portalGlow = convertedLanes.has(laneKey);
      HOME_LANES[laneKey].forEach(([col, row]) => {
        this._drawTile(ctx, PAD + col * CELL, PAD + row * CELL, laneKey, { isHome: true, portalGlow, locked: isSwapMode });
      });
    }

    // 7. Center 3x3 Holographic Star-Gate Core
    this._drawCenterCore(ctx, t);

    // 8. Alliance Energy Tethers between Allied Carrier Bays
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

    // 9. Draw All Live Pieces (with smooth lerp animation & target highlights!)
    this.renderedPieces = [];
    if (!st) return;

    const legalSet = new Set(st.legalMovePieceIds || []);
    const allPieces = [];
    for (const p of st.players) {
      for (const pc of p.pieces) allPieces.push(pc);
    }

    // Offset overlapping pieces on the same tile slightly so coexisting enemies are BOTH clearly visible & clickable!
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

    // Draw Rewind preview arrows for currently selected rewind pieces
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

    // Draw Swap preview beam if 2 pieces chosen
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
        ox = Math.cos(angle) * 9;
        oy = Math.sin(angle) * 9;
      }
      const tx = target.x + ox, ty = target.y + oy;

      // Smooth interpolation for gliding planes
      let cur = this.animPositions.get(pc.id);
      if (!cur) {
        cur = { x: tx, y: ty, rot: target.rot };
        this.animPositions.set(pc.id, cur);
      } else {
        cur.x += (tx - cur.x) * 0.22;
        cur.y += (ty - cur.y) * 0.22;
        cur.rot = target.rot;
      }

      // Determine highlight / selectability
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

      this.renderedPieces.push({ piece: pc, x: cur.x, y: cur.y, r: pc.isTitan ? 32 : 24, selectable });
    }
  }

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

  _drawCarrierBay(ctx, bay, seat, lockHangar, t) {
    const f = FACTION_META[seat];
    const { bx, by, tx, ty } = bay;
    const bcx = bx + BAY_W / 2, bcy = by + BAY_W / 2;

    ctx.save(); ctx.fillStyle = 'rgba(0,0,0,0.62)'; ctx.filter = 'blur(7px)';
    rrect(ctx, bx + 7, by + 9, BAY_W, BAY_W, 20); ctx.fill(); ctx.restore();

    ctx.save();
    ctx.strokeStyle = '#334155'; ctx.lineWidth = 22; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(bcx, bcy); ctx.lineTo(tx, ty); ctx.stroke();
    ctx.strokeStyle = f.main; ctx.lineWidth = 4; ctx.setLineDash([7, 6]); ctx.lineDashOffset = -t * 28;
    ctx.shadowColor = f.glow; ctx.shadowBlur = 10;
    ctx.beginPath(); ctx.moveTo(bcx, bcy); ctx.lineTo(tx, ty); ctx.stroke(); ctx.setLineDash([]); ctx.restore();

    ctx.save();
    ctx.fillStyle = '#0f172a'; ctx.strokeStyle = f.main; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(tx, ty, 18, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    const tpg = ctx.createRadialGradient(tx - 4, ty - 4, 2, tx, ty, 16);
    tpg.addColorStop(0, f.hi); tpg.addColorStop(0.55, f.main); tpg.addColorStop(1, f.deep);
    ctx.fillStyle = tpg; ctx.beginPath(); ctx.arc(tx, ty, 13, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.font = '900 10px "PingFang SC", sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('起飞', tx, ty + 3.5); ctx.restore();

    const hullGrad = ctx.createLinearGradient(bx, by, bx + BAY_W, by + BAY_W);
    hullGrad.addColorStop(0, '#475569'); hullGrad.addColorStop(0.4, '#1e293b'); hullGrad.addColorStop(1, '#0b1220');
    rrect(ctx, bx, by, BAY_W, BAY_W, 20); ctx.fillStyle = hullGrad; ctx.fill(); ctx.strokeStyle = f.main; ctx.lineWidth = 2.6; ctx.stroke();

    rrect(ctx, bx + 7, by + 7, BAY_W - 14, BAY_W - 14, 15);
    ctx.fillStyle = getMetalPattern(ctx); ctx.fill();
    ctx.fillStyle = `rgba(${f.rgb[0]},${f.rgb[1]},${f.rgb[2]},0.16)`; ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.16)'; ctx.lineWidth = 1.2; ctx.stroke();

    ctx.save(); ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.lineWidth = 1.6; ctx.setLineDash([8, 6]);
    ctx.beginPath(); ctx.moveTo(bcx, by + 14); ctx.lineTo(bcx, by + BAY_W - 14); ctx.moveTo(bx + 14, bcy); ctx.lineTo(bx + BAY_W - 14, bcy); ctx.stroke(); ctx.setLineDash([]);
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = i % 2 === 0 ? 'rgba(250,204,21,0.55)' : 'rgba(15,23,42,0.75)';
      ctx.fillRect(bx + 26 + i * 16, by + 10, 12, 4);
    }
    ctx.restore();

    HANGAR_SLOTS.forEach(([sx, sy, num]) => {
      const px = bx + sx * BAY_W, py = by + sy * BAY_W;
      rrect(ctx, px - 25, py - 24, 50, 48, 12);
      const pg = ctx.createLinearGradient(px - 25, py - 24, px + 25, py + 24);
      pg.addColorStop(0, '#070e1c'); pg.addColorStop(1, '#1e2f4a');
      ctx.fillStyle = pg; ctx.fill();
      ctx.strokeStyle = lockHangar ? '#ef4444' : f.main + 'aa'; ctx.lineWidth = 1.6; ctx.stroke();
      ctx.strokeStyle = `rgba(${f.rgb[0]},${f.rgb[1]},${f.rgb[2]},0.35)`; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(px, py, 16, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.28)'; ctx.font = 'bold 9px monospace'; ctx.textAlign = 'left';
      ctx.fillText(num, px - 20, py - 12);
    });

    const isLeft = (seat === 'green' || seat === 'yellow'), isTop = (seat === 'green' || seat === 'blue');
    const ix = isLeft ? bx + 5 : bx + BAY_W - 31, iy = isTop ? by + 5 : by + BAY_W - 31;
    ctx.fillStyle = 'rgba(0,0,0,0.58)'; rrect(ctx, ix + 5, iy + 6, 26, 26, 6); ctx.fill();
    const ig = ctx.createLinearGradient(ix, iy, ix + 26, iy + 26);
    ig.addColorStop(0, '#64748b'); ig.addColorStop(0.5, '#334155'); ig.addColorStop(1, '#0f172a');
    rrect(ctx, ix, iy, 26, 26, 6); ctx.fillStyle = ig; ctx.fill(); ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 1.2; ctx.stroke();
    ctx.fillStyle = f.hi; ctx.fillRect(ix + 5, iy + 4, 16, 3);
    ctx.save(); ctx.translate(ix + 13, iy + 15); ctx.rotate(t * 2.4);
    ctx.strokeStyle = '#e2e8f0'; ctx.lineWidth = 2.2; ctx.beginPath(); ctx.moveTo(-7, 0); ctx.lineTo(7, 0); ctx.stroke();
    ctx.fillStyle = f.main; ctx.beginPath(); ctx.arc(0, 0, 2.5, 0, Math.PI * 2); ctx.fill(); ctx.restore();

    ctx.fillStyle = 'rgba(2,8,22,0.88)'; ctx.strokeStyle = f.main; ctx.lineWidth = 1.1;
    rrect(ctx, bcx - 36, by + BAY_W - 21, 72, 16, 8); ctx.fill(); ctx.stroke();
    ctx.fillStyle = f.hi; ctx.font = '900 10px "PingFang SC", sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(f.cn + '母舰', bcx, by + BAY_W - 9.5);

    if (lockHangar) {
      ctx.fillStyle = 'rgba(127,29,29,0.94)'; ctx.strokeStyle = '#f87171'; ctx.lineWidth = 1.6;
      rrect(ctx, bcx - 42, bcy - 13, 84, 26, 13); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#fecaca'; ctx.font = '900 11px "PingFang SC", sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('🔒 基地禁换', bcx, bcy + 4);
    }
  }

  _drawTile(ctx, x, y, seat, opts = {}) {
    const { isHome = false, portalGlow = false, locked = false } = opts;
    const f = FACTION_META[seat], pad = 2.5, tw = CELL - pad * 2;
    ctx.fillStyle = 'rgba(2,6,18,0.72)'; rrect(ctx, x + pad + 1.5, y + pad + 2, tw, tw, 9); ctx.fill();
    const bg = ctx.createLinearGradient(x + pad, y + pad, x + pad + tw, y + pad + tw);
    bg.addColorStop(0, '#94a3b8'); bg.addColorStop(0.5, '#334155'); bg.addColorStop(1, '#090f1d');
    rrect(ctx, x + pad, y + pad, tw, tw, 9); ctx.fillStyle = bg; ctx.fill();

    const ip = pad + 2.6, itw = CELL - ip * 2;
    const g = ctx.createLinearGradient(x + ip, y + ip, x + ip + itw, y + ip + itw);
    if (portalGlow) { g.addColorStop(0, '#a5b4fc'); g.addColorStop(0.5, '#4f46e5'); g.addColorStop(1, '#1e1b4b'); }
    else if (isHome) { g.addColorStop(0, f.hi); g.addColorStop(0.45, f.main); g.addColorStop(1, f.mid); }
    else { g.addColorStop(0, f.main); g.addColorStop(0.55, f.mid); g.addColorStop(1, f.deep); }
    rrect(ctx, x + ip, y + ip, itw, itw, 6.5); ctx.fillStyle = g; ctx.fill();

    ctx.save(); rrect(ctx, x + ip, y + ip, itw, itw * 0.45, 6);
    const sp = ctx.createLinearGradient(x + ip, y + ip, x + ip, y + ip + itw * 0.45);
    sp.addColorStop(0, 'rgba(255,255,255,0.42)'); sp.addColorStop(1, 'rgba(255,255,255,0.02)');
    ctx.fillStyle = sp; ctx.fill(); ctx.restore();

    const tcx = x + CELL / 2, tcy = y + CELL / 2;
    ctx.strokeStyle = 'rgba(255,255,255,0.48)'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(tcx, tcy, itw * 0.30, 0, Math.PI * 2); ctx.stroke();

    if (locked) {
      ctx.fillStyle = 'rgba(127,29,29,0.82)'; ctx.beginPath(); ctx.arc(tcx, tcy, 9.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fecaca'; ctx.font = 'bold 10px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('🔒', tcx, tcy + 3.5);
    }
  }

  _drawCenterCore(ctx, t) {
    const ex = PAD + 6 * CELL, ey = PAD + 6 * CELL, ew = 3 * CELL;
    ctx.save();
    rrect(ctx, ex + 1, ey + 1, ew - 2, ew - 2, 14);
    ctx.fillStyle = '#0f172a'; ctx.fill(); ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 3; ctx.stroke();
    [
      [[ex + 4, ey + 4], [ex + ew - 4, ey + 4], [MID, MID], FACTION_META.blue],
      [[ex + ew - 4, ey + 4], [ex + ew - 4, ey + ew - 4], [MID, MID], FACTION_META.red],
      [[ex + ew - 4, ey + ew - 4], [ex + 4, ey + ew - 4], [MID, MID], FACTION_META.yellow],
      [[ex + 4, ey + ew - 4], [ex + 4, ey + 4], [MID, MID], FACTION_META.green]
    ].forEach(([p1, p2, p3, f]) => {
      ctx.beginPath(); ctx.moveTo(...p1); ctx.lineTo(...p2); ctx.lineTo(...p3); ctx.closePath();
      ctx.fillStyle = f.mid; ctx.fill(); ctx.strokeStyle = f.hi; ctx.lineWidth = 1.4; ctx.stroke();
    });
    const cg = ctx.createRadialGradient(MID, MID, 6, MID, MID, 44);
    cg.addColorStop(0, '#e0f2fe'); cg.addColorStop(0.35, '#0ea5e9'); cg.addColorStop(0.75, '#082f49'); cg.addColorStop(1, '#020617');
    ctx.fillStyle = cg; ctx.beginPath(); ctx.arc(MID, MID, 44, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#7dd3fc'; ctx.lineWidth = 2.8; ctx.stroke();
    ctx.save(); ctx.translate(MID, MID); ctx.rotate(t * 0.7);
    ctx.strokeStyle = 'rgba(224,242,254,0.85)'; ctx.lineWidth = 2; ctx.setLineDash([12, 8]);
    ctx.beginPath(); ctx.arc(0, 0, 36, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
    ctx.fillStyle = '#ffffff'; ctx.font = '900 14px "PingFang SC", sans-serif'; ctx.textAlign = 'center';
    ctx.shadowColor = '#0284c7'; ctx.shadowBlur = 10; ctx.fillText('星门终点', MID, MID + 5);
    ctx.shadowBlur = 0; ctx.restore();
  }

  _drawJet(ctx, x, y, rotDeg, seat, opts, t) {
    const { isTitan = false, hasEven = false, highlight = false, hlColor = '#38bdf8', mini = false, label = '' } = opts;
    const f = FACTION_META[seat];
    const sc = mini ? 0.62 : (isTitan ? 1.48 : 1.04);

    ctx.save(); ctx.translate(x, y);
    if (highlight) {
      const r = (isTitan ? 35 : 23) * (0.94 + 0.08 * Math.sin(t * 7));
      ctx.save(); ctx.strokeStyle = hlColor; ctx.lineWidth = 2.8; ctx.setLineDash([6, 4]);
      ctx.shadowColor = hlColor; ctx.shadowBlur = 14;
      ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
    }

    // Offset floating shadow
    ctx.save(); ctx.translate(isTitan ? 8 : 5, isTitan ? 10 : 6); ctx.rotate(rotDeg * Math.PI / 180); ctx.scale(sc, sc);
    ctx.fillStyle = 'rgba(2,6,18,0.62)'; ctx.filter = 'blur(2.4px)';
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
    ctx.fillStyle = gL; ctx.fill(); ctx.strokeStyle = isTitan ? '#fef08a' : f.hi; ctx.lineWidth = 0.85; ctx.stroke();

    ctx.beginPath(); ctx.moveTo(0, -19); ctx.lineTo(3.5, -10); ctx.lineTo(6, -5); ctx.lineTo(18, 4.5); ctx.lineTo(17.5, 9.5); ctx.lineTo(7, 6.5); ctx.lineTo(5.5, 11); ctx.lineTo(10, 14.5); ctx.lineTo(9.5, 16.5); ctx.lineTo(3.5, 14); ctx.lineTo(0, 15); ctx.closePath();
    ctx.fillStyle = gR; ctx.fill(); ctx.strokeStyle = 'rgba(2,6,23,0.75)'; ctx.lineWidth = 0.85; ctx.stroke();

    ctx.fillStyle = '#0f172a'; ctx.fillRect(-5.8, -4.5, 2.2, 8.5); ctx.fillRect(3.6, -4.5, 2.2, 8.5);
    ctx.strokeStyle = isTitan ? '#fef9c3' : 'rgba(255,255,255,0.75)'; ctx.lineWidth = 1.3;
    ctx.beginPath(); ctx.moveTo(-14.5, 4.5); ctx.lineTo(-7.5, -0.5); ctx.moveTo(14.5, 4.5); ctx.lineTo(7.5, -0.5); ctx.stroke();

    ctx.fillStyle = '#1e293b'; ctx.strokeStyle = isTitan ? '#fde047' : f.hi; ctx.lineWidth = 0.7;
    ctx.beginPath(); ctx.moveTo(-4, 5); ctx.lineTo(-6.2, 13.5); ctx.lineTo(-3.2, 13.5); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(4, 5); ctx.lineTo(6.2, 13.5); ctx.lineTo(3.2, 13.5); ctx.closePath(); ctx.fill(); ctx.stroke();

    const cg = ctx.createLinearGradient(-2.5, -11, 2.5, -2);
    cg.addColorStop(0, '#e0f2fe'); cg.addColorStop(0.45, '#0284c7'); cg.addColorStop(1, '#082f49');
    ctx.fillStyle = cg; ctx.beginPath(); ctx.ellipse(0, -6.8, 2.5, 5.4, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#bae6fd'; ctx.lineWidth = 0.7; ctx.stroke();
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.ellipse(-0.8, -8.5, 0.8, 2.1, -0.2, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(-17, 6.5, 1.3, 0, Math.PI * 2); ctx.arc(17, 6.5, 1.3, 0, Math.PI * 2); ctx.fill();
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
