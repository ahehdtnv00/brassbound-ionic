# Upright service pipe

Created with the built-in image generation tool on 2026-12-10 for BRASSBOUND. The project object atlas was visually inspected for palette, wear, and pixel texture before generation. This is a new standalone asset; it does not replace an earlier atlas.

## Source and runtime files

- Generated source: `/workspace/scratch/e63dda943723/generated_images/exec-a808214a-d494-4593-b28b-97fc574df265.png`
- Runtime copy: `dist/assets/service-pipe.png`
- Geometry metadata: `dist/assets/service-pipe.json`
- Source dimensions: 1531 × 1027, RGBA; alpha range 0–255.
- SHA-256: `c8464c3b62a3d3ef3aaff4acb91060435684658f70597b6dc64ae1b678c587c3`
- The generated PNG was copied byte-for-byte. The runtime crops its transparent padding with sourceRect; no painted pixels or alpha were edited.

## Crop and animation geometry

The alpha ≥ 8 bounds are (145,60)–(1372,984). The runtime source rectangle adds a two-pixel margin: [143,58,1231,928]. The pipe mouth standing plane is source y=230; the near inside edge is y=333. These source coordinates become normalized mouthY and frontY in the JSON. The physical barrel spans 58 world pixels from rim to base; mapping those landmarks produces a visible sprite about 104 × 71 world pixels.

The whole pipe is drawn behind the traveller, then its foreground lip and barrel are drawn again in front. Only the visual transit pose is clipped; physical jumps and falls retain their regular sprite. Entry aligns for 20% of the transition, descends from 18% to 88%, and fades only after 90%. Exit reverses the descent and ends exactly at the collider's standing plane.

## Generation prompt

```text
Use case: stylized-concept.
Asset type: one production sprite for a detailed pixel-art side-scrolling clockwork game.
Create a SINGLE upright open-topped industrial pipe, isolated with a genuinely transparent background. The visible sprite silhouette is about 104 units wide by 70 units tall: a short, stout cylindrical steel body with a broad oval mouth at its top, and a low bolted bottom flange. Front-facing orthographic side-game view with only enough downward perspective to show the deep open mouth; no tilt. The pipe opening faces straight upward, clearly large enough for an adult character to climb down. The top has a very thick worn brass elliptical rim, with a near-black dark hollow opening inside. The full inner opening must remain very dark and empty. The front half of the thick brass rim visibly overlaps the steel barrel below.
Style: richly textured, crisp hand-painted pixel art with clustered square pixels and sharp edges, like a high-quality detailed 2D steampunk game atlas, not smooth vector art. Restrained navy shadows, weathered dark steel-teal cylindrical body, tarnished ochre/brass rim and base couplings, small brass bolts, fine chipped wear and subtle rust. Soft upper-left highlights painted into the sprite, no cast shadow outside the object.
Composition: one centered pipe only, generous transparent padding on every side, entire object visible. Horizontal-to-vertical object silhouette ratio approximately 1.49:1. The body is mostly below the mouth, while the rim occupies about the upper quarter of the silhouette.
Constraints: open hole at top, cylindrical body, no lid, no hatch, no side door, no hinges, no wheel, no ring handle, no extra pipes, no plinth, no wall, no frame, no sign, no labels, no letters, no runes, no glow, no character, no scenery, no ground, no opaque background, no multiple views.
```
