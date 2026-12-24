// @ts-nocheck -- standalone resolver for dynamic GLB metadata; its engine data is runtime-validated by the caller.
// resolve(meta, person) -> everything the engine must set. meta = glTF `extras.human` from human.glb.
// person: { age, sex: 'male'|'female', height_cm, fat, thin, muscle, tone: 1..10, ancestry: {asian, european},
//   body: {bust, buttocks, hips, waist, shoulders, belly, pregnant}   (18+ only; -1..1 where it has two directions)
//   face: {nose_wide: 1, ...}, shape: {big_head: 1, ...}, conditions: [...], marks: ['scar', 'tattoo', ...],
//   expression, face_units, pose, hair, hair_color, brows, beard, eye_color, eye_color_right,
//   outfit: 'casual'|'smart'|'work'|'dress'|'kimono'|'robe'|'swaddle', variant: 2, shoes, accessories, aids, underlayer,
//   top: 'tshirt'|'polo'|'sweater', bottom: 'trousers'|'skirt'|'cargo'   (giving either one replaces the outfit)
//   wear: ['agbada', ...]   extra garments, including ones added with add_clothing.py
//   colors:   { top: '#c0392b', bottom: '#222222', shoes: '#000000', agbada: '#5b2a86' }
//   patterns: { top: 'ankara' }   'ankara'|'stripes'|'checks', or any image name your engine knows }
export const SKIN_TONES = ['#f6ede4', '#f3e7db', '#f7ead0', '#eadaba', '#d7bd96',
  '#a07e56', '#825c43', '#604134', '#3a312a', '#292420']; // Monk Skin Tone scale, 1..10
export const HAIR_COLORS = { black: '#16100d', brown: '#4a2f20', blonde: '#c9a45c', red: '#8c3b1e',
  grey: '#8f8b86', white: '#e4e1da', white_blonde: '#eee6c8' };
// eye textures in the file, plus friendlier names for some of them
export const EYE_COLORS = ['brown', 'brownlight', 'blue', 'lightblue', 'deepblue', 'bluegreen', 'green', 'grey', 'ice'];
const EYE_ALIAS = { dark_brown: 'brown', hazel: 'brownlight', amber: 'brownlight' };

const HEIGHT = { // typical height in metres by age: [age, male, female]
  t: [[0, .50, .49], [1, .75, .74], [3, .95, .94], [5, 1.10, 1.09], [10, 1.38, 1.38], [15, 1.68, 1.61],
    [18, 1.74, 1.63], [30, 1.76, 1.63], [65, 1.73, 1.60], [90, 1.68, 1.55], [150, 1.60, 1.48]],
};
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
function lerpTable(rows, x, col) {
  for (let i = 1; i < rows.length; i++) {
    if (x <= rows[i][0]) {
      const [a, b] = [rows[i - 1], rows[i]];
      return a[col] + (b[col] - a[col]) * (x - a[0]) / (b[0] - a[0]);
    }
  }
  return rows[rows.length - 1][col];
}

// the Monk swatches are flat reference colours; warm the light ones so lit skin does not look white
export function renderSkin(tone) {
  const k = [1, 1, 1, 1, .9, .3, 0, 0, 0, 0][tone - 1];
  const rgb = [1, 3, 5].map(i => parseInt(SKIN_TONES[tone - 1].slice(i, i + 2), 16));
  const warm = [.97, .84, .75];
  if (tone >= 9) return tone === 9 ? '#4a3a30' : '#3d2e27';   // lifted a little so features stay readable
  return '#' + rgb.map((v, i) => Math.round(v * (1 - k + k * warm[i])).toString(16).padStart(2, '0')).join('');
}

export const EXPRESSIONS = { // ARKit face units; mix your own with person.face_units
  neutral: {},
  smile: { mouthSmileLeft: .7, mouthSmileRight: .7, eyeSquintLeft: .25, eyeSquintRight: .25 },
  laugh: { mouthSmileLeft: 1, mouthSmileRight: 1, jawOpen: .3, eyeSquintLeft: .55, eyeSquintRight: .55 },
  sad: { mouthFrownLeft: .8, mouthFrownRight: .8, browInnerUp: .9 },
  angry: { browDownLeft: 1, browDownRight: 1, eyeSquintLeft: .5, eyeSquintRight: .5, mouthPressLeft: .6, mouthPressRight: .6, noseSneerLeft: .4, noseSneerRight: .4 },
  surprised: { browInnerUp: .8, browOuterUpLeft: .8, browOuterUpRight: .8, eyeWideLeft: .8, eyeWideRight: .8, jawOpen: .28 },
  cry: { eyeSquintLeft: 1, eyeSquintRight: 1, browInnerUp: 1, mouthFrownLeft: .9, mouthFrownRight: .9, jawOpen: .45 },
  sleep: { eyeBlinkLeft: 1, eyeBlinkRight: 1 },
  wink: { eyeBlinkLeft: 1, mouthSmileLeft: .7, mouthSmileRight: .5 },
  talk: { jawOpen: .2, mouthFunnel: .2 },
};

// age 0 with nothing else said means the first day of life: curled, asleep, flushed and swaddled
function dayOne(p) {
  if ((p.age ?? 25) >= .1) return p;
  return { outfit: 'swaddle', pose: 'newborn_curl', expression: 'sleep', hair: 'none', brows: 'none', flushed: true, fat: .3, tone: 6,
    ...p, face: { cheeks_full: .6, head_long: .15, ...(p.face || {}) } };
}

/** Fit a hair or clothing item to a morphed cage (Y-up positions, flat [x,y,z,...]). attr arrays are the item's _REF, _W, _OFF. */
export function fit(cage, ref, w, off, scale) {
  const s = scale.map(([a, b, den], c) => Math.abs(cage[a * 3 + c] - cage[b * 3 + c]) / den);
  const out = new Float32Array(off.length);
  for (let i = 0; i < off.length; i += 3) {
    for (let c = 0; c < 3; c++) {
      out[i + c] = w[i] * cage[ref[i] * 3 + c] + w[i + 1] * cage[ref[i + 1] * 3 + c] + w[i + 2] * cage[ref[i + 2] * 3 + c] + off[i + c] * s[c];
    }
  }
  return out;
}

const linear = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(x => (x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4));
export function resolve(meta, p = {}) {
  p = dayOne(p);
  const age = clamp(p.age ?? 25, 0, 150);
  const female = p.sex === 'female';
  const minor = age < 18;                        // separate mesh: it has no adult body shapes at all
  const key = minor ? 'child' : 'adult';
  const m = meta[key];
  const have = new Set(m.morphs);
  const w = {}, warnings = [];
  const add = (k, v) => {
    if (!v) return;
    if (!have.has(k)) { warnings.push(`no "${k}" shape for ${key}`); return; }
    w[k] = (w[k] || 0) + v;
  };
  const conditions = new Set(p.conditions || []);
  const fat = clamp(p.fat || 0, 0, 1.3), thin = clamp(p.thin || 0), muscle = clamp(p.muscle || 0, 0, 1.2);
  const asian = clamp(p.ancestry?.asian || 0), european = clamp(p.ancestry?.european || 0, 0, 1 - asian);
  let femaleW = female ? 1 : 0;

  if (minor) {
    let newborn = 0, baby = 0, teen = 0;
    if (age < 1) { newborn = 1 - age; baby = age; }
    else if (age < 10) baby = lerpTable([[1, 1], [3, .74], [5, .52], [8, .18], [10, 0]], age, 1);
    else teen = clamp((age - 10) / 5);
    add('newborn', newborn); add('baby', baby); add('teen', teen);
    femaleW = female ? (age < 1 ? .3 : age < 8 ? .6 : 1) : 0;
    add('girl', femaleW); add('girl_teen', female ? teen : 0);
    const k = age < 1 ? .3 : age < 6 ? .6 : 1;
    add('chubby', k * clamp(fat)); add('slim', k * thin);
    add('asian', asian); add('european', european);
    if (p.body && Object.keys(p.body).length) warnings.push('adult body settings are ignored under 18');
    if (p.beard) warnings.push('no beard under 18');
  } else {
    add('female', femaleW);
    const old = clamp((age - 35) / 55), ancient = clamp((age - 90) / 60);
    add('old', old); add('female_old', femaleW * old); add('ancient', ancient);
    for (const [name, v] of [['fat', fat], ['thin', thin], ['muscular', muscle], ['asian', asian], ['european', european]]) {
      add(name, v); add('female_' + name, femaleW * v);
    }
    const b = p.body || {};
    if (female) { add('bust_large', Math.max(b.bust || 0, 0)); add('bust_small', Math.max(-(b.bust || 0), 0)); }
    add('buttocks_large', Math.max(b.buttocks || 0, 0)); add('buttocks_small', Math.max(-(b.buttocks || 0), 0));
    add('hips_wide', b.hips || 0);
    add('waist_wide', Math.max(b.waist || 0, 0)); add('waist_narrow', Math.max(-(b.waist || 0), 0));
    add('shoulders_broad', b.shoulders || 0); add('belly', b.belly || 0);
    if (b.pregnant) {
      if (female && age <= 55) add('pregnant', clamp(b.pregnant));
      else warnings.push('pregnant needs an adult woman aged 18-55');
    }
    if (conditions.has('gigantism')) add('giant', 1);
  }

  if (conditions.has('achondroplasia')) add('dwarfism', 1);
  for (const c of conditions) if (c === 'hunched' || c === 'scoliosis' || c === 'bow_legs' || c === 'knock_knees' || c.startsWith('no_')) add(c, 1);
  const units = { ...(EXPRESSIONS[p.expression ?? 'neutral'] || {}), ...(p.face_units || {}) };
  for (const [k, v] of Object.entries(units)) add(k, v);
  for (const [k, v] of Object.entries(p.face || {})) add('face_' + k, v);
  for (const [k, v] of Object.entries(p.shape || {})) add(k, v);

  // height: typical for age and sex unless given; tall/short sliders first, then a uniform scale
  let target = p.height_cm ? p.height_cm / 100 : lerpTable(HEIGHT.t, age, female ? 2 : 1);
  const gigantism = !minor && conditions.has('gigantism');
  if (!p.height_cm) {
    if (gigantism) target = female ? 2.28 : 2.45;
    if (conditions.has('achondroplasia')) target = minor ? target * .74 : (female ? 1.24 : 1.31);
  }
  const natural = () => m.height + Object.entries(w).reduce((s, [k, v]) => s + v * (m.dHeight[k] || 0), 0);
  if (!minor && !gigantism && !conditions.has('achondroplasia')) {
    const diff = target - natural();
    add('tall', clamp(diff / .25)); add('short', clamp(-diff / .25));
  }
  const scale = target / natural();

  const blend = (base, deltas) => base.map((row, i) => row.map((v, c) =>
    (v + Object.entries(w).reduce((s, [k, a]) => s + a * (deltas[k]?.[i]?.[c] || 0), 0)) * scale));
  const joints = blend(m.joints, m.dJoints);


  // ---- looks ----
  const albino = conditions.has('albinism');
  const tone = albino ? 1 : p.tone ? clamp(Math.round(p.tone), 1, 10) : null;
  const race = asian >= .5 ? 'asian' : tone ? (tone <= 5 ? 'caucasian' : 'african') : european >= .5 ? 'caucasian' : 'african';
  // children use the smooth young textures with no beard shadow
  const nameFor = r => `${!minor && age >= 58 ? 'old' : 'young'}_${r}_${female || minor ? 'female' : 'male'}`;
  // a texture can only be darkened, so a lighter tone needs a lighter texture to start from
  const lum = c => .21 * c[0] + .72 * c[1] + .07 * c[2];
  const wanted = tone ? lum(linear(renderSkin(tone))) : 0;
  const choices = [race, 'asian', 'caucasian'];
  const skinTexture = nameFor(choices.find(r => lum(meta.skinMean[nameFor(r)]) >= wanted * .9) ?? 'caucasian');
  const mean = meta.skinMean[skinTexture];
  let skinFactor = tone ? linear(renderSkin(tone)).map((v, i) => v / mean[i]) : [1, 1, 1];
  const top = Math.max(...skinFactor);
  if (top > 1) skinFactor = skinFactor.map(v => v / top);   // keep the hue when the swatch is lighter than the texture
  if (p.flushed) skinFactor = [skinFactor[0], skinFactor[1] * .8, skinFactor[2] * .82];

  const hair = p.hair ?? (age < 1.5 ? 'none' : female ? (minor ? 'ponytail' : 'bob') : 'short');
  const colour = albino ? 'white_blonde' : p.hair_color ?? (age >= 72 ? 'white' : age >= 55 ? 'grey' : 'black');
  const hairColor = HAIR_COLORS[colour] ?? colour;
  const marks = [...(p.marks || []), ...(conditions.has('vitiligo') ? ['vitiligo'] : [])];
  const beard = !minor && p.beard ? p.beard : null;
  const overlays = [...marks.map(m => ({ name: 'overlay_' + m, color: null })),
    ...(beard ? [{ name: 'overlay_' + beard, color: hairColor }] : [])];

  const outfit = p.outfit === 'swaddle' ? 'swaddle' : minor && !['casual', 'robe', 'dress'].includes(p.outfit) ? 'casual' : p.outfit ?? 'casual';
  const second = p.variant === 2;
  const clothes = { casual: female ? (second ? 'casual_f2' : 'casual_f') : (second ? 'casual_m2' : 'casual_m'),
    smart: female ? 'smart_f' : 'smart_m', work: 'work', dress: 'dress', kimono: 'kimono', robe: 'robe' }[outfit];
  const items = ['eyes', age < .1 ? 'lashes' : female ? 'lashes_long' : 'lashes'];
  if (age >= 1) items.push('teeth_upper', 'teeth_lower', 'tongue');   // newborns have none yet
  if (p.brows !== 'none') items.push(p.brows ?? (female || minor ? 'brows' : 'brows_thick'));
  if (hair !== 'none') items.push(hair);
  const slots = {};                       // friendly slot name -> item, used by colors and patterns
  if (clothes && (p.top || p.bottom)) {
    const pickFrom = (v, list, fallback, what) => {
      if (!v || list.includes(v)) return v || fallback;
      warnings.push(`unknown ${what} "${v}"`);
      return fallback;
    };
    slots.top = 'top_' + pickFrom(p.top, ['tshirt', 'polo', 'sweater'], 'tshirt', 'top');
    slots.bottom = 'bottom_' + pickFrom(p.bottom, ['trousers', 'skirt', 'cargo'], 'trousers', 'bottom');
    items.push(slots.top, slots.bottom);
  } else if (clothes) { slots.outfit = clothes; items.push(clothes); }
  for (const name of p.wear || []) {
    const info = meta.items[name];
    if (info && minor && !info.allAges) warnings.push(`"${name}" is only offered to adults`);
    else items.push(name);
  }
  if (clothes && age >= 1) items.push(slots.shoes = p.shoes ?? (outfit === 'smart' ? (female ? 'flats' : 'boots') : outfit === 'dress' || outfit === 'kimono' ? 'flats' : 'shoes'));
  for (const a of p.accessories || []) {
    if (a === 'earrings' && minor) warnings.push('no earrings under 18'); else items.push(a);
  }
  const extras = outfit === 'swaddle' ? ['swaddle', 'knit_cap'] : [];
  const aids = minor ? [] : p.aids || [];
  if (aids.includes('wheelchair')) extras.push('wheelchair_frame', 'wheelchair_tyres', 'wheelchair_seat');
  if (aids.includes('crutches')) extras.push('crutches', 'crutch_grips');
  if (aids.includes('cane')) extras.push('white_cane', 'cane_grip');
  // never hand the engine a name that is not in the file
  const known = (name, list, fallback, what) => {
    if (list.includes(name)) return name;
    warnings.push(`unknown ${what} "${name}"`);
    return fallback;
  };
  const eyeName = (c, fallback) => known(EYE_ALIAS[c] ?? c, EYE_COLORS, fallback, 'eye colour');
  const eye = albino ? 'ice' : eyeName(p.eye_color ?? 'brown', 'brown');
  const eyeRight = p.eye_color_right ? eyeName(p.eye_color_right, eye) : eye;
  const usable = items.filter(i => known(i, Object.keys(meta.items), null, 'item'));
  const marked = overlays.filter(o => known(o.name, Object.keys(meta.textures), null, 'mark'));
  const pose = known(p.pose ?? (aids.includes('wheelchair') ? 'sit' : 'stand'), meta.animations, 'stand', 'pose');
  // recolour or re-pattern any garment: by slot (top, bottom, outfit, shoes) or by item name
  const perItem = (given, check) => Object.fromEntries(Object.entries(given || {}).flatMap(([name, v]) => {
    const item = slots[name] ?? name;
    if (!usable.includes(item)) { warnings.push(`nothing called "${name}" is being worn`); return []; }
    return check(v) ? [[item, v]] : [];
  }));
  const tints = perItem(p.colors, v => /^#[0-9a-f]{6}$/i.test(v) || !warnings.push(`colour "${v}" must look like #aa3355`));
  const patterns = perItem(p.patterns, v => typeof v === 'string');
  return {
    tints, patterns,
    mesh: key, morphs: w, scale, height: target, joints, animation: `${key}:${pose}`, pose,
    skinTexture, skinFactor, overlays: marked, items: usable, extras, hairColor,
    eyeTexture: ['eye_' + eye, 'eye_' + eyeRight],
    underlayer: p.underlayer ?? '#404856', warnings,
  };
}

// ---- hands on a pregnant bump, fitted to this person ----
const V3 = {
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  mul: (a, k) => [a[0] * k, a[1] * k, a[2] * k], dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len: a => Math.hypot(...a), unit: a => V3.mul(a, 1 / (Math.hypot(...a) || 1)),
};
const mm = (A, B) => A.map(r => [0, 1, 2].map(j => r[0] * B[0][j] + r[1] * B[1][j] + r[2] * B[2][j]));
const tr = A => [0, 1, 2].map(i => [A[0][i], A[1][i], A[2][i]]);
function align(a, b) {                       // smallest rotation taking direction a to direction b
  a = V3.unit(a); b = V3.unit(b);
  const v = V3.cross(a, b), c = V3.dot(a, b);
  const K = [[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]], K2 = mm(K, K);
  return K.map((r, i) => r.map((x, j) => (i === j ? 1 : 0) + x + K2[i][j] / (1 + c)));
}
function frame(f, n) {
  const e1 = V3.unit(f), e2 = V3.unit(V3.sub(n, V3.mul(e1, V3.dot(n, e1)))), e3 = V3.cross(e1, e2);
  return [0, 1, 2].map(i => [e1[i], e2[i], e3[i]]);
}
function quat(m) {                           // rotation matrix -> [x, y, z, w]
  const t = m[0][0] + m[1][1] + m[2][2];
  if (t > 0) { const s = Math.sqrt(t + 1) * 2; return [(m[2][1] - m[1][2]) / s, (m[0][2] - m[2][0]) / s, (m[1][0] - m[0][1]) / s, s / 4]; }
  const i = [0, 1, 2].reduce((a, b) => (m[b][b] > m[a][a] ? b : a), 0), j = (i + 1) % 3, k = (i + 2) % 3;
  const s = Math.sqrt(Math.max(1 + m[i][i] - m[j][j] - m[k][k], 1e-12)) * 2, q = [0, 0, 0, 0];
  q[i] = s / 4; q[j] = (m[j][i] + m[i][j]) / s; q[k] = (m[k][i] + m[i][k]) / s; q[3] = (m[k][j] - m[j][k]) / s;
  return q;
}

/** points: flat [x,y,z,...] of the baked, scaled body and top before posing. s: the result of resolve().
 *  Returns { boneName: [x,y,z,w] } local rotations; leave every other bone as in the 'stand' clip. */
export function holdBelly(meta, s, points) {
  const id = n => meta.bones.findIndex(b => b.endsWith(':' + n)), J = n => s.joints[id(n)], k = s.scale;
  const front = (x, y) => {
    for (let r = .03 * k; r < .5; r *= 1.5) {
      let z = -Infinity;
      for (let i = 0; i < points.length; i += 3) if (Math.abs(points[i] - x) < r && Math.abs(points[i + 1] - y) < r) z = Math.max(z, points[i + 2]);
      if (z > -Infinity) return z;
    }
    return 0;
  };
  const hy = J('Hips')[1];
  let by = hy, bz = -Infinity;
  for (let i = 0; i < points.length; i += 3) {
    if (Math.abs(points[i]) < .05 * k && points[i + 1] > hy - .02 * k && points[i + 1] < hy + .26 * k && points[i + 2] > bz) { bz = points[i + 2]; by = points[i + 1]; }
  }
  const out = {};
  for (const [side, sg, dy, palm] of [['Left', 1, .085, [0, -.35, -.94]], ['Right', -1, -.105, [0, .55, -.83]]]) {
    const S = J(side + 'Arm'), y = by + dy * k;
    const T = [sg * .175 * k, y, front(sg * .14 * k, y) + .012 * k];
    const dir = V3.sub([sg * .075 * k, y - dy * .15 * k, front(sg * .075 * k, y) + .03 * k], T);
    const upper = V3.sub(J(side + 'ForeArm'), S), fore = V3.sub(J(side + 'Hand'), J(side + 'ForeArm'));
    const la = V3.len(upper), lb = V3.len(fore);
    const d = Math.min(V3.len(V3.sub(T, S)), la + lb - 1e-3), u = V3.unit(V3.sub(T, S));
    const ca = clamp((la * la + d * d - lb * lb) / (2 * la * d), -1, 1);
    const pole = [sg * .7, -.15, -.8], pv = V3.unit(V3.sub(pole, V3.mul(u, V3.dot(pole, u))));
    const elbow = V3.add(S, V3.mul(V3.add(V3.mul(u, ca), V3.mul(pv, Math.sqrt(1 - ca * ca))), la));
    const Wa = align(upper, V3.sub(elbow, S)), Wf = align(fore, V3.sub(V3.add(S, V3.mul(u, d)), elbow));
    const R = mm(frame(dir, palm), tr(frame(V3.sub(J(side + 'HandMiddle1'), J(side + 'Hand')), [-.72 * sg, -.69, 0])));
    out[`mixamorig:${side}Arm`] = quat(Wa);
    out[`mixamorig:${side}ForeArm`] = quat(mm(tr(Wa), Wf));
    out[`mixamorig:${side}Hand`] = quat(mm(tr(Wf), R));
    for (const f of ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky']) for (const n of [1, 2, 3]) out[`mixamorig:${side}Hand${f}${n}`] = [0, 0, 0, 1];
  }
  return out;
}

// command line: node resolve.mjs human.glb people.json
if (typeof process !== 'undefined' && process.argv[1]?.endsWith('resolve.mjs')) {
  const fs = await import('node:fs');
  const glb = fs.readFileSync(process.argv[2]);
  const gltf = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString());
  const people = JSON.parse(fs.readFileSync(process.argv[3]));
  console.log(JSON.stringify(people.map(p => resolve(gltf.extras.human, p))));
}