// Feedback you can feel or hear when the field scanner reads a code, so employees
// don't have to look at the screen in the sun or with gloves on.
//   added     one short buzz and a high beep
//   duplicate two quick taps, no sound (it's already in the batch)
//   rejected  one long buzz and a low tone (wrong, unknown or unreadable code)
// The camera reports a code on every frame while it's in view, so a code gives feedback
// once and then stays quiet until it has been out of view for a moment (or the scanner
// is reset, e.g. after removing an item, so scanning it again is felt again).

export type ScanOutcome = "added" | "duplicate" | "rejected";
/** "seen": the code is still in view but no new result is ready yet (e.g. it's being looked
 * up). Keeps a code that already gave feedback quiet without giving any itself. */
export type ScanEvent = ScanOutcome | "seen";

const VIBRATION: Record<ScanOutcome, number[]> = { added: [70], duplicate: [35, 60, 35], rejected: [250] };
const TONE: Record<ScanOutcome, { hz: number; ms: number } | null> = {
  added: { hz: 1046, ms: 90 },
  duplicate: null,
  rejected: { hz: 220, ms: 220 },
};
const QUIET_MS = 1500; // how long a code must be out of view before it gives feedback again
const GAP_MS = 120; // pause between two queued vibrations so they feel separate
const MAX_WAIT_MS = 1500; // an "already added" buzz that would wait longer than this is dropped
const SOUND_KEY = "traceability.scanSound";

/** Whether scans beep on this device. On unless turned off in Settings. */
export function scanSoundOn(): boolean {
  try {
    return localStorage.getItem(SOUND_KEY) !== "off";
  } catch {
    return true;
  }
}

export function setScanSound(on: boolean) {
  try {
    localStorage.setItem(SOUND_KEY, on ? "on" : "off");
  } catch {
    // Storage blocked: the choice just isn't remembered.
  }
}

type AudioLike = {
  currentTime: number;
  state?: string;
  resume?: () => Promise<void>;
  close?: () => Promise<void>;
  destination: unknown;
  createOscillator(): {
    type: string;
    frequency: { value: number };
    connect(node: unknown): unknown;
    start(when?: number): void;
    stop(when?: number): void;
  };
  createGain(): {
    gain: { value: number; setValueAtTime(v: number, t: number): void; exponentialRampToValueAtTime(v: number, t: number): void };
    connect(node: unknown): unknown;
  };
};
type Env = {
  vibrate?: (pattern: number[]) => boolean;
  /** Runs fn after ms; returns a function that cancels it. */
  later?: (fn: () => void, ms: number) => () => void;
  makeAudio?: () => AudioLike;
  soundOn?: () => boolean;
  now?: () => number;
};

function browserEnv(): Env {
  const nav = typeof navigator === "undefined" ? undefined : navigator;
  const AudioCtor =
    typeof window === "undefined"
      ? undefined
      : ((window as unknown as { AudioContext?: new () => AudioLike; webkitAudioContext?: new () => AudioLike }).AudioContext ??
        (window as unknown as { webkitAudioContext?: new () => AudioLike }).webkitAudioContext);
  return {
    vibrate: nav && typeof nav.vibrate === "function" ? (pattern) => nav.vibrate(pattern) : undefined,
    makeAudio: AudioCtor ? () => new AudioCtor() : undefined,
    soundOn: scanSoundOn,
    now: () => Date.now(),
    later: (fn, ms) => {
      const timer = setTimeout(fn, ms);
      return () => clearTimeout(timer);
    },
  };
}

/** Returns a function to call with each scan's outcome. Never throws: devices without
 * vibration or sound simply get nothing. */
export function createScanFeedback(env: Env = browserEnv()) {
  const { vibrate, makeAudio, soundOn = scanSoundOn, now = Date.now } = env;
  const later = env.later ?? ((fn: () => void, ms: number) => {
    const timer = setTimeout(fn, ms);
    return () => clearTimeout(timer);
  });
  // A new vibrate() call cancels one that's still playing, so patterns are queued one after
  // another; otherwise a quick good scan could cut off a rejection's long buzz.
  let buzzingUntil = -Infinity;
  const queued = new Map<() => void, ScanOutcome>(); // cancel function -> what it will buzz
  // Per code: when it was last reported, and the last result it gave.
  const last = new Map<string, { at: number; outcome: ScanOutcome }>();
  let audio: AudioLike | null = null;

  // Phones (iPhones especially) only let a page start sound after a tap, and camera
  // scans aren't taps. prime() is called from the scan buttons so later beeps can play.
  // Until then beeps are skipped (vibration still works).
  function wake() {
    if (!makeAudio || !soundOn()) return null;
    audio ??= makeAudio();
    if (audio.state === "suspended") void audio.resume?.().catch(() => {});
    return audio;
  }

  function beep(outcome: ScanOutcome) {
    const tone = TONE[outcome];
    if (!tone) return;
    const audio = wake();
    // Still locked (no tap yet): skip rather than queue tones that would all play at once later.
    if (!audio || audio.state !== "running") return;
    const start = audio.currentTime;
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = "sine";
    osc.frequency.value = tone.hz;
    gain.gain.setValueAtTime(0.2, start);
    gain.gain.exponentialRampToValueAtTime(0.001, start + tone.ms / 1000);
    osc.connect(gain);
    gain.connect(audio.destination);
    osc.start(start);
    osc.stop(start + tone.ms / 1000);
  }

  function buzz(outcome: ScanOutcome, at: number) {
    if (!vibrate) return;
    const pattern = VIBRATION[outcome];
    const wait = Math.max(0, buzzingUntil - at);
    // Keep the queue short: one waiting rejection already says "something was wrong", and
    // "already added" is the least important. Good scans and the first rejection always play.
    if (outcome === "rejected" && [...queued.values()].includes("rejected")) return;
    if (outcome === "duplicate" && wait > MAX_WAIT_MS) return;
    buzzingUntil = at + wait + pattern.reduce((sum, ms) => sum + ms, 0) + GAP_MS;
    const play = () => {
      try {
        vibrate(pattern);
      } catch {
        // Some browsers throw instead of returning false.
      }
    };
    if (!wait) return play();
    let done = false;
    let cancel = () => {};
    cancel = later(() => {
      done = true;
      queued.delete(cancel);
      play();
    }, wait);
    if (!done) queued.set(cancel, outcome);
  }

  function feedback(outcome: ScanEvent, code = "") {
    if (outcome === "seen") {
      const entry = last.get(code);
      if (!entry) return;
      const at = now();
      if (at - entry.at >= QUIET_MS) last.delete(code); // it was out of view: the result is a fresh scan
      else entry.at = at;
      return;
    }
    const at = now();
    const entry = last.get(code);
    last.set(code, { at, outcome }); // every report counts as "still in view"
    // A different result is always felt (e.g. rejected on a network blip, then added on the
    // next frame), except "already added" straight after "added", which is the same scan.
    const changed = entry && entry.outcome !== outcome && !(entry.outcome === "added" && outcome === "duplicate");
    if (entry && at - entry.at < QUIET_MS && !changed) return;
    buzz(outcome, at);
    try {
      beep(outcome);
    } catch {
      // No sound on this device.
    }
  }
  /** Call from a tap (any tap on the scanner works) so later beeps are allowed to play. */
  feedback.prime = () => {
    try {
      wake();
    } catch {
      // No sound on this device.
    }
  };
  /** Forget which codes were just felt, e.g. after removing an item or switching what's scanned. */
  feedback.reset = () => last.clear();
  /** Release the audio and drop queued buzzes when the scanner closes; audio is created again on the next beep. */
  feedback.close = () => {
    queued.forEach((_, cancel) => cancel());
    queued.clear();
    buzzingUntil = -Infinity;
    const current = audio;
    audio = null;
    try {
      void current?.close?.().catch(() => {});
    } catch {
      // Already closed.
    }
  };
  return feedback;
}
