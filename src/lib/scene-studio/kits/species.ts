/**
 * Four-legged animals as data. Every number is a proportion on a body whose back is 25 units high at the shoulder;
 * "cm" (adult male shoulder height) turns it into a real size. Sizes are typical published figures.
 */
import type { Vec3 } from "./kit-render.ts";
import { more } from "./species-more.ts";

export type Foot = "paw" | "hoof" | "column";
export type EarType = "point" | "round" | "flop" | "long" | "leaf" | "fan";
export type TailType =
  "long" | "bushy" | "tuft" | "hair" | "short" | "curl" | "puff" | "flat" | "up" | "none";
export type Pattern =
  | "plain"
  | "stripes"
  | "spots"
  | "rosettes"
  | "patches"
  | "blotches"
  | "speckles"
  | "painted"
  | "panda"
  | "saddle"
  | "points"
  | "mask"
  | "dorsal"
  | "cape"
  | "badger"
  | "flank"
  | "thin-stripes"
  | "rear-stripes"
  | "lengthwise"
  | "scales"
  | "bands"
  | "red-panda";
export type Extra =
  | "lion-mane"
  | "horse-mane"
  | "cow-horns"
  | "goat-horns"
  | "antlers"
  | "nose-horns"
  | "ossicones"
  | "trunk"
  | "tusks"
  | "hump"
  | "wool"
  | "whiskers"
  | "beard"
  | "straight-horns"
  | "lyre-horns"
  | "spiral-horns"
  | "wide-horns"
  | "curl-horns"
  | "palm-antlers"
  | "upper-tusks"
  | "warts"
  | "quills"
  | "two-humps"
  | "snout";

export interface Coat {
  base: Vec3;
  belly?: Vec3;
  mark?: Vec3;
  muzzle?: Vec3;
  legs?: Vec3;
  mane?: Vec3;
  pattern?: Pattern;
  tears?: boolean;
}

export interface Species {
  name: string;
  scientific: string;
  family: string;
  cm: number;
  /** What its young is called. */
  young: string;
  /** leg spacing, chest radius, waist radius, rump radius, width (side to side) */
  body: [number, number, number, number, number];
  /** Rump height compared with the shoulder. */
  slope?: number;
  /** Height of the back in the same units; lower than 25 for short-legged animals. */
  stance?: number;
  /** top radius, bottom radius, kind of foot */
  legs: [number, number, Foot];
  /** length, angle above level, base radius, top radius */
  neck: [number, number, number, number];
  /** How far the middle of the neck dips (camels). */
  sag?: number;
  /** skull radius, muzzle length, muzzle radius, muzzle drop */
  head: [number, number, number, number];
  eye: [number, Vec3, "slit" | "round" | "bar" | "dark", "front" | "side"];
  nose: "cat" | "dog" | "grazer" | "disc" | "bill" | "none";
  ears: [EarType, number];
  tail: [TailType, number, number];
  /** Hair length in the same units. */
  fur: number;
  extras?: Extra[];
  /** Horn, antler or tusk size. */
  horn?: number;
  /** Females of this kind grow no horns. */
  femaleHornless?: boolean;
  coat: Coat;
  coats?: Record<string, Coat>;
  /** Named breeds or kinds: only what differs. */
  forms?: Record<string, Partial<Species>>;
}

const BROWN_EYE: Vec3 = [112, 68, 34];
const DARK_EYE: Vec3 = [62, 40, 26];
const AMBER: Vec3 = [204, 140, 40];

const CORE: Record<string, Species> = {
  dog: {
    name: "Dog",
    scientific: "Canis familiaris",
    family: "Canidae",
    cm: 57,
    young: "puppy",
    body: [19, 6.6, 5.2, 5.8, 0.86],
    legs: [2.9, 1.55, "paw"],
    neck: [6.5, 48, 4.6, 3.5],
    head: [4.5, 3.9, 2.2, 0.9],
    eye: [0.8, BROWN_EYE, "round", "front"],
    nose: "dog",
    ears: ["flop", 5.6],
    tail: ["long", 13, 1.5],
    fur: 0.8,
    coat: { base: [204, 154, 90], belly: [232, 202, 152] },
    coats: {
      golden: { base: [204, 154, 90], belly: [232, 202, 152] },
      black: { base: [42, 38, 38], belly: [56, 50, 48] },
      chocolate: { base: [104, 66, 44], belly: [128, 86, 60] },
    },
    forms: {
      shepherd: {
        cm: 62,
        ears: ["point", 6],
        tail: ["bushy", 15, 2],
        fur: 1.3,
        coat: {
          base: [186, 130, 70],
          belly: [212, 176, 122],
          mark: [38, 30, 26],
          pattern: "saddle",
        },
      },
      husky: {
        cm: 56,
        ears: ["point", 5],
        tail: ["curl", 13, 2.2],
        fur: 1.5,
        eye: [0.8, [126, 180, 224], "round", "front"],
        coat: {
          base: [106, 108, 116],
          belly: [240, 238, 234],
          mark: [44, 44, 50],
          muzzle: [240, 238, 234],
          legs: [236, 233, 228],
          pattern: "saddle",
        },
      },
      basenji: {
        cm: 43,
        body: [18, 6.2, 4.6, 5.4, 0.8],
        ears: ["point", 6.6],
        tail: ["curl", 10, 1.3],
        fur: 0.35,
        coat: {
          base: [178, 92, 42],
          belly: [242, 236, 226],
          muzzle: [236, 226, 212],
          legs: [240, 234, 224],
        },
      },
      africanis: {
        cm: 52,
        body: [19, 6.4, 4.6, 5.4, 0.8],
        ears: ["point", 5.4],
        tail: ["curl", 12, 1.2],
        fur: 0.4,
        coat: { base: [190, 138, 82], belly: [234, 214, 180] },
      },
      dalmatian: {
        cm: 58,
        fur: 0.4,
        coat: { base: [238, 235, 228], mark: [36, 32, 34], pattern: "speckles" },
      },
      bulldog: {
        cm: 38,
        body: [16, 8.2, 6.4, 6.2, 1.05],
        legs: [3.8, 2.3, "paw"],
        neck: [3.5, 35, 6, 4.8],
        head: [6, 1.6, 3.2, 0.6],
        ears: ["flop", 3.6],
        tail: ["short", 3, 1.2],
        fur: 0.4,
        coat: {
          base: [232, 214, 190],
          belly: [244, 236, 224],
          mark: [170, 104, 58],
          pattern: "blotches",
        },
      },
    },
  },
  lion: {
    name: "Lion",
    scientific: "Panthera leo",
    family: "Felidae",
    cm: 120,
    young: "cub",
    body: [21, 7.6, 6.2, 6.6, 0.92],
    legs: [3.9, 2.4, "paw"],
    neck: [6, 36, 5.6, 4.5],
    head: [5.2, 2.6, 2.7, 0.7],
    eye: [0.86, AMBER, "round", "front"],
    nose: "cat",
    ears: ["round", 3.4],
    tail: ["tuft", 19, 1.15],
    fur: 0.5,
    extras: ["lion-mane", "whiskers"],
    coat: {
      base: [198, 152, 96],
      belly: [230, 204, 158],
      muzzle: [232, 214, 180],
      mane: [118, 72, 36],
    },
    coats: { white: { base: [232, 222, 198], belly: [244, 238, 222], mane: [214, 198, 162] } },
  },
  tiger: {
    name: "Tiger",
    scientific: "Panthera tigris",
    family: "Felidae",
    cm: 100,
    young: "cub",
    body: [22, 7.6, 6.2, 6.8, 0.92],
    legs: [3.8, 2.3, "paw"],
    neck: [6, 34, 5.6, 4.6],
    head: [5.4, 2.4, 2.8, 0.6],
    eye: [0.72, AMBER, "round", "front"],
    nose: "cat",
    ears: ["round", 3.4],
    tail: ["long", 21, 1.7],
    fur: 0.8,
    extras: ["whiskers"],
    coat: {
      base: [220, 124, 38],
      belly: [242, 234, 218],
      mark: [30, 20, 16],
      muzzle: [242, 236, 224],
      pattern: "stripes",
    },
    coats: {
      white: {
        base: [236, 232, 222],
        belly: [246, 244, 238],
        mark: [50, 40, 38],
        pattern: "stripes",
      },
    },
  },
  leopard: {
    name: "Leopard",
    scientific: "Panthera pardus",
    family: "Felidae",
    cm: 65,
    young: "cub",
    body: [22, 6.8, 5.6, 6.2, 0.88],
    legs: [3.5, 2.1, "paw"],
    neck: [6.5, 38, 4.8, 3.9],
    head: [4.8, 2.2, 2.4, 0.6],
    eye: [0.78, [180, 170, 76], "round", "front"],
    nose: "cat",
    ears: ["round", 3.4],
    tail: ["long", 25, 1.7],
    fur: 0.7,
    extras: ["whiskers"],
    coat: {
      base: [214, 164, 90],
      belly: [242, 232, 212],
      mark: [34, 22, 16],
      muzzle: [238, 226, 206],
      pattern: "rosettes",
    },
    coats: { black: { base: [46, 40, 40], mark: [20, 17, 18], pattern: "rosettes" } },
  },
  cheetah: {
    name: "Cheetah",
    scientific: "Acinonyx jubatus",
    family: "Felidae",
    cm: 78,
    young: "cub",
    body: [21, 7, 4.2, 5.2, 0.76],
    legs: [2.9, 1.45, "paw"],
    neck: [6.5, 40, 4.2, 3.2],
    head: [4.3, 1.7, 2.2, 0.5],
    eye: [0.8, AMBER, "round", "front"],
    nose: "cat",
    ears: ["round", 2.8],
    tail: ["long", 25, 1.5],
    fur: 0.55,
    extras: ["whiskers"],
    coat: {
      base: [218, 174, 106],
      belly: [244, 236, 218],
      mark: [38, 26, 18],
      muzzle: [242, 232, 214],
      pattern: "spots",
      tears: true,
    },
  },
  wolf: {
    name: "Grey wolf",
    scientific: "Canis lupus",
    family: "Canidae",
    cm: 80,
    young: "pup",
    body: [20, 7, 5.2, 5.8, 0.86],
    legs: [3, 1.6, "paw"],
    neck: [6.5, 36, 5.2, 4],
    head: [4.6, 4.4, 2.1, 0.9],
    eye: [0.72, AMBER, "round", "front"],
    nose: "dog",
    ears: ["point", 4.8],
    tail: ["bushy", 15, 2.5],
    fur: 1.7,
    coat: {
      base: [142, 132, 118],
      belly: [222, 214, 196],
      mark: [66, 58, 52],
      muzzle: [216, 208, 192],
      pattern: "saddle",
    },
    coats: {
      white: { base: [228, 226, 218], belly: [242, 240, 234] },
      black: { base: [46, 44, 44], belly: [66, 62, 60] },
    },
  },
  fox: {
    name: "Red fox",
    scientific: "Vulpes vulpes",
    family: "Canidae",
    cm: 40,
    young: "kit",
    body: [19, 5.6, 4.6, 5, 0.82],
    legs: [2.3, 1.15, "paw"],
    neck: [6, 42, 4, 3.2],
    head: [4.4, 3.8, 1.5, 0.8],
    eye: [0.82, AMBER, "slit", "front"],
    nose: "dog",
    ears: ["point", 6.2],
    tail: ["bushy", 21, 3.4],
    fur: 1.6,
    extras: ["whiskers"],
    coat: {
      base: [210, 106, 38],
      belly: [242, 236, 224],
      legs: [52, 34, 28],
      mark: [52, 34, 28],
      pattern: "points",
    },
  },
  "african-wild-dog": {
    name: "African wild dog",
    scientific: "Lycaon pictus",
    family: "Canidae",
    cm: 72,
    young: "pup",
    body: [19, 6.6, 4.6, 5.4, 0.8],
    legs: [2.7, 1.35, "paw"],
    neck: [7, 40, 4.6, 3.5],
    head: [4.6, 3.2, 2.2, 0.8],
    eye: [0.74, BROWN_EYE, "round", "front"],
    nose: "dog",
    ears: ["round", 6.4],
    tail: ["bushy", 13, 2.1],
    fur: 0.7,
    coat: {
      base: [182, 130, 70],
      belly: [236, 228, 212],
      mark: [40, 30, 26],
      muzzle: [44, 34, 30],
      pattern: "painted",
    },
  },
  "spotted-hyena": {
    name: "Spotted hyena",
    scientific: "Crocuta crocuta",
    family: "Hyaenidae",
    cm: 85,
    young: "cub",
    body: [17, 8, 6, 5.2, 0.88],
    slope: -3,
    legs: [3.2, 1.7, "paw"],
    neck: [7.5, 36, 5.4, 4.1],
    head: [4.8, 3.2, 2.6, 0.8],
    eye: [0.7, DARK_EYE, "dark", "front"],
    nose: "dog",
    ears: ["round", 4.4],
    tail: ["bushy", 9, 1.9],
    fur: 1.2,
    coat: {
      base: [182, 154, 110],
      belly: [212, 194, 160],
      mark: [74, 54, 38],
      muzzle: [60, 46, 38],
      legs: [120, 98, 72],
      pattern: "spots",
    },
  },
  "brown-bear": {
    name: "Brown bear",
    scientific: "Ursus arctos",
    family: "Ursidae",
    cm: 105,
    young: "cub",
    body: [20, 8, 7.6, 7.8, 0.98],
    slope: 0.6,
    legs: [4.4, 2.8, "paw"],
    neck: [4.5, 22, 6.6, 5.2],
    head: [5.6, 3.4, 2.6, 0.9],
    eye: [0.5, DARK_EYE, "dark", "front"],
    nose: "dog",
    ears: ["round", 3.4],
    tail: ["short", 2.5, 1.6],
    fur: 1.6,
    coat: { base: [116, 80, 52], muzzle: [168, 126, 86], legs: [88, 60, 40] },
    coats: { black: { base: [40, 36, 36], muzzle: [150, 112, 76] } },
    forms: {
      polar: {
        name: "Polar bear",
        scientific: "Ursus maritimus",
        cm: 135,
        neck: [8, 26, 6.2, 4.4],
        head: [4.8, 3.6, 2.3, 0.9],
        coat: { base: [236, 232, 214], muzzle: [226, 222, 208] },
      },
    },
  },
  "giant-panda": {
    name: "Giant panda",
    scientific: "Ailuropoda melanoleuca",
    family: "Ursidae",
    cm: 80,
    young: "cub",
    body: [17, 8.2, 8, 7.8, 1],
    legs: [4.4, 2.8, "paw"],
    neck: [3.5, 30, 6.8, 5.8],
    head: [6.6, 2, 2.8, 0.8],
    eye: [0.46, DARK_EYE, "dark", "front"],
    nose: "dog",
    ears: ["round", 4],
    tail: ["short", 2.4, 1.8],
    fur: 1.5,
    coat: { base: [240, 236, 226], mark: [34, 30, 32], pattern: "panda" },
  },
  rabbit: {
    name: "Rabbit",
    scientific: "Oryctolagus cuniculus",
    family: "Leporidae",
    cm: 20,
    young: "kit",
    body: [11, 7.8, 8.4, 9.6, 0.88],
    slope: 3,
    legs: [3, 1.6, "paw"],
    neck: [2.5, 48, 4.8, 4.4],
    head: [5.6, 1.6, 2.4, 0.9],
    eye: [1, DARK_EYE, "dark", "side"],
    nose: "cat",
    ears: ["long", 12.5],
    tail: ["puff", 3, 3],
    fur: 1.2,
    extras: ["whiskers"],
    coat: { base: [158, 134, 110], belly: [232, 224, 210] },
    coats: {
      white: { base: [240, 236, 230], belly: [248, 246, 242] },
      black: { base: [44, 40, 40] },
    },
  },
  horse: {
    name: "Horse",
    scientific: "Equus caballus",
    family: "Equidae",
    cm: 160,
    young: "foal",
    body: [20, 6.8, 6.2, 6.8, 0.82],
    legs: [2.7, 0.95, "hoof"],
    neck: [12.5, 52, 4.8, 2.6],
    head: [3.5, 5.6, 1.75, 4.2],
    eye: [0.8, DARK_EYE, "dark", "side"],
    nose: "grazer",
    ears: ["point", 3.4],
    tail: ["hair", 17, 1.7],
    fur: 0.22,
    extras: ["horse-mane"],
    coat: { base: [134, 74, 38], legs: [46, 32, 26], mane: [38, 26, 22], muzzle: [74, 52, 42] },
    coats: {
      black: { base: [40, 34, 34], mane: [24, 20, 22] },
      white: { base: [232, 228, 220], mane: [222, 216, 206], muzzle: [176, 160, 154] },
      palomino: { base: [208, 158, 86], mane: [242, 232, 208], muzzle: [150, 116, 92] },
      chestnut: { base: [154, 80, 40], mane: [132, 64, 30] },
    },
  },
  zebra: {
    name: "Plains zebra",
    scientific: "Equus quagga",
    family: "Equidae",
    cm: 130,
    young: "foal",
    body: [19, 7.2, 6.8, 7.2, 0.84],
    legs: [2.9, 1.05, "hoof"],
    neck: [10.5, 46, 4.8, 2.9],
    head: [3.8, 5.2, 2, 3.8],
    eye: [0.75, DARK_EYE, "dark", "side"],
    nose: "grazer",
    ears: ["point", 4.6],
    tail: ["tuft", 13, 0.8],
    fur: 0.22,
    extras: ["horse-mane"],
    coat: {
      base: [238, 234, 224],
      mark: [32, 28, 28],
      mane: [36, 30, 30],
      muzzle: [48, 40, 40],
      pattern: "stripes",
    },
  },
  donkey: {
    name: "Donkey",
    scientific: "Equus asinus",
    family: "Equidae",
    cm: 110,
    young: "foal",
    body: [20, 7, 7.2, 7, 0.82],
    legs: [2.7, 1.05, "hoof"],
    neck: [10, 42, 4.8, 2.9],
    head: [4.2, 5.4, 2.2, 3.8],
    eye: [0.75, DARK_EYE, "dark", "side"],
    nose: "grazer",
    ears: ["long", 8.6],
    tail: ["tuft", 14, 0.8],
    fur: 0.6,
    extras: ["horse-mane"],
    coat: {
      base: [134, 124, 114],
      belly: [220, 212, 198],
      muzzle: [224, 216, 204],
      mane: [62, 54, 50],
    },
  },
  cow: {
    name: "Cow",
    scientific: "Bos taurus",
    family: "Bovidae",
    cm: 140,
    young: "calf",
    body: [22, 7.4, 7.8, 6.8, 0.88],
    legs: [3.4, 1.35, "hoof"],
    neck: [7, 24, 5.6, 3.6],
    head: [4.4, 4.8, 2.7, 3.4],
    eye: [0.72, DARK_EYE, "dark", "side"],
    nose: "grazer",
    ears: ["leaf", 5.4],
    tail: ["tuft", 18, 0.75],
    fur: 0.3,
    extras: ["cow-horns"],
    horn: 1,
    coat: {
      base: [238, 234, 226],
      mark: [36, 32, 32],
      muzzle: [212, 158, 148],
      pattern: "blotches",
    },
    coats: { brown: { base: [138, 82, 46], belly: [168, 112, 70], muzzle: [206, 168, 142] } },
    forms: {
      ankole: {
        cm: 145,
        horn: 3,
        coat: { base: [134, 66, 34], belly: [158, 90, 52], muzzle: [96, 68, 56] },
      },
    },
  },
  goat: {
    name: "Goat",
    scientific: "Capra hircus",
    family: "Bovidae",
    cm: 70,
    young: "kid",
    body: [17, 6.2, 6.4, 5.8, 0.82],
    legs: [2.5, 1.05, "hoof"],
    neck: [8, 52, 3.9, 2.5],
    head: [3.8, 4.2, 1.6, 2.6],
    eye: [0.84, [208, 160, 56], "bar", "side"],
    nose: "grazer",
    ears: ["leaf", 5.4],
    tail: ["short", 4, 1.1],
    fur: 0.8,
    extras: ["goat-horns", "beard"],
    horn: 1,
    coat: { base: [234, 228, 214], muzzle: [206, 184, 166] },
    coats: {
      brown: { base: [140, 88, 52], belly: [212, 186, 150], legs: [60, 42, 32] },
      black: { base: [40, 36, 36] },
    },
  },
  sheep: {
    name: "Sheep",
    scientific: "Ovis aries",
    family: "Bovidae",
    cm: 70,
    young: "lamb",
    body: [17, 7.4, 7.8, 7.4, 0.96],
    legs: [2, 1.1, "hoof"],
    neck: [5.5, 42, 4.4, 2.8],
    head: [3.8, 3.8, 1.9, 2.4],
    eye: [0.75, [168, 122, 56], "bar", "side"],
    nose: "grazer",
    ears: ["leaf", 4.6],
    tail: ["short", 4.5, 2],
    fur: 1.1,
    extras: ["wool"],
    coat: { base: [236, 228, 208], muzzle: [70, 56, 50], legs: [72, 58, 52] },
    coats: { brown: { base: [132, 100, 74], muzzle: [58, 44, 36], legs: [62, 48, 40] } },
  },
  pig: {
    name: "Pig",
    scientific: "Sus domesticus",
    family: "Suidae",
    cm: 75,
    young: "piglet",
    body: [19, 8.6, 9.2, 8.6, 0.92],
    legs: [3.2, 1.3, "hoof"],
    neck: [3, 12, 6.6, 5.4],
    head: [5.2, 3.4, 2.5, 1.6],
    eye: [0.42, DARK_EYE, "dark", "front"],
    nose: "disc",
    ears: ["leaf", 5.6],
    tail: ["curl", 5, 0.55],
    fur: 0.18,
    coat: { base: [230, 166, 154], belly: [240, 190, 176] },
    coats: { black: { base: [66, 56, 58], belly: [96, 80, 80] } },
  },
  deer: {
    name: "Red deer",
    scientific: "Cervus elaphus",
    family: "Cervidae",
    cm: 115,
    young: "fawn",
    body: [18, 6.4, 5.6, 6, 0.76],
    legs: [2.3, 0.8, "hoof"],
    neck: [10, 58, 3.7, 2.2],
    head: [3.4, 4, 1.55, 2.4],
    eye: [0.92, DARK_EYE, "dark", "side"],
    nose: "grazer",
    ears: ["leaf", 5.6],
    tail: ["short", 3.5, 1.3],
    fur: 0.5,
    extras: ["antlers"],
    horn: 1,
    coat: {
      base: [164, 104, 58],
      belly: [222, 204, 172],
      muzzle: [88, 66, 52],
      legs: [124, 84, 54],
    },
  },
  giraffe: {
    name: "Giraffe",
    scientific: "Giraffa camelopardalis",
    family: "Giraffidae",
    cm: 320,
    young: "calf",
    body: [12, 5.4, 4.6, 4.4, 0.78],
    slope: -3.5,
    legs: [2, 0.8, "hoof"],
    neck: [24, 64, 3.4, 1.55],
    head: [2.3, 3.4, 1.15, 1.7],
    eye: [1, DARK_EYE, "dark", "side"],
    nose: "grazer",
    ears: ["leaf", 3.2],
    tail: ["tuft", 11, 0.5],
    fur: 0.18,
    extras: ["ossicones", "horse-mane"],
    coat: {
      base: [232, 206, 152],
      mark: [158, 94, 46],
      mane: [132, 82, 44],
      muzzle: [196, 168, 128],
      pattern: "patches",
    },
  },
  elephant: {
    name: "African elephant",
    scientific: "Loxodonta africana",
    family: "Elephantidae",
    cm: 320,
    young: "calf",
    body: [18, 8.2, 8.6, 7.6, 0.98],
    slope: -0.5,
    legs: [3.6, 2.8, "column"],
    neck: [2.5, 28, 6.4, 5.6],
    head: [6.4, 0, 2.6, 0],
    eye: [0.42, [96, 66, 40], "dark", "side"],
    nose: "none",
    ears: ["fan", 8.6],
    tail: ["tuft", 12, 0.6],
    fur: 0,
    extras: ["trunk", "tusks"],
    horn: 1,
    coat: { base: [138, 128, 120] },
    forms: {
      asian: {
        name: "Asian elephant",
        scientific: "Elephas maximus",
        cm: 275,
        ears: ["fan", 5.6],
        horn: 0.7,
        coat: { base: [126, 114, 108] },
      },
    },
  },
  rhino: {
    name: "White rhinoceros",
    scientific: "Ceratotherium simum",
    family: "Rhinocerotidae",
    cm: 180,
    young: "calf",
    body: [21, 8.2, 8.6, 7.8, 0.92],
    legs: [3.9, 2.5, "column"],
    neck: [4.5, 0, 6.4, 4.8],
    head: [4.4, 5.8, 2.9, 2.8],
    eye: [0.45, DARK_EYE, "dark", "side"],
    nose: "grazer",
    ears: ["point", 4.2],
    tail: ["tuft", 9, 0.55],
    fur: 0,
    extras: ["nose-horns"],
    horn: 1,
    coat: { base: [142, 134, 126] },
  },
  hippo: {
    name: "Hippopotamus",
    scientific: "Hippopotamus amphibius",
    family: "Hippopotamidae",
    cm: 150,
    young: "calf",
    body: [19, 10, 10.6, 9.6, 1],
    legs: [4.2, 2.9, "column"],
    neck: [2.5, 4, 7.4, 6.2],
    head: [5.2, 5, 4.3, 2],
    eye: [0.5, DARK_EYE, "dark", "side"],
    nose: "grazer",
    ears: ["round", 2.2],
    tail: ["short", 4, 1],
    fur: 0,
    coat: { base: [134, 104, 106], belly: [190, 138, 136], muzzle: [170, 122, 122] },
  },
  camel: {
    name: "Dromedary camel",
    scientific: "Camelus dromedarius",
    family: "Camelidae",
    cm: 190,
    young: "calf",
    body: [18, 6, 5.6, 5.6, 0.8],
    legs: [2.4, 0.95, "hoof"],
    neck: [13, 40, 3.4, 2.1],
    sag: 3.6,
    head: [3.2, 4.2, 1.7, 1.8],
    eye: [0.85, DARK_EYE, "dark", "side"],
    nose: "grazer",
    ears: ["point", 2.6],
    tail: ["tuft", 10, 0.7],
    fur: 0.5,
    extras: ["hump"],
    coat: { base: [194, 150, 100], belly: [214, 180, 134], muzzle: [156, 120, 86] },
  },
};

export const SPECIES: Record<string, Species> = { ...CORE, ...more(CORE) };
