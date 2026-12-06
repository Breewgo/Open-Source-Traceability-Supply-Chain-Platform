/**
 * @jest-environment jsdom
 */
import { createScanFeedback, scanSoundOn, setScanSound } from "@/lib/scanFeedback";

function fakeAudio() {
  const tones: { hz: number; seconds: number }[] = [];
  let resumed = 0;
  const audio = {
    currentTime: 10,
    state: "suspended",
    destination: {},
    close: async (): Promise<void> => {},
    resume: async () => {
      resumed++;
      audio.state = "running";
    },
    createOscillator() {
      const osc = {
        type: "",
        frequency: { value: 0 },
        connect: () => undefined,
        start: () => undefined,
        stop: (when: number) => tones.push({ hz: osc.frequency.value, seconds: Math.round((when - 10) * 1000) / 1000 }),
      };
      return osc;
    },
    createGain: () => ({ gain: { value: 0, setValueAtTime: () => undefined, exponentialRampToValueAtTime: () => undefined }, connect: () => undefined }),
  };
  return { audio, tones, resumed: () => resumed };
}

/** A fake clock whose queued callbacks (later) run as time passes. */
function fakeTime() {
  let clock = 0;
  const jobs: { due: number; fn: () => void }[] = [];
  const later = (fn: () => void, ms: number) => {
    const job = { due: clock + ms, fn };
    jobs.push(job);
    return () => void jobs.splice(jobs.indexOf(job), 1);
  };
  const tick = (ms: number) => {
    clock += ms;
    for (const job of jobs.filter((j) => j.due <= clock).sort((a, b) => a.due - b.due)) {
      jobs.splice(jobs.indexOf(job), 1);
      job.fn();
    }
  };
  return { now: () => clock, later, tick, waiting: () => jobs.length };
}

function setup(soundOn = true) {
  const time = fakeTime();
  const vibrate = jest.fn<boolean, [number[]]>(() => true);
  const sound = fakeAudio();
  const makeAudio = jest.fn(() => sound.audio);
  const feedback = createScanFeedback({ vibrate, makeAudio, soundOn: () => soundOn, now: time.now, later: time.later });
  return { feedback, vibrate, makeAudio, tones: sound.tones, resumed: sound.resumed, tick: time.tick, waiting: time.waiting };
}

beforeEach(() => localStorage.clear());

it("gives each outcome its own buzz and tone", () => {
  const { feedback, vibrate, tones, resumed, tick } = setup();
  feedback("added", "a");
  feedback("duplicate", "b");
  feedback("rejected", "c");
  tick(1000); // quick scans' buzzes play one after another
  expect(vibrate.mock.calls).toEqual([[[70]], [[35, 60, 35]], [[250]]]);
  expect(tones).toEqual([
    { hz: 1046, seconds: 0.09 }, // high beep for a good scan
    { hz: 220, seconds: 0.22 }, // low tone for a rejected one; duplicates are silent
  ]);
  expect(resumed()).toBeGreaterThan(0); // wakes audio the browser paused
});

it("gives feedback once per code while the camera keeps seeing it", () => {
  const { feedback, vibrate, tick } = setup();
  feedback("added", "a");
  for (let frame = 0; frame < 20; frame++) {
    tick(200); // 4 seconds of frames with the bin still in view
    feedback("duplicate", "a");
  }
  expect(vibrate.mock.calls).toEqual([[[70]]]); // just the "added" buzz, no "already added" taps
  feedback("rejected", "b"); // a different code is felt straight away
  expect(vibrate).toHaveBeenCalledTimes(2);
  tick(1500); // "a" out of view for a moment, then scanned again
  feedback("duplicate", "a");
  expect(vibrate).toHaveBeenLastCalledWith([35, 60, 35]);
});

it("feels a code again straight after a reset, and releases audio on close", () => {
  const { feedback, vibrate, makeAudio, tick } = setup();
  feedback("added", "a");
  feedback.reset(); // e.g. the item was removed from the batch
  tick(10);
  feedback("added", "a");
  tick(500); // after the first buzz finishes
  expect(vibrate).toHaveBeenCalledTimes(2);

  const closed = jest.fn(async () => {});
  makeAudio.mockReturnValueOnce({ ...fakeAudio().audio, close: closed });
  const again = createScanFeedback({ makeAudio, soundOn: () => true, now: () => 0 });
  again.prime();
  again.close();
  expect(closed).toHaveBeenCalled();
  again.close(); // twice is fine
  expect(() => createScanFeedback({}).close()).not.toThrow();
  const broken = createScanFeedback({ makeAudio: () => ({ ...fakeAudio().audio, close: () => { throw new Error("closed"); } }), soundOn: () => true });
  broken.prime();
  expect(() => broken.close()).not.toThrow();
});

it("stays quiet when sound is off, and copes with devices that can't vibrate or play sound", () => {
  const quiet = setup(false);
  quiet.feedback("added", "a");
  expect(quiet.vibrate).toHaveBeenCalled();
  expect(quiet.makeAudio).not.toHaveBeenCalled();

  const broken = createScanFeedback({
    vibrate: () => {
      throw new Error("not allowed");
    },
    makeAudio: () => {
      throw new Error("no audio");
    },
    soundOn: () => true,
    now: () => 0,
  });
  expect(() => broken("rejected", "x")).not.toThrow();
  expect(() => createScanFeedback({})("added", "x")).not.toThrow(); // nothing available at all
});

it("uses the browser's vibration and audio when they exist", () => {
  const vibrate = jest.fn(() => true);
  Object.defineProperty(navigator, "vibrate", { value: vibrate, configurable: true });
  const sound = fakeAudio();
  (window as unknown as { AudioContext: unknown }).AudioContext = jest.fn(() => sound.audio);
  try {
    createScanFeedback()("added", "a");
    expect(vibrate).toHaveBeenCalledWith([70]);
    expect(sound.tones).toHaveLength(1);
  } finally {
    delete (navigator as unknown as { vibrate?: unknown }).vibrate;
    delete (window as unknown as { AudioContext?: unknown }).AudioContext;
  }
});

it("remembers whether to beep on this device", () => {
  expect(scanSoundOn()).toBe(true); // on by default
  setScanSound(false);
  expect(scanSoundOn()).toBe(false);
  setScanSound(true);
  expect(scanSoundOn()).toBe(true);

  jest.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw new Error("blocked");
  });
  jest.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("blocked");
  });
  expect(scanSoundOn()).toBe(true);
  expect(() => setScanSound(false)).not.toThrow();
  jest.restoreAllMocks();
});

it("can unlock sound from a tap, before any scan", () => {
  const { feedback, makeAudio, resumed, tones } = setup();
  feedback.prime();
  expect(makeAudio).toHaveBeenCalledTimes(1);
  expect(resumed()).toBe(1);
  expect(tones).toEqual([]); // no beep yet, just ready
  feedback("added", "a");
  expect(makeAudio).toHaveBeenCalledTimes(1); // the same audio is reused

  const quiet = setup(false);
  quiet.feedback.prime();
  expect(quiet.makeAudio).not.toHaveBeenCalled(); // sound off: nothing to unlock
  const broken = createScanFeedback({ makeAudio: () => { throw new Error("no audio"); }, soundOn: () => true });
  expect(() => broken.prime()).not.toThrow();
});

it("keeps a code quiet while it's still in view without a new result, but never silences its first scan", () => {
  const { feedback, vibrate, tick } = setup();
  feedback("seen", "a"); // seen before it was ever felt
  feedback("rejected", "a");
  expect(vibrate).toHaveBeenCalledTimes(1);
  for (let frame = 0; frame < 10; frame++) {
    tick(1000); // a slow lookup: no result for a while, but it's still in view
    feedback("seen", "a");
  }
  feedback("rejected", "a");
  expect(vibrate).toHaveBeenCalledTimes(1);
  tick(5000); // gone for a while, then back
  feedback("seen", "a");
  feedback("rejected", "a");
  expect(vibrate).toHaveBeenCalledTimes(2);
});

it("skips beeps until a tap unlocks sound, instead of saving them up", () => {
  let clock = 0;
  const sound = fakeAudio();
  sound.audio.resume = async () => {}; // the browser refuses without a tap
  const vibrate = jest.fn(() => true);
  const feedback = createScanFeedback({ vibrate, makeAudio: () => sound.audio, soundOn: () => true, now: () => clock });
  feedback("added", "a");
  clock += 5000;
  feedback("added", "b");
  expect(vibrate).toHaveBeenCalledTimes(2);
  expect(sound.tones).toEqual([]);
  sound.audio.state = "running"; // after a tap
  feedback("added", "c");
  expect(sound.tones).toHaveLength(1);
});

it("always gives feedback when a code's result changes, but not for 'already added' right after adding it", () => {
  const { feedback, vibrate, tick } = setup();
  feedback("rejected", "c"); // e.g. read in the parent step, or a network blip
  tick(150);
  feedback("seen", "c");
  tick(150);
  feedback("added", "c"); // added on a later frame
  tick(150);
  feedback("duplicate", "c"); // the next frame: same scan, stays quiet
  tick(150);
  feedback("rejected", "c"); // e.g. the draft couldn't be saved
  tick(150);
  feedback("rejected", "c");
  expect(vibrate.mock.calls).toEqual([[[250]], [[70]], [[250]]]);
});

it("plays quick buzzes one after another instead of cutting each other off", () => {
  const { feedback, vibrate, tick, waiting } = setup();
  feedback("rejected", "wrong"); // 250 ms buzz
  tick(50);
  feedback("added", "good"); // would cancel the rejection if played now
  expect(vibrate.mock.calls).toEqual([[[250]]]);
  tick(199);
  expect(vibrate).toHaveBeenCalledTimes(1); // still buzzing, plus a short gap
  tick(150);
  expect(vibrate.mock.calls).toEqual([[[250]], [[70]]]);

  // A burst of wrong codes doesn't pile up, and never hides a good scan.
  for (let i = 0; i < 12; i++) feedback("rejected", `bad${i}`);
  feedback("added", "late");
  for (let i = 0; i < 12; i++) feedback("duplicate", `again${i}`);
  tick(10_000);
  const felt = (first: number) => vibrate.mock.calls.filter(([pattern]) => pattern[0] === first).length;
  expect(felt(70)).toBe(2); // the earlier good scan and "late"
  expect(felt(250)).toBe(2); // the first test's rejection, plus one for the whole burst
  expect(felt(35)).toBeLessThan(12); // "already added" taps that would wait too long are dropped

  feedback("rejected", "x");
  feedback("rejected", "y");
  expect(waiting()).toBe(1);
  feedback.close(); // leaving the scanner drops what's queued
  expect(waiting()).toBe(0);
  tick(10_000);
  expect(felt(250)).toBe(3); // only "x" played; the queued "y" was dropped
});

it("queues with real timers by default", () => {
  jest.useFakeTimers();
  try {
    const vibrate = jest.fn(() => true);
    const feedback = createScanFeedback({ vibrate, now: () => Date.now() });
    feedback("rejected", "a");
    feedback("added", "b");
    expect(vibrate).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(1000);
    expect(vibrate).toHaveBeenCalledTimes(2);
  } finally {
    jest.useRealTimers();
  }
});
