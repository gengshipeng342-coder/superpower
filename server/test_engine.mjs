// Automated Rule & Edge-Case Verification Suite for Superpower Aeroplane Chess
import assert from 'node:assert/strict';
import { GameRoom } from './gameEngine.mjs';
import { getOuterIndex, PREV_FACTION } from '../shared/constants.mjs';

function makeRoom(playerCount = 4) {
  const room = new GameRoom('9999', () => {});
  for (let i = 0; i < playerCount; i++) {
    room.addPlayer({ id: `p${i}`, name: `玩家${i + 1}`, isAI: i > 0 });
  }
  const res = room.startGame('p0');
  assert.equal(res.ok, true);
  assert.equal(room.phase, 'PREP_READY', '开局必须先进入手牌记忆准备阶段');
  room.confirmPrepReady('p0');
  return room;
}

// 1. Dealing counts & constraints (2p=8 no ally, 3p=6, 4p=5 max 1 portal)
{
  const r2 = makeRoom(2);
  assert.equal(r2.players[0].hand.length, 8);
  assert.equal(r2.players[1].hand.length, 8);
  assert.equal(r2.players.flatMap(p => p.hand).some(c => c.cardId === 'ally'), false, '2人局必须移出结盟卡');

  // Verify 2 human players MUST BOTH confirm ready before game starts!
  const rPrep = new GameRoom('8888', () => {});
  rPrep.addPlayer({ id: 'h1', name: '玩家A', isAI: false });
  rPrep.addPlayer({ id: 'h2', name: '玩家B', isAI: false });
  rPrep.startGame('h1');
  assert.equal(rPrep.phase, 'PREP_READY');
  rPrep.confirmPrepReady('h1');
  assert.equal(rPrep.phase, 'PREP_READY', '只有1人准备时不能提前开局');
  rPrep.confirmPrepReady('h2');
  assert.notEqual(rPrep.phase, 'PREP_READY', '全员确认准备后正式开局');

  const r3 = makeRoom(3);
  r3.players.forEach(p => assert.equal(p.hand.length, 6));

  for (let t = 0; t < 20; t++) {
    const r4 = makeRoom(4);
    r4.players.forEach(p => {
      assert.equal(p.hand.length, 5);
      const portals = p.hand.filter(c => c.cardId === 'portal').length;
      assert.ok(portals <= 1, '4人局每人最多1张终点转换卡');
    });
  }
  console.log('PASS 1: 2/3/4人发牌张数、2人局去结盟、4人局终点转换限1张校验通过');
}

// 2. 出行卡 (permanent even-launch persists after being bombed) + 己方不允许叠机
{
  const r = makeRoom(4);
  const p0 = r.getCurrentPlayer();
  p0.hand = [{ uid: 'u_launch', cardId: 'launch' }];
  r.phase = 'SKILL_ASK';
  r.skillUsedThisTurn = false;
  const pc0 = p0.pieces[0];
  assert.equal(r.playActiveCard(p0.id, 'u_launch', { pieceId: pc0.id }).ok, true);
  r.resolveImmuneWindow();
  assert.equal(pc0.evenLaunch, true);

  // Even roll (2) can launch pc0
  const sim2 = r.simulatePieceMove(pc0, 2, false);
  assert.equal(sim2.action, 'takeoff');
  r.phase = 'MOVE_SELECT'; r.pendingSteps = 2;
  r.executeMove(p0.id, pc0.id, false);
  assert.equal(pc0.zone, 'takeoff');

  // Rolling 6 ALWAYS allows choosing ANY hangar piece to launch (even when pc0 is already on takeoff!)
  assert.equal(r.simulatePieceMove(p0.pieces[1], 6, false).action, 'takeoff', '掷6必须允许任选停机坪内战机起飞');

  // Wheel > 6 (e.g. 7, 8, 12) MUST NOT launch hangar pieces!
  assert.equal(r.simulatePieceMove(p0.pieces[1], 7, false), null, '转盘大于6不能起飞普通棋子');
  assert.equal(r.simulatePieceMove(p0.pieces[1], 8, false), null, '转盘8点不能起飞普通棋子');
  assert.equal(r.simulatePieceMove(p0.pieces[1], 12, false), null, '转盘12点不能起飞普通棋子');

  // On outer track, no self-stacking is still enforced!
  pc0.zone = 'outer'; pc0.progress = 5; pc0.outerIdx = getOuterIndex(pc0.seat, 5);
  p0.pieces[1].zone = 'outer'; p0.pieces[1].progress = 3; p0.pieces[1].outerIdx = getOuterIndex(pc0.seat, 3);
  assert.equal(r.simulatePieceMove(p0.pieces[1], 2, false), null, '外圈主赛道不允许己方叠机');

  // Same-color jump & shortcut: 6 -> 10, 18 -> 30 -> 34!
  p0.pieces[2].zone = 'takeoff'; p0.pieces[2].progress = 0;
  const sim6 = r.simulatePieceMove(p0.pieces[2], 6, false);
  assert.equal(sim6.finalPos.progress, 10, '起飞后掷6落自身同色格必须跳+4至10');
  assert.equal(sim6.jumped, true);
  p0.pieces[2].zone = 'outer'; p0.pieces[2].progress = 15; p0.pieces[2].outerIdx = getOuterIndex(pc0.seat, 15);
  const sim18 = r.simulatePieceMove(p0.pieces[2], 3, false);
  assert.equal(sim18.shortcut, true);
  assert.equal(sim18.finalPos.progress, 34, '直飞18->30后自身同色继续跳+4至34');

  // Bomb pc0 back to hangar -> evenLaunch must STILL be true!
  const enemy = r.players[1];
  const ep = enemy.pieces[0];
  ep.zone = 'outer'; ep.outerIdx = pc0.outerIdx;
  r.attemptBomb(enemy, ep, { zone: 'outer', outerIdx: 1 }, pc0);
  assert.equal(pc0.zone, 'hangar');
  assert.equal(pc0.evenLaunch, true, '被炸回基地后仍保留偶数出行');
  console.log('PASS 2: 掷6任意起飞 + 转盘>6禁飞 + 同色跳格/直飞连跳 + 出行卡永久偶飞校验通过');
}

// 3. 替身卡 (permanent invincible + 2x speed) & 免疫卡主动驱散
{
  const r = makeRoom(4);
  const p0 = r.getCurrentPlayer();
  const p1 = r.players[1];
  const pc0 = p0.pieces[0];
  pc0.zone = 'outer'; pc0.progress = 1; pc0.outerIdx = getOuterIndex(pc0.seat, 1);
  p0.hand = [{ uid: 'u_titan', cardId: 'titan' }];
  r.phase = 'SKILL_ASK'; r.skillUsedThisTurn = false;
  r.playActiveCard(p0.id, 'u_titan', { pieceId: pc0.id });
  r.resolveImmuneWindow();
  assert.equal(pc0.isTitan, true);

  // Rolling 3 moves 6 steps (2x speed before final 6 tiles!)
  const sim = r.simulatePieceMove(pc0, 3, false);
  assert.equal(sim.effectiveSteps, 6);

  // Invincible to enemy bomb!
  const ep = p1.pieces[0];
  ep.zone = 'outer'; ep.outerIdx = pc0.outerIdx;
  r.attemptBomb(p1, ep, { zone: 'outer', outerIdx: 0 }, pc0);
  assert.equal(pc0.zone, 'outer', '替身战机必须免疫轰炸');

  // Enemy uses Immune Card active dispel on their turn!
  r.turnIdx = 1; r.phase = 'SKILL_ASK'; r.skillUsedThisTurn = false;
  p1.hand = [{ uid: 'u_imm', cardId: 'immune' }];
  assert.equal(r.playActiveCard(p1.id, 'u_imm', { dispelType: 'titan', targetPieceId: pc0.id }).ok, true);
  r.resolveImmuneWindow();
  assert.equal(pc0.isTitan, false, '免疫卡主动驱散成功拆除替身');
  console.log('PASS 3: 替身卡永久无敌/双倍速 + 免疫卡主动驱散校验通过');
}

// 4. 移动卡 (分段走完 11 步，分段可触发同色跳格与直飞，全程免炸共存) & 替换卡 (outer only, hangar/home locked)
{
  const r = makeRoom(4);
  const p0 = r.getCurrentPlayer();
  const p1 = r.players[1];
  const pc0 = p0.pieces[0];
  const ep0 = p1.pieces[0];
  pc0.zone = 'takeoff'; pc0.progress = 0; pc0.outerIdx = -1;
  // Put enemy at progress=14 (where segment 2 jumps to!) -> must coexist with ZERO bombing!
  const targetOuter14 = getOuterIndex(pc0.seat, 14);
  ep0.zone = 'outer'; ep0.progress = 10; ep0.outerIdx = targetOuter14;

  p0.hand = [{ uid: 'u_move', cardId: 'move' }];
  r.phase = 'SKILL_ASK'; r.skillUsedThisTurn = false;
  assert.equal(r.playActiveCard(p0.id, 'u_move', { pieceId: pc0.id }).ok, true);
  r.resolveImmuneWindow();
  assert.equal(r.phase, 'MOVE_CARD_STEP');
  assert.equal(r.moveCardRemaining, 11);

  // Segment 1: 2 steps -> progress 2 (own color!) -> jumps +4 to progress 6 (9 steps left!)
  assert.equal(r.executeMoveCardSegment(p0.id, 2).ok, true);
  assert.equal(pc0.progress, 6, '移动卡第1段走2格落同色格跳至6');
  assert.equal(r.moveCardRemaining, 9);
  assert.equal(r.phase, 'MOVE_CARD_STEP', '未走完11步前必须继续留在移动卡分段阶段');

  // Segment 2: 4 steps -> progress 10 (own color!) -> jumps +4 to progress 14 (coexists with enemy, 5 steps left!)
  assert.equal(r.executeMoveCardSegment(p0.id, 4).ok, true);
  assert.equal(pc0.progress, 14, '移动卡第2段走4格落同色格跳至14');
  assert.equal(ep0.zone, 'outer', '移动卡全程不能轰炸，敌机和平共存');
  assert.equal(r.moveCardRemaining, 5);

  // Segment 3: 4 steps -> progress 18 (shortcut!) -> flies 30 -> jumps +4 to 34 (1 step left!)
  assert.equal(r.executeMoveCardSegment(p0.id, 4).ok, true);
  assert.equal(pc0.progress, 34, '移动卡第3段走4格触发直飞18->30->34');
  assert.equal(r.moveCardRemaining, 1);

  // Segment 4: final 1 step -> progress 35, all 11 steps spent -> turn finishes!
  assert.equal(r.executeMoveCardSegment(p0.id, 1).ok, true);
  assert.equal(pc0.progress, 35);
  assert.equal(r.moveCardRemaining, 0);
  assert.notEqual(r.phase, 'MOVE_CARD_STEP', '走完11步后移动卡结束并流转回合');

  // Swap card rejects hangar & home stretch, accepts 2 outer pieces
  r.turnIdx = 0; r.phase = 'SKILL_ASK'; r.skillUsedThisTurn = false;
  p0.hand = [{ uid: 'u_swap', cardId: 'swap' }];
  assert.ok(r.playActiveCard(p0.id, 'u_swap', { pieceId1: pc0.id, pieceId2: p0.pieces[1].id }).error, '停机坪棋子必须禁换');
  ep0.outerIdx = getOuterIndex(pc0.seat, 22);
  const before1 = pc0.outerIdx, before2 = ep0.outerIdx;
  assert.equal(r.playActiveCard(p0.id, 'u_swap', { pieceId1: pc0.id, pieceId2: ep0.id }).ok, true);
  r.resolveImmuneWindow();
  assert.equal(pc0.outerIdx, before2);
  assert.equal(ep0.outerIdx, before1);
  console.log('PASS 4: 移动卡11步分段连跳免炸 + 替换卡禁区锁定与外圈互换校验通过');
}

// 5. 私密5秒反弹卡 (invisible to others, triggers PAUSED_VFX & counter-bombs attacker!) + 时光倒流复活
{
  const r = makeRoom(4);
  const p0 = r.players[0], p1 = r.players[1];
  const att = p0.pieces[0], vic = p1.pieces[0];
  const sharedOuter = getOuterIndex(p0.seat, 10);
  att.zone = 'outer'; att.progress = 10; att.outerIdx = sharedOuter;
  vic.zone = 'outer'; vic.progress = 20; vic.outerIdx = sharedOuter;
  p1.hand = [{ uid: 'u_ref', cardId: 'reflect' }];

  r.attemptBomb(p0, att, { zone: 'outer', progress: 8, outerIdx: getOuterIndex(p0.seat, 8) }, vic);
  assert.equal(vic.zone, 'hangar');
  // Privacy check!
  assert.equal(r.getStateForPlayer(p0.id).myBombDefense, null, '攻击者绝对看不到受害者的私密反弹弹窗');
  const secret = r.getStateForPlayer(p1.id).myBombDefense;
  assert.ok(secret && secret.hasReflect, '受害者必须能看到私密5秒反弹弹窗');

  // Victim triggers Reflect -> Global Tactical Pause & attacker sent to hangar!
  assert.equal(r.respondPrivateBombDefense(p1.id, secret.id, 'reflect').ok, true);
  assert.equal(r.phase, 'PAUSED_VFX');
  assert.equal(vic.zone, 'outer', '受害者恢复原位');
  assert.equal(att.zone, 'hangar', '攻击者被反炸回基地');

  // Resume & use 时光倒流卡 to revive attacker from hangar!
  r.pauseState.resumeAt = Date.now() - 10;
  r.tick();
  r.turnIdx = 0; r.phase = 'SKILL_ASK'; r.skillUsedThisTurn = false;
  p0.hand = [{ uid: 'u_rew', cardId: 'rewind' }];
  assert.equal(r.playActiveCard(p0.id, 'u_rew', { pieceIds: [att.id] }).ok, true);
  r.resolveImmuneWindow();
  assert.equal(att.zone, 'outer', '时光倒流卡成功将刚被炸回基地的棋子复活回场上');
  console.log('PASS 5: 私密5秒防泄密反弹暂停 + 时光倒流被炸复活校验通过');
}

// 6. 全局5秒免疫手速套娃 (Immune countering Immune!) + 15分钟结盟到期 + 2子进终点自动终点转换
{
  const r = makeRoom(4);
  const p0 = r.players[0], p1 = r.players[1], p2 = r.players[2];
  p0.hand = [{ uid: 'u_ally', cardId: 'ally' }];
  p1.hand = [{ uid: 'u_i1', cardId: 'immune' }];
  p2.hand = [{ uid: 'u_i2', cardId: 'immune' }];
  r.turnIdx = 0; r.phase = 'SKILL_ASK'; r.skillUsedThisTurn = false;
  r.playActiveCard(p0.id, 'u_ally', { targetSeat: p1.seat });
  assert.equal(r.phase, 'IMMUNE_WINDOW');
  // p1 claims Immune #1 -> negates Ally
  assert.equal(r.claimGlobalImmune(p1.id).ok, true);
  // p2 claims Immune #2 -> counters Immune #1, Ally restored!
  assert.equal(r.claimGlobalImmune(p2.id).ok, true);
  r.resolveImmuneWindow();
  assert.equal(r.isAllied(p0.seat, p1.seat), true, '双免疫套娃后原结盟卡恢复生效');

  // Expire 15-min alliance
  r.alliances[0].expiresAt = Date.now() - 10;
  r.tick();
  assert.equal(r.isAllied(p0.seat, p1.seat), false, '15分钟到期结盟自动失效');

  // Auto-trigger 终点转换卡 when 2nd piece reaches finish
  p0.hand = [{ uid: 'u_portal', cardId: 'portal' }];
  p0.pieces[0].zone = 'finished'; p0.pieces[0].progress = 56;
  p0.pieces[1].zone = 'home'; p0.pieces[1].homeLane = p0.seat; p0.pieces[1].homeIdx = 4;
  r.turnIdx = 0; r.phase = 'MOVE_SELECT'; r.pendingSteps = 1;
  r.executeMove(p0.id, p0.pieces[1].id, false);
  assert.equal(p0.portalConverted, true, '2子到达终点自动触发终点转换卡');
  // 3rd piece at progress 37 turns into PREV_FACTION home lane!
  const p3pc = p0.pieces[2];
  p3pc.zone = 'outer'; p3pc.progress = 36; p3pc.outerIdx = getOuterIndex(p0.seat, 36);
  const simConv = r.simulatePieceMove(p3pc, 2, false);
  assert.equal(simConv.finalPos.zone, 'home');
  assert.equal(simConv.finalPos.homeLane, PREV_FACTION[p0.seat], '剩余棋子成功转入逆时针前1/4圈终点道');
  console.log('PASS 6: 全局5秒免疫套娃 + 15分钟结盟失效 + 2子自动终点转换校验通过');
}

console.log('\n✅ ALL 6 TEST SUITES (ALL 10 SUPERPOWER CARDS + CORE RULES) PASSED!');
