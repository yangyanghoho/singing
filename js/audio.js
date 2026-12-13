/* ============================================================
   开嗓 · 音频引擎
   1) 音高换算工具
   2) Synth  参考音 / 长音 / 滑音 / 节拍器（全部用 Web Audio 合成，不需要音频文件）
   3) Mic    麦克风实时音高检测（自相关 ACF2+）
   ============================================================ */

const NOTE_LETTER = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
const SOLFEGE = ["do", "do♯", "re", "re♯", "mi", "fa", "fa♯", "sol", "sol♯", "la", "la♯", "si"];

const midiToFreq = (m) => 440 * Math.pow(2, (m - 69) / 12);
const freqToMidi = (f) => 69 + 12 * Math.log2(f / 440);
const noteName = (m) => NOTE_LETTER[((Math.round(m) % 12) + 12) % 12] + (Math.floor(Math.round(m) / 12) - 1);
const noteLetter = (m) => NOTE_LETTER[((Math.round(m) % 12) + 12) % 12];
const noteOctave = (m) => Math.floor(Math.round(m) / 12) - 1;
const solfege = (m) => SOLFEGE[((Math.round(m) % 12) + 12) % 12];
/* 和 MIDI 音高的偏差（音分，-50 ~ +50） */
const centsOff = (midiFloat) => Math.round((midiFloat - Math.round(midiFloat)) * 100);

/* ============ 合成器 ============ */
const Synth = {
  ctx: null,
  master: null,
  vol: 0.7,

  ensure() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.vol;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === "suspended") this.ctx.resume();
    return this.ctx;
  },
  setVol(v) {
    this.vol = v;
    if (this.master) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.02);
  },
  get now() {
    return this.ctx ? this.ctx.currentTime : 0;
  },
  /* iOS 在切换到录音会话、接电话、切后台之后会把 AudioContext 挂起，要再 resume 一次 */
  async resume() {
    const ctx = this.ensure();
    if (!ctx) return false;
    if (ctx.state !== "running") {
      try {
        await ctx.resume();
      } catch {}
    }
    return ctx.state === "running";
  },

  /* 一个带包络的乐音，音色接近电钢 */
  note(midi, at = 0, dur = 0.5, gain = 0.3) {
    const ctx = this.ensure();
    if (!ctx) return;
    const t = at || ctx.currentTime;
    const f = midiToFreq(midi);
    const out = ctx.createGain();
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(3600, t);
    lp.frequency.exponentialRampToValueAtTime(1400, t + dur);
    out.connect(lp);
    lp.connect(this.master);

    const parts = [
      { type: "triangle", m: 1, g: 1 },
      { type: "sine", m: 2, g: 0.3 },
      { type: "sine", m: 3, g: 0.1 },
    ];
    const oscs = parts.map((p) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = p.type;
      o.frequency.value = f * p.m;
      g.gain.value = p.g;
      o.connect(g);
      g.connect(out);
      return o;
    });
    const rel = 0.22;
    out.gain.setValueAtTime(0.0001, t);
    out.gain.exponentialRampToValueAtTime(gain, t + 0.014);
    out.gain.exponentialRampToValueAtTime(gain * 0.55, t + Math.min(dur, 0.25));
    out.gain.setTargetAtTime(0.0001, t + dur, rel / 3);
    oscs.forEach((o) => {
      o.start(t);
      o.stop(t + dur + rel + 0.1);
    });
  },

  /* 持续长音（参考音 / 校准音），返回停止函数 */
  drone(midi, gain = 0.16) {
    const ctx = this.ensure();
    if (!ctx) return () => {};
    const t = ctx.currentTime;
    const out = ctx.createGain();
    out.gain.value = 0.0001;
    out.connect(this.master);
    const f = midiToFreq(midi);
    const oscs = [
      { type: "sine", m: 1, g: 1 },
      { type: "triangle", m: 1, g: 0.22 },
      { type: "sine", m: 2, g: 0.14 },
    ].map((p) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = p.type;
      o.frequency.value = f * p.m;
      g.gain.value = p.g;
      o.connect(g);
      g.connect(out);
      o.start(t);
      return o;
    });
    out.gain.exponentialRampToValueAtTime(gain, t + 0.08);
    let stopped = false;
    return () => {
      if (stopped) return;
      stopped = true;
      const n = ctx.currentTime;
      out.gain.cancelScheduledValues(n);
      out.gain.setTargetAtTime(0.0001, n, 0.05);
      oscs.forEach((o) => o.stop(n + 0.4));
    };
  },

  /* 滑音：from → to，用于警笛练习，返回停止函数 */
  glide(fromMidi, toMidi, dur, gain = 0.18) {
    const ctx = this.ensure();
    if (!ctx) return () => {};
    const t = ctx.currentTime;
    const out = ctx.createGain();
    out.gain.value = 0.0001;
    out.connect(this.master);
    const o = ctx.createOscillator();
    o.type = "sine";
    const o2 = ctx.createOscillator();
    o2.type = "triangle";
    const g2 = ctx.createGain();
    g2.gain.value = 0.2;
    o.connect(out);
    o2.connect(g2);
    g2.connect(out);
    [o, o2].forEach((osc) => {
      osc.frequency.setValueAtTime(midiToFreq(fromMidi), t);
      osc.frequency.exponentialRampToValueAtTime(midiToFreq(toMidi), t + dur);
      osc.start(t);
    });
    out.gain.exponentialRampToValueAtTime(gain, t + 0.06);
    out.gain.setTargetAtTime(0.0001, t + dur - 0.1, 0.06);
    let stopped = false;
    return () => {
      if (stopped) return;
      stopped = true;
      const n = ctx.currentTime;
      out.gain.cancelScheduledValues(n);
      out.gain.setTargetAtTime(0.0001, n, 0.04);
      [o, o2].forEach((osc) => osc.stop(n + 0.3));
    };
  },

  /* 节拍器的「哒」 */
  click(at = 0, accent = false, gain = 0.5) {
    const ctx = this.ensure();
    if (!ctx) return;
    const t = at || ctx.currentTime;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = "square";
    o.frequency.value = accent ? 1600 : 1050;
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = accent ? 1600 : 1050;
    bp.Q.value = 1.4;
    o.connect(bp);
    bp.connect(g);
    g.connect(this.master);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain * (accent ? 1 : 0.6), t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.045);
    o.start(t);
    o.stop(t + 0.06);
  },
};

/* ============ 节拍器 ============ */
const Metro = {
  timer: null,
  nextTime: 0,
  beat: 0,
  bpm: 90,
  per: 4,
  vol: 0.5,
  onBeat: null,
  get running() {
    return this.timer !== null;
  },
  start(bpm = this.bpm, per = this.per) {
    this.stop();
    const ctx = Synth.ensure();
    if (!ctx) return;
    this.bpm = bpm;
    this.per = per;
    this.beat = 0;
    this.nextTime = ctx.currentTime + 0.1;
    const tick = () => {
      const spb = 60 / this.bpm;
      while (this.nextTime < Synth.ctx.currentTime + 0.25) {
        const accent = this.per > 1 && this.beat % this.per === 0;
        Synth.click(this.nextTime, accent, this.vol);
        const b = this.beat,
          at = this.nextTime;
        this.onBeat?.(b, at, accent);
        this.beat++;
        this.nextTime += spb;
      }
    };
    tick();
    this.timer = setInterval(tick, 60);
  },
  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  },
};

/* ============ 麦克风与音高检测 ============ */
const Mic = {
  stream: null,
  analyser: null,
  buf: null,
  src: null,
  hist: [],
  floor: 0.006, // 动态噪声底，用来判断「有没有在发声」
  silent: false, // 打开了但一直收不到信号（iOS 上常见于权限或耳机问题）
  get on() {
    return !!this.analyser;
  },
  async start() {
    if (this.analyser) return true;
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error("当前环境不支持麦克风。请用 https 或 localhost 打开；iPhone 上需要先「添加到主屏幕」再从图标打开。");
    }
    // AudioContext 必须在用户手势里创建，所以这一步放在 await 之前
    const ctx = Synth.ensure();
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      video: false,
    });
    // iOS 拿到流之后音频会话会切到录音模式，这时 ctx 往往被挂起，要再 resume 一次
    await Synth.resume();
    this.src = ctx.createMediaStreamSource(this.stream);
    const hp = ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 55;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 2200;
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 2048;
    this.analyser.smoothingTimeConstant = 0;
    this.buf = new Float32Array(this.analyser.fftSize);
    this.src.connect(hp);
    hp.connect(lp);
    lp.connect(this.analyser); // 不接 destination，避免啸叫
    this.hist = [];
    this.floor = 0.006;
    this.silent = !(await this.waitForSignal());
    return true;
  },
  /* 等到真的有音频数据再返回：iOS 上开头几百毫秒经常全是 0 */
  async waitForSignal(ms = 1500) {
    const t0 = performance.now();
    while (performance.now() - t0 < ms) {
      this.analyser.getFloatTimeDomainData(this.buf);
      for (let i = 0; i < this.buf.length; i += 8) if (this.buf[i] !== 0) return true;
      await new Promise((r) => setTimeout(r, 60));
    }
    return false;
  },
  stop() {
    try {
      this.src?.disconnect();
      this.stream?.getTracks().forEach((t) => t.stop());
    } catch {}
    this.stream = null;
    this.src = null;
    this.analyser = null;
    this.hist = [];
    this.silent = false;
  },
  /* 读一帧：{ midi, freq, rms, cents, voiced }  无人声时 midi 为 null */
  read() {
    if (!this.analyser) return { midi: null, freq: 0, rms: 0, cents: 0, voiced: false };
    this.analyser.getFloatTimeDomainData(this.buf);
    const sr = Synth.ctx.sampleRate;
    const r = detectPitch(this.buf, sr);
    // 没检测到音高时，用当前音量去追踪噪声底（慢慢收敛，避免被一次咳嗽带偏）
    if (r.freq <= 0) this.floor = this.floor * 0.97 + Math.min(r.rms, 0.04) * 0.03;
    const voiced = r.freq > 0 || r.rms > Math.max(0.01, this.floor * 2.5);
    if (r.freq <= 0) {
      this.hist = [];
      return { midi: null, freq: 0, rms: r.rms, cents: 0, voiced };
    }
    const m = freqToMidi(r.freq);
    this.hist.push(m);
    if (this.hist.length > 5) this.hist.shift();
    const sorted = [...this.hist].sort((a, b) => a - b);
    const med = sorted[sorted.length >> 1];
    return { midi: med, freq: midiToFreq(med), rms: r.rms, cents: centsOff(med), voiced: true };
  },
};

/* 自相关音高检测（ACF2+ 的简化版，限制延迟范围以降低计算量） */
function detectPitch(buf, sampleRate) {
  const SIZE = buf.length;
  let rms = 0;
  for (let i = 0; i < SIZE; i++) rms += buf[i] * buf[i];
  rms = Math.sqrt(rms / SIZE);
  // 门限放得很低：iPhone 的输入电平常常只有电脑的几分之一，
  // 真正过滤噪声靠下面的「清晰度」判断
  if (rms < 0.005) return { freq: -1, rms };

  // 去掉首尾的静音部分（阈值跟着当前音量走，小音量时才不会把整段都裁掉）
  const thres = Math.min(0.2, Math.max(0.02, rms * 1.5));
  let r1 = 0,
    r2 = SIZE - 1;
  for (let i = 0; i < SIZE / 2; i++) {
    if (Math.abs(buf[i]) < thres) {
      r1 = i;
      break;
    }
  }
  for (let i = 1; i < SIZE / 2; i++) {
    if (Math.abs(buf[SIZE - i]) < thres) {
      r2 = SIZE - i;
      break;
    }
  }
  const b = buf.subarray(r1, r2);
  const n = b.length;
  const minLag = Math.max(2, Math.floor(sampleRate / 1200));
  const maxLag = Math.min(n - 2, Math.floor(sampleRate / 60));
  if (maxLag <= minLag + 4) return { freq: -1, rms };

  const c = new Float32Array(maxLag + 2);
  for (let lag = 0; lag <= maxLag + 1; lag++) {
    let s = 0;
    const lim = n - lag;
    for (let j = 0; j < lim; j++) s += b[j] * b[j + lag];
    c[lag] = s;
  }
  // 从 minLag 开始找第一个下坡之后的峰
  let d = minLag;
  while (d < maxLag && c[d] > c[d + 1]) d++;
  let maxVal = -1,
    maxPos = -1;
  for (let i = d; i <= maxLag; i++) {
    if (c[i] > maxVal) {
      maxVal = c[i];
      maxPos = i;
    }
  }
  if (maxPos < 1 || maxVal <= 0) return { freq: -1, rms };
  // 清晰度太低则认为不是乐音（音量门限放低之后，主要靠这一条滤掉环境噪声）
  if (c[0] > 0 && maxVal / c[0] < 0.3) return { freq: -1, rms };

  let T = maxPos;
  const x1 = c[T - 1],
    x2 = c[T],
    x3 = c[T + 1];
  const a = (x1 + x3 - 2 * x2) / 2,
    bb = (x3 - x1) / 2;
  if (a !== 0) T = T - bb / (2 * a);
  const freq = sampleRate / T;
  if (!(freq > 60 && freq < 1200)) return { freq: -1, rms };
  return { freq, rms };
}
