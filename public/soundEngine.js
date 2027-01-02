// Zero-Dependency Sci-Fi Sound Effects (Web Audio API) + Chinese Voice Broadcast Engine
// Uses Native Android TextToSpeech Bridge (window.AndroidTTS) inside Android APK + Web Speech API in Browsers!

class SoundEngine {
  constructor() {
    this.ctx = null;
    // mode: 'all' (SFX + Voice) | 'sfx' (SFX only) | 'mute' (Silent)
    this.mode = localStorage.getItem('sl_audio_mode') || 'all';
    this.zhVoice = null;
    this.speechQueue = [];
    this.isSpeaking = false;
    this._activeUtterance = null; // Prevent Chromium GC from dropping onend!
    this._speechWatchdog = null;
    this._pumpTimer = null;
    this.lastSpokenText = '';
    this.lastSpokenAt = 0;
    this._bindUnlock();
    this._initVoices();
  }

  _getCapacitorTTS() {
    const p = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.NativeTTS;
    return (p && typeof p.speak === 'function') ? p : null;
  }

  unlock() {
    this._ensureCtx();
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if ('speechSynthesis' in window) {
      try {
        if (!this.zhVoice) this._pickZhVoice();
        window.speechSynthesis.resume();
      } catch {}
    }
  }

  _bindUnlock() {
    const onGesture = () => this.unlock();
    window.addEventListener('pointerdown', onGesture, { passive: true });
    window.addEventListener('keydown', onGesture, { passive: true });
  }

  _ensureCtx() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) {
        try { this.ctx = new AC(); } catch {}
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  _pickZhVoice() {
    if (!('speechSynthesis' in window)) return;
    try {
      const voices = window.speechSynthesis.getVoices() || [];
      this.zhVoice =
        voices.find(v => /zh[-_]?CN/i.test(v.lang) && /xiaoxiao|yunxi|ting|huihui|yaoyao|google|microsoft/i.test(v.name)) ||
        voices.find(v => /zh[-_]?CN/i.test(v.lang)) ||
        voices.find(v => /^zh/i.test(v.lang)) ||
        null;
    } catch {}
  }

  _initVoices() {
    if (!('speechSynthesis' in window)) return;
    this._pickZhVoice();
    try { window.speechSynthesis.onvoiceschanged = () => this._pickZhVoice(); } catch {}
  }

  cycleMode() {
    const order = ['all', 'sfx', 'mute'];
    const idx = order.indexOf(this.mode);
    this.mode = order[(idx + 1) % order.length];
    localStorage.setItem('sl_audio_mode', this.mode);
    if (this.mode === 'mute' || this.mode === 'sfx') this.stopSpeech();
    if (this.mode !== 'mute') { this.unlock(); this.playClick(); }
    if (this.mode === 'all') this.speak('语音播报已开启', true);
    return this.mode;
  }

  getModeLabel() {
    if (this.mode === 'all') return '🔊全开';
    if (this.mode === 'sfx') return '🎵仅音效';
    return '🔇静音';
  }

  sfxEnabled() { return this.mode === 'all' || this.mode === 'sfx'; }
  voiceEnabled() { return this.mode === 'all'; }

  // ==================== SEQUENTIAL CHINESE VOICE ANNOUNCER ====================
  stopSpeech() {
    this.speechQueue = [];
    this.isSpeaking = false;
    this._activeUtterance = null;
    clearTimeout(this._speechWatchdog);
    clearTimeout(this._pumpTimer);
    const capTTS = this._getCapacitorTTS();
    if (capTTS) {
      try { capTTS.stop().catch(() => {}); } catch {}
    }
    try { window.speechSynthesis?.cancel(); } catch {}
  }

  _pumpSpeech() {
    if (!this.voiceEnabled() || !('speechSynthesis' in window)) return;
    if (this.isSpeaking || this.speechQueue.length === 0) return;

    const text = this.speechQueue.shift();
    try {
      if (!this.zhVoice) this._pickZhVoice();
      try { window.speechSynthesis.resume(); } catch {}
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'zh-CN';
      if (this.zhVoice) u.voice = this.zhVoice;
      u.rate = 1.1;
      u.pitch = 1.02;
      u.volume = 1.0;
      this._activeUtterance = u;
      this.isSpeaking = true;

      let finished = false;
      const done = () => {
        if (finished) return;
        finished = true;
        clearTimeout(this._speechWatchdog);
        this._activeUtterance = null;
        this.isSpeaking = false;
        this._pumpSpeech();
      };
      u.onend = done;
      u.onerror = done;
      // Watchdog prevents Chromium SpeechSynthesis from ever stalling the queue!
      clearTimeout(this._speechWatchdog);
      this._speechWatchdog = setTimeout(done, Math.max(4200, text.length * 380));
      window.speechSynthesis.speak(u);
    } catch {
      this._activeUtterance = null;
      this.isSpeaking = false;
    }
  }

  speak(rawText, urgentInterrupt = false) {
    if (!this.voiceEnabled()) return;
    // Strip emojis & decorative brackets so TTS sounds natural & crisp!
    const text = String(rawText || '')
      .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, '')
      .replace(/[【】★⚡🔥🎯📢🎲🎡💥🛡️👑🤝🌌⏳🌀🚀🏁📖💬😎🔒⚠️✅⏭️👆👇👉·]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!text) return;

    const now = Date.now();
    // Hard deduplication: never repeat the same phrase within 4 seconds or if already queued!
    if ((text === this.lastSpokenText && now - this.lastSpokenAt < 4000) || this.speechQueue.includes(text)) {
      return;
    }
    this.lastSpokenText = text;
    this.lastSpokenAt = now;

    // 1) Native Android APK TextToSpeech Plugin (100% reliable offline & online on Android!)
    const capTTS = this._getCapacitorTTS();
    if (capTTS) {
      try {
        capTTS.speak({ text, interrupt: Boolean(urgentInterrupt) }).catch(() => {});
        return;
      } catch {}
    }

    // 2) Web Browser SpeechSynthesis Engine
    if (!('speechSynthesis' in window)) return;
    if (urgentInterrupt) {
      // Only true tactical interrupts (Reflect Pause / Victory / Bomb) preempt current speech!
      // Tiny 65ms delay after cancel() avoids Chromium's notorious synchronous cancel+speak silent-drop bug!
      this.stopSpeech();
      this.speechQueue.push(text);
      this._pumpTimer = setTimeout(() => this._pumpSpeech(), 65);
      return;
    }

    // Queue sequentially (max 2 pending so voice stays crisp and never piles up)
    if (this.speechQueue.length >= 2) this.speechQueue.shift();
    this.speechQueue.push(text);
    this._pumpSpeech();
  }

  // ==================== LOW-LEVEL SYNTH HELPERS ====================
  _tone(freq, dur, type = 'sine', vol = 0.16, delay = 0, endFreq = null) {
    if (!this.sfxEnabled()) return;
    const ctx = this._ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + dur);
    }
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(vol, now + Math.min(0.015, dur * 0.25));
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  _noise(dur, vol = 0.14, delay = 0, filterType = 'bandpass', startFreq = 900, endFreq = 2600) {
    if (!this.sfxEnabled()) return;
    const ctx = this._ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const sampleCount = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buf = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) data[i] = Math.random() * 2 - 1;

    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(startFreq, now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + dur);
    filter.Q.value = 1.6;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(vol, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(now);
    src.stop(now + dur + 0.02);
  }

  // ==================== GAME SOUND EFFECTS ====================
  playClick() {
    this._tone(680, 0.055, 'triangle', 0.11, 0, 920);
  }

  playCardSelect() {
    this._tone(420, 0.08, 'sine', 0.12, 0, 760);
    this._tone(840, 0.07, 'triangle', 0.08, 0.03, 1180);
  }

  playPrepReady() {
    this._tone(523.25, 0.11, 'triangle', 0.14, 0);
    this._tone(659.25, 0.11, 'triangle', 0.14, 0.08);
    this._tone(783.99, 0.18, 'triangle', 0.16, 0.16);
  }

  playGameStart() {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      this._tone(f, i === 3 ? 0.38 : 0.13, 'triangle', 0.16, i * 0.09);
      this._tone(f * 0.5, i === 3 ? 0.38 : 0.13, 'sawtooth', 0.06, i * 0.09);
    });
  }

  playCountdownTick(urgent = false) {
    this._tone(urgent ? 980 : 720, 0.06, 'sine', urgent ? 0.14 : 0.09);
  }

  playDiceTick() {
    this._tone(240 + Math.random() * 180, 0.04, 'square', 0.07, 0, 140);
    this._noise(0.035, 0.07, 0, 'highpass', 1800, 3200);
  }

  playDiceLand(val) {
    this._tone(160, 0.14, 'triangle', 0.22, 0, 68);
    if (val === 6) {
      // Golden celebratory sparkle chord for rolling 6!
      [587.33, 783.99, 987.77, 1174.66].forEach((f, i) => {
        this._tone(f, 0.24, 'triangle', 0.14, 0.06 + i * 0.055);
      });
    } else {
      this._tone(440, 0.12, 'sine', 0.12, 0.04, 520);
    }
  }

  playWheelPeg() {
    // Crisp carnival wheel peg click!
    this._tone(1150, 0.028, 'triangle', 0.12, 0, 520);
    this._noise(0.018, 0.06, 0, 'bandpass', 2400, 1600);
  }

  playWheelWin() {
    [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => {
      this._tone(f, 0.22, 'triangle', 0.14, i * 0.065);
    });
  }

  playTakeoff() {
    // Fighter jet afterburner ignition swoosh!
    this._noise(0.38, 0.16, 0, 'bandpass', 320, 2800);
    this._tone(180, 0.36, 'sawtooth', 0.08, 0, 740);
    this._tone(360, 0.3, 'triangle', 0.1, 0.05, 920);
  }

  playStep() {
    this._tone(390, 0.075, 'sine', 0.13, 0, 540);
  }

  playJump() {
    // Bouncy same-color +4 hop!
    this._tone(380, 0.12, 'triangle', 0.15, 0, 780);
    this._tone(580, 0.16, 'sine', 0.15, 0.1, 1080);
  }

  playShortcut() {
    // Supersonic direct flying lane flyby!
    this._noise(0.45, 0.18, 0, 'bandpass', 500, 3800);
    this._tone(300, 0.22, 'sawtooth', 0.09, 0, 1100);
    this._tone(660, 0.26, 'triangle', 0.14, 0.16, 1320);
  }

  playBomb() {
    // Explosive boom + shockwave
    this._tone(145, 0.42, 'sawtooth', 0.24, 0, 34);
    this._noise(0.48, 0.26, 0, 'lowpass', 1400, 120);
    this._tone(90, 0.36, 'sine', 0.22, 0.03, 28);
  }

  playSkillCast() {
    this._tone(330, 0.18, 'triangle', 0.15, 0, 660);
    this._tone(495, 0.22, 'sine', 0.14, 0.07, 990);
    this._tone(660, 0.28, 'triangle', 0.15, 0.14, 1320);
  }

  playImmuneAlarm() {
    this._tone(880, 0.1, 'square', 0.09, 0);
    this._tone(1174.66, 0.14, 'square', 0.09, 0.11);
  }

  playReflectPause() {
    // Dramatic tactical pause bass drop + electric counter-zap!
    this._tone(260, 0.35, 'sawtooth', 0.2, 0, 52);
    this._tone(920, 0.16, 'square', 0.12, 0.12, 420);
    this._noise(0.28, 0.16, 0.05, 'bandpass', 2200, 480);
  }

  playSecretAlert() {
    // Subtle private alert (SFX only — no voice so nobody nearby hears you have Reflect!)
    this._tone(740, 0.09, 'sine', 0.12, 0);
    this._tone(988, 0.11, 'sine', 0.12, 0.11);
  }

  playFinish() {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      this._tone(f, 0.25, 'sine', 0.16, i * 0.08);
    });
  }

  playVictory() {
    const notes = [523.25, 659.25, 783.99, 1046.5, 987.77, 1046.5, 1318.5];
    notes.forEach((f, i) => {
      this._tone(f, i === notes.length - 1 ? 0.65 : 0.15, 'triangle', 0.17, i * 0.11);
      this._tone(f * 0.5, i === notes.length - 1 ? 0.65 : 0.15, 'sine', 0.1, i * 0.11);
    });
  }

  playEmote() {
    this._tone(540, 0.07, 'sine', 0.11, 0, 820);
  }
}

export const sound = new SoundEngine();
