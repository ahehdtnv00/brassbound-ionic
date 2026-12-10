# BRASSBOUND v3 — The Second Hand and clockwork enemies

Created with the built-in OpenAI imagegen tool, with transparent_background: true. Original PNGs are preserved byte-for-byte. Runtime atlases are identical copies. Metadata describes source sprite bounds; no pixel-editing or background-removal script was used.

## Inner boss: The Second Hand

Original: source-assets/heart-atlas-original.png (1774 × 887). Runtime: dist/assets/heart-atlas.png. Eight frames: folded hover, spread wings, right dive, exposed heart, left wing, pendulum blade, fallen heart, cage fragment. The narrow pendulum and enamel clock-hand wings deliberately differ from the earlier squat engine shell.

### Exact generation prompt

```text
Use case: stylized-concept.
Asset type: production sprite atlas for BRASSBOUND, a premium hand-crafted 2D side-view pixel-art game inside an abandoned monumental clock tower.
Primary request: draw an original awakened inner clockwork creature called the Second-Hand Watcher. This is a newly revealed boss from inside a huge squat brass engine. It must have a completely different silhouette: a slender, vertically elongated pendulum body, sharp crown-like clock-pointer head, small ivory-amber glowing central lens, dark iron rib cage, long tapered counterweight tail, and two articulated fans of narrow clock-hand blades as mechanical wings. No human face, no muscular humanoid, no round tank shape. Elegant, ominous and physically constructed from brass joints, blackened steel, tiny copper pipes, ivory bone-like enamel clock markers. Red-orange tiny danger lights, not neon.
Style/medium: exquisite deliberately pixel-drawn 16-bit/32-bit side-scroller sprite artwork; crisp hard square pixels, selective dither, readable dark contour, expertly placed brass highlights and dark blue-gunmetal shadows. It should look like real finished game production art, not concept illustration, photo, vector logo or painterly AI art. Palette gunmetal #15232d, warm oxidized brass #9a7142, pale gold #dfc991, ivory light #fff0ba, controlled vermilion #ad4e32. Light from upper left. True orthographic side-game view with slight front-facing symmetry only for the winged creature.
Composition/framing: exactly eight equal, isolated, aligned cells in a four-column by two-row atlas. Wide 2:1 image, ideally 2048x1024. Every sprite is wholly inside its own cell with generous transparent margin; absolutely no overlap, no connecting lines between cells, no frame borders, no captions, no text.
CELL ORDER left-to-right:
TOP ROW 1: full Watcher hovering upright, wings half folded downward like two narrow ceremonial blades. Thin body and long tail clearly visible.
TOP ROW 2: SAME Watcher full body, two blade-fan wings fully spread horizontally, imposing 370:280 visual ratio with narrow 112:220 central trunk. Small amber core in sternum. Same head/tail/details.
TOP ROW 3: SAME Watcher diving to the RIGHT, wings swept rearward, elongated sharp right-facing silhouette, body tilted about 70 degrees clockwise from upright; no speed lines or added effects.
TOP ROW 4: SAME Watcher recovering upright, wings open, breast cage spread to expose a large ivory and pale-teal crystal-core vulnerability. Same identity and construction, no surrounding glow spill.
BOTTOM ROW 1: isolated detached LEFT wing assembly matching that creature, fully extended with three or four clock-hand blade feathers, brass shoulder bearing at the right end, transparent gaps between blades.
BOTTOM ROW 2: isolated long pendulum blade/tail assembly with copper collar and narrow heavy black-metal spear-shaped counterweight, upright.
BOTTOM ROW 3: defeated Watcher wreck resting low on its side, broken folded wings and fallen head, a dim pale-teal core, readable intact enough to recognize the same creature. No gore.
BOTTOM ROW 4: one broken curved blackened-steel and brass cage plate with rivets and two short torn cables, for physically falling debris.
Constraints: genuine alpha transparent background everywhere outside sprites and inside wing gaps; no black or white backdrop, no checkerboard drawn into the art; no ground, no cast shadow beneath sprites; no UI, no letters, no numbers, no watermark. Consistent pixel scale and material rendering in every cell. Keep designs original.
```

## Enemies and two foremen

Original: source-assets/enemies-atlas-original.png (1254 × 1254). Runtime: dist/assets/enemies-atlas.png. Four rows: walker, drone, turret, two distinct minibosses (Freight Warden and Observatory Keeper). The first three rows contain active, attack, vulnerable and disabled forms. Pale-teal disabled cores share the game's restored-power motif.

### Exact generation prompt

```text
Use case: stylized-concept.
Asset type: production enemy sprite atlas for BRASSBOUND, a polished 2D side-view clock-tower action game.
Primary request: sixteen carefully separated enemy sprites in EXACTLY FOUR COLUMNS BY FOUR ROWS; square canvas ideally 1536x1536, sixteen equal square cells. All living side-facing enemies face RIGHT. Transparent background. Orthographic 2D game-side view, consistent pixel scale/material language. Every cell generously padded, every sprite entirely inside its own cell, no overlap or cell borders.
Style/medium: excellent intentionally hand-pixelled 16-bit/32-bit dark steampunk game art, crisp square pixel edges, precise brass highlights, selectively dithered gunmetal shading, fine rivets and joints readable as finished small game sprites. Same premium pixel-art quality as a tiny vermilion-coated repairer and monumental brass clockwork engine. NOT vector, painted illustration, smooth 3D render, photorealism, cartoon eyes, cute toy or noisy AI concept art.
Palette: navy gunmetal #15232d, black iron, oxidized bronze #9a7142, cream gold #dfc991, copper, small dangerous vermilion control cores. A disabled enemy's light turns pale teal, not bright neon. Light from upper left.
ROW 1 — low heavy CLOCKWORK WALKER, 4 short articulated iron legs, broad horizontal brass shell, exposed square red-orange control lens in front, little smokestack and piston joints; no wheels, no animal flesh. Cell1 idle stepping pose. Cell2 SAME walker lunging RIGHT with front legs reaching and rear legs pushing. Cell3 SAME walker recoiling with front shell open exposing its red control lens/copper mechanism. Cell4 SAME walker defeated low flat wreck, folded broken legs, dark body, small pale-teal disabled core.
ROW 2 — airborne SENTINEL DRONE, compact suspended central red lens in brass cage, two lateral thin rotor/clock-blade wings, little downward prongs; not a modern quadcopter. Cell1 hovering full wings width, symmetrical seen from side slightly frontal. Cell2 SAME drone diving down and RIGHT with wings swept back. Cell3 SAME drone stunned with casing parted and core exposed. Cell4 SAME drone crumpled on the ground, rotor blade broken, small pale-teal core.
ROW 3 — fixed COG TURRET, heavy tripod-like anchored square pedestal, horizontal brass barrel facing RIGHT, compact black iron receiver with red-orange control lamp and visible gear. Cell1 poised barrel. Cell2 SAME turret ready to fire, barrel recoiled slightly and breech open with a tiny ivory hot chamber, NO projectile or muzzle cloud. Cell3 SAME turret damaged with side armour open exposing small red control core. Cell4 SAME turret deactivated wreck, barrel drooping and pedestal damaged, pale-teal light.
ROW 4 — larger unique midbosses, same industrial family, must have distinct silhouettes rather than merely enlarged normal enemies. Cell1 FREIGHT WARDEN: enormous broad four-legged cargo-clamp machine, tall armored back, two massive front loading forks/claws and stacked brass pressure gauges, red control core. Cell2 SAME Freight Warden in open-armored stunned pose, one clamp lowered, its core exposed. Cell3 OBSERVATORY KEEPER: large airborne hanging gyroscope, three nested bronze orbital rings around a long ivory/red-lens spindle, twin clock-blade wings and two trailing counterweight chains. Cell4 SAME Observatory Keeper with rings tilted apart, exposed core, one wing folded, vulnerable/recovering pose.
Constraints: genuine transparent alpha outside all sixteen sprites, holes/gaps transparent; no opaque background, no painted checkerboard, no ground or cast shadow; no text, no labels, no UI, no logo, no watermark. Identity/scale consistent within each row. Rich detail organized into clear silhouettes. Avoid extra disconnected specks or effect splashes.
```

