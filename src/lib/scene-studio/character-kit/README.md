# Character kit

Draws a person for a `character` layer in a Scene Studio scene. It is all text, so everything can be edited.

| To change                                                         | Edit                                         |
| ----------------------------------------------------------------- | -------------------------------------------- |
| The drawing itself (outlines, hair, jacket)                       | `master-anime.ts`: one tagged path per shape |
| Controls, their limits, funny presets, faces, hair, hats, clothes | `tune.ts`                                    |
| Ages and body measurements, rules for children                    | `body.ts`                                    |
| Actions, springs, blinking, eyes and speech                       | `motion.ts`                                  |
| Looks, colours and how movement bends the drawing                 | `index.ts`                                   |
| Men, babies, suit, fists, walking stick                           | `variants.ts`                                |

In a path, `p` is the body part, `d` the path (absolute M, L, C, Z only), `f` the fill and `s` the line.
Colour tokens: `$s` skin, `$h` hair, `$j` top, `$p` bottom, `$o` shoes, `$t` hat, `$b` accent; add `S` for shade, `H` for light.

To add a control: add it to `CONTROLS` in `tune.ts`, use it there, and run `npm run test:scene-studio`.
The test fails if a control changes nothing.

```json
{
  "type": "character",
  "position": [360, 1150],
  "size": [10, 540],
  "character": {
    "sex": "male",
    "age": 30,
    "cartoon": "goofy",
    "wear": { "hat": "crown" },
    "action": "wave"
  }
}
```

`position` is where the feet stand. The second `size` number is how tall in pixels a 180 cm person is.

To act out several things in one layer, use a timeline: `"timeline": [{"at": 0, "action": "idle"}, {"at": 2, "action": "wave"}]`.
Joints move on springs, so actions blend into each other. Actions are listed in `motion.ts`.

Physics: jumps follow gravity; `"pushes": [{"at": 2, "force": 3}]` shoves the person (about 0.5 is a nudge, 3 knocks an
adult over, then they get up); `"wind": -1` to `1` blows hair and clothes. Weight and age change speed, jump height and
balance. Soft-body bounce on chest and hips is off for children.

Facing front/back/left/right and walk/run actions exist; layer physics turns a moving person sideways. Not built yet: collisions between people or with objects, a floppy ragdoll, sitting, holding objects, click-to-edit in the app,
and Android and iOS support.
