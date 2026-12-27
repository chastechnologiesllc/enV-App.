/**
 * Fish and sea mammals as data for swimmer.ts. The body is 40 units from snout to tail base; "cm" is the real length.
 */
import type { Vec3 } from "./kit-render.ts";

export type SwimTail =
  | "fork"
  | "round"
  | "square"
  | "crescent"
  | "shark"
  | "flow"
  | "fluke"
  | "paddle"
  | "whip"
  | "point"
  | "flippers"
  | "none";
export type Dorsal = "tri" | "soft" | "spiny" | "sail" | "flow" | "ridge" | "small" | "none";
export type SwimExtra =
  | "barbels"
  | "bill"
  | "beak"
  | "spikes"
  | "hammer"
  | "tusk"
  | "tusks"
  | "whiskers"
  | "second-dorsal"
  | "spines"
  | "eyes-top"
  | "horns";
export type SwimPattern =
  | "plain"
  | "bands"
  | "bars"
  | "stripes"
  | "spots"
  | "patches"
  | "mackerel"
  | "lion"
  | "orca"
  | "mottled"
  | "grooves";

export interface SwimCoat {
  back: Vec3;
  side: Vec3;
  belly: Vec3;
  fin: Vec3;
  mark?: Vec3;
  eye?: Vec3;
  pattern?: SwimPattern;
}

export interface Swimmer {
  name: string;
  scientific: string;
  family: string;
  plan: "fish" | "sea-mammal";
  cm: number;
  young: string;
  shape?: "seahorse" | "ray";
  /** Best angle to show it: turn, and how far the camera looks down. */
  view?: [number, number];
  /** biggest radius, side-to-side factor, where it is deepest (0 snout, 1 tail), snout and tail-stalk size (share of the biggest) */
  body: [number, number, number, number, number];
  /** blunt head (whales): how full the front is, 0..1 */
  blunt?: number;
  /** body wave size (eels bend a lot) */
  bend?: number;
  tail: [SwimTail, number];
  /** kind, height, from, to (along the body) */
  dorsal: [Dorsal, number, number, number];
  anal?: number;
  /** side fins: length, width */
  pectoral: [number, number];
  /** size, where along the body, how high */
  eye: [number, number, number];
  mouth: "small" | "under" | "teeth" | "long" | "none";
  gills: "one" | "slits" | "none";
  extras?: SwimExtra[];
  scales?: boolean;
  gloss: number;
  coat: SwimCoat;
  coats?: Record<string, SwimCoat>;
}

const skin = (
  back: Vec3,
  side: Vec3,
  belly: Vec3,
  fin: Vec3,
  rest: Partial<SwimCoat> = {},
): SwimCoat => ({ back, side, belly, fin, ...rest });

/** An ordinary scaly fish; each entry below says what is different. */
const fish = (
  over: Partial<Swimmer> & Pick<Swimmer, "name" | "scientific" | "family" | "cm" | "coat">,
): Swimmer => ({
  plan: "fish",
  young: "fry",
  body: [7.5, 0.48, 0.42, 0.26, 0.24],
  tail: ["fork", 10],
  dorsal: ["soft", 5, 0.32, 0.68],
  anal: 4,
  pectoral: [6.5, 2.4],
  eye: [1, 0.13, 0.25],
  mouth: "small",
  gills: "one",
  scales: true,
  gloss: 0.6,
  ...over,
});
/** A shark: smooth skin, tall fin, gill slits. */
const shark = (
  over: Partial<Swimmer> & Pick<Swimmer, "name" | "scientific" | "family" | "cm" | "coat">,
): Swimmer =>
  fish({
    young: "pup",
    body: [5.6, 0.8, 0.38, 0.3, 0.14],
    tail: ["shark", 13],
    dorsal: ["tri", 8.5, 0.34, 0.54],
    anal: 2.4,
    pectoral: [11, 3.6],
    eye: [0.62, 0.11, 0.2],
    mouth: "under",
    gills: "slits",
    extras: ["second-dorsal"],
    scales: false,
    gloss: 0.3,
    ...over,
  });
/** A whale or dolphin: warm smooth skin, a flat tail that beats up and down. */
const whale = (
  over: Partial<Swimmer> & Pick<Swimmer, "name" | "scientific" | "family" | "cm" | "coat">,
): Swimmer =>
  fish({
    plan: "sea-mammal",
    young: "calf",
    body: [6, 0.82, 0.36, 0.35, 0.14],
    tail: ["fluke", 9],
    dorsal: ["tri", 5, 0.45, 0.62],
    anal: 0,
    pectoral: [8, 2.8],
    eye: [0.55, 0.19, -0.12],
    mouth: "long",
    gills: "none",
    scales: false,
    gloss: 0.45,
    ...over,
  });

export const SWIMMERS: Record<string, Swimmer> = {
  tilapia: fish({
    name: "Nile tilapia",
    scientific: "Oreochromis niloticus",
    family: "Cichlidae",
    cm: 30,
    body: [9.4, 0.4, 0.4, 0.3, 0.3],
    tail: ["square", 9],
    dorsal: ["spiny", 5, 0.26, 0.74],
    coat: skin([88, 98, 84], [150, 160, 144], [214, 214, 198], [128, 116, 108], {
      mark: [78, 86, 78],
      pattern: "bars",
    }),
  }),
  catfish: fish({
    name: "African catfish",
    scientific: "Clarias gariepinus",
    family: "Clariidae",
    cm: 60,
    body: [5.4, 0.8, 0.14, 0.5, 0.36],
    blunt: 0.5,
    tail: ["round", 8],
    dorsal: ["soft", 3, 0.32, 0.94],
    eye: [0.55, 0.09, 0.4],
    extras: ["barbels"],
    scales: false,
    gloss: 0.5,
    coat: skin([52, 46, 40], [92, 82, 68], [214, 202, 180], [74, 62, 52]),
  }),
  goldfish: fish({
    name: "Goldfish",
    scientific: "Carassius auratus",
    family: "Cyprinidae",
    cm: 12,
    body: [10, 0.58, 0.42, 0.3, 0.26],
    tail: ["flow", 17],
    dorsal: ["soft", 8, 0.32, 0.64],
    anal: 6,
    pectoral: [8, 3],
    eye: [1.25, 0.14, 0.24],
    coat: skin([232, 108, 22], [248, 142, 30], [252, 196, 92], [248, 156, 60], {
      eye: [240, 196, 90],
    }),
  }),
  koi: fish({
    name: "Koi",
    scientific: "Cyprinus rubrofuscus",
    family: "Cyprinidae",
    cm: 50,
    body: [7.6, 0.6, 0.36, 0.3, 0.24],
    tail: ["fork", 11],
    extras: ["barbels"],
    coat: skin([242, 236, 224], [246, 242, 232], [250, 248, 240], [240, 230, 216], {
      mark: [224, 76, 30],
      pattern: "patches",
    }),
  }),
  carp: fish({
    name: "Common carp",
    scientific: "Cyprinus carpio",
    family: "Cyprinidae",
    cm: 60,
    body: [8.4, 0.52, 0.36, 0.28, 0.3],
    dorsal: ["soft", 4.4, 0.34, 0.76],
    extras: ["barbels"],
    coat: skin([96, 78, 44], [164, 134, 72], [222, 198, 138], [138, 100, 58]),
  }),
  salmon: fish({
    name: "Atlantic salmon",
    scientific: "Salmo salar",
    family: "Salmonidae",
    cm: 75,
    body: [6.6, 0.52, 0.4, 0.24, 0.22],
    dorsal: ["tri", 4.4, 0.4, 0.56],
    extras: ["second-dorsal"],
    coat: skin([62, 88, 110], [178, 188, 196], [234, 232, 228], [110, 118, 128], {
      mark: [44, 50, 62],
      pattern: "spots",
    }),
  }),
  trout: fish({
    name: "Rainbow trout",
    scientific: "Oncorhynchus mykiss",
    family: "Salmonidae",
    cm: 45,
    body: [6.8, 0.5, 0.4, 0.24, 0.26],
    tail: ["square", 9],
    dorsal: ["tri", 4.4, 0.4, 0.56],
    extras: ["second-dorsal"],
    coat: skin([78, 104, 70], [212, 132, 134], [232, 228, 214], [160, 138, 110], {
      mark: [46, 40, 32],
      pattern: "spots",
    }),
  }),
  tuna: fish({
    name: "Yellowfin tuna",
    scientific: "Thunnus albacares",
    family: "Scombridae",
    cm: 150,
    body: [8, 0.68, 0.36, 0.2, 0.1],
    tail: ["crescent", 12],
    dorsal: ["tri", 6, 0.36, 0.56],
    anal: 5,
    pectoral: [12, 2],
    extras: ["second-dorsal"],
    scales: false,
    coat: skin([24, 46, 78], [158, 172, 186], [230, 230, 224], [240, 196, 40]),
  }),
  sardine: fish({
    name: "European sardine",
    scientific: "Sardina pilchardus",
    family: "Clupeidae",
    cm: 18,
    body: [4.8, 0.44, 0.42, 0.22, 0.24],
    dorsal: ["tri", 3.6, 0.42, 0.56],
    anal: 2.4,
    eye: [1.15, 0.13, 0.2],
    coat: skin([46, 98, 110], [188, 204, 212], [236, 238, 236], [150, 166, 174]),
  }),
  mackerel: fish({
    name: "Atlantic mackerel",
    scientific: "Scomber scombrus",
    family: "Scombridae",
    cm: 35,
    body: [5.2, 0.6, 0.4, 0.2, 0.1],
    tail: ["fork", 9],
    dorsal: ["tri", 4, 0.3, 0.46],
    extras: ["second-dorsal"],
    scales: false,
    coat: skin([36, 122, 128], [184, 200, 204], [238, 238, 232], [110, 130, 136], {
      mark: [16, 46, 62],
      pattern: "mackerel",
    }),
  }),
  cod: fish({
    name: "Atlantic cod",
    scientific: "Gadus morhua",
    family: "Gadidae",
    cm: 90,
    body: [7.4, 0.62, 0.28, 0.34, 0.2],
    tail: ["square", 9],
    dorsal: ["soft", 4.6, 0.3, 0.88],
    extras: ["barbels"],
    coat: skin([112, 108, 66], [164, 156, 108], [224, 220, 204], [130, 122, 84], {
      mark: [84, 74, 44],
      pattern: "spots",
    }),
  }),
  herring: fish({
    name: "Atlantic herring",
    scientific: "Clupea harengus",
    family: "Clupeidae",
    cm: 30,
    body: [5.6, 0.36, 0.44, 0.22, 0.22],
    dorsal: ["tri", 3.6, 0.42, 0.58],
    eye: [1.15, 0.13, 0.2],
    coat: skin([50, 88, 120], [190, 204, 214], [236, 238, 238], [156, 170, 182]),
  }),
  clownfish: fish({
    name: "Clownfish",
    scientific: "Amphiprion ocellaris",
    family: "Pomacentridae",
    cm: 10,
    body: [9.4, 0.46, 0.34, 0.3, 0.34],
    tail: ["round", 9],
    dorsal: ["soft", 5.4, 0.26, 0.76],
    anal: 5,
    eye: [1.2, 0.13, 0.22],
    coat: skin([232, 96, 22], [244, 116, 26], [248, 140, 44], [236, 104, 24], {
      mark: [246, 244, 238],
      pattern: "bands",
    }),
  }),
  angelfish: fish({
    name: "Freshwater angelfish",
    scientific: "Pterophyllum scalare",
    family: "Cichlidae",
    cm: 15,
    body: [13, 0.24, 0.44, 0.14, 0.18],
    tail: ["square", 11],
    dorsal: ["flow", 15, 0.36, 0.64],
    anal: 15,
    pectoral: [6, 1.6],
    eye: [1.1, 0.14, 0.14],
    coat: skin([156, 158, 142], [212, 214, 206], [236, 236, 228], [176, 176, 160], {
      mark: [34, 32, 34],
      pattern: "bars",
      eye: [204, 66, 44],
    }),
  }),
  betta: fish({
    name: "Siamese fighting fish",
    scientific: "Betta splendens",
    family: "Osphronemidae",
    cm: 7,
    body: [6.4, 0.46, 0.4, 0.24, 0.34],
    tail: ["flow", 19],
    dorsal: ["flow", 11, 0.42, 0.72],
    anal: 12,
    pectoral: [7, 2.4],
    eye: [1.1, 0.13, 0.26],
    coat: skin([34, 40, 112], [42, 66, 168], [120, 44, 110], [196, 34, 80]),
  }),
  guppy: fish({
    name: "Guppy",
    scientific: "Poecilia reticulata",
    family: "Poeciliidae",
    cm: 4,
    body: [6.2, 0.46, 0.42, 0.26, 0.3],
    tail: ["flow", 18],
    dorsal: ["flow", 6, 0.46, 0.66],
    anal: 3,
    eye: [1.35, 0.13, 0.22],
    coat: skin([110, 140, 130], [160, 190, 190], [224, 226, 208], [240, 136, 36], {
      mark: [40, 70, 150],
      pattern: "spots",
    }),
  }),
  barracuda: fish({
    name: "Great barracuda",
    scientific: "Sphyraena barracuda",
    family: "Sphyraenidae",
    cm: 120,
    body: [3.8, 0.56, 0.45, 0.1, 0.34],
    dorsal: ["tri", 3.4, 0.4, 0.52],
    anal: 3,
    pectoral: [5, 1.6],
    eye: [0.95, 0.13, 0.25],
    mouth: "teeth",
    extras: ["second-dorsal"],
    coat: skin([70, 92, 96], [178, 190, 194], [234, 234, 228], [72, 76, 80], {
      mark: [70, 82, 90],
      pattern: "bars",
    }),
  }),
  swordfish: fish({
    name: "Swordfish",
    scientific: "Xiphias gladius",
    family: "Xiphiidae",
    cm: 280,
    body: [5.8, 0.58, 0.28, 0.2, 0.1],
    tail: ["crescent", 13],
    dorsal: ["tri", 11, 0.22, 0.4],
    anal: 4,
    pectoral: [12, 2.2],
    eye: [1.2, 0.11, 0.2],
    extras: ["bill"],
    scales: false,
    gloss: 0.5,
    coat: skin([46, 40, 58], [126, 108, 112], [222, 208, 196], [52, 44, 58]),
  }),
  marlin: fish({
    name: "Blue marlin",
    scientific: "Makaira nigricans",
    family: "Istiophoridae",
    cm: 300,
    body: [5.8, 0.55, 0.3, 0.18, 0.1],
    tail: ["crescent", 13],
    dorsal: ["sail", 9, 0.2, 0.66],
    anal: 4.4,
    pectoral: [12, 2],
    eye: [1, 0.12, 0.22],
    extras: ["bill"],
    scales: false,
    coat: skin([18, 44, 100], [92, 130, 170], [226, 230, 232], [24, 40, 92], {
      mark: [120, 172, 214],
      pattern: "bars",
    }),
  }),
  pufferfish: fish({
    name: "Pufferfish",
    scientific: "Arothron hispidus",
    family: "Tetraodontidae",
    cm: 30,
    body: [12.5, 0.86, 0.46, 0.34, 0.14],
    blunt: 0.6,
    tail: ["round", 8],
    dorsal: ["soft", 4, 0.68, 0.82],
    anal: 3,
    pectoral: [5.4, 3],
    eye: [1.25, 0.2, 0.36],
    extras: ["spikes"],
    scales: false,
    gloss: 0.35,
    coat: skin([128, 112, 70], [176, 160, 108], [236, 230, 208], [170, 150, 90], {
      mark: [240, 236, 214],
      pattern: "spots",
    }),
  }),
  lionfish: fish({
    name: "Red lionfish",
    scientific: "Pterois volitans",
    family: "Scorpaenidae",
    cm: 30,
    body: [8.2, 0.5, 0.34, 0.24, 0.3],
    tail: ["round", 9],
    dorsal: ["spiny", 13, 0.22, 0.6],
    anal: 5,
    pectoral: [15, 2],
    eye: [1.1, 0.15, 0.3],
    extras: ["spines"],
    coat: skin([150, 42, 34], [216, 96, 70], [240, 222, 208], [180, 70, 52], {
      mark: [244, 230, 218],
      pattern: "lion",
    }),
  }),
  seahorse: fish({
    name: "Common seahorse",
    scientific: "Hippocampus kuda",
    family: "Syngnathidae",
    cm: 17,
    shape: "seahorse",
    body: [6, 0.6, 0.5, 0.3, 0.2],
    tail: ["none", 0],
    dorsal: ["soft", 4, 0.4, 0.55],
    anal: 0,
    pectoral: [3, 1.4],
    eye: [1.3, 0.1, 0.25],
    gills: "none",
    scales: false,
    gloss: 0.3,
    coat: skin([204, 142, 36], [236, 180, 56], [246, 212, 110], [240, 200, 100], {
      mark: [140, 92, 28],
      pattern: "stripes",
    }),
  }),
  eel: fish({
    name: "European eel",
    scientific: "Anguilla anguilla",
    family: "Anguillidae",
    cm: 80,
    young: "elver",
    body: [2.3, 0.8, 0.3, 0.62, 0.5],
    bend: 3.4,
    tail: ["point", 6],
    dorsal: ["ridge", 0.9, 0.3, 1],
    anal: 1.2,
    pectoral: [2.8, 1.2],
    eye: [0.5, 0.05, 0.35],
    scales: false,
    gloss: 0.6,
    coat: skin([50, 56, 34], [106, 100, 52], [212, 196, 118], [74, 72, 40]),
  }),
  stingray: fish({
    name: "Southern stingray",
    view: [22, 50],
    scientific: "Hypanus americanus",
    family: "Dasyatidae",
    cm: 120,
    shape: "ray",
    young: "pup",
    body: [3.2, 1, 0.45, 0.5, 0.2],
    tail: ["whip", 30],
    dorsal: ["none", 0, 0, 0],
    anal: 0,
    pectoral: [15, 12],
    eye: [1, 0.2, 1],
    gills: "none",
    scales: false,
    gloss: 0.35,
    coat: skin([96, 84, 66], [110, 98, 78], [232, 226, 212], [98, 86, 68]),
  }),
  "manta-ray": fish({
    name: "Giant manta ray",
    view: [22, 46],
    scientific: "Mobula birostris",
    family: "Mobulidae",
    cm: 450,
    shape: "ray",
    young: "pup",
    body: [3.4, 1, 0.45, 0.5, 0.2],
    tail: ["whip", 18],
    dorsal: ["none", 0, 0, 0],
    anal: 0,
    pectoral: [27, 11],
    eye: [0.9, 0.2, 1],
    gills: "none",
    extras: ["horns"],
    scales: false,
    gloss: 0.35,
    coat: skin([30, 32, 40], [36, 38, 48], [236, 234, 228], [30, 32, 40], {
      mark: [230, 228, 222],
    }),
  }),
  shark: shark({
    name: "Great white shark",
    scientific: "Carcharodon carcharias",
    family: "Lamnidae",
    cm: 450,
    coat: skin([92, 104, 116], [132, 142, 152], [240, 238, 234], [98, 108, 118]),
  }),
  "hammerhead-shark": shark({
    name: "Scalloped hammerhead",
    view: [46, 24],
    scientific: "Sphyrna lewini",
    family: "Sphyrnidae",
    cm: 350,
    extras: ["second-dorsal", "hammer"],
    dorsal: ["tri", 10.5, 0.3, 0.48],
    coat: skin([122, 112, 92], [152, 142, 120], [236, 232, 220], [128, 116, 96]),
  }),
  "whale-shark": shark({
    name: "Whale shark",
    scientific: "Rhincodon typus",
    family: "Rhincodontidae",
    cm: 1000,
    body: [6.4, 0.95, 0.3, 0.58, 0.14],
    blunt: 0.7,
    eye: [0.45, 0.07, 0],
    mouth: "long",
    dorsal: ["tri", 6, 0.5, 0.66],
    coat: skin([48, 66, 90], [70, 90, 112], [224, 226, 222], [52, 70, 92], {
      mark: [224, 232, 236],
      pattern: "spots",
    }),
  }),
  piranha: fish({
    name: "Red-bellied piranha",
    scientific: "Pygocentrus nattereri",
    family: "Serrasalmidae",
    cm: 25,
    body: [11.4, 0.34, 0.36, 0.3, 0.2],
    blunt: 0.55,
    tail: ["square", 9],
    dorsal: ["tri", 5, 0.42, 0.6],
    anal: 6,
    eye: [1.15, 0.13, 0.2],
    mouth: "teeth",
    coat: skin([80, 88, 92], [160, 168, 170], [214, 76, 40], [88, 84, 84], {
      mark: [200, 206, 206],
      pattern: "spots",
      eye: [214, 60, 40],
    }),
  }),
  mudskipper: fish({
    name: "West African mudskipper",
    scientific: "Periophthalmus barbarus",
    family: "Gobiidae",
    cm: 15,
    body: [5.2, 0.8, 0.18, 0.4, 0.26],
    blunt: 0.75,
    tail: ["round", 7],
    dorsal: ["spiny", 6, 0.3, 0.52],
    anal: 0,
    pectoral: [8, 3.4],
    eye: [1.5, 0.1, 1],
    extras: ["eyes-top"],
    scales: false,
    coat: skin([88, 76, 52], [128, 112, 76], [204, 190, 150], [120, 100, 64], {
      mark: [110, 190, 210],
      pattern: "spots",
    }),
  }),

  dolphin: whale({
    name: "Bottlenose dolphin",
    scientific: "Tursiops truncatus",
    family: "Delphinidae",
    cm: 300,
    extras: ["beak"],
    coat: skin([92, 106, 122], [134, 148, 162], [226, 226, 222], [96, 108, 124]),
  }),
  porpoise: whale({
    name: "Harbour porpoise",
    scientific: "Phocoena phocoena",
    family: "Phocoenidae",
    cm: 170,
    body: [6.6, 0.82, 0.38, 0.4, 0.14],
    blunt: 0.4,
    dorsal: ["tri", 3.6, 0.45, 0.62],
    coat: skin([50, 56, 66], [104, 112, 122], [228, 228, 224], [50, 54, 64]),
  }),
  "blue-whale": whale({
    name: "Blue whale",
    scientific: "Balaenoptera musculus",
    family: "Balaenopteridae",
    cm: 2500,
    body: [4.8, 0.95, 0.32, 0.4, 0.14],
    blunt: 0.35,
    dorsal: ["small", 1.8, 0.72, 0.79],
    pectoral: [7, 1.8],
    eye: [0.45, 0.24, -0.25],
    coat: skin([80, 114, 144], [110, 144, 170], [184, 200, 208], [84, 116, 144], {
      mark: [152, 180, 198],
      pattern: "grooves",
    }),
  }),
  "humpback-whale": whale({
    name: "Humpback whale",
    scientific: "Megaptera novaeangliae",
    family: "Balaenopteridae",
    cm: 1400,
    body: [6.2, 0.95, 0.32, 0.4, 0.13],
    blunt: 0.35,
    dorsal: ["small", 2.4, 0.64, 0.73],
    pectoral: [17, 2.8],
    eye: [0.45, 0.24, -0.25],
    coat: skin([36, 40, 50], [50, 56, 68], [214, 216, 214], [216, 218, 216], {
      mark: [96, 100, 108],
      pattern: "grooves",
    }),
  }),
  "sperm-whale": whale({
    name: "Sperm whale",
    scientific: "Physeter macrocephalus",
    family: "Physeteridae",
    cm: 1600,
    body: [6.6, 0.82, 0.3, 0.86, 0.12],
    blunt: 1,
    dorsal: ["small", 2, 0.66, 0.74],
    pectoral: [5, 2.4],
    eye: [0.45, 0.3, -0.3],
    coat: skin([70, 66, 70], [90, 84, 88], [140, 132, 134], [68, 64, 68]),
  }),
  orca: whale({
    name: "Orca",
    scientific: "Orcinus orca",
    family: "Delphinidae",
    cm: 700,
    body: [7, 0.82, 0.36, 0.3, 0.14],
    blunt: 0.5,
    dorsal: ["tri", 10, 0.38, 0.54],
    pectoral: [9, 4.4],
    eye: [0.5, 0.15, 0.05],
    coat: skin([20, 20, 26], [22, 22, 28], [244, 242, 236], [20, 20, 26], {
      mark: [244, 242, 236],
      pattern: "orca",
    }),
  }),
  beluga: whale({
    name: "Beluga",
    scientific: "Delphinapterus leucas",
    family: "Monodontidae",
    cm: 450,
    body: [7, 0.88, 0.36, 0.36, 0.14],
    blunt: 0.85,
    dorsal: ["none", 0, 0, 0],
    eye: [0.55, 0.14, -0.08],
    coat: skin([232, 234, 232], [240, 240, 236], [246, 246, 242], [222, 224, 224]),
  }),
  narwhal: whale({
    name: "Narwhal",
    scientific: "Monodon monoceros",
    family: "Monodontidae",
    cm: 450,
    body: [6.6, 0.88, 0.36, 0.36, 0.14],
    blunt: 0.85,
    dorsal: ["none", 0, 0, 0],
    extras: ["tusk"],
    coat: skin([74, 80, 88], [164, 168, 168], [222, 222, 216], [90, 96, 102], {
      mark: [60, 66, 74],
      pattern: "mottled",
    }),
  }),
  seal: whale({
    name: "Harbour seal",
    scientific: "Phoca vitulina",
    family: "Phocidae",
    cm: 160,
    young: "pup",
    body: [6.8, 0.88, 0.36, 0.34, 0.2],
    blunt: 0.75,
    tail: ["flippers", 7],
    dorsal: ["none", 0, 0, 0],
    pectoral: [7.5, 3],
    eye: [1.15, 0.11, 0.25],
    mouth: "small",
    extras: ["whiskers"],
    coat: skin([112, 108, 100], [152, 146, 134], [208, 200, 182], [110, 104, 96], {
      mark: [64, 60, 56],
      pattern: "mottled",
    }),
  }),
  "sea-lion": whale({
    name: "California sea lion",
    scientific: "Zalophus californianus",
    family: "Otariidae",
    cm: 220,
    young: "pup",
    body: [6.2, 0.86, 0.34, 0.3, 0.18],
    blunt: 0.55,
    tail: ["flippers", 8],
    dorsal: ["none", 0, 0, 0],
    pectoral: [13, 4],
    eye: [0.95, 0.1, 0.28],
    mouth: "small",
    extras: ["whiskers"],
    coat: skin([92, 62, 40], [128, 90, 58], [168, 128, 88], [70, 48, 36]),
  }),
  walrus: whale({
    name: "Walrus",
    scientific: "Odobenus rosmarus",
    family: "Odobenidae",
    cm: 320,
    body: [9, 0.88, 0.36, 0.3, 0.14],
    blunt: 0.8,
    tail: ["flippers", 8],
    dorsal: ["none", 0, 0, 0],
    pectoral: [11, 4.6],
    eye: [0.6, 0.09, 0.35],
    mouth: "small",
    extras: ["tusks", "whiskers"],
    gloss: 0.3,
    coat: skin([142, 96, 74], [172, 122, 96], [196, 148, 122], [126, 84, 66], {
      mark: [118, 76, 60],
      pattern: "mottled",
    }),
  }),
  manatee: whale({
    name: "West Indian manatee",
    scientific: "Trichechus manatus",
    family: "Trichechidae",
    cm: 300,
    body: [8.6, 0.92, 0.42, 0.24, 0.42],
    blunt: 0.7,
    tail: ["paddle", 11],
    dorsal: ["none", 0, 0, 0],
    pectoral: [8, 3.6],
    eye: [0.5, 0.1, 0.2],
    mouth: "small",
    extras: ["whiskers"],
    gloss: 0.25,
    coat: skin([112, 108, 100], [136, 132, 122], [172, 166, 154], [112, 108, 100], {
      mark: [96, 100, 84],
      pattern: "mottled",
    }),
  }),
  dugong: whale({
    name: "Dugong",
    scientific: "Dugong dugon",
    family: "Dugongidae",
    cm: 280,
    body: [7.6, 0.92, 0.42, 0.26, 0.3],
    blunt: 0.7,
    tail: ["fluke", 10],
    dorsal: ["none", 0, 0, 0],
    pectoral: [8, 3.4],
    eye: [0.5, 0.1, 0.2],
    mouth: "small",
    extras: ["whiskers"],
    gloss: 0.25,
    coat: skin([138, 122, 110], [164, 148, 134], [204, 190, 172], [136, 120, 108]),
  }),
};
