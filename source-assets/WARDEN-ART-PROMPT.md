# Freight foreman / 운송감독관 art redesign

Date: 2026-12-10. Production asset for BRASSBOUND. Author credit remains 강서준 / Joy K.

## Scope and provenance

The previous freight guardian combined a detailed full-body sprite with unrelated shield/gauge/armor overlays. This revision replaces that visual structure with one coherent design and its matching articulated parts. The approved design uses a broad pressure cap, deep teal boiler, one amber optical lens, one hydraulic ram arm and two clear jointed legs.

Both images were created with the built-in image generation tool. No Python or other image editing was applied. The runtime PNG is an exact byte copy of the generated production sheet.

- Preserved concept: [warden-concept.png](./warden-concept.png), repository path `source-assets/warden-concept.png`. This is an exact byte copy of the approved generated concept.
- Original generation location: `/workspace/scratch/e63dda943723/generated_images/exec-5de68c9c-76d4-4644-8349-6e22d2bae9ce.png`
- Concept dimensions: 1266 × 1242 RGBA.
- Production original: `/workspace/scratch/e63dda943723/generated_images/exec-32f3f2d1-f5b0-4576-8aa9-73d38a20d997.png`
- Runtime production copy: `dist/assets/warden-rig.png`
- Production dimensions: 1536 × 1024 RGBA, 3 columns × 2 rows.
- Runtime SHA-256: `a698ea322b29b890169dcb556c692c40c432ab971c81e4148fa89735a214eb5c`.
- Runtime bytes: 1,369,567.

The image viewer can show brown RGB around the sprites, but background sample (500, 300) is RGBA (28, 25, 21, 0). 68.46% of the image is fully transparent; sprite interiors are typically alpha 253–254. Very faint edge alpha exists outside the solid parts, so runtime crop rectangles should be explicit rather than taking the entire nonzero-alpha bounding box. Do not draw the entire sheet as a background.

## Initial draft rig / crop contract

This section preserves the initial art handoff, including its approximate attachment points. It is historical design input, not the final runtime configuration. The approved implementation is recorded in the final implementation section below and in `dist/assets/warden-rig.json`. Coordinates below are SOURCE IMAGE PIXELS. For crop-local coordinates, subtract the sourceRect x/y.

| Part | sourceRect [x,y,w,h] | Key source-pixel points |
| --- | --- | --- |
| torsoClosed | [32,112,448,328] | shoulder (335,300); rear hip (126,410); front hip (318,410); lens (445,236); pressure surface y118, span approximately x61–388 |
| torsoOpen | [544,112,448,328] | exactly x+512 from closed pivots; core (725,300) |
| ramArm | [1074,141,432,250] | shoulder (1143,209); elbow (1222,333); muzzle (1493,320) |
| upperLeg | [175,632,150,228] | hip (266,691); knee (222,818) |
| lowerLegBoot | [618,621,260,286] | knee (758,671); ankle (734,845); sole center (748,901); toe (865,876) |
| wreck | [1020,626,510,302] | ground baseline around y918; body-center placement pivot approximately (1264,915) |

Cell grid origin is (0,0), cell size 512 × 512. Tight alpha>128 visible bounds, which are NOT necessarily the chosen common animation crops:

- torsoClosed: [35,118,445,319].
- torsoOpen: [545,118,446,319].
- ramArm: [1078,145,423,241].
- upperLeg: [177,634,146,225].
- lowerLegBoot: approximately [620,623,254,287]; the right edge of its nominal grid cell contains one faint pixel from the neighboring wreck, excluded by the explicit crop.
- wreck: approximately [1024,629,495,294].

Closed and open torso use identical 448 × 328 crops translated by exactly 512 pixels, preserving pressure-cap/head/shoulder/hip registration. Open panels expose the amber core without lifting the pressure cap. The runtime logical torso target is 80 × 50 including the top cap and small head. Keep the pressure cap at the physical top and the two boot soles at the physical floor. Rotate and position the limb parts using the defined joint centers; do not overlay unrelated boss shutters, dials, bars or additional decorative armor. The arm's default source angle is bent down-right; rotate as a complete rigid mechanism around its shoulder to align its muzzle with the gameplay emission point. Leg length must come from hip/knee/sole distances, not the crop-box dimensions.

Approved shape intent: a squat, wide boiler, a thick flat cap that clearly serves as the stomp target, restrained brass edge accents, clearly separated circular joints, large work boots, and transparent negative spaces between the two legs and under the arm. Two instances of the same thigh/shin parts may be articulated; shade the rear limb modestly darker in Canvas if needed. The wreck is a final collapsed powered-off form, not an explosion sprite.

## Exact concept prompt

```text
Use case: stylized-concept.
Asset type: ONE isolated production-ready enemy concept for a premium 2D pixel action game, on genuine transparent alpha.

Design a completely NEW "freight foreman" industrial biped. This must be coherent mechanical character design, not an assortment of decorative steampunk objects. Show its ENTIRE silhouette facing RIGHT, almost orthographic 2D side view, just enough three-quarter depth to distinguish two legs. A restrained dark navy / deep oxidized teal enamel / muted warm brass / gunmetal palette with ONE small amber lens. Thoughtfully hand-placed crisp pixel clusters, the quality of a beautifully art-directed commercial sprite. Enlarge a modest-resolution roughly 120 by 96 pixel design with hard nearest-neighbor edges: big readable planes, deliberate stepped diagonals, limited shading. Do not fill it with micro-detail.

Silhouette and construction:
1. Highest point of the ENTIRE character is a broad, flat, horizontal brass pressure lid on top of a squat vertical boiler torso. This lid is an actual thick stompable pressure cap, about three quarters of torso width, with a clean uninterrupted level top. Its top surface must visibly read as a place the player can land. Nothing extends above it.
2. One dark teal enamel boiler body, with restrained brass bands at top and bottom, large calm surfaces, a few purposeful seams. Torso occupies at most 55 percent of the character's complete width.
3. A short head projects from the front-right of the torso, below the cap, with a single round warm amber optical lens. Distinct and readable, not an extra gauge.
4. Exactly TWO solid articulated legs, each with clear circular hip and knee pivots, simple upper and lower leg segments, large stable metal work boots. Legs occupy about 40 percent of overall height. One nearer leg and one darker rear leg, with a broad visible transparent gap between them. Knees slightly bent in a heavy grounded idle pose. Both boots on the same imaginary floor line.
5. Exactly ONE forward-right hydraulic ram/cannon arm, attached at a visible circular shoulder. A short upper arm descends to a visible elbow joint; its chunky horizontal hydraulic forearm and flat-ended ram muzzle project to the right, below the amber head. Keep a large transparent gap under the arm and above the front leg. The muzzle does not point at the viewer.
6. Clearly separate these major masses: top pressure cap, boiler body, amber head, articulated ram arm, two legs. Anatomically plausible mechanical pivot relationships.

Composition: character alone centered in a square transparent canvas, generous empty margin around every extremity, approximately 80 percent canvas height, complete boots and muzzle, no cropping. Very subtle material wear in a few pixel clusters, no painterly brush texture. Clear dark outer edge, brass highlights only on meaningful edges, deep teal body is the dominant mass. Calm neutral idle stance.

Absolutely NO clocks, watch faces, ornamental dials, gauges, cloth, banners, hanging fabric, horns, chimneys, flags, floating HUD, bars, tick marks, labels, text, pedestal, floor, cast shadow, environment, extra robots, extra limbs, giant rear circle, overlaid shields, attached piles of gadgets, glossy 3D rendering, photorealism, gradients, blur, glow haze, or decorative greeble. Do not make it cute. It must remain readable as a coherent strong two-legged guardian at 104 by 84 game pixels.
```

## Exact production prompt

Reference image: [warden-concept.png](./warden-concept.png). The built-in call used `referenced_image_paths` with its original generation path listed above and `transparent_background: true`; the preserved project copy has identical bytes.

```text
Use case: precise-object-edit.
Asset type: production sprite rig sheet for the SAME freight foreman mechanical guardian in the attached concept. Preserve its identity, materials, amber lens, deep teal boiler, brass pressure cap, chunky industrial ram, circular pivots, and exact restrained pixel-art language. Convert the character into SIX isolated reusable parts. This is not a new character and not a collage of unrelated machines.

Output: one genuinely transparent PNG sheet, landscape 3:2 composition approximately 1536 by 1024. Exactly THREE equal columns and TWO equal rows, six invisible equal cells with generous transparent gutters. Do not draw the grid. Only one specified isolated part in each cell, no labels or numbers. Clean alpha.

Main requested proportion improvement: make the boiler torso LOWER AND WIDER than the reference. Its logical extent, including its cap and short attached amber-lens head, is roughly 80 pixels wide by 50 high. The final assembled character will be about 104 wide by 84 high, with legs about 40 percent of full height. Do not reproduce the tall cylindrical body from the reference. Make a wide industrial boiler with a squat rounded rectangular mass, calm teal panels, purposeful seams and restrained warm brass edges. The wide FLAT pressure cap is the highest part and visibly a stompable plate. Nothing rises above it. The head is small, projects to the RIGHT, with exactly one amber lens.

CELL CONTENTS, read left to right:
TOP LEFT / cell 0 — torso CLOSED: only the wide dark teal boiler torso, flat brass top pressure cap, short right-facing amber-lens head, visible circular shoulder socket on near side, and small circular hip attachment sockets along bottom. NO arms, NO legs. Keep a broad readable closed armor panel.
TOP MIDDLE / cell 1 — torso OPEN: exactly the same torso silhouette scale, location within its cell, top-cap baseline, head position, shoulder socket and hip socket coordinates as cell 0. The FRONT armor panels have split slightly apart to reveal a single warm amber mechanical energy core inside. Keep the top pressure lid flat and in the SAME position as the closed version. Do not raise the lid or grow the torso. NO arms, NO legs. Closed/open must be interchangeable frames with fixed attachment pivots.
TOP RIGHT / cell 2 — the COMPLETE single hydraulic ram arm: standalone bent arm, circular SHOULDER pivot at upper LEFT, stout dark upper-arm link descending diagonally to a clear circular ELBOW pivot, then a chunky SHORT horizontal teal-and-steel hydraulic forearm ending in its flat brass ram muzzle toward the RIGHT. One connected mechanism, compact and heavy, approximately 50 by 28 logical pixels. No torso or head attached.
BOTTOM LEFT / cell 3 — ONE standalone upper leg / thigh: a clear circular HIP pivot at top, one short stout dark-metal link angled slightly down-right, circular KNEE pivot at bottom, approximately 13 by 19 logical pixels. Only this thigh. No shin, foot, or torso attached.
BOTTOM MIDDLE / cell 4 — ONE standalone lower leg with large industrial boot: circular KNEE pivot at top, sturdy shin descending to a large heavy right-facing work boot with brass toe cap and thick flat dark sole. Approximately 27 by 25 logical pixels. No thigh or torso attached.
BOTTOM RIGHT / cell 5 — the SAME complete character as a collapsed DEPOWERED wreck: wide teal boiler resting low, pressure cap displaced slightly but still recognizable, its two legs collapsed naturally and hydraulic arm lowered. Lens and core are dark, no energy or explosion. Unified mechanical corpse, not a pile of arbitrary scraps.

Rendering: hand-designed hard-edged PIXEL ART, deliberate stepped diagonals and sizeable readable pixel clusters, limited navy/gunmetal/deep teal/muted brass palette with amber energy. Preserve one common pixel scale and outline thickness across ALL six cells. Torso cells may use roughly 400 by 250 image pixels, small leg parts should stay proportionally small within their spacious cells, do NOT magnify the tiny leg parts to fill the cell. Cell 0 and 1 have the exact same crop origin and body registration. Enough transparent padding that no part can touch another cell. All parts face right. Slight side-view depth only, never front-facing.

NO text, labels, numbering, grid lines, floor, shadows, background, unrelated parts, extra full character, diagrams, UI, clocks, ornamental gauges, cloth, banners, tick bars, separate shields, tiny greeble, painterly texture, blur, photorealistic or 3D render. Preserve alpha around and between the parts.
```

## Final implementation and review

Root approved the final assembled result after viewing the actual scene at 1× and the detail crop at 4×. The approved proportions widen the torso and leg support while retaining the original generated art. The runtime review image is [warden-runtime-review.png](./warden-runtime-review.png); root owns preservation of that scene crop.

The following values were read directly from the final `dist/assets/warden-rig.json` and `getWardenPose` / `_wardenTorso` renderer implementation on 2026-12-10.

| Rig setting | Approved runtime value |
| --- | --- |
| Physical body | 104 × 84 logical pixels |
| Lid to hip / hip to floor | 50 / 34 logical pixels |
| Shin knee to sole | 19 logical pixels |
| Distance for a walking cycle | 46 logical pixels |
| Torso horizontal multiplier | 1.25 × the vertical torso scale |
| Torso horizontal offset | −8 logical pixels at the nominal size |
| Upper/lower leg width multiplier | 1.15; joint-to-joint length remains registered |
| Standing foot offsets from hips | Rear −5 / front +6 logical pixels |

The vertical torso scale is `50 / (410 − 124)` at nominal size. The horizontal multiplier and offset are applied to the torso, shoulder and hip attachments together, so the arm and legs remain connected to the same painted sockets. Limb geometry is solved from these transformed attachments. The rear leg is drawn at 0.78 opacity to separate depth; no new unrelated mechanical overlays are added.

### Final crops and registration

All coordinates in this table are absolute source-image pixels. The six generated cells remain unchanged. The seventh runtime crop, `cap`, reuses the existing painted lid from `torsoClosed`; it is not a newly painted part.

| Runtime part | sourceRect [x,y,w,h] | Runtime pivot and attachment data |
| --- | --- | --- |
| torsoClosed | [32,112,448,328] | pivot [224,124]; shoulder [335,300]; hips [126,410] / [318,410]; optic [447,235] |
| torsoOpen | [544,112,448,328] | pivot [736,124]; shoulder [847,300]; hips [638,410] / [830,410]; core [725,300]; optic [959,235] |
| cap | [54,118,342,58] | pivot [223.5,124]; contactX [65,382] |
| ramArm | [1074,141,432,250] | shoulder pivot [1143,209]; muzzle tip [1493,320] |
| upperLeg | [175,632,150,228] | hip pivot [266,691]; knee tip [222,818] |
| lowerLegBoot | [618,621,260,286] | sole pivot [748,907]; knee [758,671] |
| wreck | [1020,626,510,302] | ground pivot [1264,928]; logical width 112 |

Both torso frames use `bodyStartY: 174`. The torso draw omits its painted lid; the existing `cap` crop is rendered once at the physical stomp-contact width. Its source contact interval [65,382] maps to 104 logical pixels, with the cap centered over the collider. The fixed top contact is `enemy.y − 42`, and planted soles are registered to `enemy.y + 42` at the nominal size.

The authoritative projectile origin is `enemy.x + facing × 60, enemy.y − 8`. The arm connects the transformed shoulder to this emission point at the firing instant. Cocking, kickback and recovery rotate the complete arm around its shoulder instead of shrinking the arm artwork. The muzzle flash uses the real shot-event position when available. Both left-facing and right-facing poses mirror the same registered rig.

### State and approval rules

- Ordinary `recover` remains closed. Only `enemy.vulnerable && !enemy.defeated` selects `torsoOpen`; opening is not inferred merely from a recovery animation.
- Defeat first collapses the live articulated pose, then blends into the matching depowered wreck. No independent armor or gauge overlays are reintroduced.
- Root approved the concept, production sheet and final 1× scene / 4× detail assembly. The final review specifically accepted the 1.25× torso width, −8 offset, 15% leg-width increase and wider stance.
- The generated PNG bytes remain unchanged. The runtime production file still has SHA-256 `a698ea322b29b890169dcb556c692c40c432ab971c81e4148fa89735a214eb5c`, identical to the generated original. The preserved concept still has SHA-256 `252d3a734afae0075a2c1d2dcff005ec0da00062a5337646c96876f5fd57beb7`.
- This documentation update changes only this Markdown file. The final rig JSON and renderer remain owned by the presentation implementation task.

