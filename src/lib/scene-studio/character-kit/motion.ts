/**
 * How a character moves. Joints chase their targets on damped springs; jumps follow gravity; balance is an inverted
 * pendulum that pushes and wind can tip over; soft tissue, hair and cloth react to how the body really moved.
 * Weight and age change the speed, the jump and how easily someone falls. Fixed steps: same time, same pose.
 */
export const ACTIONS = [
  "idle",
  "wave",
  "talk",
  "walk",
  "run",
  "jump",
  "flex",
  "cheer",
  "point",
  "shrug",
  "think",
  "laugh",
  "hips",
  "crouch",
  "sit",
  "dance",
] as const;
export type Action = (typeof ACTIONS)[number];
export type Mood = "neutral" | "happy" | "sad" | "surprised" | "angry";
/** One step of a performance: from `at` seconds, do this. */
export interface Beat {
  at: number;
  action: Action;
  expression?: Mood;
}
/** A shove at a moment. Positive goes to the right of the picture. About 0.5 is a nudge, 3 knocks an adult over. */
export interface Push {
  at: number;
  force: number;
}
export interface Forces {
  pushes?: readonly Push[];
  wind?: number;
  /** Seen from the side, a few gestures reach forward instead of out to the sides. */
  side?: boolean;
}

/** Those gestures, as arm angles seen from the side: forward from hanging, and how far the elbow bends. */
const SIDE_ARMS: Partial<Record<Action, Partial<Record<"upperR" | "foreR" | "upperL" | "foreL", number>>>> = {
  flex: { upperR: 68, foreR: 100, upperL: 52, foreL: 100 },
  cheer: { upperR: 138, foreR: 10, upperL: 152, foreL: 10 },
  think: { upperR: 74, foreR: 132, upperL: 4, foreL: 8 },
  hips: { upperR: -52, foreR: 96, upperL: -52, foreL: 96 },
  // hands resting on the lap
  sit: { upperR: 22, foreR: 58, upperL: 28, foreL: 58 },
};
/** What the body is made of. Soft amounts are in centimetres; chest and butt are zero for children. */
export interface Physique {
  age: number;
  heightCm: number;
  massKg: number;
  girth: number;
  softBelly: number;
  softChest: number;
  softButt: number;
}
export const ADULT: Physique = {
  age: 30,
  heightCm: 165,
  massKg: 62,
  girth: 1,
  softBelly: 0,
  softChest: 2,
  softButt: 1,
};

const GRAVITY = 981;
// [stiffness, damping] per channel. Arm joints get softer further from the body, which gives follow-through.
const SPRINGS = {
  upperR: [120, 16],
  foreR: [100, 13],
  handR: [70, 8],
  upperL: [120, 16],
  foreL: [100, 13],
  handL: [70, 8],
  head: [55, 11],
  sway: [20, 7.5],
  dip: [170, 20],
  seat: [90, 17],
  hop: [500, 36],
  shrug: [90, 13],
  liftL: [260, 26],
  liftR: [260, 26],
  waving: [70, 15],
  talking: [60, 14],
} as const;
type Channel = keyof typeof SPRINGS;
type Pose = Record<Channel, number>;
const REST: Pose = {
  upperR: 4,
  foreR: 5,
  handR: 0,
  upperL: 4,
  foreL: 5,
  handL: 0,
  head: -4,
  sway: 0,
  dip: 0,
  seat: 0,
  hop: 0,
  shrug: 0,
  liftL: 0,
  liftR: 0,
  waving: 0,
  talking: 0,
};

export interface Frame extends Pose {
  action: Action;
  expression: Mood;
  nod: number;
  breath: number;
  hair: number;
  puff: number;
  jiggle: number;
  wobble: number;
  cloth: number;
  /** Whole-body lean in degrees about the feet; 90 is lying down. */
  tilt: number;
  balance: "standing" | "falling" | "down" | "rising";
  gaze: [number, number];
  blink: boolean;
  mouth: "rest" | "A" | "E" | "O" | "MBP";
}

/** A repeatable random number in 0..1. */
const rand = (i: number, seed: number) => {
  const v = Math.sin(i * 127.1 + seed * 311.7) * 43758.5453;
  return v - Math.floor(v);
};
const arms = (upper: number, fore: number): Partial<Pose> => ({
  upperR: upper,
  foreR: fore,
  upperL: upper,
  foreL: fore,
});
const tempoOf = (age: number) =>
  age < 3 ? 0.85 : age < 13 ? 1.15 : age < 40 ? 1 : age < 65 ? 0.9 : age < 80 ? 0.72 : 0.56;

function target(action: Action, t: number, seed: number): Pose {
  const pose: Pose = { ...REST };
  const set = (p: Partial<Pose>) => Object.assign(pose, p);
  const s = Math.sin,
    max = Math.max;
  if (action === "idle") {
    // shift the weight from one leg to the other every few seconds
    const lean = rand(Math.floor((t + seed) / 3.4), seed) * 2 - 1;
    set({
      sway: lean * 16,
      dip: Math.abs(lean) * 0.07,
      head: -3 - lean * 3.5,
      upperR: 4 + max(0, -lean) * 4,
      upperL: 4 + max(0, lean) * 4,
    });
  } else if (action === "wave") set({ upperR: 80, foreR: 76, head: -9, sway: -8, waving: 1 });
  else if (action === "talk") {
    const k = Math.floor(t / 1.25),
      pick = Math.floor(rand(k, seed) * 4);
    set(
      [
        { upperR: 18, foreR: 68 },
        { upperL: 18, foreL: 68 },
        arms(24, 46),
        { upperR: 8, foreR: 28 },
      ][pick],
    );
    set({
      head: -4 + (rand(k + 7, seed) - 0.5) * 9,
      sway: (rand(k + 3, seed) - 0.5) * 14,
      talking: 1,
    });
  } else if (action === "walk" || action === "run") {
    const run = action === "run";
    const p = t * Math.PI * 2 * (run ? 1.7 : 0.95);
    const amp = run ? 1.9 : 1;
    set({
      upperR: 7 + 6 * amp * s(p),
      foreR: 14 + 16 * amp * s(p),
      upperL: 7 - 6 * amp * s(p),
      foreL: 14 - 16 * amp * s(p),
      liftR: max(0, s(p)) * amp,
      liftL: max(0, -s(p)) * amp,
      sway: 10 * amp * s(p),
      hop: (run ? 30 : 12) * Math.abs(Math.cos(p)),
    });
  } else if (action === "flex") set({ ...arms(89, 102), head: -3, dip: 0.14 });
  else if (action === "cheer")
    set({
      ...arms(148, 20),
      hop: 48 * Math.abs(s(t * 6.5)),
      dip: 0.3 * max(0, Math.cos(t * 13)),
      head: -6 + 5 * s(t * 3),
    });
  else if (action === "point") set({ upperR: 82, foreR: 8, head: -10, sway: -7 });
  else if (action === "shrug") set({ ...arms(26, 68), shrug: 1, head: -12 });
  else if (action === "think")
    set({ upperR: -41, foreR: -148, handR: -8, head: -11, sway: 10, dip: 0.05 });
  else if (action === "laugh")
    set({ ...arms(18, -70), hop: 8 * Math.abs(s(t * 11)), head: -5 + 4 * s(t * 11), dip: 0.14 });
  else if (action === "hips")
    set({ upperR: 42, foreR: -108, handR: 8, upperL: 42, foreL: -108, handL: 8, sway: 8 });
  else if (action === "crouch") set({ ...arms(14, -6), dip: 1.35, head: -2 });
  else if (action === "sit") set({ ...arms(10, -24), dip: 0.9, seat: 1, head: -3 });
  else if (action === "dance") {
    // one arm up then the other, hips swinging, a small bounce on the beat
    const beat = t * Math.PI * 2;
    const up = (s(beat) + 1) / 2;
    set({
      upperR: 36 + 104 * up,
      foreR: 62 - 30 * up,
      upperL: 140 - 104 * up,
      foreL: 32 + 30 * up,
      sway: 20 * s(beat),
      dip: 0.22 * Math.abs(s(beat)),
      hop: 16 * Math.abs(s(beat * 2)),
      head: -5 + 7 * s(beat),
    });
  }
  return pose;
}

const MOOD: Partial<Record<Action, Mood>> = { cheer: "happy", laugh: "happy", shrug: "surprised", dance: "happy" };

/** The simulation saved every half second, so a long video does not replay a performance from the start for each frame. */
const EVERY = 30;
const SAVED = new Map<string, number[][]>();
function savedFor(key: string): number[][] {
  let found = SAVED.get(key);
  if (!found) {
    // a scene has a handful of performers; the oldest is forgotten first
    if (SAVED.size >= 48) SAVED.delete(SAVED.keys().next().value as string);
    SAVED.set(key, (found = []));
  }
  return found;
}

export function motionAt(
  beats: readonly Beat[],
  time: number,
  seed: number,
  body: Physique = ADULT,
  forces: Forces = {},
): Frame {
  const dt = 1 / 60;
  const list = [...beats].sort((a, b) => a.at - b.at);
  const beatAt = (now: number) => {
    let found: Beat = { at: 0, action: "idle" };
    for (const beat of list) if (beat.at <= now + 1e-9) found = beat;
    return found;
  };
  // ---- what this body can do --------------------------------------------------------------------------------------
  const tempo = tempoOf(body.age);
  const heft = Math.max(0.2, Math.min(2.6, body.massKg / 65));
  const agility = tempo / Math.max(1, heft) ** 0.25;
  const bmi = body.massKg / (body.heightCm / 100) ** 2;
  const jumpCm =
    (body.age < 3
      ? 6
      : body.age < 13
        ? 22
        : body.age < 40
          ? 38
          : body.age < 60
            ? 26
            : body.age < 75
              ? 13
              : 4) /
    (1 + Math.max(0, bmi - 25) / 14);
  const takeoff = Math.sqrt(2 * GRAVITY * jumpCm),
    air = (2 * takeoff) / GRAVITY,
    wind = Math.max(-1, Math.min(1, forces.wind ?? 0));
  const limit = body.age < 3 ? 0.14 : body.age < 65 ? 0.22 : body.age < 80 ? 0.16 : 0.11;

  const pos: Pose = { ...REST };
  const vel: Pose = { ...REST };
  for (const key of Object.keys(vel) as Channel[]) vel[key] = 0;
  let hair = 0,
    hv = 0,
    puff = 0,
    pv = 0,
    jiggle = 0,
    jv = 0,
    wobble = 0,
    wv = 0,
    cloth = 0,
    cv = 0,
    y = 0,
    yv = 0;
  let lean = 0,
    spin = 0,
    balance: Frame["balance"] = "standing",
    since = 0,
    side = 1,
    effort = 0,
    breathing = seed,
    alt = 0,
    climb = 0,
    wasCrouching = false;
  const steps = Math.round(time / dt);
  const channels = Object.keys(SPRINGS) as Channel[];
  const BALANCE = ["standing", "falling", "down", "rising"] as const;
  const snapshot = (): number[] => [
    ...channels.map((k) => pos[k]),
    ...channels.map((k) => vel[k]),
    hair, hv, puff, pv, jiggle, jv, wobble, wv, cloth, cv, y, yv,
    lean, spin, BALANCE.indexOf(balance), since, side, effort, breathing, alt, climb, wasCrouching ? 1 : 0,
  ];
  const saved = savedFor(JSON.stringify([list, seed, body, forces.side === true, forces.wind ?? 0, forces.pushes ?? []]));
  const have = Math.max(0, Math.min(Math.floor(steps / EVERY), saved.length));
  if (have > 0) {
    const state = saved[have - 1];
    let n = 0;
    for (const k of channels) pos[k] = state[n++];
    for (const k of channels) vel[k] = state[n++];
    let at = 0;
    [hair, hv, puff, pv, jiggle, jv, wobble, wv, cloth, cv, y, yv, lean, spin, at, since, side, effort, breathing, alt, climb] = state.slice(n);
    balance = BALANCE[at];
    wasCrouching = state[state.length - 1] === 1;
  }
  for (let i = have * EVERY + 1; i <= steps; i++) {
    const now = i * dt;
    const beat = beatAt(now);
    const local = now - beat.at;
    const goal = target(beat.action, local, seed);
    if (forces.side) {
      Object.assign(goal, SIDE_ARMS[beat.action]);
      // the far arm is mostly hidden, so a one-handed gesture while talking uses the near one
      if (beat.action === "talk" && goal.foreL > goal.foreR) {
        [goal.upperR, goal.upperL] = [goal.upperL, goal.upperR];
        [goal.foreR, goal.foreL] = [goal.foreL, goal.foreR];
      }
    }
    // a jump is a crouch, a take-off, then gravity; the flight finishes even if the next action has begun
    if (beat.action === "jump") {
      const crouch = 0.34 / agility,
        u = local % (crouch + air + 0.75),
        crouching = u < crouch;
      if (crouching) Object.assign(goal, { dip: 0.9, ...arms(-4, 16) });
      else Object.assign(goal, arms(16, 26));
      if (wasCrouching && !crouching && alt === 0 && balance === "standing") climb = takeoff;
      wasCrouching = crouching;
    } else wasCrouching = false;
    const airborne = alt > 0 || climb > 0;
    if (airborne) Object.assign(goal, { dip: 0, ...arms(112 * Math.min(1, jumpCm / 30), 24) });
    if (balance === "falling")
      Object.assign(goal, {
        upperR: 115 + 30 * Math.sin(now * 17),
        foreR: 40,
        upperL: 115 + 30 * Math.cos(now * 17),
        foreL: 40,
        liftL: 0.5,
        liftR: 0.2,
      });
    else if (balance === "down")
      Object.assign(goal, arms(3, 6), { liftL: 0.3, liftR: 0, dip: 0.1 });
    else if (balance === "rising")
      Object.assign(goal, arms(34, 50), { dip: 0.9 * Math.min(1, Math.abs(lean)) });

    const headWas = pos.head,
      swayWas = pos.sway,
      leanWas = lean;
    for (const key of Object.keys(SPRINGS) as Channel[]) {
      const [k, c] = SPRINGS[key];
      const quick = key === "waving" || key === "talking" || key === "hop" ? 1 : agility;
      vel[key] += (k * quick * quick * (goal[key] - pos[key]) - c * quick * vel[key]) * dt;
      pos[key] += vel[key] * dt;
    }
    if (airborne) {
      alt += climb * dt - (GRAVITY * dt * dt) / 2;
      climb -= GRAVITY * dt;
      if (alt <= 0) {
        // touchdown: the legs take up the speed of the fall
        vel.dip += (-climb / 40) * Math.sqrt(Math.min(1.8, heft));
        alt = climb = 0;
      }
      pos.hop = alt * 6.8;
      vel.hop = 0;
    }

    // ---- balance ---------------------------------------------------------------------------------------------------
    for (const push of forces.pushes ?? []) {
      if (Math.round(push.at / dt) === i && balance === "standing")
        spin += (Math.max(-5, Math.min(5, push.force)) * 1.7) / heft ** 0.6;
    }
    const pull = (GRAVITY / (body.heightCm * 0.55)) * Math.sin(lean);
    const gust = wind * (0.75 + 0.25 * Math.sin(now * 2.3) + 0.15 * Math.sin(now * 5.7));
    since += dt;
    if (balance === "standing") {
      spin +=
        (pull -
          60 * (0.55 + 0.45 * agility) * lean -
          9 * (0.55 + 0.45 * agility) * spin +
          gust * 2.2) *
        dt;
      lean += spin * dt;
      if (Math.abs(lean) > limit) {
        balance = "falling";
        side = Math.sign(lean);
        since = 0;
      }
    } else if (balance === "falling") {
      spin += pull * 1.8 * dt + side * 2 * dt;
      lean += spin * dt;
      if (Math.abs(lean) >= Math.PI / 2) {
        lean = side * (Math.PI / 2);
        jv += 260;
        wv += side * 200;
        hv += side * 160;
        if (Math.abs(spin) < 1.2) {
          balance = "down";
          spin = 0;
          since = 0;
        } else spin = -spin * 0.22;
      }
    } else if (balance === "down") {
      if (since > 1.3 / tempo) {
        balance = "rising";
        since = 0;
      }
    } else {
      spin += (-14 * tempo * tempo * lean - 7.5 * tempo * spin) * dt;
      lean += spin * dt;
      if (Math.abs(lean) < 0.03 && Math.abs(spin) < 0.2) {
        balance = "standing";
        since = 0;
      }
    }

    // ---- loose things react to how the body actually moved ----------------------------------------------------------
    const turn = (pos.head - headWas) / dt + ((lean - leanWas) / dt) * 20,
      slide = (pos.sway - swayWas) / dt + ((lean - leanWas) / dt) * body.heightCm * 2;
    const height = pos.hop - pos.dip * 70;
    const speed = (height - y) / dt,
      accel = Math.max(-6000, Math.min(6000, (speed - yv) / dt));
    y = height;
    yv = speed;
    hv += (-80 * (hair + gust * 16) - 6 * hv - turn * 10 - slide * 2 - speed * 0.2) * dt;
    hair += hv * dt;
    pv += (-150 * puff - 9 * pv + accel * 0.0007) * dt;
    puff += pv * dt;
    jv += (-230 * jiggle - 10 * jv + accel * 0.04) * dt;
    jiggle += jv * dt;
    wv += (-200 * wobble - 9 * wv - slide * 1.6) * dt;
    wobble += wv * dt;
    cv += (-55 * (cloth - gust * 26) - 5.5 * cv - slide * 3 - turn * 0.6) * dt;
    cloth += cv * dt;
    // exertion makes the breathing quicker for a while
    effort += (Math.abs(speed) * 0.00035 - effort * 0.35) * dt;
    breathing += dt * (1.9 + Math.min(1.5, effort) * 4);
    if (i % EVERY === 0 && saved.length === i / EVERY - 1) saved.push(snapshot());
  }

  const beat = beatAt(time);
  // blinks come at uneven moments, sometimes twice in a row
  let blink = false;
  for (let k = 0, at = 0.7 + rand(1, seed) * 1.4; at <= time; k++) {
    if (time - at < 0.12 || (rand(k + 50, seed) < 0.18 && time - at > 0.22 && time - at < 0.34))
      blink = true;
    at += 1.6 + rand(k + 2, seed) * 3.2;
  }
  // the eyes dart to a new spot and rest there
  let look = 0;
  for (let at = 0; at <= time; look++) at += 0.7 + rand(look + 90, seed) * 1.8;
  const gaze: [number, number] =
    beat.action === "think"
      ? [6, -9]
      : [(rand(look, seed + 5) - 0.5) * 9, (rand(look, seed + 9) - 0.5) * 5];
  // speech: uneven syllables with breaths between phrases
  let mouth: Frame["mouth"] = "rest";
  if (beat.action === "talk" && balance === "standing") {
    let at = beat.at + 0.2;
    for (let k = 0; at <= time && k < 6000; k++) {
      const pause = rand(k + 11, seed) < 0.13;
      mouth = pause
        ? "rest"
        : (["A", "E", "O", "MBP", "E", "A"] as const)[Math.floor(rand(k, seed + 1) * 6)];
      at += pause ? 0.34 : 0.085 + rand(k + 23, seed) * 0.09;
    }
  }
  // balancing arms, hanging arms that stay vertical as the body leans, and arms that cannot pass through a wide middle
  const tilt = (lean * 180) / Math.PI;
  if (balance === "standing") {
    const wild = Math.min(1, Math.abs(spin) * 0.7 + Math.abs(lean) / limit - 0.15);
    pos.upperR += tilt * 0.8 + Math.max(0, wild) * 45;
    pos.upperL += -tilt * 0.8 + Math.max(0, wild) * 45;
  }
  const clear = Math.max(0, (body.girth - 1) * 30);
  // Side-on the arms pass in front of and behind the body; a sharply folded arm crosses in front of it (hand to chin).
  const low = (fore: number) =>
    forces.side ? -90 : clear - 2 - 45 * Math.max(0, Math.min(1, (Math.abs(fore) - 20) / 80));
  pos.upperR = Math.max(pos.upperR, low(pos.foreR));
  pos.upperL = Math.max(pos.upperL, low(pos.foreL));
  const wave = Math.sin(time * 9.5);
  const hurt = balance === "down" && since < 0.45;
  return {
    ...pos,
    foreR: pos.foreR + pos.waving * 19 * wave,
    handR: pos.handR + pos.waving * 13 * Math.sin(time * 9.5 - 0.9),
    head:
      pos.head +
      1.1 * Math.sin(time * 0.9 + seed) +
      0.6 * Math.sin(time * 2.3) -
      (balance === "falling" ? side * 12 : 0),
    nod: pos.talking * 4 * Math.max(0, Math.sin(time * 5.3)) * Math.max(0, Math.sin(time * 1.7)),
    breath: Math.sin(breathing),
    action: beat.action,
    expression:
      balance === "falling"
        ? "surprised"
        : balance === "down"
          ? "sad"
          : (beat.expression ?? MOOD[beat.action] ?? "neutral"),
    hair: Math.max(-28, Math.min(28, hair)),
    puff: Math.max(-0.14, Math.min(0.14, puff)),
    jiggle: Math.max(-18, Math.min(18, jiggle)),
    wobble: Math.max(-16, Math.min(16, wobble)),
    cloth: Math.max(-44, Math.min(44, cloth)),
    tilt,
    balance,
    gaze,
    blink: blink || hurt,
    mouth,
  };
}
