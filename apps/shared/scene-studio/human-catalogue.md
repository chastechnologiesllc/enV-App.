# What is in `human.glb`

> **Scene Studio scope:** This catalogue describes capabilities documented by the supplied source kit and its resolver, not the current enV adapter. Scene Studio imports the GLB's default adult scene and adult-authored animation clips only. It does not currently expose child-scene selection, wardrobe fitting, morph/body/face controls, texture or per-part colour changes, or cage fitting.
>
> **Rights status:** The GLB is user-supplied and is not bundled in enV. Its embedded catalogue's blanket CC0 declaration is not supported by item-level credits or license proof for every included mesh, hair, garment, eye, and texture. Verify those rights before redistributing or bundling the assembled model.

No list can hold every human, because people vary continuously. Sliders can be mixed.

## Built

- **Age:** newborn on day one (curled, asleep, swaddled, knit cap), baby, child, teen, adult, elderly, 100+. 150 is fiction (the oldest verified age is 122).
- **Sex:** female and male.
- **Height:** any height in cm, very short, dwarfism (achondroplasia), giant.
- **Body:** thin to very fat, muscular, big belly; bust, hips, buttocks, waist, shoulders and pregnancy (18+ only).
- **Proportions:** head, hand and foot size, leg and arm length, neck length.
- **Face:** 28 shape sliders (nose, lips, mouth, eyes, jaw, chin, cheeks, ears, head shape, forehead, asymmetry).
- **Expressions:** 52 ARKit face units; presets smile, laugh, sad, angry, surprised, cry, sleep, wink, talk.
- **Ancestry:** African, Asian and European face shapes, and mixes.
- **Skin:** 12 photo textures (young/old, female/male), 10 Monk tones, freckles, vitiligo, acne, scar, birthmark, tattoo, albinism.
- **Hair:** bald, short, crop, tidy, afro, bob, long, ponytail, braid, bun. Any colour.
- **Facial hair:** short beard, moustache, goatee, stubble.
- **Eyes:** 9 colours, two different colours, two kinds of glasses.
- **Posture and limbs:** hunched, scoliosis, bow legs, knock knees, limb differences (forearm, upper arm, lower leg, thigh, either side).
- **Mobility aids (adults):** wheelchair, crutches, white cane.
- **Movement:** stand, idle, walk, jog, sit, talk, dance, pick up, fold arms, yes, no, crouch, carry walk, wave, newborn curl, hands on a pregnant belly.
- **Clothes:** casual, suit, work overalls, dress, kimono, hooded robe, shoes, boots, flats, hats, earrings, baby swaddle.
- **Mix and match:** t-shirt, polo, sweater; trousers, long skirt, cargo trousers. Any garment can take a new colour or pattern (ankara, stripes, checks, or your own image).
- **Your own clothes:** add an OBJ garment with `add_clothing.py` from the source kit.

## Rough

- Agbada: a boxy test shape without proper sleeves.
- Baby and toddler clothes are adult shirts and jeans shrunk to fit.
- Toddlers are a blend of baby and child.
- Intersex is only an adult blend of female and male.

## Not yet

- A proper agbada, iro and buba, gele, hijab and other traditional wear.
- Cornrows, locs, long curly hair, long full beards.
- Separate face shapes for South Asian, Middle Eastern, Indigenous American, Pacific and Aboriginal Australian people.
- Down syndrome features, cleft lip, finger and toe differences, facial paralysis, burns, stretch marks.
- Prosthetic limbs, hearing aids, braces.
- Crawling, being carried, breastfeeding poses.
- Hair and cloth that swing when moving.

## Using it in your engine

```js
const s = resolve(gltf.userData.human, { age: 30, sex: 'female', hair: 'braid', top: 'tshirt',
  bottom: 'skirt', patterns: { bottom: 'ankara' }, pose: 'walk' });
```

1. Take the body `s.mesh` (`adult` or `child`) and its cage `cage_adult` or `cage_child`. Add `s.morphs` to both.
2. For each name in `s.items`, take the mesh `<name>@adult` and call `fit(cage, _REF, _W, _OFF, mesh.extras.scale)` to fit it to this person. This works for children too.
3. Hide body triangles whose three `_MHID` numbers are all in the worn items' delete lists.
4. Multiply positions by `s.scale`, move the bones to `s.joints`, recalculate the inverse bind matrices and normals.
5. Skin: texture `skin_<s.skinTexture>` times `s.skinFactor` (linear colour), then `s.overlays`. Hair and brow textures are grey, so tint them with `s.hairColor`.
6. Play the clip `s.animation`. Multiply the `motion` node movement by this person's hip height divided by the default hip height.
7. `s.tints` and `s.patterns` recolour garments: `colour * clamp(brightness / item.meanLum, .35, 1.5)`, in linear colour.
8. For the belly pose on any size, call `holdBelly(meta, s, points)`.
9. `s.extras` are add-ons: swaddle on the Hips bone and cap on the Head bone (scale by height / 0.5 m), wheelchair and crutches beside the adult.

## Phone notes

- On a 1 GB phone, build each person once, then free the cage and sliders.
- The file is about 30 MB.

## Under-18 rule

Ages 0 to 17 use a separate body with no bust, hip, buttock, waist or pregnancy sliders, and the resolver ignores those settings. Keep it that way.

## Sources

- The supplied catalogue attributes body shapes and face units to MakeHuman / MPFB2 data, described as CC0 and packaged in NAVER's Anny; this does not establish the provenance of every mesh in the assembled GLB.
- The supplied catalogue attributes hair, skin, eyes, and clothes to MakeHuman community assets via a Heaven3D GitHub package, described as CC0. It does not provide the exact source URL or item-level license evidence, so this claim remains unverified for those assets.
- The supplied catalogue attributes movements to Quaternius Universal Animation Library and describes them as CC0.
- The supplied catalogue credits the Monk Skin Tone Scale to Ellis Monk / Google under CC BY 4.0. Retain that attribution when the swatches are used: [skintone.google](https://skintone.google).
