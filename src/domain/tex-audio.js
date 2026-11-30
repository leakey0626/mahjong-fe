const SETTINGS_KEY = "mahjong-audio";
const AUDIO_ROOT = `${import.meta.env.BASE_URL}audio`;
const LEVELS = { music: 0.38, effects: 0.58, voice: 0.9 };
// 大厅曲母带比对局曲更响，沿用原电平，避免压过操作音效。
const HOME_MUSIC_LEVEL = 0.25;
const HOME_TRACK = `${AUDIO_ROOT}/bgm/home.mp3`;
const GAME_TRACKS = [
  "adventures-in-grassland", "spring-wild-horseradish-jam", "lake", "dawn",
].map((name) => `${AUDIO_ROOT}/bgm/game-${name}.mp3`);
const EFFECTS = {
  click: "click.mp3", deal: "deal.mp3", action: "action.mp3", meld: "meld.mp3",
  win: "win-cheers.mp3", egg: "egg.mp3", flower: "flower.mp3", turn: "turn.mp3",
};
const ACTION_VOICES = {
  pong: `${AUDIO_ROOT}/voice/pong.m4a`,
  kong: `${AUDIO_ROOT}/voice/kong.m4a`,
  win: `${AUDIO_ROOT}/voice/win.m4a`,
};
const CUE_LOAD_TIMEOUT = 1200;
const TABLE_VOICE_LOAD_TIMEOUT = 220;
const VOICES = new Map([
  ["很高兴见到你！", "greet-1"],
  ["祝福你。", "greet-2"],
  ["谢谢。", "thanks-1"],
  ["再见。", "goodbye-1"],
  ["打得不错。", "praise-1"],
  ["真是失误。", "mistake-1"],
  ["那是个错误。", "mistake-2"],
  ["我的圣光啊！", "wow-1"],
  ["真棒！", "wow-2"],
  ["难以置信！", "wow-3"],
  ["接受正义的制裁吧！", "threat-1"],
  ["你会后悔的！", "threat-2"],
  ["这不胡闹吗！", "criticism-1"],
  ["建议别下。", "advice-1"],
]);

function readSettings() {
  const defaults = { music: true, effects: true, voice: true };
  try {
    if (localStorage.getItem("mahjong-sound") === "off") {
      for (const channel of Object.keys(defaults)) defaults[channel] = false;
    }
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY));
    for (const channel of Object.keys(defaults)) {
      if (typeof saved?.[channel] === "boolean") defaults[channel] = saved[channel];
    }
  } catch {
    // Sound still works when local storage is unavailable.
  }
  return defaults;
}

export class ArenaAudio {
  #settings = readSettings();
  #context;
  #bus = {};
  #clips = new Map();
  #musicPlayer;
  #musicPlayback;
  #musicRouted = false;
  #inGame = false;
  #gameTrack;
  #pauseRequested = false;
  #sources = { effects: new Set(), voice: new Set() };
  #revisions = { effects: 0, voice: 0 };
  #tableCueEnds = new Map();
  #tableCueQueue = Promise.resolve();
  #tableCueRevision = 0;

  #visibilityChanged = () => {
    if (!this.#musicPlayer) return;
    if (document.hidden) this.#pause();
    else this.unlock();
  };

  #pageShown = () => {
    if (this.#musicPlayer) this.unlock();
  };

  constructor() {
    document.addEventListener("visibilitychange", this.#visibilityChanged);
    window.addEventListener("pageshow", this.#pageShown);
  }

  destroy() {
    document.removeEventListener("visibilitychange", this.#visibilityChanged);
    window.removeEventListener("pageshow", this.#pageShown);
    this.#pause();
    void this.#context?.close().catch(() => {});
  }

  enabled(channel) {
    return this.#settings[channel];
  }

  get hasEnabledSound() {
    return Object.values(this.#settings).some(Boolean);
  }

  setEnabled(channel, enabled) {
    this.#settings[channel] = enabled;
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.#settings));
    } catch {
      // The setting remains active until the page closes.
    }

    if (enabled) this.unlock({ playbackSession: true });
    else if (channel === "music") this.#musicPlayer?.pause();
    else this.#stopCues(channel);
  }

  setInGame(inGame) {
    if (inGame === this.#inGame) return;
    this.#inGame = inGame;
    if (!inGame) this.#gameTrack = undefined;
    this.#syncMusic();
  }

  unlock({ playbackSession = false } = {}) {
    if (document.hidden || !this.hasEnabledSound) return {};
    if (playbackSession) {
      try {
        if (navigator.audioSession && navigator.audioSession.type !== "playback") {
          navigator.audioSession.type = "playback";
        }
      } catch {
        // Browsers can restrict changes to the system audio session.
      }
    }

    this.#createMusicPlayer();
    try {
      this.#createContext();
    } catch {
      // Keep native music playback available if the Web Audio graph cannot be initialized.
    }
    // Start both paths during the same input gesture, before waiting for either.
    const context = this.#resumeContext();
    const music = this.#syncMusic();
    return { context, music };
  }

  async preview() {
    const { context, music } = this.unlock({ playbackSession: true });
    const background = Promise.resolve(music).then(async (started) => Boolean(started)
      && (!this.#musicRouted || Boolean(await context)));
    const attempts = [background, this.#previewCues(context)];
    if (await Promise.race(attempts)) return true;
    return (await Promise.all(attempts)).some(Boolean);
  }

  async #previewCues(context) {
    if (!this.#settings.effects && !this.#settings.voice) return false;
    const requestedAt = performance.now();
    if (!await context || performance.now() - requestedAt > 3500) return false;
    if (this.#settings.voice) this.#stopCues("voice");
    const effects = this.#cue("effects", `${AUDIO_ROOT}/click.mp3`);
    const voice = this.#cue("voice", `${AUDIO_ROOT}/voice/thanks-1.m4a`, this.#settings.effects ? 130 : 0);
    return (await Promise.all([effects, voice])).some(Boolean);
  }

  #createMusicPlayer() {
    if (this.#musicPlayer) return;
    const player = this.#musicPlayer = new Audio();
    player.preload = "none";
    player.volume = this.#musicLevel();
    player.addEventListener("ended", () => {
      if (!this.#inGame || !player.ended || player.getAttribute("src") !== this.#gameTrack) return;
      this.#gameTrack = this.#pickGameTrack(this.#gameTrack);
      this.#syncMusic();
    });
  }

  #createContext() {
    if (this.#context) return;
    const AudioContext = window.AudioContext ?? window.webkitAudioContext;
    if (!AudioContext) return;
    const context = new AudioContext();
    const compressor = context.createDynamicsCompressor();
    compressor.threshold.value = -10;
    compressor.ratio.value = 3;
    compressor.connect(context.destination);
    for (const [channel, level] of Object.entries(LEVELS)) {
      const bus = context.createGain();
      bus.gain.value = level;
      bus.connect(compressor);
      this.#bus[channel] = bus;
    }
    this.#context = context;
    this.#context.createMediaElementSource(this.#musicPlayer).connect(this.#bus.music);
    this.#musicRouted = true;
    this.#musicPlayer.volume = 1;
    this.#bus.music.gain.value = this.#musicLevel();
  }

  async #resumeContext() {
    if (!this.#context) return false;
    try {
      if (this.#context.state !== "running" || this.#pauseRequested) {
        this.#pauseRequested = false;
        await this.#context.resume();
      }
      if (document.hidden) {
        this.#pause();
        return false;
      }
      if (this.#settings.effects) {
        for (const file of Object.values(EFFECTS)) void this.#load(`${AUDIO_ROOT}/${file}`);
      }
      if (this.#settings.voice) {
        for (const path of Object.values(ACTION_VOICES)) void this.#load(path);
      }
      return this.#context.state === "running";
    } catch {
      return false;
    }
  }

  effect(name) {
    void this.#cue("effects", `${AUDIO_ROOT}/${EFFECTS[name]}`);
  }

  playTableActions(actions) {
    const cues = actions.flatMap((action) => [
      { channel: "voice", path: ACTION_VOICES[action] },
      { channel: "effects", path: `${AUDIO_ROOT}/${action === "win" ? EFFECTS.win : EFFECTS.meld}` },
    ]).filter(({ channel }) => this.#ready(channel));
    if (!cues.length) return;

    const tableRevision = this.#tableCueRevision;
    const revisions = { ...this.#revisions };
    const clips = cues.map(({ channel, path }) => this.#loadTableCue(channel, path));
    this.#tableCueQueue = this.#tableCueQueue.then(async () => {
      for (const [index, { channel }] of cues.entries()) {
        const clip = await clips[index];
        if (tableRevision !== this.#tableCueRevision) return;
        if (!clip || !this.#ready(channel) || revisions[channel] !== this.#revisions[channel]) continue;
        const startAt = Math.max(this.#context.currentTime, ...this.#tableCueEnds.values());
        this.#startCue(channel, clip, startAt, true);
      }
    });
  }

  clearTableActions() {
    this.#tableCueRevision++;
    this.#tableCueQueue = Promise.resolve();
    for (const source of this.#tableCueEnds.keys()) source.stop();
    this.#tableCueEnds.clear();
  }

  async #loadTableCue(channel, path) {
    const wait = channel === "voice" ? TABLE_VOICE_LOAD_TIMEOUT : CUE_LOAD_TIMEOUT;
    let timeout;
    const deadline = new Promise((resolve) => { timeout = setTimeout(resolve, wait); });
    try {
      return await Promise.race([this.#load(path), deadline]);
    } finally {
      clearTimeout(timeout);
    }
  }

  playTurnCue() {
    if (!this.#ready("effects")) return false;
    this.effect("turn");
    return true;
  }

  interaction({ interaction_kind: kind, text }) {
    if (kind === "egg" || kind === "flower") this.effect(kind);
    else if (this.#context && this.#settings.voice && !document.hidden && VOICES.has(text)) {
      this.#stopCues("voice");
      void this.#cue("voice", `${AUDIO_ROOT}/voice/${VOICES.get(text)}.m4a`);
    }
  }

  #pause() {
    this.#pauseRequested = true;
    this.#musicPlayer?.pause();
    this.#stopCues("effects");
    this.#stopCues("voice");
    void this.#context?.suspend().catch(() => {});
  }

  #load(path) {
    if (this.#clips.has(path)) return this.#clips.get(path);
    const loading = fetch(path)
      .then((response) => {
        if (!response.ok) throw new Error(`Could not load ${path}`);
        return response.arrayBuffer();
      })
      .then((data) => this.#context.decodeAudioData(data))
      .catch(() => {
        this.#clips.delete(path);
        return null;
      });
    this.#clips.set(path, loading);
    return loading;
  }

  #ready(channel) {
    return this.#context?.state === "running" && this.#settings[channel] && !document.hidden;
  }

  #pickGameTrack(previous) {
    const choices = GAME_TRACKS.filter((track) => track !== previous);
    return choices[Math.floor(Math.random() * choices.length)];
  }

  #syncMusic() {
    const player = this.#musicPlayer;
    if (!player || !this.#settings.music || document.hidden) return;
    if (this.#inGame && !this.#gameTrack) this.#gameTrack = this.#pickGameTrack();
    const track = this.#inGame ? this.#gameTrack : HOME_TRACK;
    if (player.getAttribute("src") !== track) {
      player.loop = !this.#inGame;
      player.src = track;
      this.#musicPlayback = null;
      this.#duckMusic();
    } else if (player.error) {
      player.load();
    }
    if (!player.paused) return this.#musicPlayback ?? true;
    const playback = Promise.resolve(player.play()).then(() => true, () => false);
    this.#musicPlayback = playback;
    void playback.then(() => {
      if (this.#musicPlayback === playback) this.#musicPlayback = null;
    });
    return playback;
  }

  async #cue(channel, path, delay = 0) {
    if (!this.#context || !this.#settings[channel] || document.hidden) return;
    const revision = this.#revisions[channel];
    const requestedAt = performance.now();
    const clip = await this.#load(path);
    if (!clip || !this.#ready(channel) || revision !== this.#revisions[channel]
      || performance.now() - requestedAt > CUE_LOAD_TIMEOUT) return;

    this.#startCue(channel, clip, this.#context.currentTime + delay / 1000);
    return true;
  }

  #startCue(channel, clip, startAt, tableAction = false) {
    const source = this.#makeSource(channel, clip);
    const sources = this.#sources[channel];
    source.onended = () => {
      sources.delete(source);
      this.#tableCueEnds.delete(source);
      source.disconnect();
      if (channel === "voice") this.#duckMusic();
    };
    sources.add(source);
    if (tableAction) this.#tableCueEnds.set(source, startAt + clip.duration);
    if (channel === "voice") this.#duckMusic();
    source.start(startAt);
  }

  #makeSource(channel, clip) {
    const source = this.#context.createBufferSource();
    source.buffer = clip;
    source.connect(this.#bus[channel]);
    return source;
  }

  #stopCues(channel) {
    this.#revisions[channel]++;
    const sources = this.#sources[channel];
    for (const source of sources) {
      this.#tableCueEnds.delete(source);
      source.stop();
    }
    sources.clear();
    if (channel === "voice") this.#duckMusic();
  }

  #musicLevel() {
    return this.#inGame ? LEVELS.music : HOME_MUSIC_LEVEL;
  }

  #duckMusic() {
    const level = this.#musicLevel() * (this.#sources.voice.size ? 0.37 : 1);
    if (!this.#musicRouted) {
      if (this.#musicPlayer) this.#musicPlayer.volume = level;
      return;
    }
    const gain = this.#bus.music.gain;
    const now = this.#context.currentTime;
    gain.cancelScheduledValues(now);
    gain.setTargetAtTime(level, now, 0.045);
  }
}
