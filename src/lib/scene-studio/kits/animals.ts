/**
 * One door for every animal kit. A small AI model writes loose words; this picks the kit, variant, coat, pose and look,
 * and says plainly when something is not built yet instead of drawing a different animal.
 *
 *   { "animal": "puppy" }   { "animal": "lioness", "look": "ink" }   { "animal": "horse", "coat": "black", "pose": "walk", "step": 0.25 }
 */
import { renderBird, type BirdShape } from "./bird.ts";
import { BIRDS } from "./birds.ts";
import { SWIMMERS } from "./fishes.ts";
import { renderSwimmer, type SwimShape } from "./swimmer.ts";
import { renderCat, resolveCat } from "./cat.ts";
import { catalogue } from "./catalogue.ts";
import { LOOKS } from "./kit-render.ts";
import type { Look, Picture, RenderOptions } from "./kit-render.ts";
import { renderAnimalShape, type AnimalShape } from "./quadruped.ts";
import { SPECIES } from "./species.ts";

type Variant = AnimalShape["variant"];
interface Word {
  species: string;
  variant?: Variant;
  form?: string;
  coat?: string;
}

/** Everyday names that mean a species, sometimes with a variant or breed. */
const NAMES: Record<string, Word> = {
  puppy: { species: "dog", variant: "young" },
  "german shepherd": { species: "dog", form: "shepherd" },
  shepherd: { species: "dog", form: "shepherd" },
  husky: { species: "dog", form: "husky" },
  basenji: { species: "dog", form: "basenji" },
  africanis: { species: "dog", form: "africanis" },
  "african dog": { species: "dog", form: "africanis" },
  dalmatian: { species: "dog", form: "dalmatian" },
  bulldog: { species: "dog", form: "bulldog" },
  lioness: { species: "lion", variant: "female" },
  tigress: { species: "tiger", variant: "female" },
  wolf: { species: "wolf" },
  "wild dog": { species: "african-wild-dog" },
  hyena: { species: "spotted-hyena" },
  bear: { species: "brown-bear" },
  "polar bear": { species: "brown-bear", form: "polar" },
  panda: { species: "giant-panda" },
  bunny: { species: "rabbit" },
  mare: { species: "horse", variant: "female" },
  stallion: { species: "horse" },
  foal: { species: "horse", variant: "young" },
  bull: { species: "cow" },
  calf: { species: "cow", variant: "young" },
  ankole: { species: "cow", form: "ankole" },
  lamb: { species: "sheep", variant: "young" },
  ram: { species: "sheep" },
  ewe: { species: "sheep", variant: "female" },
  piglet: { species: "pig", variant: "young" },
  fawn: { species: "deer", variant: "young" },
  stag: { species: "deer" },
  doe: { species: "deer", variant: "female" },
  rhinoceros: { species: "rhino" },
  hippopotamus: { species: "hippo" },
  "african elephant": { species: "elephant" },
  "asian elephant": { species: "elephant", form: "asian" },
  dromedary: { species: "camel" },
  whale: { species: "blue-whale" },
  "killer whale": { species: "orca" },
  "great white shark": { species: "shark" },
  "great white": { species: "shark" },
  hammerhead: { species: "hammerhead-shark" },
  puffer: { species: "pufferfish" },
  "black panther": { species: "leopard", coat: "black" },
  antelope: { species: "impala" },
  buffalo: { species: "african-buffalo" },
  wapiti: { species: "elk" },
  gemsbok: { species: "oryx" },
  gull: { species: "seagull" },
  budgerigar: { species: "budgie" },
  peregrine: { species: "falcon" },
  weaver: { species: "weaver-bird" },
  "crowned crane": { species: "crane" },
  // birds ("chicken" alone means a hen)
  chicken: { species: "chicken", variant: "female" },
  hen: { species: "chicken", variant: "female" },
  rooster: { species: "chicken", variant: "male" },
  cock: { species: "chicken", variant: "male" },
  chick: { species: "chicken", variant: "young" },
  mallard: { species: "duck", coat: "mallard" },
  duckling: { species: "duck", variant: "young" },
  gosling: { species: "goose", variant: "young" },
  cygnet: { species: "swan", variant: "young" },
  "pied crow": { species: "crow" },
  "african grey": { species: "parrot" },
  "barn owl": { species: "owl" },
  "bald eagle": { species: "eagle" },
  "fish eagle": { species: "eagle", coat: "african-fish-eagle" },
  "cattle egret": { species: "egret" },
  peahen: { species: "peacock", variant: "female" },
};
const CATS: Record<string, string | undefined> = {
  cat: undefined,
  kitten: "kitten",
  "tom cat": "male",
  "african wildcat": "african-wildcat",
  wildcat: "african-wildcat",
};
const VARIANTS: Record<string, Variant> = {
  male: "male",
  adult: "male",
  female: "female",
  young: "young",
  baby: "young",
  puppy: "young",
  cub: "young",
  calf: "young",
  foal: "young",
  kid: "young",
  lamb: "young",
  piglet: "young",
  fawn: "young",
  pup: "young",
  kit: "young",
  joey: "young",
  cria: "young",
  hoglet: "young",
  puggle: "young",
  porcupette: "young",
  poult: "young",
  keet: "young",
  peachick: "young",
  owlet: "young",
  eaglet: "young",
  squab: "young",
  puffling: "young",
  fry: "young",
  elver: "young",
  giant: "giant",
  huge: "giant",
  big: "giant",
};
const TURNS: Record<string, number> = {
  right: 0,
  side: 0,
  front: 90,
  left: 180,
  back: 270,
  "three-quarter": 40,
};

export type AnimalRequest =
  | { kit: "cat"; input: Record<string, unknown> }
  | { kit: "four-legged"; shape: AnimalShape; look: Look; turn: number }
  | { kit: "bird"; shape: BirdShape; look: Look; turn: number }
  | { kit: "swimmer"; shape: SwimShape; look: Look; turn: number };

export function resolveAnimal(input: Record<string, unknown>): {
  request?: AnimalRequest;
  notes: string[];
} {
  const notes: string[] = [];
  const word = (key: string) =>
    input[key] === undefined ? "" : String(input[key]).trim().toLowerCase().replace(/[_-]+/g, " ");
  const animal = word("animal");
  if (animal in CATS) {
    const variant =
      CATS[animal] ?? (word("variant") === "african" ? "african-wildcat" : input.variant);
    const rest = { ...input, ...(variant === undefined ? {} : { variant }) };
    return { request: { kit: "cat", input: rest }, notes: resolveCat(rest).notes };
  }

  const dashed = animal.replace(/ /g, "-");
  const named: Word | undefined =
    NAMES[animal] ??
    (dashed in SPECIES || dashed in BIRDS || dashed in SWIMMERS ? { species: dashed } : undefined);
  if (!named) {
    const listed = catalogue().find((entry) => entry.name === animal);
    notes.push(
      listed
        ? `"${animal}" is on the list (${listed.plan}) but has no kit yet.`
        : `Unknown animal "${animal}".`,
    );
    return { notes };
  }

  // the look and the angle mean the same for every kit
  const lookWord = word("look");
  const looks: Record<string, Look> = {
    "2.5d": "realistic",
    "2d": "flat",
    cartoon: "flat",
    "1d": "line",
    outline: "line",
    sketch: "pencil",
  };
  const look: Look = LOOKS.find((l) => l === lookWord) ?? looks[lookWord] ?? "realistic";
  if (lookWord && look === "realistic" && !["realistic", "2.5d"].includes(lookWord))
    notes.push(`Unknown look "${lookWord}", used realistic.`);
  const rawTurn = input.turn;
  // fish and whales show best nearly side-on, or from the angle their own entry asks for
  const swimmer = SWIMMERS[named.species];
  const usual = swimmer ? (swimmer.view?.[0] ?? 15) : 40;
  let turn =
    rawTurn === undefined ? usual : (TURNS[word("turn").replace(/ /g, "-")] ?? Number(rawTurn));
  if (!Number.isFinite(turn)) {
    notes.push(`Unknown turn "${String(rawTurn)}", used ${usual}.`);
    turn = usual;
  }
  turn = ((turn % 360) + 360) % 360;
  const phase = Number(input.step ?? 0);
  const beat = Number.isFinite(phase) ? ((phase % 1) + 1) % 1 : 0;
  const asked = word("variant");
  const poseWord = word("pose");

  const species = SPECIES[named.species];
  const bird = BIRDS[named.species];
  const label = (species ?? bird ?? swimmer).name;
  let { variant, form } = named;
  if (asked) {
    const breed =
      asked === "african" && named.species === "dog" ? "africanis" : asked.replace(/ /g, "-");
    if (species?.forms?.[breed]) form = breed;
    else if (VARIANTS[asked]) variant = VARIANTS[asked];
    else
      notes.push(
        `Unknown variant "${asked}" for ${label}. Choose: male, female, young, giant${species?.forms ? `, ${Object.keys(species.forms).join(", ")}` : ""}.`,
      );
  }

  const coats: Record<string, unknown> =
    (bird ?? swimmer)
      ? { ...(bird ?? swimmer).coats }
      : { ...species.coats, ...(form ? species.forms?.[form]?.coats : undefined) };
  let coat: string | undefined = word("coat").replace(/ /g, "-") || named.coat;
  if (coat && !coats[coat]) {
    notes.push(
      `Unknown coat "${coat}" for ${label}. Choose: ${Object.keys(coats).join(", ") || "only the natural coat"}.`,
    );
    coat = undefined;
  }

  // a female mallard is brown, not green-headed
  if (coat === "mallard" && variant === "female") coat = "mallard-hen";
  if (swimmer) {
    const moving = ["swim", "swimming", "walk", "walking"].includes(poseWord);
    if (poseWord && !moving && !["stand", "standing"].includes(poseWord))
      notes.push(`${label} can only swim or hold still, held still.`);
    const shape: SwimShape = {
      species: named.species,
      variant: variant ?? "male",
      coat,
      pose: moving ? "swim" : "stand",
      step: beat,
    };
    return { request: { kit: "swimmer", shape, look, turn }, notes };
  }
  let pose: BirdShape["pose"] = "stand";
  if (["walk", "walking"].includes(poseWord)) pose = "walk";
  else if (["fly", "flying"].includes(poseWord)) pose = "fly";
  else if (poseWord && !["stand", "standing"].includes(poseWord))
    notes.push(`Unknown pose "${poseWord}" for ${label}, used stand.`);

  if (bird) {
    if (pose === "fly" && (bird.flightless || variant === "young")) {
      notes.push(
        `${variant === "young" ? `A young ${label}` : `The ${label}`} cannot fly, used stand.`,
      );
      pose = "stand";
    }
    const shape: BirdShape = {
      species: named.species,
      variant: variant ?? "male",
      coat,
      pose,
      step: beat,
    };
    return { request: { kit: "bird", shape, look, turn }, notes };
  }
  if (pose === "fly") {
    notes.push(`${label} cannot fly, used stand.`);
    pose = "stand";
  }
  const shape: AnimalShape = {
    species: named.species,
    variant: variant ?? "male",
    form,
    coat,
    pose: pose === "walk" ? "walk" : "stand",
    step: beat,
  };
  return { request: { kit: "four-legged", shape, look, turn }, notes };
}

export function renderAnimal(
  input: Record<string, unknown>,
  size: Omit<RenderOptions, "look" | "turn">,
): Picture & { notes: string[] } {
  const { request, notes } = resolveAnimal(input);
  if (!request) throw new Error(notes.join(" "));
  const picture =
    request.kit === "cat"
      ? renderCat(request.input, size)
      : request.kit === "swimmer"
        ? renderSwimmer(request.shape, request.look, request.turn, size)
        : request.kit === "bird"
          ? renderBird(request.shape, request.look, request.turn, size)
          : renderAnimalShape(request.shape, request.look, request.turn, size);
  return { ...picture, notes };
}
