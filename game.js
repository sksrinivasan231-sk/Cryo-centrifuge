/* ============================================================================
   CRYO CENTRIFUGE — Single-Screen HTML5 Canvas Arcade Game
   Sub-zero orbital ore separator with tumbling mixed ores, dual outer
   collector rings, procedural cryogenic vault, and Web Audio foley.
   ============================================================================ */

(() => {
  'use strict';

  const TAU = Math.PI * 2;
  const ROUND_DURATION = 75.0;
  const STORAGE_KEY = 'cryo_centrifuge_best_v1';
  const UNLOCK_KEY = 'cryo_centrifuge_lvl2_v1';
  const LEVEL_GOALS = { 1: 1500, 2: 3500 };

  // Ore definitions (color + shape + density physics)
  const ORES = {
    cobalt: {
      id: 'cobalt',
      index: 0,
      label: 'COBALT',
      color: '#38e8ff',
      core: '#d8fbff',
      dark: '#0a5e78',
      glow: 'rgba(56, 232, 255, 0.55)',
      sides: 6,
      shape: 'hex',
      density: 1.0,
    },
    amber: {
      id: 'amber',
      index: 1,
      label: 'AMBER',
      color: '#ffb53d',
      core: '#fff1c7',
      dark: '#7c4808',
      glow: 'rgba(255, 181, 61, 0.55)',
      sides: 4,
      shape: 'diamond',
      density: 1.45,
    },
    rose: {
      id: 'rose',
      index: 2,
      label: 'ROSE',
      color: '#ff519c',
      core: '#ffd8ea',
      dark: '#731643',
      glow: 'rgba(255, 81, 156, 0.55)',
      sides: 3,
      shape: 'tri',
      density: 0.72,
    },
    prism: {
      id: 'prism',
      index: 3,
      label: 'PRISM',
      color: '#b9fff0',
      core: '#ffffff',
      dark: '#2a7e72',
      glow: 'rgba(185, 255, 240, 0.72)',
      sides: 4,
      shape: 'star',
      density: 0.52,
    },
    slag: {
      id: 'slag',
      index: 4,
      label: 'SLAG',
      color: '#ff4c3b',
      core: '#352930',
      dark: '#181116',
      glow: 'rgba(255, 76, 59, 0.52)',
      sides: 7,
      shape: 'slag',
      density: 2.2,
    },
  };

  const CORE_TYPES = ['cobalt', 'amber', 'rose'];

  // Normalized geometry relative to S = min(w, h) * 0.44
  const GEO = {
    drumInner: 0.34,
    drumOuter: 0.425,
    innerIn: 0.56,
    innerOut: 0.685,
    outerIn: 0.78,
    outerOut: 0.915,
    wall: 1.0,
    innerBaySpan: (74 * Math.PI) / 180, // 74 deg each -> 46 deg gaps
    outerBaySpan: (84 * Math.PI) / 180, // 84 deg each -> 36 deg gaps
  };

  // ============================================================================
  // Utility Math
  // ============================================================================
  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function normalizeAngle(a) {
    let r = a % TAU;
    return r < 0 ? r + TAU : r;
  }

  function angleDiff(target, current) {
    let d = (target - current + Math.PI) % TAU;
    if (d < 0) d += TAU;
    return d - Math.PI;
  }

  function rand(lo, hi) {
    return lo + Math.random() * (hi - lo);
  }

  function pickCoreType() {
    return CORE_TYPES[(Math.random() * 3) | 0];
  }

  // ============================================================================
  // Procedural Web Audio Synthesizer
  // ============================================================================
  class SoundEngine {
    constructor() {
      this.ctx = null;
      this.muted = false;
      this.noiseBuffer = null;
    }

    unlock() {
      if (this.ctx) {
        if (this.ctx.state === 'suspended') {
          this.ctx.resume().catch(() => {});
        }
        return;
      }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      try {
        this.ctx = new AC();
        const len = Math.floor(this.ctx.sampleRate * 0.6);
        this.noiseBuffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const data = this.noiseBuffer.getChannelData(0);
        for (let i = 0; i < len; i++) {
          data[i] = Math.random() * 2 - 1;
        }
      } catch {
        this.ctx = null;
      }
    }

    setMuted(m) {
      this.muted = m;
    }

    ready() {
      return !this.muted && this.ctx && this.ctx.state === 'running';
    }

    tone(freq, endFreq, dur, type = 'sine', gain = 0.08, delay = 0) {
      if (!this.ready()) return;
      const t = this.ctx.currentTime + delay;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t);
      if (endFreq && endFreq !== freq) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t + dur);
      }
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(gain, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(g);
      g.connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + dur + 0.02);
    }

    noise(dur, filterFreq, q, gain = 0.06, type = 'bandpass', delay = 0) {
      if (!this.ready() || !this.noiseBuffer) return;
      const t = this.ctx.currentTime + delay;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filt = this.ctx.createBiquadFilter();
      filt.type = type;
      filt.frequency.setValueAtTime(filterFreq, t);
      filt.Q.setValueAtTime(q, t);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(gain, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(filt);
      filt.connect(g);
      g.connect(this.ctx.destination);
      src.start(t);
      src.stop(t + dur + 0.02);
    }

    playStart() {
      this.unlock();
      this.tone(220, 440, 0.22, 'triangle', 0.08, 0);
      this.tone(330, 660, 0.26, 'sine', 0.06, 0.06);
      this.noise(0.28, 1900, 1.4, 0.045, 'bandpass', 0.02);
    }

    playEject(isSlag = false) {
      if (isSlag) {
        this.tone(185, 88, 0.14, 'sawtooth', 0.055);
        this.noise(0.11, 900, 2.0, 0.05, 'bandpass');
      } else {
        this.tone(320, 130, 0.11, 'triangle', 0.07);
        this.noise(0.09, 2400, 2.2, 0.045, 'bandpass');
      }
    }

    playInnerCatch(combo) {
      const scale = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.51];
      const f = scale[Math.min(scale.length - 1, Math.max(0, combo - 1))];
      this.tone(f, f * 1.01, 0.24, 'sine', 0.09);
      this.tone(f * 2, f * 2.02, 0.14, 'triangle', 0.03);
    }

    playDeepCatch(combo) {
      const scale = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.51];
      const f = scale[Math.min(scale.length - 1, Math.max(0, combo - 1))];
      this.tone(f * 0.5, f * 0.5, 0.38, 'triangle', 0.08);
      this.tone(f, f * 1.005, 0.34, 'sine', 0.1, 0.015);
      this.tone(f * 1.5, f * 1.5, 0.28, 'sine', 0.055, 0.04);
      this.noise(0.18, 3600, 1.2, 0.03, 'highpass', 0.01);
    }

    playPrism(isDeep) {
      const notes = isDeep ? [659.25, 880, 1174.66, 1567.98] : [587.33, 783.99, 1046.5];
      notes.forEach((n, i) => {
        this.tone(n, n * 1.01, 0.32, 'sine', 0.065, i * 0.045);
      });
    }

    playFlush() {
      const notes = [523.25, 659.25, 783.99, 1046.5, 1318.51];
      notes.forEach((n, i) => {
        this.tone(n, n, 0.42, 'triangle', 0.06, i * 0.055);
      });
      this.noise(0.45, 2200, 0.9, 0.065, 'bandpass', 0.05);
    }

    playVent() {
      this.tone(920, 420, 0.14, 'triangle', 0.045);
      this.noise(0.16, 4200, 1.5, 0.055, 'highpass');
    }

    playError(isSlagHit = false) {
      this.tone(isSlagHit ? 128 : 165, 72, 0.22, 'sawtooth', 0.065);
      this.tone(110, 62, 0.2, 'square', 0.035, 0.02);
      if (isSlagHit) {
        this.noise(0.18, 520, 1.2, 0.06, 'lowpass');
      }
    }

    playWallMiss() {
      this.tone(240, 115, 0.14, 'sine', 0.045);
      this.noise(0.08, 1300, 1.8, 0.03, 'bandpass');
    }

    playBounce(bounceCount = 1) {
      const f = 460 + Math.min(3, bounceCount) * 140;
      this.tone(f, f * 1.18, 0.09, 'triangle', 0.065);
      this.noise(0.04, 3400, 2.5, 0.03, 'highpass');
    }

    playRatchet(speedNorm = 0.5) {
      const f = 140 + speedNorm * 190;
      this.tone(f, f * 0.6, 0.028, 'square', 0.012 + speedNorm * 0.014);
    }

    playBrakeHiss() {
      this.noise(0.22, 1800, 1.1, 0.038, 'bandpass');
    }

    playTick(urgent = false) {
      this.tone(urgent ? 880 : 660, urgent ? 820 : 620, 0.075, 'sine', urgent ? 0.045 : 0.025);
    }

    playEnd() {
      this.tone(523.25, 440, 0.55, 'triangle', 0.065, 0);
      this.tone(392.0, 329.63, 0.65, 'sine', 0.06, 0.1);
      this.tone(261.63, 196.0, 0.85, 'sine', 0.075, 0.2);
      this.noise(0.5, 1600, 0.8, 0.04, 'bandpass', 0.12);
    }
  }

  // ============================================================================
  // DOM References
  // ============================================================================
  const canvas = document.getElementById('gameCanvas');
  const ctx = canvas.getContext('2d');

  const ui = {
    scoreVal: document.getElementById('scoreVal'),
    comboVal: document.getElementById('comboVal'),
    comboCard: document.getElementById('comboCard'),
    bestVal: document.getElementById('bestVal'),
    levelVal: document.getElementById('levelVal'),
    levelName: document.getElementById('levelName'),
    targetCurrent: document.getElementById('targetCurrent'),
    targetGoal: document.getElementById('targetGoal'),
    targetLevelLabel: document.getElementById('targetLevelLabel'),
    targetPercent: document.getElementById('targetPercent'),
    targetFill: document.getElementById('targetFill'),
    targetTrack: document.getElementById('targetTrack'),
    targetCard: document.querySelector('.target-card'),
    hazardCard: document.getElementById('hazardCard'),
    hazardStatus: document.getElementById('hazardStatus'),
    hazardDetail: document.getElementById('hazardDetail'),
    timerVal: document.getElementById('timerVal'),
    teleFracture: document.getElementById('teleFracture'),
    telePower: document.getElementById('telePower'),
    teleAlign: document.getElementById('teleAlign'),
    teleOre: document.getElementById('teleOre'),
    timerCard: document.getElementById('timerCard'),
    pips: [
      document.getElementById('pip-0'),
      document.getElementById('pip-1'),
      document.getElementById('pip-2'),
    ],
    muteBtn: document.getElementById('muteBtn'),
    iconSoundOn: document.getElementById('iconSoundOn'),
    iconSoundOff: document.getElementById('iconSoundOff'),
    restartBtn: document.getElementById('restartBtn'),
    openLevelsBtn: document.getElementById('openLevelsBtn'),
    levelSelectOverlay: document.getElementById('levelSelectOverlay'),
    closeLevelsBtn: document.getElementById('closeLevelsBtn'),
    lvlCard1: document.getElementById('lvlCard1'),
    lvlCard2: document.getElementById('lvlCard2'),
    lvlCard2Status: document.getElementById('lvlCard2Status'),
    pauseBtn: document.getElementById('pauseBtn'),
    pauseOverlay: document.getElementById('pauseOverlay'),
    resumeBtn: document.getElementById('resumeBtn'),
    pauseRetryBtn: document.getElementById('pauseRetryBtn'),
    titleOverlay: document.getElementById('titleOverlay'),
    endOverlay: document.getElementById('endOverlay'),
    selectLvl1Btn: document.getElementById('selectLvl1Btn'),
    selectLvl2Btn: document.getElementById('selectLvl2Btn'),
    startBtn: document.getElementById('startBtn'),
    playAgainBtn: document.getElementById('playAgainBtn'),
    endScore: document.getElementById('endScore'),
    endEyebrow: document.getElementById('endEyebrow'),
    newBestBadge: document.getElementById('newBestBadge'),
    levelUnlockBadge: document.getElementById('levelUnlockBadge'),
    nextLevelBtn: document.getElementById('nextLevelBtn'),
    statSorted: document.getElementById('statSorted'),
    statDeep: document.getElementById('statDeep'),
    statFlushes: document.getElementById('statFlushes'),
    statMaxCombo: document.getElementById('statMaxCombo'),
    statAcc: document.getElementById('statAcc'),
    statVented: document.getElementById('statVented'),
  };

  const sound = new SoundEngine();

  // ============================================================================
  // Viewport & Offscreen Vault Backdrop Cache
  // ============================================================================
  let width = 1280;
  let height = 720;
  let dpr = 1;
  let cx = 640;
  let cy = 360;
  let S = 300;
  let backdropCanvas = document.createElement('canvas');

  function computeLayout() {
    width = window.innerWidth;
    height = window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Give subtle breathing room for top HUD and bottom control legend
    const usableH = Math.max(280, height - 108);
    const usableW = Math.max(280, width - 36);
    S = Math.min(usableW, usableH) * 0.49;
    cx = width * 0.5;
    cy = 58 + usableH * 0.5;

    buildVaultBackdrop();
  }

  function drawOctagon(c, x, y, r, rot = Math.PI / 8) {
    c.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = rot + (i * TAU) / 8;
      const px = x + Math.cos(a) * r;
      const py = y + Math.sin(a) * r;
      if (i === 0) c.moveTo(px, py);
      else c.lineTo(px, py);
    }
    c.closePath();
  }

  function buildVaultBackdrop() {
    backdropCanvas.width = Math.floor(width * dpr);
    backdropCanvas.height = Math.floor(height * dpr);
    const b = backdropCanvas.getContext('2d');
    b.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Base cryogenic chamber steel gradient
    const bg = b.createRadialGradient(cx, cy - S * 0.14, S * 0.1, cx, cy, Math.max(width, height) * 0.78);
    bg.addColorStop(0, '#102b3d');
    bg.addColorStop(0.32, '#0a1d2b');
    bg.addColorStop(0.68, '#06131e');
    bg.addColorStop(1, '#030a11');
    b.fillStyle = bg;
    b.fillRect(0, 0, width, height);

    // Subtle hexagonal/grid industrial sub-floor texture
    b.save();
    b.strokeStyle = 'rgba(110, 200, 232, 0.045)';
    b.lineWidth = 1;
    const step = Math.max(36, Math.round(S * 0.16));
    for (let x = cx % step; x < width; x += step) {
      b.beginPath();
      b.moveTo(x, 0);
      b.lineTo(x, height);
      b.stroke();
    }
    for (let y = cy % step; y < height; y += step) {
      b.beginPath();
      b.moveTo(0, y);
      b.lineTo(width, y);
      b.stroke();
    }
    b.restore();

    // Radial cryogenic coolant conduits leading from outer vault walls into the containment pit
    for (let i = 0; i < 8; i++) {
      const ang = (i * TAU) / 8 + Math.PI / 8;
      const cos = Math.cos(ang);
      const sin = Math.sin(ang);
      const nx = -sin;
      const ny = cos;
      const rStart = S * 0.96;
      const rEnd = Math.hypot(width, height) * 0.75;
      const pipeW = i % 2 === 0 ? Math.max(10, S * 0.062) : Math.max(6, S * 0.036);

      // Recessed floor trench
      b.strokeStyle = 'rgba(2, 8, 14, 0.72)';
      b.lineWidth = pipeW + 14;
      b.beginPath();
      b.moveTo(cx + cos * rStart, cy + sin * rStart);
      b.lineTo(cx + cos * rEnd, cy + sin * rEnd);
      b.stroke();

      // Brushed titanium conduit casing
      b.strokeStyle = i % 2 === 0 ? 'rgba(34, 68, 88, 0.65)' : 'rgba(22, 49, 66, 0.55)';
      b.lineWidth = pipeW + 4;
      b.beginPath();
      b.moveTo(cx + cos * rStart, cy + sin * rStart);
      b.lineTo(cx + cos * rEnd, cy + sin * rEnd);
      b.stroke();

      // Inner glowing coolant vein
      b.strokeStyle = i % 2 === 0 ? 'rgba(56, 224, 255, 0.24)' : 'rgba(130, 232, 255, 0.12)';
      b.lineWidth = Math.max(2, pipeW * 0.22);
      b.beginPath();
      b.moveTo(cx + cos * (S * 1.01), cy + sin * (S * 1.01));
      b.lineTo(cx + cos * rEnd, cy + sin * rEnd);
      b.stroke();

      // Conduit collar clamps
      for (let m = 1; m <= 3; m++) {
        const cr = S * (1.07 + m * 0.26);
        b.strokeStyle = 'rgba(132, 212, 238, 0.18)';
        b.lineWidth = 4;
        b.beginPath();
        b.moveTo(cx + cos * cr - nx * (pipeW * 0.72), cy + sin * cr - ny * (pipeW * 0.72));
        b.lineTo(cx + cos * cr + nx * (pipeW * 0.72), cy + sin * cr + ny * (pipeW * 0.72));
        b.stroke();
      }
    }

    // Outer octagonal bulkhead plating framing the centrifuge bay
    if (state.level === 2) {
      // Larger Level 2 cryogenic vault with expanded double bulkhead & split-lane floor markings
      drawOctagon(b, cx, cy, S * 1.38);
      b.fillStyle = 'rgba(10, 26, 40, 0.56)';
      b.fill();
      b.lineWidth = 3.5;
      b.strokeStyle = 'rgba(185, 255, 240, 0.24)';
      b.stroke();

      drawOctagon(b, cx, cy, S * 1.28);
      b.lineWidth = 2;
      b.strokeStyle = 'rgba(116, 210, 240, 0.16)';
      b.stroke();

      // Split-lane floor corridor tint (Lane A left / Lane B right)
      b.save();
      b.fillStyle = 'rgba(56, 232, 255, 0.045)';
      b.fillRect(cx - S * 1.02, cy - S * 0.92, S * 0.94, S * 1.84);
      b.fillStyle = 'rgba(185, 255, 240, 0.04)';
      b.fillRect(cx + S * 0.08, cy - S * 0.92, S * 0.94, S * 1.84);
      b.restore();
    } else {
      drawOctagon(b, cx, cy, S * 1.24);
      b.fillStyle = 'rgba(8, 22, 34, 0.52)';
      b.fill();
      b.lineWidth = 3;
      b.strokeStyle = 'rgba(116, 210, 240, 0.16)';
      b.stroke();

      drawOctagon(b, cx, cy, S * 1.15);
      b.lineWidth = 1.5;
      b.strokeStyle = 'rgba(56, 232, 255, 0.08)';
      b.stroke();
    }

    // Recessed circular vault pit around the outer collector rings
    const pitGrad = b.createRadialGradient(cx, cy, S * 0.25, cx, cy, S * 1.08);
    pitGrad.addColorStop(0, '#071722');
    pitGrad.addColorStop(0.75, '#05101a');
    pitGrad.addColorStop(0.92, '#030b13');
    pitGrad.addColorStop(1, '#0c2333');
    b.beginPath();
    b.arc(cx, cy, S * 1.06, 0, TAU);
    b.fillStyle = pitGrad;
    b.fill();

    // Heavy beveled containment rim
    b.beginPath();
    b.arc(cx, cy, S * GEO.wall + 8, 0, TAU);
    b.strokeStyle = '#18374a';
    b.lineWidth = 18;
    b.stroke();

    b.beginPath();
    b.arc(cx, cy, S * GEO.wall + 1, 0, TAU);
    b.strokeStyle = 'rgba(115, 225, 255, 0.32)';
    b.lineWidth = 2;
    b.stroke();

    // Containment wall degree ticks & structural bolts
    for (let i = 0; i < 72; i++) {
      const a = (i * TAU) / 72;
      const major = i % 6 === 0;
      const mid = i % 3 === 0;
      const r0 = S * GEO.wall + (major ? 4 : 6);
      const r1 = S * GEO.wall + (major ? 14 : mid ? 11 : 9);
      b.strokeStyle = major ? 'rgba(175, 238, 255, 0.55)' : 'rgba(110, 195, 225, 0.22)';
      b.lineWidth = major ? 2 : 1;
      b.beginPath();
      b.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      b.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      b.stroke();
    }

    // 16 outer flange bolts
    for (let i = 0; i < 16; i++) {
      const a = (i * TAU) / 16 + Math.PI / 16;
      const bx = cx + Math.cos(a) * (S * GEO.wall + 24);
      const by = cy + Math.sin(a) * (S * GEO.wall + 24);
      b.beginPath();
      b.arc(bx, by, 3.2, 0, TAU);
      b.fillStyle = '#07141f';
      b.fill();
      b.lineWidth = 1;
      b.strokeStyle = 'rgba(130, 215, 240, 0.35)';
      b.stroke();
    }

    // Subtle track guide rings under the moving collector rings
    [
      (GEO.innerIn + GEO.innerOut) * 0.5,
      (GEO.outerIn + GEO.outerOut) * 0.5,
    ].forEach((rf) => {
      b.beginPath();
      b.arc(cx, cy, S * rf, 0, TAU);
      b.strokeStyle = 'rgba(92, 188, 222, 0.08)';
      b.lineWidth = S * 0.125;
      b.stroke();

      b.beginPath();
      b.arc(cx, cy, S * rf, 0, TAU);
      b.setLineDash([4, 12]);
      b.strokeStyle = 'rgba(140, 226, 255, 0.14)';
      b.lineWidth = 1;
      b.stroke();
      b.setLineDash([]);
    });

    // Corner cryogenic exhaust grates (visual source of mist plumes)
    const corners = [
      [0.09 * width, 0.16 * height],
      [0.91 * width, 0.16 * height],
      [0.09 * width, 0.88 * height],
      [0.91 * width, 0.88 * height],
    ];
    corners.forEach(([vx, vy]) => {
      const vg = b.createRadialGradient(vx, vy, 2, vx, vy, 78);
      vg.addColorStop(0, 'rgba(110, 225, 255, 0.14)');
      vg.addColorStop(1, 'rgba(10, 32, 48, 0)');
      b.fillStyle = vg;
      b.beginPath();
      b.arc(vx, vy, 78, 0, TAU);
      b.fill();
    });

    // Subtle frosted crystalline corner vignette
    const vig = b.createRadialGradient(cx, cy, S * 0.82, cx, cy, Math.max(width, height) * 0.72);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(0.7, 'rgba(2, 10, 18, 0.18)');
    vig.addColorStop(1, 'rgba(2, 8, 16, 0.66)');
    b.fillStyle = vig;
    b.fillRect(0, 0, width, height);

    // Subtle frost hairline cracks at far corners for cryogenic character
    b.save();
    b.strokeStyle = 'rgba(185, 240, 255, 0.08)';
    b.lineWidth = 1;
    const crackOrigins = [
      [0, 0, 0.7],
      [width, 0, 2.4],
      [0, height, -0.7],
      [width, height, -2.4],
    ];
    crackOrigins.forEach(([ox, oy, baseA]) => {
      for (let k = 0; k < 5; k++) {
        let px = ox;
        let py = oy;
        let ang = baseA + (k - 2) * 0.24;
        b.beginPath();
        b.moveTo(px, py);
        for (let seg = 0; seg < 4; seg++) {
          const len = 18 + ((k * 7 + seg * 13) % 24);
          ang += Math.sin(k * 3 + seg * 1.9) * 0.28;
          px += Math.cos(ang) * len;
          py += Math.sin(ang) * len;
          b.lineTo(px, py);
        }
        b.stroke();
      }
    });
    b.restore();
  }

  // ============================================================================
  // Game State
  // ============================================================================
  const state = {
    mode: 'title', // 'title' | 'playing' | 'ended'
    time: 0,
    timeLeft: ROUND_DURATION,
    lastWholeSec: Math.ceil(ROUND_DURATION),
    level: 1,
    level2Unlocked: false,
    victory: false,
    bankShots: 0,
    score: 0,
    best: 0,
    combo: 1,
    maxCombo: 1,
    sorted: 0,
    deepLocks: 0,
    flushes: 0,
    vented: 0,
    attempts: 0,
    flushPips: [false, false, false], // cobalt, amber, rose

    // Centrifuge drum state (player-rotated via A/D, Arrow keys, or Mouse)
    drumAngle: -Math.PI / 2,
    drumTargetAngle: -Math.PI / 2,
    drumAngularVel: 0, // actual instantaneous rad/s (drives tumbling ore physics!)
    drumSpeed: 0,      // smooth swirl magnitude for idle/physics
    drumRecoil: 0,
    nozzleFlash: 0,
    // Level 2 independent dual-lane centrifuge controls
    laneB: {
      angle: 0,
      vel: 0,
      recoil: 0,
      flash: 0,
      activeOre: null,
    },
    coolant: 1.0, // 0..1 cryo-brake reserve
    braking: false,
    ejectTimer: 0,
    ejectInterval: 3.6,
    activeOre: null, // currently queued ore inside extraction lock

    // Outer collector rings (gentle opposing orbital glide)
    innerRing: {
      angle: -Math.PI / 2,
      speed: 0.16,
      bays: ['cobalt', 'amber', 'rose'],
      flash: [0, 0, 0],     // +positive ice flash, -negative error flash
      pulse: [0, 0, 0],     // spring scale punch
    },
    outerRing: {
      angle: -Math.PI / 2 + Math.PI / 3,
      speed: -0.22,
      bays: ['cobalt', 'amber', 'rose'],
      flash: [0, 0, 0],
      pulse: [0, 0, 0],
    },

    // Input mode
    inputMode: 'mouse', // 'mouse' | 'keyboard'
    pointerAngle: -Math.PI / 2,
    keys: {
      left: false,
      right: false,
      a: false,
      d: false,
      brake: false,
    },

    // World entities
    tumblers: [],     // mixed ores tumbling inside drum
    projectiles: [],  // ejected ores flying radially / rebounding off bumpers
    bumpers: [],      // angled cryogenic deflector walls
    fractures: [],    // brittle frost fracture hazard zones with visible cracks
    particles: [],
    shockwaves: [],
    popups: [],
    mist: [],
    dust: [],

    // Camera juice
    shake: 0,
    flashOverlay: 0,
    flashColor: '56, 232, 255',
    turbineAngle: 0,
    comboPopTimer: 0,
    bonusFlashTimer: 0,
    newBest: false,
  };

  // Load persisted high score & Level 2 unlock safely
  try {
    const saved = parseInt(localStorage.getItem(STORAGE_KEY) || '0', 10);
    if (Number.isFinite(saved) && saved > 0) state.best = saved;
    if (localStorage.getItem(UNLOCK_KEY) === '1') state.level2Unlocked = true;
  } catch {
    // ignore storage restrictions
  }
  ui.bestVal.textContent = state.best.toLocaleString();

  // ============================================================================
  // Angled Bumper Walls & Segment Reflection Math
  // ============================================================================
  function buildBumpers() {
    state.bumpers = [];
    // Level 1: 3 clean, wide angled bumpers for easy beginner rebounds
    // Level 2: 9 outer bumpers + 6 inner micro-deflectors + 4 split-lane walls
    const outerCount = state.level === 2 ? 9 : 3;
    const rOuter = S * 0.732;
    const halfOuter = S * (state.level === 2 ? 0.056 : 0.072);
    const outerTilt = (state.level === 2 ? 38 : 30) * (Math.PI / 180);

    for (let i = 0; i < outerCount; i++) {
      const a = (i * TAU) / outerCount + (state.level === 2 ? Math.PI / 9 : Math.PI / 3);
      const mx = cx + Math.cos(a) * rOuter;
      const my = cy + Math.sin(a) * rOuter;
      const tilt = i % 2 === 0 ? outerTilt : -outerTilt;
      const segAng = a + Math.PI * 0.5 + tilt;
      const dx = Math.cos(segAng) * halfOuter;
      const dy = Math.sin(segAng) * halfOuter;
      state.bumpers.push({
        x1: mx - dx,
        y1: my - dy,
        x2: mx + dx,
        y2: my + dy,
        mx,
        my,
        nx: -Math.sin(segAng),
        ny: Math.cos(segAng),
        flash: 0,
        isLaneWall: false,
      });
    }

    // Inner-channel micro-deflector array (Level 2 only for complex multi-bounce paths)
    if (state.level === 2) {
      const innerCount = 6;
      const rInnerDef = S * 0.495;
      const halfInner = S * 0.044;
      const innerTilt = (46 * Math.PI) / 180;
      for (let i = 0; i < innerCount; i++) {
        const a = (i * TAU) / innerCount + Math.PI / innerCount;
        const mx = cx + Math.cos(a) * rInnerDef;
        const my = cy + Math.sin(a) * rInnerDef;
        const tilt = i % 2 === 0 ? -innerTilt : innerTilt;
        const segAng = a + Math.PI * 0.5 + tilt;
        const dx = Math.cos(segAng) * halfInner;
        const dy = Math.sin(segAng) * halfInner;
        state.bumpers.push({
          x1: mx - dx,
          y1: my - dy,
          x2: mx + dx,
          y2: my + dy,
          mx,
          my,
          nx: -Math.sin(segAng),
          ny: Math.cos(segAng),
          flash: 0,
          isLaneWall: false,
        });
      }
    }

    // Level 2: 2 split-lane divider rails creating Lane A (left) and Lane B (right)
    if (state.level === 2) {
      const yInner = S * 0.48;
      const yOuter = S * 0.90;
      const xOffset = S * 0.065;
      state.bumpers.push(
        {
          x1: cx - xOffset, y1: cy - yInner, x2: cx - xOffset, y2: cy - yOuter,
          mx: cx - xOffset, my: cy - (yInner + yOuter) * 0.5, nx: -1, ny: 0, flash: 0, isLaneWall: true,
        },
        {
          x1: cx + xOffset, y1: cy - yInner, x2: cx + xOffset, y2: cy - yOuter,
          mx: cx + xOffset, my: cy - (yInner + yOuter) * 0.5, nx: 1, ny: 0, flash: 0, isLaneWall: true,
        },
        {
          x1: cx - xOffset, y1: cy + yInner, x2: cx - xOffset, y2: cy + yOuter,
          mx: cx - xOffset, my: cy + (yInner + yOuter) * 0.5, nx: -1, ny: 0, flash: 0, isLaneWall: true,
        },
        {
          x1: cx + xOffset, y1: cy + yInner, x2: cx + xOffset, y2: cy + yOuter,
          mx: cx + xOffset, my: cy + (yInner + yOuter) * 0.5, nx: 1, ny: 0, flash: 0, isLaneWall: true,
        }
      );
    }
  }

  function raySegmentIntersect(ox, oy, dx, dy, x1, y1, x2, y2, maxT) {
    const sx = x2 - x1;
    const sy = y2 - y1;
    const denom = dx * sy - dy * sx;
    if (Math.abs(denom) < 1e-6) return null;
    const qpx = x1 - ox;
    const qpy = y1 - oy;
    const t = (qpx * sy - qpy * sx) / denom;
    const u = (qpx * dy - qpy * dx) / denom;
    if (t > 0.002 && t < maxT && u >= 0 && u <= 1) {
      return { t, x: ox + dx * t, y: oy + dy * t };
    }
    return null;
  }

  function checkBumperCrossing(x0, y0, x1, y1, bumper) {
    return raySegmentIntersect(x0, y0, x1 - x0, y1 - y0, bumper.x1, bumper.y1, bumper.x2, bumper.y2, 1.0);
  }

  // ============================================================================
  // Ambient Vault Particles (Cryo Mist + Floating Ice Dust)
  // ============================================================================
  function initAtmosphere() {
    state.mist = [];
    for (let i = 0; i < 18; i++) {
      state.mist.push(spawnMist(true));
    }
    state.dust = [];
    for (let i = 0; i < 42; i++) {
      state.dust.push({
        x: Math.random() * width,
        y: Math.random() * height,
        vx: rand(-10, 10),
        vy: rand(-12, -2),
        r: rand(0.9, 2.4),
        a: rand(0.14, 0.48),
        phase: rand(0, TAU),
      });
    }
  }

  function spawnMist(randomLife = false) {
    const corner = (Math.random() * 4) | 0;
    const ox = corner % 2 === 0 ? -40 : width + 40;
    const oy = corner < 2 ? height * 0.14 : height * 0.88;
    const tx = cx + rand(-S * 0.9, S * 0.9);
    const ty = cy + rand(-S * 0.65, S * 0.65);
    const d = Math.hypot(tx - ox, ty - oy) || 1;
    const spd = rand(18, 36);
    const maxLife = rand(8, 14);
    return {
      x: randomLife ? lerp(ox, tx, Math.random()) : ox,
      y: randomLife ? lerp(oy, ty, Math.random()) : oy,
      vx: ((tx - ox) / d) * spd,
      vy: ((ty - oy) / d) * spd,
      r: rand(90, 175),
      life: randomLife ? rand(0, maxLife) : 0,
      maxLife,
      alpha: rand(0.032, 0.068),
    };
  }

  // ============================================================================
  // Ore Spawning & Tumbling Physics Inside the Centrifuge
  // ============================================================================
  function chooseNextOreType() {
    const progress = clamp(1 - state.timeLeft / ROUND_DURATION, 0, 1);
    const r = Math.random();
    const isL2 = state.level === 2;
    const slagChance = state.mode === 'playing' ? (isL2 ? 0.16 : 0.1) + progress * 0.12 : 0.12;
    const prismChance = isL2 ? 0.12 : 0.08;

    if (r < slagChance) return 'slag';
    if (r < slagChance + prismChance) return 'prism';

    // Gently bias toward unlit flush pips so flushes feel dynamic and fair
    const needed = CORE_TYPES.filter((_, i) => !state.flushPips[i]);
    if (needed.length > 0 && Math.random() < 0.42) {
      return needed[(Math.random() * needed.length) | 0];
    }
    return pickCoreType();
  }

  function createTumbler(type) {
    const a = rand(0, TAU);
    const dist = rand(0.05, 0.25) * S;
    return {
      type: type || chooseNextOreType(),
      x: Math.cos(a) * dist,
      y: Math.sin(a) * dist,
      vx: rand(-30, 30),
      vy: rand(-30, 30),
      rot: rand(0, TAU),
      vrot: rand(-2.4, 2.4),
      size: type === 'prism' ? 1.08 : type === 'slag' ? 1.06 : rand(0.92, 1.06),
      pulse: rand(0, TAU),
    };
  }

  function seedTumblers() {
    state.tumblers = [];
    // Ensure a nice balanced visible mix inside the drum right away
    const baseSets = state.level === 2 ? 6 : 4;
    for (let i = 0; i < baseSets; i++) {
      state.tumblers.push(createTumbler('cobalt'));
      state.tumblers.push(createTumbler('amber'));
      state.tumblers.push(createTumbler('rose'));
    }
    state.tumblers.push(createTumbler('slag'));
    state.tumblers.push(createTumbler('slag'));
    state.tumblers.push(createTumbler('prism'));
    state.tumblers.push(createTumbler(pickCoreType()));
    if (state.level === 2) {
      state.tumblers.push(createTumbler('slag'));
      state.tumblers.push(createTumbler('prism'));
    }

    // Shuffle slightly and pull first active ore into the extraction lock
    for (let i = state.tumblers.length - 1; i > 0; i--) {
      const j = (Math.random() * (i + 1)) | 0;
      const tmp = state.tumblers[i];
      state.tumblers[i] = state.tumblers[j];
      state.tumblers[j] = tmp;
    }
    loadNextOre();
  }

  function loadNextOre() {
    // Prefer pulling a tumbler closest to the rim / oldest in queue
    let next = state.tumblers.shift();
    if (!next) {
      next = createTumbler(chooseNextOreType());
    }
    // Keep title screen clean and exciting
    if (state.mode === 'title' && next.type === 'slag') {
      next.type = pickCoreType();
    }
    state.activeOre = {
      type: next.type,
      size: next.size,
      rot: next.rot,
      loadAnim: 0,
    };
    state.ejectTimer = 0;

    // Replenish the tumbling mix inside the drum so it always feels brimming
    state.tumblers.push(createTumbler(chooseNextOreType()));
  }

  function loadNextOreB() {
    let next = state.tumblers.shift();
    if (!next) next = createTumbler(chooseNextOreType());
    state.laneB.activeOre = {
      type: next.type,
      size: next.size,
      rot: next.rot,
      loadAnim: 0,
    };
    state.tumblers.push(createTumbler(chooseNextOreType()));
  }

  function ejectLaneBOre() {
    if (state.mode !== 'playing' || state.level !== 2 || !state.laneB.activeOre) return;
    const ore = state.laneB.activeOre;
    const angle = normalizeAngle(state.laneB.angle);
    const startR = S * GEO.drumOuter;
    const speed = S * 2.15;

    state.projectiles.push({
      type: ore.type,
      x: cx + Math.cos(angle) * startR,
      y: cy + Math.sin(angle) * startR,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      angle,
      r: startR,
      prevR: startR,
      speed,
      rot: ore.rot,
      vrot: ore.type === 'slag' ? 7.5 : 4.2,
      size: ore.size,
      bounces: 0,
      trail: [],
      manual: true,
    });

    state.laneB.recoil = Math.min(1, state.laneB.recoil + 0.9);
    state.laneB.flash = 1.0;
    sound.playEject(ore.type === 'slag');

    const nx = cx + Math.cos(angle) * startR;
    const ny = cy + Math.sin(angle) * startR;
    spawnBurst(nx, ny, ORES[ore.type].color, 9, angle, 0.75, 160, 0.34);

    state.laneB.activeOre = null;
    loadNextOreB();
  }

  function ejectActiveOre(manual = true) {
    if (state.mode !== 'playing' || !state.activeOre) return;

    const ore = state.activeOre;
    const angle = normalizeAngle(state.drumAngle);
    const startR = S * GEO.drumOuter;
    const speed = S * (manual ? 2.15 : 1.9);

    state.projectiles.push({
      type: ore.type,
      x: cx + Math.cos(angle) * startR,
      y: cy + Math.sin(angle) * startR,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      angle,
      r: startR,
      prevR: startR,
      speed,
      rot: ore.rot,
      vrot: ore.type === 'slag' ? 7.5 : 4.2,
      size: ore.size,
      bounces: 0,
      trail: [],
      manual,
    });

    state.drumRecoil = Math.min(1, state.drumRecoil + 0.9);
    state.nozzleFlash = 1.0;
    sound.playEject(ore.type === 'slag');

    // Nozzle cryo-puff burst
    const nx = cx + Math.cos(angle) * startR;
    const ny = cy + Math.sin(angle) * startR;
    const def = ORES[ore.type];
    spawnBurst(nx, ny, def.color, 9, angle, 0.75, 160, 0.34);

    // Subtle kickback steam puffs perpendicular to nozzle
    spawnBurst(nx, ny, '#d8f6ff', 4, angle + Math.PI * 0.5, 0.5, 70, 0.38);
    spawnBurst(nx, ny, '#d8f6ff', 4, angle - Math.PI * 0.5, 0.5, 70, 0.38);

    state.activeOre = null;
    loadNextOre();
  }

  // ============================================================================
  // Collector Ring Hit Testing
  // ============================================================================
  function checkRingHit(ring, angle, baySpan) {
    const half = baySpan * 0.5;
    for (let i = 0; i < 3; i++) {
      const center = ring.angle + (i * TAU) / 3;
      const d = Math.abs(angleDiff(angle, center));
      if (d <= half) {
        return { hit: true, bayIndex: i, type: ring.bays[i], center };
      }
    }
    return { hit: false, bayIndex: -1, type: null, center: angle };
  }

  function predictShot(angle, oreType) {
    const innerHit = checkRingHit(state.innerRing, angle, GEO.innerBaySpan);
    if (innerHit.hit) {
      if (oreType === 'slag') {
        return { targetRing: 'inner', bayIndex: innerHit.bayIndex, status: 'slag-hit', r: S * (GEO.innerIn + GEO.innerOut) * 0.5 };
      }
      if (oreType === 'prism') {
        return { targetRing: 'inner', bayIndex: innerHit.bayIndex, status: 'wild', r: S * (GEO.innerIn + GEO.innerOut) * 0.5 };
      }
      return {
        targetRing: 'inner',
        bayIndex: innerHit.bayIndex,
        status: innerHit.type === oreType ? 'match' : 'wrong',
        r: S * (GEO.innerIn + GEO.innerOut) * 0.5,
      };
    }

    const outerHit = checkRingHit(state.outerRing, angle, GEO.outerBaySpan);
    if (outerHit.hit) {
      if (oreType === 'slag') {
        return { targetRing: 'outer', bayIndex: outerHit.bayIndex, status: 'slag-hit', r: S * (GEO.outerIn + GEO.outerOut) * 0.5 };
      }
      if (oreType === 'prism') {
        return { targetRing: 'outer', bayIndex: outerHit.bayIndex, status: 'deep-wild', r: S * (GEO.outerIn + GEO.outerOut) * 0.5 };
      }
      return {
        targetRing: 'outer',
        bayIndex: outerHit.bayIndex,
        status: outerHit.type === oreType ? 'deep-match' : 'wrong',
        r: S * (GEO.outerIn + GEO.outerOut) * 0.5,
      };
    }

    return {
      targetRing: 'wall',
      bayIndex: -1,
      status: oreType === 'slag' ? 'vent' : 'miss',
      r: S * GEO.wall,
    };
  }

  // ============================================================================
  // VFX Helpers
  // ============================================================================
  function spawnBurst(x, y, color, count, dir = 0, spread = Math.PI, speed = 170, maxLife = 0.5) {
    for (let i = 0; i < count; i++) {
      const a = dir + rand(-spread, spread);
      const sp = rand(speed * 0.32, speed);
      state.particles.push({
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        r: rand(1.8, 4.4),
        color,
        life: 0,
        maxLife: rand(maxLife * 0.55, maxLife * 1.15),
        shard: Math.random() < 0.55,
        rot: rand(0, TAU),
        vrot: rand(-8, 8),
      });
    }
  }

  function spawnShockwave(x, y, r0, r1, color, lw = 3.5, dur = 0.45) {
    state.shockwaves.push({ x, y, r: r0, r0, r1, color, lw, life: 0, maxLife: dur });
  }

  function spawnPopup(x, y, text, color = '#eaf8ff', sub = '', scale = 1) {
    state.popups.push({
      x,
      y,
      vy: -56,
      text,
      sub,
      color,
      scale,
      life: 0,
      maxLife: 0.95,
    });
  }

  function addTimeBonus(seconds) {
    state.timeLeft = Math.min(99.9, state.timeLeft + seconds);
    state.bonusFlashTimer = 0.45;
  }

  function triggerCryoFlush() {
    state.flushes += 1;
    state.flushPips = [false, false, false];
    const bonus = 450 + (state.combo - 1) * 40;
    state.score += bonus;
    addTimeBonus(4.5);

    state.shake = Math.max(state.shake, 9);
    state.flashOverlay = 0.28;
    state.flashColor = '185, 255, 240';

    state.innerRing.flash = [1, 1, 1];
    state.innerRing.pulse = [1, 1, 1];
    state.outerRing.flash = [0.7, 0.7, 0.7];

    spawnShockwave(cx, cy, S * GEO.drumOuter, S * 1.12, '#b9fff0', 5, 0.65);
    spawnShockwave(cx, cy, S * GEO.innerIn, S * 0.98, '#38e8ff', 3, 0.55);
    for (let i = 0; i < 3; i++) {
      const a = state.innerRing.angle + (i * TAU) / 3;
      const px = cx + Math.cos(a) * S * 0.62;
      const py = cy + Math.sin(a) * S * 0.62;
      spawnBurst(px, py, ORES[CORE_TYPES[i]].color, 14, a, Math.PI, 220, 0.62);
    }
    spawnPopup(cx, cy - S * 0.12, 'CRYO FLUSH!', '#b9fff0', `+${bonus}  +4.5s`, 1.28);
    sound.playFlush();
  }

  function markFlushPip(oreType) {
    if (oreType === 'prism') {
      const idx = state.flushPips.findIndex((p) => !p);
      if (idx !== -1) state.flushPips[idx] = true;
    } else if (ORES[oreType] && ORES[oreType].index < 3) {
      state.flushPips[ORES[oreType].index] = true;
    }
    if (state.flushPips.every(Boolean)) {
      triggerCryoFlush();
    }
  }

  function resolveCapture(proj, ringName, hit) {
    const isOuter = ringName === 'outer';
    const ring = isOuter ? state.outerRing : state.innerRing;
    const midR = S * (isOuter ? (GEO.outerIn + GEO.outerOut) * 0.5 : (GEO.innerIn + GEO.innerOut) * 0.5);
    const px = cx + Math.cos(proj.angle) * midR;
    const py = cy + Math.sin(proj.angle) * midR;
    const def = ORES[proj.type];

    state.attempts += 1;

    // Slag caught inside a collector bay = hazard hit!
    if (proj.type === 'slag') {
      state.combo = 1;
      state.timeLeft = Math.max(0, state.timeLeft - 1.5);
      ring.flash[hit.bayIndex] = -1.0;
      ring.pulse[hit.bayIndex] = 0.85;
      state.shake = Math.max(state.shake, 10);
      state.flashOverlay = 0.24;
      state.flashColor = '255, 76, 59';
      spawnBurst(px, py, '#ff4c3b', 18, proj.angle + Math.PI, 1.3, 210, 0.52);
      spawnShockwave(px, py, 8, S * 0.2, '#ff4c3b', 3, 0.38);
      spawnPopup(px, py, 'SLAG JAM', '#ff7b6e', '-1.5s', 1.0);
      sound.playError(true);
      return;
    }

    // Wildcard Frost-Prism
    if (proj.type === 'prism') {
      state.sorted += 1;
      if (isOuter) state.deepLocks += 1;
      state.combo = Math.min(8, state.combo + 1);
      state.maxCombo = Math.max(state.maxCombo, state.combo);
      state.comboPopTimer = 0.2;
      const base = isOuter ? 450 : 300;
      const pts = base * state.combo;
      state.score += pts;
      addTimeBonus(isOuter ? 3.5 : 2.0);
      ring.flash[hit.bayIndex] = 1.0;
      ring.pulse[hit.bayIndex] = 1.0;
      state.shake = Math.max(state.shake, isOuter ? 6 : 4);
      spawnBurst(px, py, '#b9fff0', isOuter ? 24 : 16, proj.angle + Math.PI, 1.6, 220, 0.58);
      spawnShockwave(px, py, 10, S * (isOuter ? 0.26 : 0.18), '#b9fff0', 3.2, 0.44);
      spawnPopup(
        px,
        py,
        isOuter ? 'PRISM DEEP!' : 'PRISM WILD',
        '#d6fff8',
        `+${pts}  +${isOuter ? '3.5' : '2.0'}s`,
        isOuter ? 1.18 : 1.04
      );
      sound.playPrism(isOuter);
      markFlushPip('prism');
      return;
    }

    // Matching color bay
    if (proj.type === hit.type) {
      state.sorted += 1;
      state.combo = Math.min(8, state.combo + 1);
      state.maxCombo = Math.max(state.maxCombo, state.combo);
      state.comboPopTimer = 0.18;
      ring.flash[hit.bayIndex] = 1.0;
      ring.pulse[hit.bayIndex] = isOuter ? 1.0 : 0.72;

      const bankBonus = proj.bounces > 0 ? proj.bounces * 150 : 0;
      if (bankBonus > 0) state.bankShots += 1;

      if (isOuter) {
        state.deepLocks += 1;
        const pts = 250 * state.combo + bankBonus;
        state.score += pts;
        addTimeBonus(1.5);
        state.shake = Math.max(state.shake, 5.5);
        state.flashOverlay = 0.12;
        state.flashColor = '140, 245, 255';
        spawnBurst(px, py, def.color, 22, proj.angle + Math.PI, 1.5, 230, 0.56);
        spawnBurst(px, py, def.core, 8, proj.angle + Math.PI, 1.2, 160, 0.4);
        spawnShockwave(px, py, 8, S * 0.24, def.color, 3.5, 0.42);
        spawnPopup(px, py, bankBonus > 0 ? `BANK +${pts}` : `DEEP +${pts}`, def.core, '+1.5s', 1.15);
        sound.playDeepCatch(state.combo);
      } else {
        const pts = 100 * state.combo + bankBonus;
        state.score += pts;
        state.shake = Math.max(state.shake, 2.5);
        spawnBurst(px, py, def.color, 13, proj.angle + Math.PI, 1.2, 175, 0.42);
        spawnShockwave(px, py, 6, S * 0.14, def.color, 2.4, 0.3);
        spawnPopup(px, py, bankBonus > 0 ? `BANK +${pts}` : `+${pts}`, def.color, '', 0.98);
        sound.playInnerCatch(state.combo);
      }

      markFlushPip(proj.type);
      return;
    }

    // Wrong color bay (mismatch)
    state.combo = 1;
    ring.flash[hit.bayIndex] = -0.95;
    ring.pulse[hit.bayIndex] = 0.6;
    state.shake = Math.max(state.shake, 6);
    spawnBurst(px, py, '#ff7766', 12, proj.angle + Math.PI, 1.2, 150, 0.38);
    spawnPopup(px, py, 'MISMATCH', '#ff9b8a', '×1', 0.95);
    sound.playError(false);
  }

  function resolveWallHit(proj) {
    const px = cx + Math.cos(proj.angle) * S * GEO.wall;
    const py = cy + Math.sin(proj.angle) * S * GEO.wall;

    state.attempts += 1;

    if (proj.type === 'slag') {
      state.vented += 1;
      state.sorted += 1;
      state.combo = Math.min(8, state.combo + 1);
      state.maxCombo = Math.max(state.maxCombo, state.combo);
      state.comboPopTimer = 0.16;
      const pts = 75 * state.combo;
      state.score += pts;
      spawnBurst(px, py, '#ff9a68', 14, proj.angle + Math.PI, 1.4, 210, 0.44);
      spawnBurst(px, py, '#b9fff0', 6, proj.angle + Math.PI, 1.1, 160, 0.35);
      spawnShockwave(px, py, 6, S * 0.16, '#b9fff0', 2.4, 0.34);
      spawnPopup(px, py, `VENTED +${pts}`, '#b9fff0', '', 0.98);
      sound.playVent();
    } else {
      state.combo = 1;
      const def = ORES[proj.type];
      spawnBurst(px, py, def.color, 9, proj.angle + Math.PI, 1.2, 140, 0.34);
      spawnPopup(px, py, 'MISS', '#9bb9ca', '×1', 0.9);
      sound.playWallMiss();
    }
  }

  // ============================================================================
  // UI Sync & Round Lifecycle
  // ============================================================================
  function updateHud() {
    ui.scoreVal.textContent = state.score.toLocaleString();
    ui.comboVal.textContent = `×${state.combo}`;
    ui.comboCard.classList.toggle('hot', state.combo >= 3);
    ui.comboCard.classList.toggle('pop', state.comboPopTimer > 0);
    ui.bestVal.textContent = Math.max(state.best, state.score).toLocaleString();
    const goal = LEVEL_GOALS[state.level];
    const targetPct = Math.min(100, Math.round((state.score / goal) * 100));
    ui.levelVal.textContent = state.level;
    ui.levelName.textContent = state.level === 2 ? 'DEEP CORE' : 'FROST VAULT';
    ui.targetLevelLabel.textContent = `LVL ${state.level} TARGET`;
    ui.targetCurrent.textContent = state.score.toLocaleString();
    ui.targetGoal.textContent = goal.toLocaleString();
    ui.targetPercent.textContent = `${targetPct}%`;
    ui.targetFill.style.width = `${targetPct}%`;
    ui.targetTrack.setAttribute('aria-valuenow', targetPct);
    ui.targetCard.classList.toggle('complete', state.score >= goal);

    const t = Math.max(0, state.timeLeft);
    ui.timerVal.textContent = t.toFixed(1);
    ui.timerCard.classList.toggle('urgent', state.mode === 'playing' && t <= 12 && t > 0);
    ui.timerCard.classList.toggle('bonus-flash', state.bonusFlashTimer > 0);

    for (let i = 0; i < 3; i++) {
      ui.pips[i].classList.toggle('active', state.flushPips[i]);
    }

    // Telemetry strip updates
    let warnCount = 0;
    let activeCount = 0;
    for (let i = 0; i < state.fractures.length; i++) {
      const fr = state.fractures[i];
      if (fr.shattered) continue;
      if (fr.phase === 'active') activeCount += 1;
      else if (fr.phase === 'warning') warnCount += 1;
    }
    ui.hazardCard.classList.remove('warning', 'critical');
    if (activeCount > 0) {
      ui.hazardStatus.textContent = 'CRITICAL';
      ui.hazardDetail.textContent = `${activeCount} FRACTURE${activeCount === 1 ? '' : 'S'} ACTIVE`;
      ui.hazardCard.classList.add('critical');
      ui.teleFracture.innerHTML = `FRACTURE: <strong style="color:#ff897c">ACTIVE (${activeCount})</strong>`;
    } else if (warnCount > 0) {
      ui.hazardStatus.textContent = 'WARNING';
      ui.hazardDetail.textContent = `${warnCount} FRACTURE${warnCount === 1 ? '' : 'S'} IMMINENT`;
      ui.hazardCard.classList.add('warning');
      ui.teleFracture.innerHTML = `FRACTURE: <strong style="color:#ffb53d">WARN (${warnCount})</strong>`;
    } else {
      ui.hazardStatus.textContent = 'SAFE';
      ui.hazardDetail.textContent = 'NO FRACTURES';
      ui.teleFracture.innerHTML = 'FRACTURE: <strong style="color:#b9fff0">SAFE</strong>';
    }

    const spinPct = Math.round(clamp(Math.abs(state.drumAngularVel) / 8.2, 0, 1) * 100);
    ui.telePower.innerHTML = `SPIN: <strong style="color:${spinPct >= 65 ? '#b9fff0' : '#38e8ff'}">${spinPct}%</strong>`;

    if (state.activeOre) {
      const pred = predictShot(state.drumAngle, state.activeOre.type);
      const map = {
        'deep-match': ['DEEP 2.5×', '#b9fff0'],
        'deep-wild': ['DEEP WILD', '#b9fff0'],
        'match': ['LOCKED', '#38e8ff'],
        'wild': ['WILD LOCK', '#b9fff0'],
        'vent': ['VENT OK', '#b9fff0'],
        'slag-hit': ['SLAG RISK', '#ff7c6e'],
        'wrong': ['OFF', '#ff897c'],
        'miss': ['MISS', '#9bb9ca'],
      };
      const [label, col] = map[pred.status] || ['OFF', '#9bb9ca'];
      ui.teleAlign.innerHTML = `ALIGN: <strong style="color:${col}">${label}</strong>`;
    } else {
      ui.teleAlign.innerHTML = 'ALIGN: <strong>—</strong>';
    }

    ui.teleOre.innerHTML = `ORES: <strong style="color:#eaf8ff">${state.sorted}</strong> · ${Math.min(100, Math.round((state.score / LEVEL_GOALS[state.level]) * 100))}%`;
  }

  // ============================================================================
  // Brittle Frost Fracture Hazard Zones (visible jagged cracks)
  // ============================================================================
  function buildFractures() {
    state.fractures = [];
    const count = state.level === 2 ? 4 : 2;
    const rCenter = S * 0.625;
    const rad = S * (state.level === 2 ? 0.064 : 0.058);

    for (let i = 0; i < count; i++) {
      const a = (i * TAU) / count + (state.level === 2 ? Math.PI / 4 : Math.PI * 0.25);
      const fx = cx + Math.cos(a) * rCenter;
      const fy = cy + Math.sin(a) * rCenter;
      // Pre-generate deterministic jagged ice-crack spokes
      const spokes = [];
      const spokeCount = 6;
      for (let k = 0; k < spokeCount; k++) {
        const baseA = (k * TAU) / spokeCount + Math.sin(i * 3.1 + k * 1.7) * 0.25;
        const pts = [{ x: 0, y: 0 }];
        let px = 0;
        let py = 0;
        let ang = baseA;
        for (let seg = 0; seg < 3; seg++) {
          const len = rad * (0.28 + ((k * 7 + seg * 11) % 10) * 0.015);
          ang += Math.sin(i * 2.3 + k * 1.9 + seg * 2.7) * 0.36;
          px += Math.cos(ang) * len;
          py += Math.sin(ang) * len;
          pts.push({ x: px, y: py });
        }
        spokes.push(pts);
      }
      state.fractures.push({
        x: fx,
        y: fy,
        r: rad,
        integrity: 2, // 2 hits to shatter during active phase
        flash: 0,
        shattered: false,
        phase: state.level === 2 && i % 2 === 1 ? 'warning' : 'dormant',
        phaseTimer: state.level === 2 ? i * 0.85 : i * 1.35,
        dormantDur: state.level === 1 ? 4.2 : 2.1,
        warningDur: state.level === 1 ? 2.4 : 1.25,
        activeDur: state.level === 1 ? 3.4 : 5.4,
        spokes,
      });
    }
  }

  function startGame(targetLevel = state.level) {
    sound.playStart();
    state.level = targetLevel === 2 ? 2 : 1;
    state.victory = false;
    state.bankShots = 0;
    state.mode = 'playing';
    state.timeLeft = ROUND_DURATION;
    state.lastWholeSec = Math.ceil(ROUND_DURATION);
    state.score = 0;
    state.combo = 1;
    state.maxCombo = 1;
    state.sorted = 0;
    state.deepLocks = 0;
    state.flushes = 0;
    state.vented = 0;
    state.attempts = 0;
    state.flushPips = [false, false, false];
    state.coolant = 1.0;
    state.braking = false;
    state.newBest = false;

    state.projectiles = [];
    state.particles = [];
    state.shockwaves = [];
    state.popups = [];
    state.drumRecoil = 0;
    state.nozzleFlash = 0;
    state.drumTargetAngle = state.drumAngle;
    state.drumAngularVel = 0;
    state.shake = 0;
    state.flashOverlay = 0.22;
    state.flashColor = state.level === 2 ? '185, 255, 240' : '56, 232, 255';
    state.innerRing.flash = [0.6, 0.6, 0.6];
    state.outerRing.flash = [0.4, 0.4, 0.4];

    buildVaultBackdrop();
    buildBumpers();
    buildFractures();
    seedTumblers();
    if (state.level === 2) {
      state.drumAngle = Math.PI; // Lane A starts aimed left
      state.laneB.angle = 0;     // Lane B starts aimed right
      state.laneB.vel = 0;
      state.laneB.recoil = 0;
      state.laneB.flash = 0;
      loadNextOreB();
    } else {
      state.laneB.activeOre = null;
    }
    spawnShockwave(cx, cy, S * GEO.drumInner, S * 1.04, state.level === 2 ? '#b9fff0' : '#38e8ff', 3.5, 0.52);

    ui.titleOverlay.classList.add('hidden');
    ui.endOverlay.classList.add('hidden');
    ui.pauseOverlay.classList.add('hidden');
    updateHud();
  }

  function togglePause() {
    if (state.mode === 'playing') {
      state.mode = 'paused';
      state.braking = false;
      ui.pauseOverlay.classList.remove('hidden');
    } else if (state.mode === 'paused') {
      state.mode = 'playing';
      ui.pauseOverlay.classList.add('hidden');
    }
  }

  function endGame(isVictory = false) {
    state.mode = 'ended';
    state.victory = isVictory || state.score >= LEVEL_GOALS[state.level];
    state.braking = false;
    if (!isVictory) state.timeLeft = 0;
    sound.playEnd();

    let unlockedNow = false;
    if (state.victory && state.level === 1 && !state.level2Unlocked) {
      state.level2Unlocked = true;
      unlockedNow = true;
      try {
        localStorage.setItem(UNLOCK_KEY, '1');
      } catch {
        // ignore storage errors
      }
    }

    if (state.score > state.best) {
      state.best = state.score;
      state.newBest = true;
      try {
        localStorage.setItem(STORAGE_KEY, String(state.best));
      } catch {
        // ignore storage errors
      }
    }

    const acc = state.attempts > 0 ? Math.round((state.sorted / state.attempts) * 100) : 100;
    ui.endScore.textContent = state.score.toLocaleString();
    ui.endEyebrow.textContent = state.victory
      ? `LEVEL ${state.level} VICTORY`
      : 'OUT OF TIME — RETRY';
    ui.newBestBadge.classList.toggle('hidden', !state.newBest);
    ui.levelUnlockBadge.classList.toggle('hidden', !unlockedNow);
    ui.nextLevelBtn.classList.toggle('hidden', !(state.level2Unlocked && state.level === 1));
    ui.statSorted.textContent = state.sorted;
    ui.statDeep.textContent = state.deepLocks;
    ui.statFlushes.textContent = state.flushes;
    ui.statMaxCombo.textContent = `×${state.maxCombo}`;
    ui.statAcc.textContent = `${acc}%`;
    ui.statVented.textContent = state.vented;

    ui.endOverlay.classList.remove('hidden');
    updateHud();
  }

  // ============================================================================
  // Update Loop
  // ============================================================================
  function update(dt) {
    if (state.mode === 'paused') return;
    state.time += dt;
    state.turbineAngle += dt * (state.mode === 'playing' ? 0.28 : 0.14);

    // Update ambient mist & ice dust
    for (let i = 0; i < state.mist.length; i++) {
      const m = state.mist[i];
      m.x += m.vx * dt;
      m.y += m.vy * dt;
      m.life += dt;
      if (m.life >= m.maxLife) {
        state.mist[i] = spawnMist(false);
      }
    }
    for (let i = 0; i < state.dust.length; i++) {
      const d = state.dust[i];
      d.x += (d.vx + Math.sin(state.time * 0.6 + d.phase) * 5) * dt;
      d.y += d.vy * dt;
      if (d.y < -10) {
        d.y = height + 10;
        d.x = Math.random() * width;
      }
      if (d.x < -10) d.x = width + 10;
      if (d.x > width + 10) d.x = -10;
    }

    // Decay visual timers
    state.shake = Math.max(0, state.shake - dt * 28);
    state.flashOverlay = Math.max(0, state.flashOverlay - dt * 1.4);
    state.drumRecoil = Math.max(0, state.drumRecoil - dt * 4.5);
    state.nozzleFlash = Math.max(0, state.nozzleFlash - dt * 5.2);
    state.laneB.recoil = Math.max(0, state.laneB.recoil - dt * 4.5);
    state.laneB.flash = Math.max(0, state.laneB.flash - dt * 5.2);
    state.comboPopTimer = Math.max(0, state.comboPopTimer - dt);
    state.bonusFlashTimer = Math.max(0, state.bonusFlashTimer - dt);

    for (let i = 0; i < 3; i++) {
      state.innerRing.flash[i] *= Math.pow(0.05, dt);
      state.innerRing.pulse[i] *= Math.pow(0.02, dt);
      state.outerRing.flash[i] *= Math.pow(0.05, dt);
      state.outerRing.pulse[i] *= Math.pow(0.02, dt);
    }

    // Cryo-Brake (slows the outer collector rings for precision alignment)
    const progress = clamp(1 - state.timeLeft / ROUND_DURATION, 0, 1);
    const wantBrake = state.mode === 'playing' && state.keys.brake && state.coolant > 0.04;
    if (wantBrake && !state.braking) sound.playBrakeHiss();
    state.braking = wantBrake;

    if (wantBrake) {
      state.coolant = Math.max(0, state.coolant - dt * 0.42);
    } else {
      state.coolant = Math.min(1, state.coolant + dt * 0.28);
    }

    // Player-controlled Centrifuge Rotation with real angular velocity, torque & friction
    if (state.mode === 'playing') {
      if (state.level === 2) {
        // Level 2 Dual-Lane independent controls:
        // Lane A: A / D keys
        const dirA = (state.keys.d ? 1 : 0) - (state.keys.a ? 1 : 0);
        if (dirA !== 0) {
          state.drumAngularVel += dirA * (wantBrake ? 12.5 : 22.0) * dt;
        }
        const fricA = dirA !== 0 ? (wantBrake ? 4.2 : 3.2) : (wantBrake ? 7.5 : 4.8);
        state.drumAngularVel *= Math.exp(-fricA * dt);
        const maxV = wantBrake ? 4.0 : 8.2;
        state.drumAngularVel = clamp(state.drumAngularVel, -maxV, maxV);
        if (Math.abs(state.drumAngularVel) < 0.008 && dirA === 0) state.drumAngularVel = 0;
        state.drumAngle = normalizeAngle(state.drumAngle + state.drumAngularVel * dt);

        // Lane B: Arrow Left / Right keys OR Mouse aim
        const dirB = (state.keys.right ? 1 : 0) - (state.keys.left ? 1 : 0);
        if (dirB !== 0) {
          state.inputMode = 'keyboard';
          state.laneB.vel += dirB * (wantBrake ? 12.5 : 22.0) * dt;
        } else if (state.inputMode === 'mouse') {
          const dB = angleDiff(state.pointerAngle, state.laneB.angle);
          state.laneB.vel += (dB * (wantBrake ? 48 : 82) - state.laneB.vel * (wantBrake ? 11 : 12.5)) * dt;
        }
        const fricB = dirB !== 0 ? (wantBrake ? 4.2 : 3.2) : (state.inputMode === 'keyboard' ? (wantBrake ? 7.5 : 4.8) : 0.8);
        state.laneB.vel *= Math.exp(-fricB * dt);
        state.laneB.vel = clamp(state.laneB.vel, -maxV, maxV);
        if (Math.abs(state.laneB.vel) < 0.008 && dirB === 0) state.laneB.vel = 0;
        state.laneB.angle = normalizeAngle(state.laneB.angle + state.laneB.vel * dt);

        if (state.laneB.activeOre) {
          state.laneB.activeOre.loadAnim = Math.min(1, state.laneB.activeOre.loadAnim + dt * 6.5);
          state.laneB.activeOre.rot += dt * (state.laneB.activeOre.type === 'slag' ? 2.5 : 1.1);
        }
      } else {
        // Level 1 Single-Nozzle Centrifuge: A/D, Arrow keys, or Mouse
        const keyDir = ((state.keys.right || state.keys.d) ? 1 : 0) - ((state.keys.left || state.keys.a) ? 1 : 0);
        if (keyDir !== 0) {
          state.inputMode = 'keyboard';
          const torque = wantBrake ? 12.5 : 22.0;
          state.drumAngularVel += keyDir * torque * dt;
        } else if (state.inputMode === 'mouse') {
          state.drumTargetAngle = state.pointerAngle;
          const dDrum = angleDiff(state.drumTargetAngle, state.drumAngle);
          const stiffness = wantBrake ? 48 : 82;
          const damping = wantBrake ? 11 : 12.5;
          state.drumAngularVel += (dDrum * stiffness - state.drumAngularVel * damping) * dt;
        }

        const friction = keyDir !== 0
          ? (wantBrake ? 4.2 : 3.2)
          : (state.inputMode === 'keyboard' ? (wantBrake ? 7.5 : 4.8) : 0.8);
        state.drumAngularVel *= Math.exp(-friction * dt);

        const maxVel = wantBrake ? 4.0 : 8.2;
        state.drumAngularVel = clamp(state.drumAngularVel, -maxVel, maxVel);
        if (Math.abs(state.drumAngularVel) < 0.008 && keyDir === 0) {
          state.drumAngularVel = 0;
        }
        state.drumAngle = normalizeAngle(state.drumAngle + state.drumAngularVel * dt);
        state.drumTargetAngle = state.drumAngle;
      }
    } else {
      // Gentle showcase rotation on title / end screen
      state.drumAngularVel = lerp(state.drumAngularVel, 0.42, 1 - Math.exp(-dt * 4));
      state.drumAngle = normalizeAngle(state.drumAngle + state.drumAngularVel * dt);
      state.drumTargetAngle = state.drumAngle;
      state.laneB.angle = normalizeAngle(state.drumAngle + Math.PI);
    }

    // Smooth vortex swirl velocity inside the drum, driven by real drum angular velocity
    const swirlTarget = state.drumAngularVel + (Math.abs(state.drumAngularVel) < 0.25 ? 0.55 : 0);
    state.drumSpeed = lerp(state.drumSpeed, swirlTarget, 1 - Math.exp(-dt * 6));

    // Mechanical spin feedback: emit subtle ice sparks & soft bearing clicks at high RPM
    const spinAbs = Math.abs(state.drumAngularVel);
    if (state.mode === 'playing' && spinAbs > 1.8) {
      const speedNorm = clamp(spinAbs / 8.2, 0, 1);
      if (Math.random() < dt * (8 + speedNorm * 18)) {
        const sparkAng = state.drumAngle + Math.PI + rand(-0.6, 0.6);
        const sx = cx + Math.cos(sparkAng) * (S * GEO.drumOuter);
        const sy = cy + Math.sin(sparkAng) * (S * GEO.drumOuter);
        const tangent = sparkAng + (state.drumAngularVel > 0 ? Math.PI * 0.5 : -Math.PI * 0.5);
        spawnBurst(sx, sy, speedNorm > 0.65 ? '#e6fbff' : '#5ef0ff', 1, tangent, 0.35, 95 + speedNorm * 90, 0.28);
      }
      if (Math.random() < dt * (4 + speedNorm * 10)) {
        sound.playRatchet(speedNorm);
      }
    }

    // Gentle opposing orbital drift on the two outer collector rings
    const lvlBoost = state.level === 2 ? 1.32 : 1.0;
    const brakeScale = wantBrake ? 0.22 : 1.0;
    const innerTargetSpeed = state.mode === 'playing'
      ? (0.14 + progress * 0.22 + (state.combo - 1) * 0.014) * lvlBoost * brakeScale
      : 0.16;
    const outerTargetSpeed = state.mode === 'playing'
      ? -(0.2 + progress * 0.26 + (state.combo - 1) * 0.016) * lvlBoost * brakeScale
      : -0.18;

    for (let i = 0; i < state.bumpers.length; i++) {
      state.bumpers[i].flash *= Math.pow(0.04, dt);
    }
    for (let i = 0; i < state.fractures.length; i++) {
      const fr = state.fractures[i];
      fr.flash *= Math.pow(0.04, dt);
      fr.phaseTimer += dt;
      if (fr.phase === 'dormant' && fr.phaseTimer >= fr.dormantDur) {
        fr.phase = 'warning';
        fr.phaseTimer = 0;
        fr.shattered = false;
        fr.integrity = 2;
      } else if (fr.phase === 'warning' && fr.phaseTimer >= fr.warningDur) {
        fr.phase = 'active';
        fr.phaseTimer = 0;
        spawnShockwave(fr.x, fr.y, fr.r * 0.3, fr.r * 1.35, '#9beeff', 2.2, 0.3);
      } else if (fr.phase === 'active' && (fr.shattered || fr.phaseTimer >= fr.activeDur)) {
        fr.phase = 'dormant';
        fr.phaseTimer = 0;
        fr.shattered = false;
      }
    }

    state.innerRing.speed = lerp(state.innerRing.speed, innerTargetSpeed, 1 - Math.exp(-dt * 4));
    state.innerRing.angle = normalizeAngle(state.innerRing.angle + state.innerRing.speed * dt);
    state.outerRing.speed = lerp(state.outerRing.speed, outerTargetSpeed, 1 - Math.exp(-dt * 4));
    state.outerRing.angle = normalizeAngle(state.outerRing.angle + state.outerRing.speed * dt);

    // Active ore load animation & pressure auto-eject tension timer
    if (state.activeOre) {
      state.activeOre.loadAnim = Math.min(1, state.activeOre.loadAnim + dt * 6.5);
      state.activeOre.rot += dt * (state.activeOre.type === 'slag' ? 2.5 : 1.1);

      if (state.mode === 'playing') {
        state.ejectInterval = state.level === 1
          ? clamp(4.4 - progress * 1.4, 3.0, 4.4)
          : clamp(3.1 - progress * 1.35, 1.75, 3.1);
        state.ejectTimer += dt * (wantBrake ? 0.4 : 1);
        if (state.ejectTimer >= state.ejectInterval) {
          ejectActiveOre(false);
        }
      }
    }

    // Countdown timer & instant win check when goal reached
    if (state.mode === 'playing') {
      if (state.score >= LEVEL_GOALS[state.level]) {
        endGame(true);
        return;
      }
      state.timeLeft -= dt;
      const whole = Math.ceil(state.timeLeft);
      if (whole < state.lastWholeSec && whole > 0 && whole <= 10) {
        sound.playTick(whole <= 5);
      }
      state.lastWholeSec = whole;
      if (state.timeLeft <= 0) {
        endGame(false);
      }
    }

    // Update tumbling mixed ores inside central centrifuge drum
    updateTumblers(dt);

    // Update flying projectiles
    updateProjectiles(dt);

    // Update particles
    for (let i = state.particles.length - 1; i >= 0; i--) {
      const p = state.particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        state.particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= Math.pow(0.18, dt);
      p.vy *= Math.pow(0.18, dt);
      p.rot += p.vrot * dt;
    }

    // Update shockwaves
    for (let i = state.shockwaves.length - 1; i >= 0; i--) {
      const sw = state.shockwaves[i];
      sw.life += dt;
      if (sw.life >= sw.maxLife) {
        state.shockwaves.splice(i, 1);
        continue;
      }
      const t = 1 - Math.pow(1 - sw.life / sw.maxLife, 3);
      sw.r = lerp(sw.r0, sw.r1, t);
    }

    // Update floating score popups
    for (let i = state.popups.length - 1; i >= 0; i--) {
      const pop = state.popups[i];
      pop.life += dt;
      if (pop.life >= pop.maxLife) {
        state.popups.splice(i, 1);
        continue;
      }
      pop.y += pop.vy * dt;
      pop.vy *= Math.pow(0.28, dt);
    }

    updateHud();
  }

  function updateTumblers(dt) {
    const drumR = S * GEO.drumInner;
    const oreR = Math.max(8, S * 0.056);
    const maxDist = Math.max(12, drumR - oreR - 3);
    const omega = state.drumSpeed;
    const absOmega = Math.abs(omega);

    for (let i = 0; i < state.tumblers.length; i++) {
      const o = state.tumblers[i];
      const def = ORES[o.type];
      const density = def ? def.density : 1.0;
      const dist = Math.hypot(o.x, o.y) || 0.001;
      const nx = o.x / dist;
      const ny = o.y / dist;
      const tx = -ny;
      const ty = nx;

      // Density-driven centrifugal stratification:
      // Heavy ores (slag 2.2, amber 1.45) are flung hard to the outer rim;
      // Light ores (rose 0.72, prism 0.52) float closer to the inner vortex hub.
      const centrifugal = absOmega * absOmega * dist * (0.48 + density * 0.58);
      const buoyancyIn = (1.15 - density) * absOmega * S * 0.14;
      const radialAccel = (centrifugal - buoyancyIn + S * 0.09 * density) / Math.max(0.65, density * 0.55);

      // Tangential swirl coupling (heavier ores lag slightly more on sudden spin changes)
      const swirlTarget = dist * omega * (0.94 - Math.min(0.18, density * 0.05));
      const currSwirl = o.vx * tx + o.vy * ty;
      const swirlCoupling = (4.8 / Math.sqrt(density)) * (swirlTarget - currSwirl);

      o.vx += (nx * radialAccel + tx * swirlCoupling) * dt;
      o.vy += (ny * radialAccel + ty * swirlCoupling) * dt;

      // Gentle cryogenic turbulence so mixed ores keep tumbling naturally
      const turb = (14 + absOmega * 3.5) / Math.sqrt(density);
      o.vx += Math.sin(state.time * 2.1 + i * 1.7) * turb * dt;
      o.vy += Math.cos(state.time * 1.9 + i * 2.3) * turb * dt;

      // Fluid drag inside chilled slurry
      const drag = 1.05 + 0.35 / density;
      o.vx *= Math.exp(-drag * dt);
      o.vy *= Math.exp(-drag * dt);

      o.x += o.vx * dt;
      o.y += o.vy * dt;
      o.rot += (o.vrot + omega * (0.55 + 0.25 / density)) * dt;

      // Clamp to inner centrifuge drum wall with wall friction
      const nd = Math.hypot(o.x, o.y);
      if (nd > maxDist) {
        const ux = o.x / nd;
        const uy = o.y / nd;
        o.x = ux * maxDist;
        o.y = uy * maxDist;
        const vn = o.vx * ux + o.vy * uy;
        if (vn > 0) {
          const bounce = 0.28 + 0.2 / density;
          o.vx -= (1 + bounce) * vn * ux;
          o.vy -= (1 + bounce) * vn * uy;
        }
        // Wall friction couples ore tangential velocity closer to drum rim speed
        const wtx = -uy;
        const wty = ux;
        const vt = o.vx * wtx + o.vy * wty;
        const rimSpeed = nd * omega;
        o.vx += (rimSpeed - vt) * wtx * Math.min(1, dt * 6.5);
        o.vy += (rimSpeed - vt) * wty * Math.min(1, dt * 6.5);
      }
    }

    // Mass-weighted circle-circle separation (heavy ores displace light ores more)
    const minSep = oreR * 1.88;
    const minSepSq = minSep * minSep;
    for (let i = 0; i < state.tumblers.length; i++) {
      for (let j = i + 1; j < state.tumblers.length; j++) {
        const a = state.tumblers[i];
        const b = state.tumblers[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dSq = dx * dx + dy * dy;
        if (dSq > 0.0001 && dSq < minSepSq) {
          const d = Math.sqrt(dSq);
          const overlap = minSep - d;
          const ux = dx / d;
          const uy = dy / d;
          const invA = 1 / (ORES[a.type]?.density || 1);
          const invB = 1 / (ORES[b.type]?.density || 1);
          const invSum = invA + invB;
          const shareA = invA / invSum;
          const shareB = invB / invSum;
          a.x -= ux * overlap * shareA;
          a.y -= uy * overlap * shareA;
          b.x += ux * overlap * shareB;
          b.y += uy * overlap * shareB;
        }
      }
    }
  }

  function updateProjectiles(dt) {
    const innerMidR = S * (GEO.innerIn + GEO.innerOut) * 0.5;
    const outerMidR = S * (GEO.outerIn + GEO.outerOut) * 0.5;
    const wallR = S * GEO.wall;

    for (let i = state.projectiles.length - 1; i >= 0; i--) {
      const p = state.projectiles[i];
      const prevX = p.x;
      const prevY = p.y;
      p.prevR = p.r;

      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vrot * dt;

      // Check angled bumper wall collisions for indirect rebounds (up to 5 bounces)
      if (p.bounces < 5) {
        let hitBumper = null;
        let bestHit = null;
        for (let b = 0; b < state.bumpers.length; b++) {
          const hit = checkBumperCrossing(prevX, prevY, p.x, p.y, state.bumpers[b]);
          if (hit && (!bestHit || hit.t < bestHit.t)) {
            bestHit = hit;
            hitBumper = state.bumpers[b];
          }
        }
        if (hitBumper && bestHit) {
          // Ensure unit-length collision normal oriented against incoming velocity
          const nLen = Math.hypot(hitBumper.nx, hitBumper.ny) || 1;
          let nx = hitBumper.nx / nLen;
          let ny = hitBumper.ny / nLen;
          let vn = p.vx * nx + p.vy * ny;
          if (vn > 0) {
            nx = -nx;
            ny = -ny;
            vn = -vn;
          }

          // Controlled bounce restitution: angled bumpers lively (0.94), lane walls damped (0.88)
          const restitution = hitBumper.isLaneWall ? 0.88 : 0.94;
          const vtX = p.vx - vn * nx;
          const vtY = p.vy - vn * ny;
          p.vx = vtX - vn * restitution * nx;
          p.vy = vtY - vn * restitution * ny;

          // Keep a clean minimum projectile speed so rebounds never stall
          const minSpd = S * 1.15;
          const curSpd = Math.hypot(p.vx, p.vy) || 1;
          if (curSpd < minSpd) {
            p.vx = (p.vx / curSpd) * minSpd;
            p.vy = (p.vy / curSpd) * minSpd;
          }

          // Separate cleanly along contact normal to prevent re-intersection
          p.x = bestHit.x + nx * 3.0;
          p.y = bestHit.y + ny * 3.0;
          p.bounces += 1;
          hitBumper.flash = 1.0;
          state.shake = Math.max(state.shake, 3.0);
          spawnBurst(bestHit.x, bestHit.y, '#b9fff0', 10, Math.atan2(ny, nx), 0.9, 175, 0.34);
          spawnShockwave(bestHit.x, bestHit.y, 4, 24, '#38e8ff', 2.2, 0.24);
          sound.playBounce(p.bounces);
        }
      }

      p.r = Math.hypot(p.x - cx, p.y - cy);
      p.angle = normalizeAngle(Math.atan2(p.y - cy, p.x - cx));

      // Record glowing motion trail
      p.trail.push({ x: p.x, y: p.y });
      if (p.trail.length > 9) p.trail.shift();

      // Check Inner Collector Ring crossing (outward only)
      if (p.prevR < innerMidR && p.r >= innerMidR) {
        const hit = checkRingHit(state.innerRing, p.angle, GEO.innerBaySpan);
        if (hit.hit) {
          resolveCapture(p, 'inner', hit);
          state.projectiles.splice(i, 1);
          continue;
        }
      }

      // Check Outer Collector Ring crossing (outward only)
      if (p.prevR < outerMidR && p.r >= outerMidR) {
        const hit = checkRingHit(state.outerRing, p.angle, GEO.outerBaySpan);
        if (hit.hit) {
          resolveCapture(p, 'outer', hit);
          state.projectiles.splice(i, 1);
          continue;
        }
      }

      // Check active brittle frost fracture hazard zones
      let hitFracture = false;
      for (let f = 0; f < state.fractures.length; f++) {
        const fr = state.fractures[f];
        if (fr.shattered || fr.phase !== 'active') continue;
        const d = Math.hypot(p.x - fr.x, p.y - fr.y);
        if (d <= fr.r) {
          fr.flash = 1.0;
          fr.integrity -= 1;
          if (fr.integrity <= 0) {
            fr.shattered = true;
            spawnBurst(fr.x, fr.y, '#d6fbff', 20, 0, Math.PI, 210, 0.52);
            spawnShockwave(fr.x, fr.y, 6, fr.r * 2.1, '#a8f0ff', 3, 0.4);
          } else {
            spawnBurst(p.x, p.y, '#9beeff', 12, p.angle + Math.PI, 1.3, 165, 0.38);
          }

          if (p.type === 'slag') {
            state.score += 120;
            spawnPopup(fr.x, fr.y - 8, 'SHATTER +120', '#b9fff0', '', 0.98);
            sound.playVent();
          } else {
            state.combo = 1;
            state.timeLeft = Math.max(0, state.timeLeft - 2.0);
            state.shake = Math.max(state.shake, 8);
            state.flashOverlay = 0.18;
            state.flashColor = '255, 92, 82';
            spawnPopup(p.x, p.y - 8, 'FRACTURE!', '#ff897c', '-2.0s', 1.02);
            sound.playError(true);
          }
          state.projectiles.splice(i, 1);
          hitFracture = true;
          break;
        }
      }
      if (hitFracture) continue;

      // Outer containment wall
      if (p.r >= wallR - 4) {
        resolveWallHit(p);
        state.projectiles.splice(i, 1);
      }
    }
  }

  // ============================================================================
  // Rendering
  // ============================================================================
  function render() {
    ctx.save();

    // Micro screen shake
    if (state.shake > 0.2) {
      ctx.translate(rand(-state.shake, state.shake), rand(-state.shake, state.shake));
    }

    // 1. Pre-rendered Cryogenic Vault Backdrop
    ctx.drawImage(backdropCanvas, 0, 0, width, height);

    // 2. Under-floor slow-spinning cryogenic turbine blades
    drawUnderTurbine();

    // 3. Drifting cryogenic vapor plumes behind the rings
    drawMist();

    // 4. Live sightline ray(s) from active centrifuge nozzle(s) to predicted collector bay
    const prediction = state.activeOre ? predictShot(state.drumAngle, state.activeOre.type) : null;
    if (prediction) {
      drawSightline(state.drumAngle, state.activeOre.type, prediction);
    }
    if (state.level === 2 && state.laneB.activeOre) {
      const predB = predictShot(state.laneB.angle, state.laneB.activeOre.type);
      if (predB) drawSightline(state.laneB.angle, state.laneB.activeOre.type, predB);
    }

    // 5. Outer Collector Ring (deep-yield super-cryo bays)
    drawCollectorRing(state.outerRing, S * GEO.outerIn, S * GEO.outerOut, GEO.outerBaySpan, true, prediction);

    // 6. Inner Collector Ring (player-controlled sorting bays)
    drawCollectorRing(state.innerRing, S * GEO.innerIn, S * GEO.innerOut, GEO.innerBaySpan, false, prediction);

    // 6b. Angled Cryo-Bumper Deflector Walls & Brittle Frost Fractures
    drawBumpers();
    drawFractures();

    // 7. Central Centrifuge (drum, mixed tumbling ores, stator fins, nozzle, coolant arc)
    drawCentrifuge();

    // 8. Ejected Ore Projectiles & Trails
    drawProjectiles();

    // 9. Shockwaves & Particles
    drawShockwaves();
    drawParticles();

    // 10. Floating ice-crystal dust motes
    drawDust();

    // 11. Floating score/status callouts
    drawPopups();

    // 11b. Gentle Level 1 tutorial hint (auto-hides after 3 sorted ores)
    if (state.mode === 'playing' && state.level === 1 && state.sorted < 3 && state.activeOre) {
      const hint = state.activeOre.type === 'slag'
        ? 'TIP: Vent SLAG through the gaps'
        : 'TIP: Aim matching bay · SPACE / CLICK to fire';
      ctx.save();
      ctx.font = '700 12px "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const hy = cy + S * 1.09;
      ctx.fillStyle = 'rgba(6, 18, 28, 0.72)';
      ctx.beginPath();
      ctx.roundRect(cx - 165, hy - 14, 330, 28, 14);
      ctx.fill();
      ctx.strokeStyle = 'rgba(56, 232, 255, 0.38)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = '#dff7ff';
      ctx.fillText(hint, cx, hy + 0.5);
      ctx.restore();
    }

    // 12. Subtle screen flash pulse on Flush / Deep Lock / Slag Jam
    if (state.flashOverlay > 0.01) {
      ctx.fillStyle = `rgba(${state.flashColor}, ${state.flashOverlay.toFixed(3)})`;
      ctx.fillRect(-20, -20, width + 40, height + 40);
    }

    // 13. Frosty red edge vignette when timer <= 10s
    if (state.mode === 'playing' && state.timeLeft <= 10 && state.timeLeft > 0) {
      const pulse = 0.08 + 0.06 * Math.sin(state.time * 8);
      const vg = ctx.createRadialGradient(cx, cy, S * 0.72, cx, cy, Math.max(width, height) * 0.65);
      vg.addColorStop(0, 'rgba(255, 50, 75, 0)');
      vg.addColorStop(1, `rgba(255, 50, 75, ${pulse.toFixed(3)})`);
      ctx.fillStyle = vg;
      ctx.fillRect(0, 0, width, height);
    }

    ctx.restore();
  }

  function drawUnderTurbine() {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(state.turbineAngle);

    ctx.beginPath();
    ctx.arc(0, 0, S * 0.96, 0, TAU);
    ctx.clip();

    const bladeCount = 12;
    for (let i = 0; i < bladeCount; i++) {
      ctx.save();
      ctx.rotate((i * TAU) / bladeCount);
      const grad = ctx.createLinearGradient(0, -14, S * 0.96, 22);
      grad.addColorStop(0, 'rgba(26, 62, 84, 0.24)');
      grad.addColorStop(0.55, 'rgba(18, 48, 66, 0.16)');
      grad.addColorStop(1, 'rgba(56, 200, 240, 0.05)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(S * 0.25, -10);
      ctx.lineTo(S * 0.98, -28);
      ctx.lineTo(S * 0.98, 12);
      ctx.lineTo(S * 0.25, 16);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Cross-beam shadow under glass pit
    ctx.strokeStyle = 'rgba(4, 14, 22, 0.35)';
    ctx.lineWidth = S * 0.05;
    for (let i = 0; i < 3; i++) {
      const a = (i * TAU) / 3;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * S * 0.36, Math.sin(a) * S * 0.36);
      ctx.lineTo(Math.cos(a) * S * 1.0, Math.sin(a) * S * 1.0);
      ctx.stroke();
    }

    ctx.restore();
  }

  function drawMist() {
    for (let i = 0; i < state.mist.length; i++) {
      const m = state.mist[i];
      const t = m.life / m.maxLife;
      const env = Math.sin(t * Math.PI);
      const a = m.alpha * env;
      if (a <= 0.002) continue;
      const g = ctx.createRadialGradient(m.x, m.y, 4, m.x, m.y, m.r);
      g.addColorStop(0, `rgba(150, 232, 255, ${a.toFixed(3)})`);
      g.addColorStop(0.55, `rgba(80, 182, 218, ${(a * 0.45).toFixed(3)})`);
      g.addColorStop(1, 'rgba(20, 60, 88, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(m.x, m.y, m.r, 0, TAU);
      ctx.fill();
    }
  }

  function drawBumpers() {
    for (let i = 0; i < state.bumpers.length; i++) {
      const b = state.bumpers[i];
      ctx.save();
      ctx.lineCap = 'round';

      if (b.flash > 0.04) {
        ctx.strokeStyle = `rgba(185, 255, 240, ${(b.flash * 0.72).toFixed(3)})`;
        ctx.lineWidth = 14 + b.flash * 6;
        ctx.beginPath();
        ctx.moveTo(b.x1, b.y1);
        ctx.lineTo(b.x2, b.y2);
        ctx.stroke();
      }

      ctx.strokeStyle = '#153447';
      ctx.lineWidth = 9;
      ctx.beginPath();
      ctx.moveTo(b.x1, b.y1);
      ctx.lineTo(b.x2, b.y2);
      ctx.stroke();

      ctx.strokeStyle = b.flash > 0.15 ? '#ffffff' : (b.isLaneWall ? '#7ce8ff' : (state.level === 2 ? '#b9fff0' : '#38e8ff'));
      ctx.lineWidth = b.isLaneWall ? 2.6 : 3.2;
      ctx.beginPath();
      ctx.moveTo(b.x1, b.y1);
      ctx.lineTo(b.x2, b.y2);
      ctx.stroke();

      ctx.fillStyle = '#d6fbff';
      ctx.beginPath();
      ctx.arc(b.x1, b.y1, 2.2, 0, TAU);
      ctx.arc(b.x2, b.y2, 2.2, 0, TAU);
      ctx.fill();

      ctx.restore();
    }

    // Subtle Lane A / Lane B diegetic labels in Level 2
    if (state.level === 2) {
      ctx.save();
      ctx.font = '800 10px "Cascadia Code", "Consolas", ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(185, 255, 240, 0.55)';
      ctx.fillText('LANE A', cx - S * 0.56, cy - S * 0.96);
      ctx.fillText('LANE B', cx + S * 0.56, cy - S * 0.96);
      ctx.restore();
    }
  }

  function drawFractures() {
    for (let i = 0; i < state.fractures.length; i++) {
      const fr = state.fractures[i];
      if (fr.shattered) continue;
      ctx.save();
      ctx.translate(fr.x, fr.y);

      if (fr.phase === 'dormant') {
        // Faint safe interval outline + numeric countdown
        const rem = Math.max(0, fr.dormantDur - fr.phaseTimer);
        ctx.setLineDash([4, 8]);
        ctx.strokeStyle = 'rgba(130, 210, 235, 0.24)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(0, 0, fr.r * 0.86, 0, TAU);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.font = '700 8px "Cascadia Code", "Consolas", ui-monospace, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = 'rgba(155, 224, 245, 0.45)';
        ctx.fillText(rem.toFixed(1), 0, 0);
        ctx.restore();
        continue;
      }

      if (fr.phase === 'warning') {
        // Pulsing warning telegraph with countdown arc + seconds before activation
        const prog = clamp(fr.phaseTimer / fr.warningDur, 0, 1);
        const rem = Math.max(0, fr.warningDur - fr.phaseTimer);
        const blink = 0.5 + 0.5 * Math.sin(state.time * 16);
        ctx.strokeStyle = `rgba(255, 181, 61, ${(0.35 + blink * 0.45).toFixed(3)})`;
        ctx.lineWidth = 2.0;
        ctx.setLineDash([5, 5]);
        ctx.beginPath();
        ctx.arc(0, 0, fr.r, 0, TAU);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.strokeStyle = '#ffb53d';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.arc(0, 0, fr.r * 0.72, -Math.PI / 2, -Math.PI / 2 + prog * TAU);
        ctx.stroke();

        ctx.font = '800 8.5px "Cascadia Code", "Consolas", ui-monospace, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#ffe29c';
        ctx.fillText(rem.toFixed(1), 0, 0);
        ctx.restore();
        continue;
      }

      const pulse = 0.65 + 0.35 * Math.sin(state.time * 4.2 + i * 1.9);
      // Dangerous brittle zone halo
      const g = ctx.createRadialGradient(0, 0, fr.r * 0.12, 0, 0, fr.r);
      g.addColorStop(0, fr.flash > 0.1 ? 'rgba(255, 110, 96, 0.42)' : 'rgba(185, 240, 255, 0.22)');
      g.addColorStop(0.7, fr.integrity === 1 ? 'rgba(255, 86, 72, 0.24)' : 'rgba(86, 200, 235, 0.12)');
      g.addColorStop(1, 'rgba(255, 76, 59, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, fr.r, 0, TAU);
      ctx.fill();

      // Dashed hazard boundary ring
      ctx.setLineDash([5, 5]);
      ctx.strokeStyle = fr.integrity === 1
        ? `rgba(255, 108, 92, ${(0.55 + pulse * 0.35).toFixed(3)})`
        : `rgba(155, 232, 255, ${(0.35 + pulse * 0.25).toFixed(3)})`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(0, 0, fr.r, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);

      // Visible jagged frost fracture crack spokes
      ctx.strokeStyle = fr.flash > 0.15 ? '#ffffff' : (fr.integrity === 1 ? '#ffb8b0' : '#d6f8ff');
      ctx.lineWidth = fr.integrity === 1 ? 2.1 : 1.4;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (let k = 0; k < fr.spokes.length; k++) {
        const pts = fr.spokes[k];
        ctx.beginPath();
        for (let s = 0; s < pts.length; s++) {
          if (s === 0) ctx.moveTo(pts[s].x, pts[s].y);
          else ctx.lineTo(pts[s].x, pts[s].y);
        }
        ctx.stroke();
      }

      // Central brittle impact core + remaining active countdown arc
      const activeRem = Math.max(0, fr.activeDur - fr.phaseTimer);
      const activeFrac = clamp(activeRem / fr.activeDur, 0, 1);
      ctx.strokeStyle = fr.integrity === 1 ? 'rgba(255, 124, 110, 0.85)' : 'rgba(185, 240, 255, 0.65)';
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.arc(0, 0, fr.r * 0.82, -Math.PI / 2, -Math.PI / 2 + activeFrac * TAU);
      ctx.stroke();

      ctx.fillStyle = fr.integrity === 1 ? '#ff7c6e' : '#ffffff';
      ctx.beginPath();
      ctx.arc(0, 0, fr.integrity === 1 ? 3.2 : 2.2, 0, TAU);
      ctx.fill();

      ctx.font = '800 7.5px "Cascadia Code", "Consolas", ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = fr.integrity === 1 ? '#ffd0c8' : '#e6fbff';
      ctx.fillText(activeRem.toFixed(1), 0, fr.r + 8);

      ctx.restore();
    }
  }

  function drawSightline(angle, oreType, prediction) {
    const startR = S * GEO.drumOuter + 6;
    const endR = prediction.r;
    const ox = cx + Math.cos(angle) * startR;
    const oy = cy + Math.sin(angle) * startR;
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    const maxLen = Math.max(0, endR - startR);

    let hitBumper = null;
    let bestHit = null;
    if (prediction.targetRing !== 'inner') {
      for (let b = 0; b < state.bumpers.length; b++) {
        const h = raySegmentIntersect(ox, oy, dx, dy, state.bumpers[b].x1, state.bumpers[b].y1, state.bumpers[b].x2, state.bumpers[b].y2, maxLen);
        if (h && (!bestHit || h.t < bestHit.t)) {
          bestHit = h;
          hitBumper = state.bumpers[b];
        }
      }
    }

    const def = ORES[oreType];
    const isGoodDeep = prediction.status === 'deep-match' || prediction.status === 'deep-wild';
    const isGoodInner = prediction.status === 'match' || prediction.status === 'wild';
    const isVent = prediction.status === 'vent';
    const isBad = prediction.status === 'slag-hit' || prediction.status === 'wrong';

    let stroke = def.color;
    let alpha = 0.34;
    let lw = 2;

    if (hitBumper && bestHit) {
      stroke = '#b9fff0';
      alpha = 0.65;
      lw = 2.4;
    } else if (isGoodDeep) {
      stroke = '#b9fff0';
      alpha = 0.72;
      lw = 3;
    } else if (isGoodInner) {
      stroke = def.color;
      alpha = 0.62;
      lw = 2.6;
    } else if (isVent) {
      stroke = '#b9fff0';
      alpha = 0.66;
      lw = 2.4;
    } else if (isBad) {
      stroke = '#ff5a4a';
      alpha = 0.42;
      lw = 1.8;
    }

    ctx.save();
    ctx.strokeStyle = stroke;
    ctx.globalAlpha = alpha;
    ctx.lineWidth = lw;
    ctx.setLineDash(isGoodDeep || isGoodInner || hitBumper ? [10, 7] : [6, 9]);
    ctx.lineDashOffset = -state.time * 75;

    if (hitBumper && bestHit) {
      const dot = dx * hitBumper.nx + dy * hitBumper.ny;
      const rdx = dx - 2 * dot * hitBumper.nx;
      const rdy = dy - 2 * dot * hitBumper.ny;
      const reflLen = S * 0.24;

      ctx.beginPath();
      ctx.moveTo(ox, oy);
      ctx.lineTo(bestHit.x, bestHit.y);
      ctx.lineTo(bestHit.x + rdx * reflLen, bestHit.y + rdy * reflLen);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.globalAlpha = 0.9;
      ctx.fillStyle = '#b9fff0';
      ctx.beginPath();
      ctx.arc(bestHit.x, bestHit.y, 4.2, 0, TAU);
      ctx.fill();
      if (state.mode === 'playing') {
        ctx.font = '800 9.5px "Segoe UI", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('BANK', bestHit.x, bestHit.y - 12);
      }
      ctx.restore();
      return;
    }

    ctx.beginPath();
    ctx.moveTo(ox, oy);
    ctx.lineTo(cx + dx * endR, cy + dy * endR);
    ctx.stroke();
    ctx.setLineDash([]);

    const tx = cx + dx * endR;
    const ty = cy + dy * endR;
    ctx.translate(tx, ty);
    ctx.rotate(angle);
    ctx.globalAlpha = Math.min(1, alpha + 0.25);
    ctx.fillStyle = stroke;
    if (isGoodDeep || isGoodInner || isVent) {
      const sz = isGoodDeep ? 7.5 : 5.5;
      ctx.beginPath();
      ctx.moveTo(sz, 0);
      ctx.lineTo(0, sz * 0.7);
      ctx.lineTo(-sz, 0);
      ctx.lineTo(0, -sz * 0.7);
      ctx.closePath();
      ctx.fill();

      if (state.mode === 'playing' && (isGoodDeep || isVent)) {
        ctx.rotate(-angle);
        ctx.font = '800 9.5px "Segoe UI", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#b9fff0';
        ctx.fillText(isVent ? 'VENT' : '2.5×', 0, -14);
      }
    } else {
      ctx.beginPath();
      ctx.arc(0, 0, 3.2, 0, TAU);
      ctx.fill();
    }

    ctx.restore();
  }

  function drawCollectorRing(ring, rIn, rOut, baySpan, isOuter, prediction) {
    const rMid = (rIn + rOut) * 0.5;
    const half = baySpan * 0.5;
    const ringName = isOuter ? 'outer' : 'inner';

    for (let i = 0; i < 3; i++) {
      const type = ring.bays[i];
      const def = ORES[type];
      const center = ring.angle + (i * TAU) / 3;
      const a0 = center - half;
      const a1 = center + half;
      const flash = ring.flash[i];
      const pulse = ring.pulse[i] * (isOuter ? 6 : 5);
      const isTargeted = prediction && prediction.targetRing === ringName && prediction.bayIndex === i;
      const isTargetGood = isTargeted && (
        prediction.status === 'match' ||
        prediction.status === 'wild' ||
        prediction.status === 'deep-match' ||
        prediction.status === 'deep-wild'
      );

      const ri = rIn - pulse * 0.35;
      const ro = rOut + pulse * 0.65;

      ctx.save();

      // Outer luminous aura when targeted or flashing
      if (isTargetGood || flash > 0.08) {
        ctx.beginPath();
        ctx.arc(cx, cy, rMid, a0 - 0.02, a1 + 0.02);
        ctx.strokeStyle = def.color;
        ctx.globalAlpha = Math.max(isTargetGood ? 0.34 : 0, flash * 0.55);
        ctx.lineWidth = (ro - ri) + 16;
        ctx.lineCap = 'butt';
        ctx.stroke();
      } else if (flash < -0.08) {
        ctx.beginPath();
        ctx.arc(cx, cy, rMid, a0 - 0.02, a1 + 0.02);
        ctx.strokeStyle = '#ff4c3b';
        ctx.globalAlpha = Math.abs(flash) * 0.55;
        ctx.lineWidth = (ro - ri) + 14;
        ctx.stroke();
      }
      ctx.globalAlpha = 1;

      // Dark recessed armored collector trough
      ctx.beginPath();
      ctx.arc(cx, cy, ro, a0, a1);
      ctx.arc(cx, cy, ri, a1, a0, true);
      ctx.closePath();

      const bayGrad = ctx.createRadialGradient(cx, cy, ri, cx, cy, ro);
      if (flash < -0.1) {
        bayGrad.addColorStop(0, '#5a1e24');
        bayGrad.addColorStop(1, '#261116');
      } else if (isOuter) {
        bayGrad.addColorStop(0, '#102635');
        bayGrad.addColorStop(0.55, '#0b1e2c');
        bayGrad.addColorStop(1, '#193548');
      } else {
        bayGrad.addColorStop(0, '#132d3f');
        bayGrad.addColorStop(0.6, '#0d2231');
        bayGrad.addColorStop(1, '#1a3b50');
      }
      ctx.fillStyle = bayGrad;
      ctx.fill();

      // Colored translucent magnetic capture lining
      ctx.beginPath();
      ctx.arc(cx, cy, ro - 4, a0 + 0.015, a1 - 0.015);
      ctx.arc(cx, cy, ri + 4, a1 - 0.015, a0 + 0.015, true);
      ctx.closePath();
      const fillAlpha = isTargetGood ? 0.36 : 0.16 + Math.max(0, flash) * 0.45;
      ctx.fillStyle = flash < -0.1 ? 'rgba(255, 76, 59, 0.32)' : def.color;
      ctx.globalAlpha = fillAlpha;
      ctx.fill();
      ctx.globalAlpha = 1;

      // Metallic rim outline
      ctx.beginPath();
      ctx.arc(cx, cy, ro, a0, a1);
      ctx.arc(cx, cy, ri, a1, a0, true);
      ctx.closePath();
      ctx.lineWidth = isTargetGood ? 2.6 : 1.6;
      ctx.strokeStyle = flash < -0.1 ? '#ff6a5b' : isTargetGood ? def.core : def.color;
      ctx.globalAlpha = isTargetGood ? 0.98 : isOuter ? 0.68 : 0.8;
      ctx.stroke();
      ctx.globalAlpha = 1;

      // Bright inner intake magnetic rail (facing centrifuge)
      ctx.beginPath();
      ctx.arc(cx, cy, ri + 2.5, a0 + 0.03, a1 - 0.03);
      ctx.strokeStyle = flash < -0.1 ? '#ff5f4f' : isTargetGood ? '#ffffff' : def.color;
      ctx.lineWidth = isOuter ? 4 : 3.5;
      ctx.lineCap = 'round';
      ctx.stroke();

      // Double stripe highlight on Outer Super-Cryo Vault bays
      if (isOuter) {
        ctx.beginPath();
        ctx.arc(cx, cy, ro - 4.5, a0 + 0.05, a1 - 0.05);
        ctx.strokeStyle = def.color;
        ctx.globalAlpha = isTargetGood ? 0.95 : 0.42;
        ctx.lineWidth = 2;
        ctx.setLineDash([10, 6]);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 1;
      }

      // Armored end-cap flanges with rivets
      [a0, a1].forEach((ea) => {
        const bx = cx + Math.cos(ea) * rMid;
        const by = cy + Math.sin(ea) * rMid;
        ctx.save();
        ctx.translate(bx, by);
        ctx.rotate(ea);
        ctx.fillStyle = '#24465c';
        ctx.strokeStyle = 'rgba(185, 238, 255, 0.48)';
        ctx.lineWidth = 1;
        const len = (ro - ri) + 3;
        ctx.fillRect(-len * 0.5, -3.5, len, 7);
        ctx.strokeRect(-len * 0.5, -3.5, len, 7);
        ctx.restore();
      });

      // Center bay icon emblem (shape-coded for instant colorblind-friendly recognition)
      const ex = cx + Math.cos(center) * rMid;
      const ey = cy + Math.sin(center) * rMid;
      drawOreShape(ctx, ex, ey, Math.max(6.5, (ro - ri) * 0.24), type, center + Math.PI / 2, true);

      // Ore-specific label on Outer Collector Ring bays
      if (isOuter) {
        ctx.save();
        ctx.translate(cx + Math.cos(center) * (ro + 10), cy + Math.sin(center) * (ro + 10));
        const flip = Math.cos(center) < 0 ? center + Math.PI : center;
        ctx.rotate(flip);
        ctx.font = '800 9px "Cascadia Code", "Consolas", ui-monospace, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = isTargetGood ? '#ffffff' : def.color;
        ctx.globalAlpha = isTargetGood ? 0.95 : 0.72;
        ctx.fillText(def.label, 0, 0);
        ctx.restore();
      }

      // Flush-lit indicator notch on inner ring bays
      if (!isOuter && state.flushPips[i]) {
        const px = cx + Math.cos(center) * (ro - 3);
        const py = cy + Math.sin(center) * (ro - 3);
        ctx.beginPath();
        ctx.arc(px, py, 3.8, 0, TAU);
        ctx.fillStyle = '#ffffff';
        ctx.shadowColor = def.color;
        ctx.shadowBlur = 10;
        ctx.fill();
        ctx.shadowBlur = 0;
      }

      // Subtle inward magnetic chevron when bay is aligned with active ore
      if (isTargetGood) {
        const cxv = cx + Math.cos(center) * (ri - 10);
        const cyv = cy + Math.sin(center) * (ri - 10);
        ctx.save();
        ctx.translate(cxv, cyv);
        ctx.rotate(center);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.2;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(4, -5);
        ctx.lineTo(-2, 0);
        ctx.lineTo(4, 5);
        ctx.stroke();
        ctx.restore();
      }

      ctx.restore();
    }
  }

  function drawCentrifuge() {
    const rIn = S * GEO.drumInner;
    const rOut = S * GEO.drumOuter;
    const recoil = state.drumRecoil * 6;

    ctx.save();
    // Subtle recoil push opposite extraction nozzle
    ctx.translate(
      cx - Math.cos(state.drumAngle) * recoil,
      cy - Math.sin(state.drumAngle) * recoil
    );

    // Outer ambient glowing reactor aura beneath drum (pulses softly & brightens with RPM)
    const glowSpin = clamp(Math.abs(state.drumAngularVel) / 6.5, 0, 1);
    const glowPulse = 0.85 + 0.15 * Math.sin(state.time * 3.5);
    const drumGlow = ctx.createRadialGradient(0, 0, rIn * 0.55, 0, 0, rOut * (1.26 + glowSpin * 0.1));
    drumGlow.addColorStop(0, `rgba(120, 240, 255, ${((0.18 + glowSpin * 0.22) * glowPulse).toFixed(3)})`);
    drumGlow.addColorStop(0.6, state.braking ? 'rgba(185, 255, 240, 0.32)' : `rgba(56, 232, 255, ${(0.14 + glowSpin * 0.16).toFixed(3)})`);
    drumGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = drumGlow;
    ctx.beginPath();
    ctx.arc(0, 0, rOut * (1.26 + glowSpin * 0.1), 0, TAU);
    ctx.fill();

    // Drum interior frosted chamber
    const floorGrad = ctx.createRadialGradient(-rIn * 0.2, -rIn * 0.24, rIn * 0.08, 0, 0, rIn);
    floorGrad.addColorStop(0, '#14384e');
    floorGrad.addColorStop(0.58, '#0b2232');
    floorGrad.addColorStop(1, '#061520');
    ctx.beginPath();
    ctx.arc(0, 0, rIn, 0, TAU);
    ctx.fillStyle = floorGrad;
    ctx.fill();

    // Rotating internal stator fins & cryo swirl vortex
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, rIn, 0, TAU);
    ctx.clip();
    ctx.rotate(state.drumAngle);

    // Faint density stratification zone rings inside drum floor
    ctx.save();
    ctx.setLineDash([3, 7]);
    ctx.strokeStyle = 'rgba(120, 215, 240, 0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(0, 0, rIn * 0.48, 0, TAU);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, rIn * 0.74, 0, TAU);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    // Spiral cryo flow lines (intensity scales with live spin speed)
    const spinNorm = clamp(Math.abs(state.drumAngularVel) / 6.5, 0, 1);
    for (let i = 0; i < 6; i++) {
      ctx.save();
      ctx.rotate((i * TAU) / 6);
      ctx.strokeStyle = i % 2 === 0
        ? `rgba(56, 232, 255, ${(0.16 + spinNorm * 0.34).toFixed(3)})`
        : `rgba(185, 255, 240, ${(0.08 + spinNorm * 0.24).toFixed(3)})`;
      ctx.lineWidth = 2.2 + spinNorm * 1.6;
      ctx.beginPath();
      ctx.moveTo(rIn * 0.16, 0);
      ctx.quadraticCurveTo(rIn * 0.56, rIn * (0.22 + spinNorm * 0.12), rIn * 0.96, rIn * 0.06);
      ctx.stroke();
      ctx.restore();
    }

    // Center hub rotor nut
    const hubG = ctx.createRadialGradient(-4, -4, 2, 0, 0, rIn * 0.22);
    hubG.addColorStop(0, '#2a566f');
    hubG.addColorStop(1, '#0d2636');
    ctx.beginPath();
    ctx.arc(0, 0, rIn * 0.2, 0, TAU);
    ctx.fillStyle = hubG;
    ctx.fill();
    ctx.strokeStyle = spinNorm > 0.55 ? 'rgba(185, 255, 240, 0.8)' : 'rgba(140, 230, 255, 0.45)';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // 3 spinning hub marks
    for (let i = 0; i < 3; i++) {
      const a = (i * TAU) / 3;
      ctx.beginPath();
      ctx.arc(Math.cos(a) * rIn * 0.11, Math.sin(a) * rIn * 0.11, 2.6, 0, TAU);
      ctx.fillStyle = state.braking || spinNorm > 0.6 ? '#b9fff0' : '#38e8ff';
      ctx.fill();
    }

    ctx.restore();

    // Spin feedback: live angular-velocity arc around the outer bezel
    if (spinNorm > 0.04) {
      const sgn = state.drumAngularVel >= 0 ? 1 : -1;
      const arcSpan = Math.max(0.12, spinNorm * Math.PI * 0.88);
      ctx.save();
      ctx.beginPath();
      ctx.arc(
        0,
        0,
        rOut + 4.5,
        sgn > 0 ? state.drumAngle - arcSpan : state.drumAngle,
        sgn > 0 ? state.drumAngle : state.drumAngle + arcSpan
      );
      ctx.strokeStyle = spinNorm > 0.72 ? '#b9fff0' : '#38e8ff';
      ctx.globalAlpha = 0.28 + spinNorm * 0.58;
      ctx.lineWidth = 2.6 + spinNorm * 1.4;
      ctx.lineCap = 'round';
      ctx.stroke();
      ctx.restore();
    }

    // Subtle live RPM readout below the center hub
    if (state.mode === 'playing') {
      const rpm = Math.round(Math.abs(state.drumAngularVel) * 9.549); // rad/s -> RPM
      ctx.save();
      ctx.font = '700 9px "Cascadia Code", "Consolas", ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = spinNorm > 0.6 ? 'rgba(185, 255, 240, 0.82)' : 'rgba(126, 184, 210, 0.6)';
      ctx.fillText(`${rpm} RPM`, 0, rIn * 0.34);
      ctx.restore();
    }

    // Draw mixed tumbling ores inside the centrifuge drum
    const oreSize = Math.max(8, S * 0.056);
    for (let i = 0; i < state.tumblers.length; i++) {
      const o = state.tumblers[i];
      drawOreShape(ctx, o.x, o.y, oreSize * o.size, o.type, o.rot, false);
    }

    // Curved frosted-glass dome specular highlight
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, rIn - 2, 0, TAU);
    ctx.clip();
    const spec = ctx.createRadialGradient(-rIn * 0.35, -rIn * 0.38, 4, -rIn * 0.2, -rIn * 0.25, rIn * 1.15);
    spec.addColorStop(0, 'rgba(215, 248, 255, 0.14)');
    spec.addColorStop(0.32, 'rgba(120, 220, 255, 0.04)');
    spec.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = spec;
    ctx.fillRect(-rIn, -rIn, rIn * 2, rIn * 2);

    ctx.strokeStyle = 'rgba(220, 250, 255, 0.22)';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(0, 0, rIn * 0.86, Math.PI * 1.12, Math.PI * 1.44);
    ctx.stroke();
    ctx.restore();

    // Armored titanium centrifuge bezel ring
    ctx.beginPath();
    ctx.arc(0, 0, rOut, 0, TAU);
    ctx.arc(0, 0, rIn, 0, TAU, true);
    ctx.closePath();
    const bezelG = ctx.createRadialGradient(0, 0, rIn, 0, 0, rOut);
    bezelG.addColorStop(0, '#0f2838');
    bezelG.addColorStop(0.42, '#21485f');
    bezelG.addColorStop(0.82, '#143144');
    bezelG.addColorStop(1, '#2b5d78');
    ctx.fillStyle = bezelG;
    ctx.fill();

    ctx.beginPath();
    ctx.arc(0, 0, rOut, 0, TAU);
    ctx.strokeStyle = state.braking ? 'rgba(185, 255, 240, 0.85)' : 'rgba(105, 220, 255, 0.55)';
    ctx.lineWidth = state.braking ? 3 : 2;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, 0, rIn, 0, TAU);
    ctx.strokeStyle = 'rgba(155, 232, 255, 0.45)';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Embedded Cryo-Brake coolant reserve arc on the drum bezel
    const coolSpan = TAU * 0.42 * state.coolant;
    if (coolSpan > 0.02) {
      ctx.beginPath();
      ctx.arc(
        0,
        0,
        (rIn + rOut) * 0.5,
        state.drumAngle + Math.PI - coolSpan * 0.5,
        state.drumAngle + Math.PI + coolSpan * 0.5
      );
      ctx.strokeStyle = state.braking ? '#b9fff0' : 'rgba(56, 232, 255, 0.5)';
      ctx.lineWidth = 4.2;
      ctx.lineCap = 'round';
      ctx.stroke();
    }

    // Rotating bezel clamp bolts
    for (let i = 0; i < 8; i++) {
      const a = state.drumAngle + (i * TAU) / 8;
      if (i === 0) continue; // reserve 0 for extraction nozzle
      const bx = Math.cos(a) * ((rIn + rOut) * 0.5);
      const by = Math.sin(a) * ((rIn + rOut) * 0.5);
      ctx.beginPath();
      ctx.arc(bx, by, 2.8, 0, TAU);
      ctx.fillStyle = '#071722';
      ctx.fill();
      ctx.strokeStyle = 'rgba(175, 238, 255, 0.48)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // Extraction Lock Nozzle (active launch gate on rotating rim)
    ctx.save();
    ctx.rotate(state.drumAngle);

    const nozR = (rIn + rOut) * 0.5;
    const activeDef = state.activeOre ? ORES[state.activeOre.type] : ORES.cobalt;

    // Nozzle cradle housing
    ctx.fillStyle = state.nozzleFlash > 0.1 ? '#295b77' : '#143347';
    ctx.strokeStyle = state.nozzleFlash > 0.25 ? '#ffffff' : activeDef.color;
    ctx.lineWidth = state.nozzleFlash > 0.2 ? 3.2 : 2.2;
    ctx.beginPath();
    ctx.roundRect(rIn - 6, -18, (rOut - rIn) + 18, 36, 9);
    ctx.fill();
    ctx.stroke();

    // Activation muzzle pulse flash (Spacebar / Click)
    if (state.nozzleFlash > 0.04) {
      ctx.save();
      ctx.globalAlpha = state.nozzleFlash * 0.85;
      ctx.strokeStyle = activeDef.core;
      ctx.lineWidth = 3 * state.nozzleFlash;
      ctx.beginPath();
      ctx.arc(rOut + 8, 0, 8 + (1 - state.nozzleFlash) * 24, -0.9, 0.9);
      ctx.stroke();
      ctx.restore();
    }

    // Subtle directional thrust arcs on nozzle edges when rotating with A/D or arrows
    if (state.mode === 'playing') {
      const turnDir = state.drumAngularVel;
      if (Math.abs(turnDir) > 0.35) {
        const sgn = Math.sign(turnDir);
        ctx.save();
        ctx.strokeStyle = 'rgba(185, 255, 240, 0.72)';
        ctx.lineWidth = 2.2;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(0, 0, rOut + 11, sgn > 0 ? 0.24 : -0.56, sgn > 0 ? 0.56 : -0.24);
        ctx.stroke();
        ctx.restore();
      }
    }

    // Auto-eject progress gauge arc around the rim
    if (state.mode === 'playing' && state.activeOre) {
      const prog = clamp(state.ejectTimer / state.ejectInterval, 0, 1);
      ctx.beginPath();
      ctx.arc(0, 0, rOut + 6, -prog * 0.55, prog * 0.55);
      ctx.strokeStyle = prog > 0.78 ? '#ff8b78' : activeDef.color;
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.stroke();
    }

    // Highlighted queued ore crystal locked inside the nozzle
    if (state.activeOre) {
      const scalePop = lerp(0.55, 1.15, state.activeOre.loadAnim);
      ctx.save();
      ctx.shadowColor = activeDef.color;
      ctx.shadowBlur = 16;
      drawOreShape(ctx, nozR + 2, 0, oreSize * 1.1 * scalePop, state.activeOre.type, state.activeOre.rot, false);
      ctx.restore();
    }

    // Forward muzzle chevron
    ctx.strokeStyle = activeDef.core;
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(rOut + 12, -6);
    ctx.lineTo(rOut + 18, 0);
    ctx.lineTo(rOut + 12, 6);
    ctx.stroke();

    ctx.restore();

    // Level 2 independent Lane B extraction nozzle
    if (state.level === 2) {
      ctx.save();
      ctx.rotate(state.laneB.angle);
      const bDef = state.laneB.activeOre ? ORES[state.laneB.activeOre.type] : ORES.amber;
      ctx.fillStyle = state.laneB.flash > 0.1 ? '#295b77' : '#1b3a4a';
      ctx.strokeStyle = state.laneB.flash > 0.25 ? '#ffffff' : '#b9fff0';
      ctx.lineWidth = state.laneB.flash > 0.2 ? 3.2 : 2.2;
      ctx.beginPath();
      ctx.roundRect(rIn - 6, -16, (rOut - rIn) + 18, 32, 9);
      ctx.fill();
      ctx.stroke();

      if (state.laneB.activeOre) {
        const scB = lerp(0.55, 1.12, state.laneB.activeOre.loadAnim);
        ctx.save();
        ctx.shadowColor = bDef.color;
        ctx.shadowBlur = 15;
        drawOreShape(ctx, nozR + 2, 0, oreSize * 1.05 * scB, state.laneB.activeOre.type, state.laneB.activeOre.rot, false);
        ctx.restore();
      }
      ctx.restore();
    }

    ctx.restore();
  }

  function drawOreShape(c, x, y, r, type, rot = 0, emblemMode = false) {
    const def = ORES[type];
    c.save();
    c.translate(x, y);
    c.rotate(rot);

    c.beginPath();
    if (type === 'cobalt') {
      // Hexagonal cryo prism
      for (let i = 0; i < 6; i++) {
        const a = (i * TAU) / 6;
        const px = Math.cos(a) * r;
        const py = Math.sin(a) * r;
        if (i === 0) c.moveTo(px, py);
        else c.lineTo(px, py);
      }
      c.closePath();
    } else if (type === 'amber') {
      // Faceted tall diamond
      c.moveTo(0, -r * 1.18);
      c.lineTo(r * 0.88, 0);
      c.lineTo(0, r * 1.18);
      c.lineTo(-r * 0.88, 0);
      c.closePath();
    } else if (type === 'rose') {
      // Cut crystal triangle
      for (let i = 0; i < 3; i++) {
        const a = -Math.PI / 2 + (i * TAU) / 3;
        const px = Math.cos(a) * r * 1.18;
        const py = Math.sin(a) * r * 1.18;
        if (i === 0) c.moveTo(px, py);
        else c.lineTo(px, py);
      }
      c.closePath();
    } else if (type === 'prism') {
      // 4-point iridescent wildcard star
      const spikes = 4;
      for (let i = 0; i < spikes * 2; i++) {
        const a = (i * Math.PI) / spikes;
        const rad = i % 2 === 0 ? r * 1.22 : r * 0.48;
        const px = Math.cos(a) * rad;
        const py = Math.sin(a) * rad;
        if (i === 0) c.moveTo(px, py);
        else c.lineTo(px, py);
      }
      c.closePath();
    } else {
      // Jagged unstable slag shard
      const pts = 7;
      for (let i = 0; i < pts; i++) {
        const a = (i * TAU) / pts;
        const rad = i % 2 === 0 ? r * 1.12 : r * 0.72;
        const px = Math.cos(a) * rad;
        const py = Math.sin(a) * rad;
        if (i === 0) c.moveTo(px, py);
        else c.lineTo(px, py);
      }
      c.closePath();
    }

    if (emblemMode) {
      c.fillStyle = def.color;
      c.globalAlpha = 0.88;
      c.fill();
      c.globalAlpha = 1;
      c.strokeStyle = def.core;
      c.lineWidth = 1.2;
      c.stroke();
    } else {
      const grad = c.createRadialGradient(-r * 0.28, -r * 0.28, r * 0.1, 0, 0, r * 1.2);
      if (type === 'slag') {
        grad.addColorStop(0, '#50343a');
        grad.addColorStop(0.65, '#251c22');
        grad.addColorStop(1, '#150f14');
      } else {
        grad.addColorStop(0, def.core);
        grad.addColorStop(0.45, def.color);
        grad.addColorStop(1, def.dark);
      }
      c.fillStyle = grad;
      c.fill();
      c.strokeStyle = type === 'slag' ? '#ff4c3b' : def.core;
      c.lineWidth = type === 'slag' ? 1.8 : 1.15;
      c.stroke();

      // Inner crystal facet glint or slag magma crack
      if (type === 'slag') {
        c.strokeStyle = 'rgba(255, 110, 82, 0.85)';
        c.lineWidth = 1.3;
        c.beginPath();
        c.moveTo(-r * 0.45, -r * 0.2);
        c.lineTo(0, r * 0.1);
        c.lineTo(r * 0.4, -r * 0.28);
        c.moveTo(0, r * 0.1);
        c.lineTo(r * 0.12, r * 0.48);
        c.stroke();
      } else {
        c.fillStyle = 'rgba(255, 255, 255, 0.52)';
        c.beginPath();
        c.arc(-r * 0.22, -r * 0.22, r * 0.22, 0, TAU);
        c.fill();
      }
    }

    c.restore();
  }

  function drawProjectiles() {
    const oreR = Math.max(8.5, S * 0.06);
    for (let i = 0; i < state.projectiles.length; i++) {
      const p = state.projectiles[i];
      const def = ORES[p.type];
      const x = p.x;
      const y = p.y;

      // Glowing radial streak trail
      if (p.trail.length > 1) {
        ctx.save();
        ctx.lineCap = 'round';
        for (let t = 1; t < p.trail.length; t++) {
          const frac = t / p.trail.length;
          ctx.strokeStyle = def.color;
          ctx.globalAlpha = frac * 0.55;
          ctx.lineWidth = oreR * 1.1 * frac;
          ctx.beginPath();
          ctx.moveTo(p.trail[t - 1].x, p.trail[t - 1].y);
          ctx.lineTo(p.trail[t].x, p.trail[t].y);
          ctx.stroke();
        }
        ctx.restore();
      }

      ctx.save();
      ctx.shadowColor = def.color;
      ctx.shadowBlur = 18;
      drawOreShape(ctx, x, y, oreR * p.size, p.type, p.rot, false);
      ctx.restore();
    }
  }

  function drawShockwaves() {
    for (let i = 0; i < state.shockwaves.length; i++) {
      const sw = state.shockwaves[i];
      const a = 1 - sw.life / sw.maxLife;
      ctx.save();
      ctx.beginPath();
      ctx.arc(sw.x, sw.y, sw.r, 0, TAU);
      ctx.strokeStyle = sw.color;
      ctx.globalAlpha = a * 0.72;
      ctx.lineWidth = sw.lw * a;
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawParticles() {
    for (let i = 0; i < state.particles.length; i++) {
      const p = state.particles[i];
      const a = 1 - p.life / p.maxLife;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.globalAlpha = a;
      ctx.fillStyle = p.color;
      if (p.shard) {
        ctx.beginPath();
        ctx.moveTo(0, -p.r * 1.4);
        ctx.lineTo(p.r * 0.8, 0);
        ctx.lineTo(0, p.r * 1.4);
        ctx.lineTo(-p.r * 0.8, 0);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(0, 0, p.r * a + 0.5, 0, TAU);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  function drawDust() {
    ctx.save();
    for (let i = 0; i < state.dust.length; i++) {
      const d = state.dust[i];
      const twinkle = 0.65 + 0.35 * Math.sin(state.time * 2.2 + d.phase);
      ctx.fillStyle = `rgba(195, 244, 255, ${(d.a * twinkle).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(d.x, d.y, d.r, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawPopups() {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < state.popups.length; i++) {
      const pop = state.popups[i];
      const t = pop.life / pop.maxLife;
      const a = t < 0.2 ? t / 0.2 : 1 - (t - 0.2) / 0.8;
      const popScale = t < 0.14 ? lerp(0.6, 1.08, t / 0.14) : lerp(1.08, 1.0, Math.min(1, (t - 0.14) / 0.2));
      ctx.save();
      ctx.translate(pop.x, pop.y);
      ctx.scale(pop.scale * popScale, pop.scale * popScale);
      ctx.globalAlpha = Math.max(0, a);

      ctx.font = '800 16px "Cascadia Code", "Consolas", ui-monospace, monospace';
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(4, 14, 22, 0.88)';
      ctx.strokeText(pop.text, 0, 0);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, 0, 0);

      if (pop.sub) {
        ctx.font = '700 11px "Segoe UI", sans-serif';
        ctx.strokeText(pop.sub, 0, 17);
        ctx.fillStyle = '#e7fbff';
        ctx.fillText(pop.sub, 0, 17);
      }
      ctx.restore();
    }
    ctx.restore();
  }

  // ============================================================================
  // Input Handling
  // ============================================================================
  function updatePointerAngle(clientX, clientY) {
    const dx = clientX - cx;
    const dy = clientY - cy;
    if (dx * dx + dy * dy > 36) {
      state.pointerAngle = normalizeAngle(Math.atan2(dy, dx));
      state.inputMode = 'mouse';
    }
  }

  canvas.addEventListener('pointermove', (e) => {
    updatePointerAngle(e.clientX, e.clientY);
  });

  canvas.addEventListener('pointerdown', (e) => {
    sound.unlock();
    updatePointerAngle(e.clientX, e.clientY);
    if (state.mode !== 'playing') return;
    if (e.button === 2) {
      state.keys.brake = true;
    } else {
      ejectActiveOre(true);
    }
  });

  window.addEventListener('pointerup', (e) => {
    if (e.button === 2) {
      state.keys.brake = false;
    }
  });

  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  window.addEventListener('keydown', (e) => {
    const code = e.code;
    if (code === 'Space' || code === 'ArrowLeft' || code === 'ArrowRight' || code === 'ArrowUp' || code === 'ArrowDown') {
      e.preventDefault();
    }
    sound.unlock();

    if (code === 'KeyM') {
      toggleMute();
      return;
    }
    if (code === 'KeyP' || code === 'Escape') {
      togglePause();
      return;
    }
    if (code === 'KeyR') {
      startGame(state.level);
      return;
    }

    if (state.mode === 'title' && (code === 'Space' || code === 'Enter')) {
      startGame();
      return;
    }
    if (state.mode === 'ended' && (code === 'Space' || code === 'Enter')) {
      startGame();
      return;
    }

    if (code === 'ArrowLeft') state.keys.left = true;
    if (code === 'ArrowRight') state.keys.right = true;
    if (code === 'KeyA') state.keys.a = true;
    if (code === 'KeyD') state.keys.d = true;
    if (code === 'ShiftLeft' || code === 'ShiftRight' || code === 'KeyS' || code === 'ArrowDown') {
      state.keys.brake = true;
    }
    if (code === 'KeyQ' && !e.repeat && state.mode === 'playing') {
      ejectActiveOre(true);
    }
    if (code === 'KeyE' && !e.repeat && state.mode === 'playing' && state.level === 2) {
      ejectLaneBOre();
    }
    if (code === 'Space' && !e.repeat && state.mode === 'playing') {
      ejectActiveOre(true);
      if (state.level === 2) ejectLaneBOre();
    }
  });

  window.addEventListener('keyup', (e) => {
    const code = e.code;
    if (code === 'ArrowLeft') state.keys.left = false;
    if (code === 'ArrowRight') state.keys.right = false;
    if (code === 'KeyA') state.keys.a = false;
    if (code === 'KeyD') state.keys.d = false;
    if (code === 'ShiftLeft' || code === 'ShiftRight' || code === 'KeyS' || code === 'ArrowDown') {
      state.keys.brake = false;
    }
  });

  function toggleMute() {
    const next = !sound.muted;
    sound.setMuted(next);
    ui.iconSoundOn.classList.toggle('hidden', next);
    ui.iconSoundOff.classList.toggle('hidden', !next);
  }

  ui.muteBtn.addEventListener('click', () => {
    sound.unlock();
    toggleMute();
  });

  function updateLevelButtons() {
    ui.selectLvl1Btn.style.borderColor = state.level === 1 ? 'rgba(56,232,255,0.85)' : '';
    ui.selectLvl2Btn.style.borderColor = state.level === 2 ? 'rgba(185,255,240,0.85)' : '';
    if (ui.lvlCard2Status) {
      ui.lvlCard2Status.textContent = state.level2Unlocked ? 'UNLOCKED' : 'LOCKED';
      ui.lvlCard2Status.style.color = state.level2Unlocked ? '#b9fff0' : '#ffb53d';
    }
    if (ui.lvlCard2) {
      ui.lvlCard2.style.borderColor = state.level2Unlocked ? 'rgba(185,255,240,0.72)' : 'rgba(255,181,61,0.38)';
      ui.lvlCard2.style.opacity = state.level2Unlocked ? '1' : '0.78';
    }
  }

  ui.openLevelsBtn.addEventListener('click', () => {
    updateLevelButtons();
    ui.levelSelectOverlay.classList.remove('hidden');
  });

  ui.closeLevelsBtn.addEventListener('click', () => {
    ui.levelSelectOverlay.classList.add('hidden');
  });

  ui.lvlCard1.addEventListener('click', () => {
    ui.levelSelectOverlay.classList.add('hidden');
    startGame(1);
  });

  ui.lvlCard2.addEventListener('click', () => {
    if (!state.level2Unlocked) return;
    ui.levelSelectOverlay.classList.add('hidden');
    startGame(2);
  });

  ui.selectLvl1Btn.addEventListener('click', () => {
    state.level = 1;
    buildVaultBackdrop();
    buildBumpers();
    buildFractures();
    updateLevelButtons();
    updateHud();
  });

  ui.selectLvl2Btn.addEventListener('click', () => {
    state.level = 2;
    buildVaultBackdrop();
    buildBumpers();
    buildFractures();
    updateLevelButtons();
    updateHud();
  });

  ui.pauseBtn.addEventListener('click', () => {
    togglePause();
  });

  ui.resumeBtn.addEventListener('click', () => {
    togglePause();
  });

  ui.pauseRetryBtn.addEventListener('click', () => {
    startGame(state.level);
  });

  ui.restartBtn.addEventListener('click', () => {
    startGame(state.level);
  });

  ui.startBtn.addEventListener('click', () => {
    startGame(state.level);
  });

  ui.playAgainBtn.addEventListener('click', () => {
    startGame(state.level);
  });

  ui.nextLevelBtn.addEventListener('click', () => {
    startGame(2);
  });

  window.addEventListener('resize', () => {
    computeLayout();
    buildBumpers();
    buildFractures();
  });

  // ============================================================================
  // Main Loop
  // ============================================================================
  let lastTime = performance.now();

  function frame(now) {
    const dt = clamp((now - lastTime) / 1000, 0, 0.05);
    lastTime = now;
    update(dt);
    render();
    requestAnimationFrame(frame);
  }

  // Initialize & Launch
  computeLayout();
  buildBumpers();
  buildFractures();
  initAtmosphere();
  seedTumblers();
  updateHud();
  requestAnimationFrame(frame);
})();
