/**
 * The animal list, grouped by body plan: one rig per plan, many animals per rig. "ready" means a kit draws it today.
 * This is a working list of animals people put in videos, not every species (well over a million are described).
 * Humans are handled elsewhere.
 */
import { BIRDS } from "./birds.ts";
import { SWIMMERS } from "./fishes.ts";
import { SPECIES } from "./species.ts";

export const BODY_PLANS = [
  "four-legged",
  "bird",
  "fish",
  "sea-mammal",
  "snake",
  "reptile-amphibian",
  "primate",
  "hopper",
  "bat",
  "insect",
  "spider",
  "shell-crab",
  "soft-body",
] as const;
export type BodyPlan = (typeof BODY_PLANS)[number];

const PLANNED: Record<BodyPlan, string> = {
  "four-legged":
    "jaguar, snow leopard, cougar, lynx, caracal, serval, jackal, coyote, dingo, brown hyena, honey badger, badger, raccoon, skunk, otter, mongoose, meerkat, weasel, ferret, civet, genet, red panda, sun bear, sloth bear, african buffalo, water buffalo, bison, yak, ox, wildebeest, gazelle, impala, kudu, oryx, eland, springbok, waterbuck, hartebeest, ibex, mountain goat, bighorn sheep, warthog, wild boar, peccary, okapi, moose, reindeer, elk, llama, alpaca, bactrian camel, mule, pony, tapir, anteater, aardvark, pangolin, armadillo, sloth, koala, wombat, tasmanian devil, platypus, beaver, porcupine, hedgehog, squirrel, chipmunk, mouse, rat, hamster, guinea pig, chinchilla, mole, shrew, capybara",
  bird: "chicken, turkey, guinea fowl, duck, goose, swan, pigeon, dove, sparrow, crow, raven, magpie, weaver bird, sunbird, robin, swallow, hummingbird, kingfisher, woodpecker, hornbill, toucan, parrot, macaw, cockatoo, budgie, canary, owl, eagle, hawk, falcon, kite, vulture, secretary bird, ostrich, emu, kiwi, penguin, pelican, flamingo, heron, egret, stork, crane, ibis, seagull, albatross, puffin, peacock, quail, partridge",
  fish: "tilapia, catfish, goldfish, koi, carp, salmon, trout, tuna, sardine, mackerel, cod, herring, clownfish, angelfish, betta, guppy, barracuda, swordfish, marlin, pufferfish, lionfish, seahorse, eel, stingray, manta ray, shark, hammerhead shark, whale shark, piranha, mudskipper",
  "sea-mammal":
    "dolphin, porpoise, blue whale, humpback whale, sperm whale, orca, beluga, narwhal, seal, sea lion, walrus, manatee, dugong",
  snake:
    "python, boa, cobra, mamba, viper, puff adder, rattlesnake, grass snake, coral snake, anaconda",
  "reptile-amphibian":
    "crocodile, alligator, gharial, lizard, agama, gecko, chameleon, iguana, monitor lizard, komodo dragon, skink, turtle, tortoise, sea turtle, frog, tree frog, toad, salamander, newt, axolotl",
  primate:
    "monkey, baboon, mandrill, vervet, colobus, chimpanzee, bonobo, gorilla, orangutan, gibbon, lemur, bushbaby",
  hopper: "kangaroo, wallaby, jerboa, springhare",
  bat: "fruit bat, microbat, flying fox",
  insect:
    "ant, termite, bee, wasp, hornet, butterfly, moth, caterpillar, fly, mosquito, beetle, ladybird, dung beetle, firefly, grasshopper, locust, cricket, praying mantis, stick insect, dragonfly, damselfly, cockroach, flea, louse, aphid, cicada",
  spider: "house spider, tarantula, orb weaver, jumping spider, black widow, scorpion, tick, mite",
  "shell-crab":
    "crab, hermit crab, lobster, crayfish, shrimp, prawn, barnacle, centipede, millipede, woodlouse",
  "soft-body":
    "snail, slug, earthworm, leech, octopus, squid, cuttlefish, nautilus, jellyfish, starfish, sea urchin, sea anemone, clam, oyster, mussel, coral",
};

export interface Entry {
  name: string;
  plan: BodyPlan;
  status: "ready" | "planned";
}

export function catalogue(): Entry[] {
  const named = (names: string[], plan: BodyPlan): Entry[] =>
    names.map((name) => ({ name: name.replace(/-/g, " "), plan, status: "ready" }));
  const ready = [
    ...named(["cat", ...Object.keys(SPECIES)], "four-legged"),
    ...named(Object.keys(BIRDS), "bird"),
    ...Object.entries(SWIMMERS).flatMap(([key, swimmer]) => named([key], swimmer.plan)),
  ];
  const built = new Set(ready.map((entry) => entry.name));
  const planned: Entry[] = BODY_PLANS.flatMap((plan) =>
    PLANNED[plan]
      .split(", ")
      .filter((name) => !built.has(name))
      .map((name) => ({ name, plan, status: "planned" as const })),
  );
  return [...ready, ...planned];
}
