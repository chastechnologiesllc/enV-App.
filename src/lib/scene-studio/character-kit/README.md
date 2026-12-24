# Character kit

Draws a person for a `character` layer in a Scene Studio scene. It is all text, so everything can be edited.

| To change                                                         | Edit                                         |
| ----------------------------------------------------------------- | -------------------------------------------- |
| The drawing itself (outlines, hair, jacket)                       | `master-anime.ts`: one tagged path per shape |
| Controls, their limits, funny presets, faces, hair, hats, clothes | `tune.ts`                                    |
| Ages and body measurements, rules for children                    | `body.ts`                                    |
| Movement, looks and colours                                       | `index.ts`                                   |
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

Not built yet: side and back views, walking and sitting, whole-body physics, click-to-edit in the app,
and Android and iOS support.
