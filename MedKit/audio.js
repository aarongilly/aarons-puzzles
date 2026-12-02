// Add future sound effects here. Music can be added separately when it is needed.
const GAME_SOUNDS = {
  ow: "assets/ow.m4a", ya: "assets/ya.m4a", spring: "assets/spring.mp3", spooky: "assets/spooky.m4a",
  "bathroom-dad-once": "assets/bathroom_dad_once.m4a",
  "bathroom-dad-thereafter": "assets/bathroom_dad_thereafter.m4a",
  "wheres-dad": "assets/wheres_dad.m4a",
  knight: "assets/knight.mp3", wizard: "assets/wizard.wav",
  "boss-beat": "assets/boss-beat.mp3", fireball: "assets/fireball.wav",
  "monkey-jump": ["assets/monkey-jump-1.m4a", "assets/monkey-jump-2.m4a"],
};
// Register a new clip above, then change just its outcome mapping here.
const ACTION_SOUNDS = { empty: "ya", gate: "ya", enemy: "ya", inspect: "ya", tree: "ya", pickup: "ya", cast: "ya" };
// Register clips in GAME_SOUNDS, then assign their IDs here. Each object/effect
// can have its own clip. Null keeps unarmed interactions and bounces silent.
const OBJECT_SOUNDS = {
  "05": { gate: null },
  "33": { tree: null, pickup: null },
  "75": { inspect: null },
  "78": { gate: null },
  "79": { gate: null, pickup: null },
  "02": { drop: null, pickup: null },
  "81": { inspect: null },
  "71": { bounce: "spring" },
  "89": { bounce: "spring" },
  "07": { bounce: "spring" },
  griffin: { inspect: null, "give-bandage": null },
  "arena-boss": { enemy: null, "boss-defeated": "boss-beat", "boss-fire": "fireball", "boss-jump": "monkey-jump" },
  "boss-key": { pickup: null },
};

function getInteractionSound(result) {
  if (result.effect === "equip-stick") return result.wizard ? "wizard" : "knight";
  return OBJECT_SOUNDS[result.targetId]?.[result.effect] ??
    (result.armed ? ACTION_SOUNDS[result.effect] ?? ACTION_SOUNDS.empty : null);
}

function createGameAudio(sources = GAME_SOUNDS) {
  const Context = globalThis.AudioContext ?? globalThis.webkitAudioContext;
  let context;
  try {
    context = Context ? new Context({ latencyHint: "interactive" }) : null;
  } catch {
    context = null;
  }
  const output = context?.createGain();
  if (output) {
    output.gain.value = 0.8;
    output.connect(context.destination);
  }
  const sounds = new Map(Object.entries(sources).map(([name, source]) =>
    [name, Array.isArray(source) ? source : [source]]));
  const buffers = new Map();
  const nextVariants = new Map();
  const playing = new Map();
  let unlocking = null;
  let preloading = null;

  function preload() {
    if (preloading) return preloading;
    // Fetch and decode each asset once, independently of gestures or playback.
    // A broken asset stays silent without retrying or blocking other sounds.
    preloading = Promise.all([...new Set([...sounds.values()].flat())].map(async path => {
      if (!context) return false;
      try {
        const response = await fetch(path);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const buffer = await context.decodeAudioData(await response.arrayBuffer());
        buffers.set(path, buffer);
        return true;
      } catch (error) {
        console.warn(`Could not load sound: ${path}`, error);
        return false;
      }
    })).then(results => results.every(Boolean));
    return preloading;
  }

  // Only unlock the shared audio output in a user gesture. Never play every clip
  // to prime it: one missing file used to restart that work on every key/click.
  function unlock() {
    if (!context || context.state === "closed") return Promise.resolve(false);
    if (context.state === "running") return Promise.resolve(true);
    if (unlocking) return unlocking;
    try {
      unlocking = context.resume().then(() => context.state === "running", () => false)
        .finally(() => { unlocking = null; });
      return unlocking;
    } catch {
      return Promise.resolve(false);
    }
  }

  void preload();
  return {
    preload,
    unlock,
    async play(name) {
      const variants = sounds.get(name);
      if (!variants?.length) return false;
      const index = nextVariants.get(name) ?? 0;
      nextVariants.set(name, (index + 1) % variants.length);
      const buffer = buffers.get(variants[index]);
      // Skip an effect that is not ready rather than queue stale game feedback.
      // No network, decoding, seeking, or waiting for unrelated files here.
      if (!buffer || context?.state !== "running") return false;
      try {
        const previous = playing.get(name);
        if (previous) { previous.stop(); previous.disconnect(); }
        const source = context.createBufferSource();
        source.buffer = buffer;
        source.connect(output);
        source.onended = () => {
          source.disconnect();
          if (playing.get(name) === source) playing.delete(name);
        };
        playing.set(name, source);
        source.start();
        return true;
      } catch {
        return false;
      }
    },
  };
}
