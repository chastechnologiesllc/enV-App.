import test from "node:test";
import assert from "node:assert/strict";
import { LOOK_PRESETS } from "./constants.ts";
import { BUILDER_TYPES } from "./registry.ts";
import { CAMERA_WORDS, COLOURS, FORMAT_SIZES, FORMAT_WORDS, IGNORED_WORDS, LOOK_WORDS, MAX_COUNT, NOUNS, NUMBER_WORDS, PLACES, SIZE_WORDS, SKY_WORDS, VERBS, WEATHER_WORDS, nounIndex, pluralsOf, verbForms, verbIndex } from "./director-lexicon.ts";

test("every noun is a type the renderer knows, with a usable size, colour and id", () => {
  const ids = new Set<string>();
  for (const n of NOUNS) {
    assert.ok(BUILDER_TYPES.includes(n.type), `${n.id}: "${n.type}" is not a built-in type`);
    assert.ok(!ids.has(n.id), `duplicate id ${n.id}`);
    ids.add(n.id);
    assert.match(n.id, /^[a-z]+$/, n.id);
    assert.ok(n.words.length > 0, n.id);
    if (n.colour) assert.match(n.colour, /^#[0-9a-f]{6}$/, n.id);
    if (n.size) assert.ok(n.size.every((v) => v > 0 && v < 100), n.id);
    if (n.role === "standin") assert.ok(n.note && n.note.includes(`"${n.id}"`), `${n.id} needs a stand-in note that names it`);
    if (n.role === "actor") assert.ok((n.height ?? 0) > 0.5 && (n.height ?? 0) <= 40, n.id); // "a giant" is a person of 5.5 m; 40 m is the tallest a body can be set to
  }
});

test("no word names two different things", () => {
  const seen = new Map<string, string>();
  for (const n of NOUNS) {
    for (const w of [...n.words, ...pluralsOf(n)]) {
      const owner = seen.get(w);
      assert.ok(owner === undefined || owner === n.id, `"${w}" is both ${owner} and ${n.id}`);
      seen.set(w, n.id);
    }
  }
});

test("a noun word is never also a helper word, a verb or a colour (so a sentence is read one way)", () => {
  const verbs = verbIndex();
  for (const n of NOUNS) {
    for (const w of n.words) {
      assert.ok(!IGNORED_WORDS.has(w), `${w} is a helper word`);
      assert.ok(!Object.prototype.hasOwnProperty.call(COLOURS, w), `${w} is a colour`);
      assert.ok(!verbs.has(w), `${w} is also a verb (${verbs.get(w)?.behaviour})`);
    }
  }
});

test("the noun index finds singular and plural forms, longest phrases first", () => {
  const { map, phrases } = nounIndex();
  assert.equal(map.get("dog")?.entry.id, "dog");
  assert.equal(map.get("dog")?.plural, false);
  assert.equal(map.get("dogs")?.plural, true);
  assert.equal(map.get("children")?.entry.id, "child");
  assert.equal(map.get("bushes")?.entry.id, "bush");
  assert.equal(map.get("christmas tree")?.entry.id, "pine");
  assert.ok(phrases.indexOf("christmas tree") < phrases.indexOf("tree"));
});

test("looks, skies, weather, formats and cameras are named once each", () => {
  const owner = new Map<string, string>();
  for (const groups of [LOOK_WORDS, SKY_WORDS, WEATHER_WORDS, FORMAT_WORDS, CAMERA_WORDS] as Array<Record<string, readonly string[]>>) {
    for (const [key, words] of Object.entries(groups)) {
      for (const w of words) {
        const was = owner.get(w);
        assert.ok(was === undefined || was === key, `"${w}" means both ${was} and ${key}`);
        owner.set(w, key);
      }
    }
  }
  assert.deepEqual(Object.keys(LOOK_WORDS).sort(), [...LOOK_PRESETS].sort());
  for (const f of Object.keys(FORMAT_WORDS)) assert.ok(f in FORMAT_SIZES);
  for (const s of Object.values(FORMAT_SIZES)) assert.ok(s.width <= 4096 && s.height <= 4096 && s.width % 2 === 0 && s.height % 2 === 0);
});

test("places are dressed with real nouns, and every colour, size and number is sane", () => {
  const ids = new Set(NOUNS.map((n) => n.id));
  for (const p of PLACES) {
    assert.ok(p.words.length > 0);
    for (const [noun, count] of p.dressing) {
      assert.ok(ids.has(noun), `${p.words[0]} is dressed with unknown "${noun}"`);
      assert.ok(count >= 1 && count <= 12);
    }
  }
  for (const hex of Object.values(COLOURS)) assert.match(hex, /^#[0-9a-f]{6}$/);
  for (const v of Object.values(SIZE_WORDS)) assert.ok(v >= 0.3 && v <= 4);
  for (const v of Object.values(NUMBER_WORDS)) assert.ok(v >= 1 && v <= MAX_COUNT);
});

test("verbs: every form maps to one behaviour, spelling changes are handled, relational verbs are marked", () => {
  const forms = verbForms({ behaviour: "run", bases: ["run", "race"], irregular: ["ran"] });
  for (const f of ["run", "runs", "running", "ran", "race", "races", "racing", "raced"]) assert.ok(forms.includes(f), f);
  assert.ok(verbForms({ behaviour: "fall", bases: ["drop"] }).includes("dropped"));
  assert.ok(verbForms({ behaviour: "fall", bases: ["fall"], irregular: ["fell"] }).includes("falling"));
  const index = verbIndex();
  assert.equal(index.get("chasing")?.behaviour, "chase");
  assert.equal(index.get("kicks")?.behaviour, "throw");
  assert.equal(index.get("fell")?.behaviour, "fall");
  assert.ok(VERBS.find((v) => v.behaviour === "chase")?.relational);
  assert.ok(VERBS.find((v) => v.behaviour === "throw")?.relational);
  const behaviours = VERBS.map((v) => v.behaviour);
  assert.equal(new Set(behaviours).size, behaviours.length, "each behaviour is listed once");
});
