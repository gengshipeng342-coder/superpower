// Smart AI Bot Decision Engine for Superpower Aeroplane Chess
import { QUICK_EMOTES } from '../shared/constants.mjs';

export function stepAIBots(room) {
  if (room.phase === 'LOBBY' || room.phase === 'FINISHED' || room.phase === 'PAUSED_VFX') return;

  // 1. Check if any AI has a Private 5s Bomb Defense pending
  for (const def of room.pendingBombDefenses.slice()) {
    const victim = room.getPlayerById(def.victimId);
    if (victim && victim.isAI && Math.random() < 0.72) {
      const choice = def.hasReflect ? 'reflect' : (def.hasImmune ? 'immune' : 'skip');
      room.respondPrivateBombDefense(victim.id, def.id, choice);
      return;
    }
  }

  // 2. Check if any AI wants to react in Global 5s Immune Window (25% chance against high-threat cards)
  if (room.phase === 'IMMUNE_WINDOW' && room.pendingCardPlay) {
    const play = room.pendingCardPlay;
    const highThreat = ['titan', 'swap', 'rewind', 'ally'].includes(play.cardId);
    if (highThreat && play.immuneStack.length === 0) {
      const topCaster = play.playerId;
      for (const p of room.players) {
        if (p.isAI && p.id !== topCaster && p.hand.some(c => c.cardId === 'immune')) {
          if (Math.random() < 0.22) {
            room.claimGlobalImmune(p.id);
            return;
          }
        }
      }
    }
    return;
  }

  // 3. Active Turn AI Actions
  const cur = room.getCurrentPlayer();
  if (!cur || !cur.isAI) return;

  // Occasional fun AI emote
  if (Math.random() < 0.08) {
    room.sendEmote(cur.id, QUICK_EMOTES[Math.floor(Math.random() * QUICK_EMOTES.length)]);
  }

  if (room.phase === 'SKILL_ASK') {
    const chosen = chooseAICardPlay(room, cur);
    if (chosen) {
      room.playActiveCard(cur.id, chosen.uid, chosen.params);
    } else {
      room.skipSkillAsk(cur.id);
    }
    return;
  }

  if (room.phase === 'ROLL_CHOICE') {
    if (cur.wheelCharges > 0 && Math.random() < 0.75) {
      room.useQuantumWheel(cur.id);
    } else {
      room.rollDice(cur.id);
    }
    return;
  }

  if (room.phase === 'ROLL_WAIT') {
    room.rollDice(cur.id);
    return;
  }

  if (room.phase === 'WHEEL_CHOOSE') {
    // Pick 6 if any piece in hangar, else pick exact finish distance or 6
    const hasHangar = cur.pieces.some(pc => pc.zone === 'hangar');
    let bestVal = hasHangar ? 6 : 6;
    for (const pc of cur.pieces) {
      if (pc.zone === 'home') {
        const dist = 5 - pc.homeIdx;
        if (dist >= 1 && dist <= 6) { bestVal = dist; break; }
      }
    }
    room.chooseWheelCustomValue(cur.id, bestVal);
    return;
  }

  if (room.phase === 'MOVE_CARD_STEP') {
    const legal = room.getMoveCardLegalSteps(cur);
    if (legal.length === 0) return;
    const pc = cur.pieces.find(x => x.id === room.moveCardPieceId);
    // Smart AI segmented Move Card: prefer finishing > shortcut > same-color jump (shortest steps to chain!) > max steps!
    let bestStep = legal[legal.length - 1], bestScore = -999;
    for (const s of legal) {
      const sim = room.simulatePieceMove(pc, s, true);
      if (!sim) continue;
      let score = s * 1.2;
      if (sim.finalPos.zone === 'finished') score += 600;
      if (sim.shortcut) score += 260 - s * 5;
      else if (sim.jumped) score += 120 - s * 6; // Prefer shortest hop to trigger same-color jump and save remaining steps!
      if (score > bestScore) { bestScore = score; bestStep = s; }
    }
    room.executeMoveCardSegment(cur.id, bestStep);
    return;
  }

  if (room.phase === 'MOVE_SELECT') {
    const moves = room.getLegalMoves(cur, room.pendingSteps, false);
    if (moves.length === 0) {
      room.finishTurnStep();
      return;
    }
    // Score moves: finish > shortcut > bomb enemy > takeoff > jump > highest progress
    let best = moves[0], bestScore = -999;
    const allPieces = room.getAllPieces();
    for (const m of moves) {
      let score = 0;
      const fp = m.finalPos;
      if (fp.zone === 'finished') score += 500;
      if (m.shortcut) score += 180;
      if (m.jumped) score += 70;
      if (m.action === 'takeoff') score += 95;
      if (fp.zone === 'outer') {
        const hitsEnemy = allPieces.some(o => o.seat !== cur.seat && o.zone === 'outer' && o.outerIdx === fp.outerIdx && !o.isTitan && !room.isAllied(cur.seat, o.seat));
        if (hitsEnemy) score += 140;
      }
      score += (fp.progress || 0) * 1.5;
      if (score > bestScore) { bestScore = score; best = m; }
    }
    room.executeMove(cur.id, best.pieceId, false);
  }
}

function chooseAICardPlay(room, ai) {
  if (Math.random() > 0.55) return null; // Don't burn every card turn 1
  const allPieces = room.getAllPieces();

  // Priority 1: Titan on furthest non-finished piece
  const titanCard = ai.hand.find(c => c.cardId === 'titan');
  if (titanCard && room.canPlayerUseCardNow(ai, 'titan')) {
    const target = ai.pieces.filter(pc => pc.zone !== 'finished' && !pc.isTitan).sort((a, b) => b.progress - a.progress)[0];
    if (target) return { uid: titanCard.uid, params: { pieceId: target.id } };
  }

  // Priority 2: Launch card on hangar piece
  const launchCard = ai.hand.find(c => c.cardId === 'launch');
  if (launchCard && room.canPlayerUseCardNow(ai, 'launch')) {
    const target = ai.pieces.find(pc => pc.zone === 'hangar' && !pc.evenLaunch);
    if (target) return { uid: launchCard.uid, params: { pieceId: target.id } };
  }

  // Priority 3: Wheel card
  const wheelCard = ai.hand.find(c => c.cardId === 'wheel');
  if (wheelCard && ai.wheelCharges === 0 && ai.pieces.some(pc => pc.zone !== 'hangar' && pc.zone !== 'finished')) {
    return { uid: wheelCard.uid, params: {} };
  }

  // Priority 4: Move card (pick furthest on-board piece)
  const moveCard = ai.hand.find(c => c.cardId === 'move');
  if (moveCard && room.canPlayerUseCardNow(ai, 'move')) {
    const target = ai.pieces
      .filter(pc => pc.zone !== 'hangar' && pc.zone !== 'finished')
      .sort((a, b) => b.progress - a.progress)[0];
    if (target) return { uid: moveCard.uid, params: { pieceId: target.id } };
  }

  // Priority 5: Swap own lagging outer piece with leading enemy outer piece
  const swapCard = ai.hand.find(c => c.cardId === 'swap');
  if (swapCard && room.canPlayerUseCardNow(ai, 'swap')) {
    const myOuter = ai.pieces.filter(pc => pc.zone === 'outer').sort((a, b) => a.progress - b.progress)[0];
    const enemyOuter = allPieces.filter(pc => pc.seat !== ai.seat && pc.zone === 'outer').sort((a, b) => b.progress - a.progress)[0];
    if (myOuter && enemyOuter && enemyOuter.progress > myOuter.progress + 12) {
      return { uid: swapCard.uid, params: { pieceId1: myOuter.id, pieceId2: enemyOuter.id } };
    }
  }

  // Priority 6: Ally with a random opponent in 3-4 player game
  const allyCard = ai.hand.find(c => c.cardId === 'ally');
  if (allyCard && room.canPlayerUseCardNow(ai, 'ally')) {
    const target = room.players.find(op => op.seat !== ai.seat && !room.isAllied(ai.seat, op.seat));
    if (target) return { uid: allyCard.uid, params: { targetSeat: target.seat } };
  }

  return null;
}
