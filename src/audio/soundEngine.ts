const AUDIO_MUTE_STORAGE_KEY = 'tether-audio-muted';
const AMBIENT_GAIN_LEVEL = 0.08;
const AMBIENT_INTERVAL_MS = 6200;

// Warm pentatonic / major-7th chords in low-mid frequencies (~110Hz - 392Hz).
const AMBIENT_CHORDS: readonly (readonly number[])[] = [
  [130.81, 196.0, 246.94, 329.63], // Cmaj7
  [110.0, 164.81, 246.94, 293.66], // Am9/pent
  [174.61, 220.0, 261.63, 329.63], // Fmaj7
  [146.83, 220.0, 261.63, 329.63], // Dm9
  [196.0, 246.94, 293.66, 392.0], // G6/pent
  [164.81, 246.94, 293.66, 392.0], // Em7
];

type WebkitAudioWindow = Window & {
  AudioContext?: typeof AudioContext;
  webkitAudioContext?: typeof AudioContext;
};

function readInitialMuted(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(AUDIO_MUTE_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

function saveMutedPreference(muted: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(AUDIO_MUTE_STORAGE_KEY, muted ? 'true' : 'false');
  } catch {
    // Ignore storage access errors.
  }
}

function clampVolumeScale(volumeScale: number): number {
  if (!Number.isFinite(volumeScale)) return 1;
  return Math.max(0, Math.min(1, volumeScale));
}

class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private ambientFilter: BiquadFilterNode | null = null;
  private sfxGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private ambientTimerId: number | null = null;
  private lastChordIndex = -1;
  private _muted: boolean = readInitialMuted();
  private _unlocked = false;

  get isMuted(): boolean {
    return this._muted;
  }

  /**
   * Lazy-initializes and unlocks Web Audio on the first user interaction.
   */
  unlock = (): void => {
    if (typeof window === 'undefined') return;
    const AudioCtx =
      (window as WebkitAudioWindow).AudioContext ??
      (window as WebkitAudioWindow).webkitAudioContext;
    if (!AudioCtx) return;

    if (!this.ctx) {
      const ctx = new AudioCtx();
      const masterGain = ctx.createGain();
      masterGain.gain.setValueAtTime(this._muted ? 0 : 1, ctx.currentTime);
      masterGain.connect(ctx.destination);

      const ambientFilter = ctx.createBiquadFilter();
      ambientFilter.type = 'lowpass';
      ambientFilter.frequency.setValueAtTime(650, ctx.currentTime);
      ambientFilter.Q.setValueAtTime(0.7, ctx.currentTime);

      const ambientGain = ctx.createGain();
      ambientGain.gain.setValueAtTime(AMBIENT_GAIN_LEVEL, ctx.currentTime);

      ambientFilter.connect(ambientGain);
      ambientGain.connect(masterGain);

      const sfxGain = ctx.createGain();
      sfxGain.gain.setValueAtTime(1.0, ctx.currentTime);
      sfxGain.connect(masterGain);

      this.ctx = ctx;
      this.masterGain = masterGain;
      this.ambientFilter = ambientFilter;
      this.sfxGain = sfxGain;
    }

    this._unlocked = true;

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {
        // Ignore autoplay rejection outside user gesture.
      });
    }

    if (!this._muted) {
      this.startAmbientLoop();
    }
  };

  toggleMute = (): boolean => {
    this._muted = !this._muted;
    saveMutedPreference(this._muted);

    if (this._muted) {
      this.stopAmbientLoop();
      if (this.ctx && this.masterGain) {
        const now = this.ctx.currentTime;
        this.masterGain.gain.cancelScheduledValues(now);
        this.masterGain.gain.setValueAtTime(this.masterGain.gain.value, now);
        this.masterGain.gain.linearRampToValueAtTime(0, now + 0.08);
      }
      return this._muted;
    }

    this.unlock();
    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setValueAtTime(this.masterGain.gain.value, now);
      this.masterGain.gain.linearRampToValueAtTime(1, now + 0.08);
    }
    this.startAmbientLoop();
    return this._muted;
  };

  private getNoiseBuffer(): AudioBuffer | null {
    if (!this.ctx) return null;
    if (this.noiseBuffer) return this.noiseBuffer;

    const length = Math.max(1, Math.floor(this.ctx.sampleRate * 0.25));
    const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;
    return buffer;
  }

  private startAmbientLoop(): void {
    if (typeof window === 'undefined' || this._muted || !this.ctx || !this.ambientFilter) {
      return;
    }
    if (this.ambientTimerId !== null) return;

    this.scheduleAmbientChord();
    this.ambientTimerId = window.setInterval(() => {
      this.scheduleAmbientChord();
    }, AMBIENT_INTERVAL_MS);
  }

  private stopAmbientLoop(): void {
    if (typeof window !== 'undefined' && this.ambientTimerId !== null) {
      window.clearInterval(this.ambientTimerId);
      this.ambientTimerId = null;
    }
  }

  private scheduleAmbientChord(): void {
    if (this._muted || !this.ctx || !this.ambientFilter) return;
    if (this.ctx.state !== 'running') return;
    if (typeof document !== 'undefined' && document.hidden) return;

    let idx = Math.floor(Math.random() * AMBIENT_CHORDS.length);
    if (AMBIENT_CHORDS.length > 1 && idx === this.lastChordIndex) {
      idx = (idx + 1 + Math.floor(Math.random() * (AMBIENT_CHORDS.length - 1))) % AMBIENT_CHORDS.length;
    }
    this.lastChordIndex = idx;

    const chord = AMBIENT_CHORDS[idx];
    const now = this.ctx.currentTime;
    const peakPerVoice = 0.22 / chord.length;

    for (let i = 0; i < chord.length; i++) {
      const osc = this.ctx.createOscillator();
      const voiceGain = this.ctx.createGain();

      osc.type = i < 2 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(chord[i], now);
      osc.detune.setValueAtTime((Math.random() * 2 - 1) * 4, now);

      voiceGain.gain.setValueAtTime(0.0001, now);
      voiceGain.gain.linearRampToValueAtTime(peakPerVoice, now + 2.4);
      voiceGain.gain.setValueAtTime(peakPerVoice, now + 5.2);
      voiceGain.gain.linearRampToValueAtTime(0.0001, now + 8.4);

      osc.connect(voiceGain);
      voiceGain.connect(this.ambientFilter);

      osc.onended = () => {
        osc.disconnect();
        voiceGain.disconnect();
      };
      osc.start(now);
      osc.stop(now + 8.5);
    }
  }

  private canPlaySfx(): boolean {
    return !this._muted && this._unlocked && this.ctx !== null && this.sfxGain !== null;
  }

  playPlace = (volumeScale = 1): void => {
    const scale = clampVolumeScale(volumeScale);
    if (scale <= 0 || !this.canPlaySfx() || !this.ctx || !this.sfxGain) return;

    const now = this.ctx.currentTime;

    // 1. Muted wooden body thud.
    const osc = this.ctx.createOscillator();
    const oscFilter = this.ctx.createBiquadFilter();
    const oscGain = this.ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(240, now);
    osc.frequency.linearRampToValueAtTime(95, now + 0.055);

    oscFilter.type = 'lowpass';
    oscFilter.frequency.setValueAtTime(900, now);

    oscGain.gain.setValueAtTime(0.0001, now);
    oscGain.gain.linearRampToValueAtTime(0.22 * scale, now + 0.004);
    oscGain.gain.linearRampToValueAtTime(0.0001, now + 0.069);

    osc.connect(oscFilter);
    oscFilter.connect(oscGain);
    oscGain.connect(this.sfxGain);

    osc.onended = () => {
      osc.disconnect();
      oscFilter.disconnect();
      oscGain.disconnect();
    };
    osc.start(now);
    osc.stop(now + 0.075);

    // 2. Crisp tactile click transient.
    const noiseBuffer = this.getNoiseBuffer();
    if (noiseBuffer) {
      const noise = this.ctx.createBufferSource();
      noise.buffer = noiseBuffer;

      const clickFilter = this.ctx.createBiquadFilter();
      clickFilter.type = 'bandpass';
      clickFilter.frequency.setValueAtTime(1800, now);
      clickFilter.Q.setValueAtTime(2.2, now);

      const clickGain = this.ctx.createGain();
      clickGain.gain.setValueAtTime(0.0001, now);
      clickGain.gain.linearRampToValueAtTime(0.14 * scale, now + 0.003);
      clickGain.gain.linearRampToValueAtTime(0.0001, now + 0.025);

      noise.connect(clickFilter);
      clickFilter.connect(clickGain);
      clickGain.connect(this.sfxGain);

      noise.onended = () => {
        noise.disconnect();
        clickFilter.disconnect();
        clickGain.disconnect();
      };
      noise.start(now);
      noise.stop(now + 0.03);
    }
  };

  playSwap = (volumeScale = 1): void => {
    const scale = clampVolumeScale(volumeScale);
    if (scale <= 0 || !this.canPlaySfx() || !this.ctx || !this.sfxGain) return;

    const now = this.ctx.currentTime;

    // 1. Subtle air whoosh.
    const noiseBuffer = this.getNoiseBuffer();
    if (noiseBuffer) {
      const noise = this.ctx.createBufferSource();
      noise.buffer = noiseBuffer;

      const whooshFilter = this.ctx.createBiquadFilter();
      whooshFilter.type = 'bandpass';
      whooshFilter.Q.setValueAtTime(1.4, now);
      whooshFilter.frequency.setValueAtTime(500, now);
      whooshFilter.frequency.linearRampToValueAtTime(1600, now + 0.09);
      whooshFilter.frequency.linearRampToValueAtTime(700, now + 0.18);

      const whooshGain = this.ctx.createGain();
      whooshGain.gain.setValueAtTime(0.0001, now);
      whooshGain.gain.linearRampToValueAtTime(0.06 * scale, now + 0.05);
      whooshGain.gain.linearRampToValueAtTime(0.0001, now + 0.185);

      noise.connect(whooshFilter);
      whooshFilter.connect(whooshGain);
      whooshGain.connect(this.sfxGain);

      noise.onended = () => {
        noise.disconnect();
        whooshFilter.disconnect();
        whooshGain.disconnect();
      };
      noise.start(now);
      noise.stop(now + 0.2);
    }

    // 2. Two-tone subtle chime (E5 -> A5).
    const chimeNotes = [
      { freq: 659.25, offset: 0.02, type: 'sine' as OscillatorType },
      { freq: 880.0, offset: 0.09, type: 'triangle' as OscillatorType },
    ];

    for (const note of chimeNotes) {
      const start = now + note.offset;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();

      osc.type = note.type;
      osc.frequency.setValueAtTime(note.freq, start);

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.12 * scale, start + 0.008);
      gain.gain.linearRampToValueAtTime(0.0001, start + 0.188);

      osc.connect(gain);
      gain.connect(this.sfxGain);

      osc.onended = () => {
        osc.disconnect();
        gain.disconnect();
      };
      osc.start(start);
      osc.stop(start + 0.2);
    }
  };

  playWin = (volumeScale = 1): void => {
    const scale = clampVolumeScale(volumeScale);
    if (scale <= 0 || !this.canPlaySfx() || !this.ctx || !this.sfxGain) return;

    const now = this.ctx.currentTime;
    const notes = [
      { freq: 523.25, offset: 0.04 }, // C5
      { freq: 659.25, offset: 0.13 }, // E5
      { freq: 783.99, offset: 0.22 }, // G5
    ];

    const toneFilter = this.ctx.createBiquadFilter();
    toneFilter.type = 'lowpass';
    toneFilter.frequency.setValueAtTime(2400, now);
    toneFilter.connect(this.sfxGain);

    for (let i = 0; i < notes.length; i++) {
      const start = now + notes[i].offset;
      const sineOsc = this.ctx.createOscillator();
      const triOsc = this.ctx.createOscillator();
      const sineGain = this.ctx.createGain();
      const triGain = this.ctx.createGain();

      sineOsc.type = 'sine';
      sineOsc.frequency.setValueAtTime(notes[i].freq, start);

      triOsc.type = 'triangle';
      triOsc.frequency.setValueAtTime(notes[i].freq, start);

      sineGain.gain.setValueAtTime(0.0001, start);
      sineGain.gain.linearRampToValueAtTime(0.14 * scale, start + 0.03);
      sineGain.gain.linearRampToValueAtTime(0.0001, start + 0.68);

      triGain.gain.setValueAtTime(0.0001, start);
      triGain.gain.linearRampToValueAtTime(0.045 * scale, start + 0.03);
      triGain.gain.linearRampToValueAtTime(0.0001, start + 0.68);

      sineOsc.connect(sineGain);
      triOsc.connect(triGain);
      sineGain.connect(toneFilter);
      triGain.connect(toneFilter);

      const isLast = i === notes.length - 1;
      sineOsc.onended = () => {
        sineOsc.disconnect();
        sineGain.disconnect();
        if (isLast) {
          toneFilter.disconnect();
        }
      };
      triOsc.onended = () => {
        triOsc.disconnect();
        triGain.disconnect();
      };

      sineOsc.start(start);
      triOsc.start(start);
      sineOsc.stop(start + 0.72);
      triOsc.stop(start + 0.72);
    }
  };

  playDraw = (volumeScale = 1): void => {
    const scale = clampVolumeScale(volumeScale);
    if (scale <= 0 || !this.canPlaySfx() || !this.ctx || !this.sfxGain) return;

    const now = this.ctx.currentTime;
    const notes = [
      { freq: 392.0, offset: 0.04 }, // G4
      { freq: 329.63, offset: 0.18 }, // E4
    ];

    for (const note of notes) {
      const start = now + note.offset;
      const sineOsc = this.ctx.createOscillator();
      const triOsc = this.ctx.createOscillator();
      const sineGain = this.ctx.createGain();
      const triGain = this.ctx.createGain();

      sineOsc.type = 'sine';
      sineOsc.frequency.setValueAtTime(note.freq, start);

      triOsc.type = 'triangle';
      triOsc.frequency.setValueAtTime(note.freq, start);

      sineGain.gain.setValueAtTime(0.0001, start);
      sineGain.gain.linearRampToValueAtTime(0.12 * scale, start + 0.025);
      sineGain.gain.linearRampToValueAtTime(0.0001, start + 0.385);

      triGain.gain.setValueAtTime(0.0001, start);
      triGain.gain.linearRampToValueAtTime(0.04 * scale, start + 0.025);
      triGain.gain.linearRampToValueAtTime(0.0001, start + 0.385);

      sineOsc.connect(sineGain);
      triOsc.connect(triGain);
      sineGain.connect(this.sfxGain);
      triGain.connect(this.sfxGain);

      sineOsc.onended = () => {
        sineOsc.disconnect();
        sineGain.disconnect();
      };
      triOsc.onended = () => {
        triOsc.disconnect();
        triGain.disconnect();
      };

      sineOsc.start(start);
      triOsc.start(start);
      sineOsc.stop(start + 0.42);
      triOsc.stop(start + 0.42);
    }
  };
}

export const soundEngine = new SoundEngine();

export const unlockAudio = (): void => soundEngine.unlock();
export const toggleMute = (): boolean => soundEngine.toggleMute();
export const playPlace = (volumeScale?: number): void => soundEngine.playPlace(volumeScale);
export const playSwap = (volumeScale?: number): void => soundEngine.playSwap(volumeScale);
export const playWin = (volumeScale?: number): void => soundEngine.playWin(volumeScale);
export const playDraw = (volumeScale?: number): void => soundEngine.playDraw(volumeScale);
