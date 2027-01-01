// Shared Constants, 15x15 Aeroplane Chess Geometry & 10 Superpower Cards

export const SEAT_ORDER = ['red', 'yellow', 'green', 'blue']; // Turn order clockwise or standard 4-corner seating

export const FACTION_META = {
  blue:   { id: 'blue',   cn: '苍穹蓝', hi: '#7dd3fc', main: '#0ea5e9', mid: '#0369a1', deep: '#082f49', glow: '#38bdf8', rgb: [14, 165, 233] },
  red:    { id: 'red',    cn: '绯红赤', hi: '#fda4af', main: '#f43f5e', mid: '#be123c', deep: '#4c0519', glow: '#fb7185', rgb: [244, 63, 94] },
  yellow: { id: 'yellow', cn: '耀金黄', hi: '#fef08a', main: '#eab308', mid: '#a16207', deep: '#422006', glow: '#facc15', rgb: [234, 179, 8] },
  green:  { id: 'green',  cn: '翡翠绿', hi: '#86efac', main: '#22c55e', mid: '#15803d', deep: '#052e16', glow: '#4ade80', rgb: [34, 197, 94] }
};

// Clockwise 52-tile outer loop on 15x15 grid (0..14)
export const OUTER_PATH = [
  [7,0],[8,0],[9,0],[10,0],[10,1],[10,2],[10,3],
  [11,4],[12,4],[13,4],[14,4],[14,5],[14,6],[14,7],[14,8],[14,9],[14,10],[13,10],[12,10],[11,10],
  [10,11],[10,12],[10,13],[10,14],[9,14],[8,14],[7,14],[6,14],[5,14],[4,14],[4,13],[4,12],[4,11],
  [3,10],[2,10],[1,10],[0,10],[0,9],[0,8],[0,7],[0,6],[0,5],[0,4],[1,4],[2,4],[3,4],
  [4,3],[4,2],[4,1],[4,0],[5,0],[6,0]
];

export const OUTER_COLOR_CYCLE = ['blue', 'red', 'yellow', 'green'];

export const HOME_LANES = {
  blue:   [[7,1],[7,2],[7,3],[7,4],[7,5]],
  red:    [[13,7],[12,7],[11,7],[10,7],[9,7]],
  yellow: [[7,13],[7,12],[7,11],[7,10],[7,9]],
  green:  [[1,7],[2,7],[3,7],[4,7],[5,7]]
};

// First outer tile index (progress = 1) for each faction
export const FIRST_OUTER_IDX = {
  blue: 3,
  red: 16,
  yellow: 29,
  green: 42
};

// Counter-clockwise adjacent faction (1/4 circle earlier) for 终点转换卡
export const PREV_FACTION = {
  red: 'blue',
  yellow: 'red',
  green: 'yellow',
  blue: 'green'
};

// Which faction's home stretch tile #2 (index 2) gets crossed by each faction's flying shortcut (progress 18 -> 30)
export const SHORTCUT_CROSS_HOME = {
  green:  { lane: 'red',    homeIdx: 2 },
  blue:   { lane: 'yellow', homeIdx: 2 },
  red:    { lane: 'green',  homeIdx: 2 },
  yellow: { lane: 'blue',   homeIdx: 2 }
};

export const WHEEL_SECTORS = [
  { label: '7', val: 7, color: '#0ea5e9' },
  { label: '8', val: 8, color: '#6366f1' },
  { label: '9', val: 9, color: '#14b8a6' },
  { label: '10', val: 10, color: '#f59e0b' },
  { label: '11', val: 11, color: '#ec4899' },
  { label: '12', val: 12, color: '#ef4444' },
  { label: '12', val: 12, color: '#dc2626' },
  { label: '自选1~6', val: 'choose', color: '#eab308' }
];

export const COMMANDERS = [
  { id: 'cmd_red',    name: '赤焰上将·凯罗', title: '绯红猎隼舰队', color: '#f43f5e' },
  { id: 'cmd_blue',   name: '雷霆司令·万斯', title: '苍穹幽灵舰队', color: '#38bdf8' },
  { id: 'cmd_green',  name: '幽影元帅·瓦伦', title: '翡翠毒蛇舰队', color: '#34d399' },
  { id: 'cmd_yellow', name: '耀日女皇·索莉', title: '耀金先锋舰队', color: '#facc15' },
  { id: 'cmd_extra1', name: '星港领航·凌霜', title: '轨道特遣编队', color: '#a855f7' },
  { id: 'cmd_extra2', name: '破晓机长·黎明', title: '银翼护卫舰队', color: '#fb923c' }
];

export const QUICK_EMOTES = [
  '🚀 起飞出击！',
  '💣 小心背后！',
  '🛰️ 雷达锁定',
  '😎 稳如泰山',
  '⚡ 反弹警告',
  '🤝 结盟否？',
  '😱 别换我啊！',
  '🔥 连续6点！'
];

export const CARD_DEFS = {
  move: {
    id: 'move', name: '移动卡', qty: 4, type: '行进', rarity: '精良', color: '#38bdf8', img: 'card_move', active: true,
    timing: '己方回合开始前主动发动（替代本次掷骰）',
    target: '己方 1 颗已在场上的棋子（共 11 步可分段走完）',
    short: '分段支配11步',
    desc: '支配己方 1 颗棋子共 11 步，要求一次用完且支持分段前进（先走几步落同色触发跳格/直飞，再继续走完剩余步数），全程免炸。',
    bullets: [
      '指定己方 1 颗场上棋子，获得总计 11 步的行进点数（须全部走完）',
      '支持自由分段前进：可先走几格停在同色格触发跳格(+4)或直飞航线，再继续走完剩余步数',
      '整个 11 步移动期间绝对不触发轰炸，落在敌方格时双方和平共存'
    ]
  },
  wheel: {
    id: 'wheel', name: '转盘卡', qty: 4, type: '命运', rarity: '稀有', color: '#f59e0b', img: 'card_wheel', active: true,
    timing: '激活后分两回合各用 1 次（可不连续、随时用）',
    target: '替代本回合普通骰子',
    short: '高收益转盘×2',
    desc: '8扇区高收益量子转盘 [7,8,9,10,11,12,12,任意自选1~6点]，分两回合各用一次，随时可用，全场公开播报。',
    bullets: [
      '1 张转盘卡提供 2 次转盘机会，分两回合各用 1 次（可保留隔回合用）',
      '拥有转盘次数时，每回合会询问使用普通骰子还是转盘技能卡',
      '8 扇区含 7~12 高点数与「任意自选 1~6 点」，服务端随机并播报全员'
    ]
  },
  swap: {
    id: 'swap', name: '替换卡', qty: 3, type: '战术', rarity: '史诗', color: '#c084fc', img: 'card_swap', active: true,
    timing: '己方回合开始前主动发动',
    target: '主赛道（外圈 52 格）任意 2 颗棋子',
    short: '换外圈任意2子',
    desc: '交换主赛道外圈上任意 2 颗棋子的位置（含两颗敌机）；禁止替换停机坪内、终点前 6 格安全区及已到达终点的棋子。',
    bullets: [
      '可自由点选主赛道外圈上的任意 2 颗棋子（包括互换两颗敌机）',
      '禁区保护：停机坪内、终点前 6 格安全道、已到终点棋子不可被换',
      '打出后触发全局 5 秒免疫手速抢答窗，无人免疫即刻互换位置'
    ]
  },
  rewind: {
    id: 'rewind', name: '时光倒流卡', qty: 2, type: '时空', rarity: '传说', color: '#2dd4bf', img: 'card_rewind', active: true,
    timing: '己方回合开始前主动发动',
    target: '最多 3 颗未到达终点的棋子',
    short: '3子回上次位置',
    desc: '任意支配 1~3 个棋子回到上次位置。刚被炸回基地的棋子可直接复活回场上；已到终点不可拉回；落点和平共存不轰炸。',
    bullets: [
      '可同时选中 1~3 颗棋子（己方或敌方均可）瞬间回溯到上次所在位置',
      '支持被炸复活：刚被轰炸回停机坪的棋子可直接倒流复活到被炸前位置',
      '已到终点的棋子已锁定不可拉回；落点已有其他棋子时和平共存不轰炸'
    ]
  },
  reflect: {
    id: 'reflect', name: '反弹卡', qty: 3, type: '反制', rarity: '史诗', color: '#fb7185', img: 'card_reflect', active: false,
    timing: '被轰炸时私密触发（仅自己可见 · 5秒倒计时）',
    target: '反弹本次轰炸并反炸攻击者回基地',
    short: '被炸私密反弹',
    desc: '被炸时仅自己可见 5 秒提示，他人界面照常流转不知你有卡；放弃则无事发生；确认使用后全场暂停并大字播报反弹攻击者！',
    bullets: [
      '私密防泄密：被炸时仅自己看到 5 秒询问，其他人完全察觉不到你有卡',
      '放弃或超时则无事发生，不泄露任何手牌信息',
      '确认发动后全场瞬间暂停，将攻击者反炸回停机坪，动画结束后继续'
    ]
  },
  titan: {
    id: 'titan', name: '替身卡', qty: 2, type: '强化', rarity: '传说', color: '#facc15', img: 'card_titan', active: true,
    timing: '己方回合开始前主动发动',
    target: '己方 1 颗棋子（永久持续直至抵达终点）',
    short: '永久无敌×2速',
    desc: '将己方 1 个棋子永久化身大号黄金无畏战舰：永久无敌免疫轰炸，到达终点 6 格前 1 格当 2 格走！仅免疫卡可反制/驱散。',
    bullets: [
      '原版爽感：永久生效直到该棋子到达终点，外观进化为黄金护盾无畏舰',
      '永久无敌免疫一切轰炸；进入终点 6 格前所有移动步数翻倍（1格当2格）',
      '仅可被对手【免疫卡】在发动时抢答抵消，或己方回合主动驱散'
    ]
  },
  portal: {
    id: 'portal', name: '终点转换卡', qty: 2, type: '终局', rarity: '传说', color: '#818cf8', img: 'card_portal', active: false,
    timing: '己方有任意 2 个棋子到达终点时自动触发',
    target: '己方剩余未到终点棋子（4人局每人限1张）',
    short: '2子进自动改道',
    desc: '当己方任意 2 个棋子到达终点自动触发并全场公开播报！剩余棋子终点改为逆时针前 1/4 圈终点入口，进入终点 6 格后双方共存免炸。',
    bullets: [
      '无需手动打出，己方第 2 颗棋子抵达终点瞬间自动触发并全场大播报',
      '剩余棋子终点提前至逆时针相邻 1/4 圈终点入口（2/3/4人局统一）',
      '进入该终点前 6 格后，双方棋子和平共存不得互相轰炸'
    ]
  },
  ally: {
    id: 'ally', name: '结盟卡', qty: 1, type: '外交', rarity: '史诗', color: '#34d399', img: 'card_ally', active: true,
    timing: '己方回合开始前发动（2人局自动移出牌库）',
    target: '指定 1 名对手（立即生效 15 分钟）',
    short: '15分钟互不炸',
    desc: '仅 3~4 人局出现。指定另一方直接结盟，15 分钟内双方所有棋子互不轰炸，到期后自动解除并公开提示「玩家1和玩家2结盟失效」。',
    bullets: [
      '2 人局自动移出牌库，3~4 人局指定目标后直接生效无需对方确认',
      '立即开启 15:00 实时全局倒计时，结盟期间双方棋子相遇和平共存',
      '满 15 分钟自动解除并全场公开播报失效（也可被免疫卡主动驱散）'
    ]
  },
  immune: {
    id: 'immune', name: '免疫卡', qty: 2, type: '反制', rarity: '传说', color: '#60a5fa', img: 'card_immune', active: true,
    timing: '他人出牌全局5秒抢答 / 被炸私密免疫 / 己方回合主动驱散',
    target: '任意刚打出的技能卡 或 场上已生效的替身/结盟',
    short: '5秒抢答/驱散',
    desc: '他人出卡时全局弹出 5 秒手速抢答窗（限1人先点先得，支持免疫抵消免疫套娃）；也可在己方回合主动驱散场上已生效的替身或结盟。',
    bullets: [
      '全局 5 秒手速抢答：一次仅限 1 人发动，支持多层「免疫抵消免疫」套娃',
      '被轰炸或技能作用于己方时，也会触发 5 秒私密免疫响应',
      '己方回合可主动打出，直接拆掉敌方已生效的【替身】或【结盟】状态'
    ]
  },
  launch: {
    id: 'launch', name: '出行卡', qty: 3, type: '起飞', rarity: '精良', color: '#22d3ee', img: 'card_launch', active: true,
    timing: '己方回合开始前主动发动',
    target: '指定停机坪内 1 颗己方棋子（永久绑定）',
    short: '指定1子偶飞',
    desc: '指定停机坪内 1 颗己方棋子，此后掷出偶数（2/4/6）便可出行起飞；该棋子被炸回基地后仍永久保留偶数出行能力！',
    bullets: [
      '指定己方 1 颗停机坪棋子，永久打上发光青色【偶】标',
      '此后掷出 2、4、6 任意偶数即可起飞出行，大幅摆脱卡基地烦恼',
      '被敌方轰炸回停机坪后依然保留偶数起飞能力，整局有效'
    ]
  }
};

export const CARD_LIST = Object.values(CARD_DEFS);

export function getOuterIndex(faction, progress) {
  if (progress < 1 || progress > 50) return -1;
  return (FIRST_OUTER_IDX[faction] + progress - 1) % 52;
}

export function getTileColor(outerIdx) {
  return OUTER_COLOR_CYCLE[((outerIdx % 4) + 4) % 4];
}

// Compute logical grid coordinate [col, row] for any piece on the 15x15 board
export function getPieceGridCoord(piece) {
  if (piece.zone === 'hangar' || piece.zone === 'takeoff' || piece.zone === 'finished') {
    return null;
  }
  if (piece.zone === 'outer') {
    return OUTER_PATH[piece.outerIdx];
  }
  if (piece.zone === 'home') {
    const lane = HOME_LANES[piece.homeLane];
    return lane ? lane[piece.homeIdx] : null;
  }
  return null;
}

// Hand count per player count (one-time deal at game start)
export function getInitialHandSize(playerCount) {
  if (playerCount <= 2) return 8;
  if (playerCount === 3) return 6;
  return 5;
}
