// Web Audio API 即時合成音效系統（無外部音檔依賴）

export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.noiseBuffer = null;
  }

  unlock() {
    try {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        this.ctx = new AudioCtx();
        this.noiseBuffer = this._createNoiseBuffer();
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    } catch {
      // 忽略不支援 Web Audio 的環境錯誤
    }
  }

  toggleMute() {
    this.muted = !this.muted;
    return this.muted;
  }

  _ready() {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return false;
    return true;
  }

  _createNoiseBuffer() {
    if (!this.ctx) return null;
    const length = Math.floor(this.ctx.sampleRate * 0.4);
    const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  _tone({ type = 'sine', freq = 440, endFreq = null, duration = 0.1, gain = 0.12, delay = 0 }) {
    if (!this._ready()) return;
    try {
      const now = this.ctx.currentTime + delay;
      const osc = this.ctx.createOscillator();
      const vol = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (endFreq !== null) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(25, endFreq), now + duration);
      }
      vol.gain.setValueAtTime(0.0001, now);
      vol.gain.linearRampToValueAtTime(gain, now + 0.008);
      vol.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      osc.connect(vol);
      vol.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + duration + 0.02);
    } catch {
      // 防禦性捕捉避免 console 報錯
    }
  }

  _noise({ duration = 0.08, gain = 0.1, filterFreq = 1200, filterType = 'bandpass', delay = 0 }) {
    if (!this._ready() || !this.noiseBuffer) return;
    try {
      const now = this.ctx.currentTime + delay;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;

      const filter = this.ctx.createBiquadFilter();
      filter.type = filterType;
      filter.frequency.setValueAtTime(filterFreq, now);

      const vol = this.ctx.createGain();
      vol.gain.setValueAtTime(gain, now);
      vol.gain.exponentialRampToValueAtTime(0.0001, now + duration);

      src.connect(filter);
      filter.connect(vol);
      vol.connect(this.ctx.destination);
      src.start(now);
      src.stop(now + duration + 0.02);
    } catch {
      // ignore
    }
  }

  playShoot(overdrive = false) {
    const pitch = overdrive ? 880 : 720;
    this._tone({ type: 'square', freq: pitch + Math.random() * 60, endFreq: 210, duration: 0.065, gain: 0.06 });
    this._noise({ duration: 0.035, gain: 0.045, filterFreq: 2400 });
  }

  playShieldBash() {
    this._tone({ type: 'triangle', freq: 220, endFreq: 75, duration: 0.16, gain: 0.2 });
    this._noise({ duration: 0.1, gain: 0.12, filterFreq: 700, filterType: 'lowpass' });
  }

  playShieldCharge() {
    this._tone({ type: 'sawtooth', freq: 180, endFreq: 420, duration: 0.22, gain: 0.09 });
    this._tone({ type: 'square', freq: 120, endFreq: 90, duration: 0.28, gain: 0.08, delay: 0.05 });
  }

  playShieldBlock() {
    this._tone({ type: 'triangle', freq: 1180, endFreq: 640, duration: 0.09, gain: 0.11 });
    this._tone({ type: 'sine', freq: 1760, endFreq: 1320, duration: 0.08, gain: 0.07 });
  }

  playElectricArc() {
    this._tone({ type: 'sawtooth', freq: 620, endFreq: 1850, duration: 0.08, gain: 0.06 });
    this._tone({ type: 'square', freq: 1400, endFreq: 420, duration: 0.09, gain: 0.05, delay: 0.03 });
  }

  playSealThrow() {
    this._tone({ type: 'sine', freq: 440, endFreq: 880, duration: 0.18, gain: 0.11 });
    this._tone({ type: 'triangle', freq: 660, endFreq: 990, duration: 0.24, gain: 0.09, delay: 0.06 });
  }

  playSealSuccess() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => {
      this._tone({ type: 'triangle', freq: f, endFreq: f * 1.01, duration: 0.28, gain: 0.14, delay: i * 0.085 });
    });
    this._tone({ type: 'sine', freq: 1568, duration: 0.5, gain: 0.08, delay: 0.34 });
  }

  playDash() {
    this._noise({ duration: 0.11, gain: 0.08, filterFreq: 1800, filterType: 'highpass' });
    this._tone({ type: 'sine', freq: 380, endFreq: 140, duration: 0.09, gain: 0.06 });
  }

  playHit(heavy = false) {
    if (heavy) {
      this._tone({ type: 'square', freq: 170, endFreq: 55, duration: 0.14, gain: 0.14 });
      this._noise({ duration: 0.09, gain: 0.1, filterFreq: 900 });
    } else {
      this._tone({ type: 'triangle', freq: 320, endFreq: 120, duration: 0.055, gain: 0.08 });
    }
  }

  playSwitch() {
    this._tone({ type: 'triangle', freq: 520, endFreq: 780, duration: 0.075, gain: 0.09 });
  }

  playTimeStopWarn() {
    this._tone({ type: 'sawtooth', freq: 440, endFreq: 392, duration: 0.22, gain: 0.08 });
    this._tone({ type: 'sawtooth', freq: 440, endFreq: 392, duration: 0.22, gain: 0.08, delay: 0.35 });
  }

  playTimeStopTrigger() {
    this._tone({ type: 'sawtooth', freq: 620, endFreq: 55, duration: 0.62, gain: 0.18 });
    this._tone({ type: 'sine', freq: 240, endFreq: 42, duration: 0.72, gain: 0.2 });
    this._noise({ duration: 0.25, gain: 0.08, filterFreq: 450, filterType: 'lowpass' });
  }

  playInterrupt() {
    this._tone({ type: 'square', freq: 260, endFreq: 1120, duration: 0.16, gain: 0.14 });
    this._tone({ type: 'triangle', freq: 880, endFreq: 1320, duration: 0.24, gain: 0.14, delay: 0.08 });
    this._noise({ duration: 0.14, gain: 0.12, filterFreq: 1300 });
  }

  playEnemyShoot() {
    this._tone({ type: 'triangle', freq: 500, endFreq: 260, duration: 0.075, gain: 0.055 });
  }

  playCoffeeSplash() {
    this._noise({ duration: 0.12, gain: 0.07, filterFreq: 1600 });
    this._tone({ type: 'sine', freq: 340, endFreq: 160, duration: 0.09, gain: 0.05 });
  }

  playWaveClear() {
    this._tone({ type: 'triangle', freq: 440, duration: 0.14, gain: 0.12 });
    this._tone({ type: 'triangle', freq: 554.37, duration: 0.14, gain: 0.12, delay: 0.1 });
    this._tone({ type: 'triangle', freq: 659.25, duration: 0.28, gain: 0.14, delay: 0.2 });
  }

  playRadarPing() {
    this._tone({ type: 'sine', freq: 1180, endFreq: 880, duration: 0.11, gain: 0.08 });
    this._tone({ type: 'sine', freq: 1560, duration: 0.07, gain: 0.05, delay: 0.06 });
  }

  playDefeat() {
    const notes = [392, 349.23, 311.13, 220];
    notes.forEach((f, i) => {
      this._tone({ type: 'sawtooth', freq: f, duration: 0.24, gain: 0.09, delay: i * 0.15 });
    });
  }
}
