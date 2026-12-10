# Integrated defender artwork — v4.4

Date: 2026-12-10. BRASSBOUND, creator credit 강서준 / Joy K.

## Purpose and approved design

The old renderer added geometric top plates, blades or spikes above complete enemy illustrations. This replacement places the service cover, cast spikes and cutting structures in the painted machine itself. The approved v4.3 freight foreman rig remains unchanged.

The two source sheets are a ground row pair (walker / turret) and an air row pair (drone / observer). Each row has four states: idle, attack, recovery or exposure, and powered-off wreck. All four enemies share dark teal enamel, muted brass, gunmetal and amber optics. No external geometric hazard ornament should be painted above these sprites.

| Type | Physical dimensions | Integrated state cue |
| --- | --- | --- |
| walker | 48 × 42 | Hinged flat service cover, no chimney above the safe top |
| turret | 52 × 58 | Three spikes cast/riveted directly into sloped upper armor; all live poses remain dangerous |
| drone | 58 × 38 | Horizontally compact cutting shroud connected to central motor and stabilizers; all live poses retain upper teeth |
| observer | 124 × 76 | Hinge-mounted cutter wings: active/attack raised, only vulnerable recovery folded below a flat central cover |

Use observer folded recovery only when the actual enemy state is stompable. A normal recovery state alone must not bypass shield rules. The turret's front housing opens without removing its upper spikes. Art poses do not replace actual physics state.

## Exact sources and preserved originals

All artwork was generated with the built-in image generation tool. No image editing or alpha cleanup was applied in Python or another editor. The final runtime PNGs are byte-identical to their generated originals.

- Ground reference inputs: existing `../assets/enemies-atlas.png` and [warden-concept.png](./warden-concept.png).
- Ground original: [ground-defenders-original.png](./ground-defenders-original.png).
- Ground runtime: `assets/ground-defenders.png`, 1774 × 887 RGBA, 1,169,800 bytes.
- Ground SHA-256: `21090ec7c7d678b5258010b0f88ea0be5493d3289ecfb01d33d99409b6aaadbf`.
- First air reference inputs: existing enemy atlas and the new ground sheet.
- Initial air result: [air-defenders-initial.png](./air-defenders-initial.png). It was retained because it was the actual input to the correction pass.
- Final air original: [air-defenders-original.png](./air-defenders-original.png).
- Air runtime: `assets/air-defenders.png`, 1774 × 887 RGBA, 749,895 bytes.
- Air SHA-256: `2d74d48a1f86ef92f87ec639a8c3db9e9776fad84bdb64d10db604ffede9a03b`.

The initial air pass was corrected because the small drone was too tall for 58 × 38 and the observer's attacking wings looked too similar to its folded vulnerable state. The final pass compacted the drone shroud, raised the attack blades and restored transparent gutters. The corrected image is the one used in runtime.

Ground alpha is 58.60% fully transparent; final air alpha is 81.13% fully transparent. Both have alpha range 0–255. Image dimensions do not divide into four equal integer-width cells: the conceptual grid is 443.5 × 443.5. Use explicit source rectangles and attachment positions, not repeated integer cell stepping.

## Renderer handoff and measured bounds

The following are read-only alpha>128 bounds, not instructions to fit each pose independently. Preserve a common row canvas, core position and baseline. Runtime JSON and final visual registration are owned by the presentation implementation task.

| Sheet / frame | Visible bounds [x,y,w,h] |
| --- | --- |
| ground 0 walker idle | [42,135,349,250] |
| ground 1 walker charge | [460,135,410,250] |
| ground 2 walker recovery | [930,147,364,238] |
| ground 3 walker wreck | [1361,209,390,176] |
| ground 4 turret idle | [54,496,333,335] |
| ground 5 turret fire | [499,496,332,335] |
| ground 6 turret exposed | [942,497,333,334] |
| ground 7 turret wreck | [1379,545,346,287] |
| air 0 drone idle | [57,167,311,189] |
| air 1 drone attack | [502,170,306,186] |
| air 2 drone recovery | [930,172,319,184] |
| air 3 drone wreck | [1377,183,342,165] |
| air 4 observer idle | [56,565,335,191] |
| air 5 observer attack | [502,536,325,220] |
| air 6 observer vulnerable | [983,581,247,175] |
| air 7 observer wreck | [1397,601,299,141] |

Ground baselines are approximately y385 for the walker and y831 for the turret. The three live turret spike tops are y496–497. Nominal vertical scales of 42/(385−135) and 58/(831−496) are sensible starting points. Charging and collapsed extents must not cause per-frame rescaling.

Turret idle has an approximate native muzzle center (382,666), optical slit (275,614), physical-body pivot x190, and ground y831. A uniform top/sole fit leaves the native muzzle a few pixels below the actual gameplay emission y−3. The presentation owner may render the original painted barrel as a separate source crop to register the physical muzzle and recoil; this must reuse the art rather than introduce a replacement geometric cannon. Actual muzzle emission is body.x + facing × (body.w/2 + 8), body.y−3.

Observer active core centers are approximately (234,661), (677,661), (1118,661); its lower body tip is y756. Do not confuse that lower tip with the core center. Attack-wing candidates are left hinge (603,613) → tip (505,536) and right hinge (733,613) → tip (825,536). These same painted wings can be pivoted continuously around their bearings. Active capacitor centers are approximately (176,671) and (278,671); dark exposed-frame capacitor centers approximately (1067,671) and (1173,671). Use native painted inactive slots for shield depletion, not floating UI bars.

The source art itself has been visually reviewed. Final 1× game composition, barrel/wing pivot extraction, physical contact registration and runtime JSON remain presentation-owned checks.

## Exact ground generation prompt

```text
Use case: precise-object-edit.
Asset type: a production replacement sprite atlas for TWO ground enemies in the existing BRASSBOUND pixel action game.
Input image 1 is the OLD enemy atlas: retain the industrial world and the identities of its small four-legged walker and stationary cannon turret, but redesign their bodies so the upper surface is structurally integrated. Input image 2 is the approved freight foreman concept: use its clear dark-teal enamel masses, muted brass, gunmetal joints, crisp dark pixel outlines and restrained amber optics as the style reference. Do NOT include the freight foreman itself.

Output ONE genuine transparent RGBA sheet, landscape 2:1, approximately 1536 by 768. EXACTLY four equal columns and two equal rows, eight invisible cells, generous transparent gutters, no drawn grid, NO text/labels/numbers. Right-facing orthographic side-view production sprites, feet on a common floor baseline WITHIN EACH ROW. Same camera, pixel scale, light direction and source registration across all four poses of each character. Hard-edged hand-placed pixel clusters, clean commercial 2D game sprite style. Deliberate low-resolution design enlarged without smoothing, not painted texture or a smooth vector drawing.

TOP ROW: FOUR-LEGGED CLOCKWORK WALKER.
Actual game body is 48 wide × 42 high logical pixels. Think about a 192×168 image-pixel sprite at 4× enlargement, centered within a 384×384 cell, feet at cell-local y312 and top contact at y144. The whole silhouette must read at 48×42. A squat deep teal boiler chassis, four short articulated gunmetal legs (near/far pairs separated by readable negative space), brass joint collars and two solid planted pairs of feet. One small forward amber lens. A broad flat STEEL SERVICE COVER is the actual top of its chassis, attached directly with two rear hinges, a thick bevel and riveted lip casting a short shadow onto the body. No separate board or floating plate. The cover is the highest part and clearly a safe stompable surface; absolutely NO chimney or pipe above it. Body is low and sturdy, not cute.
Column 1: idle, planted legs, closed service cover.
Column 2: charging gait, front and rear leg pairs exchanged in a strong short running step, slightly braced body, SAME cover/top/eye registration as column 1. No speed streaks.
Column 3: hit/recovery, legs bent and body mechanism under strain, a small front maintenance panel exposes amber machinery. The same broad safe top cover remains closed and in the same source position. No flash or particles.
Column 4: powered-off collapsed wreck of this exact walker, lowered chassis and folded legs on the SAME foot baseline, dark lens, recognisable service cover, no explosion.

BOTTOM ROW: SPIKED CONTROL TURRET.
Actual static body is 52 wide × 58 high, with its cannon muzzle protruding only 8 logical pixels beyond the front edge. At 4×, nominal body about 208×232 image pixels, centered within its 384×384 cell; foot baseline local y312, physical top y80. A heavy squat pedestal with two broad mechanical supports, one stout right-facing cannon at mid-height, a dark teal armored central housing with a small amber optical slit. Its cannon muzzle corresponds approximately to logical (+34, -3) from body center. It is NOT a person or a robot holding a gun.
CRITICAL DESIGN: Exactly THREE short dangerous steel spikes are CAST/RIVETED DIRECTLY INTO THE TURRET'S SLOPED UPPER CARAPACE. The spikes grow out of thick inclined armor plates, with visible dark roots, shared bevels, matching material wear and contact shadows. The back spike is slightly lower and follows the slope; the whole upper silhouette is one coherent armored carapace. The spike tips occupy the physical top boundary. There is absolutely NO horizontal rectangular spike platform, NO flat crown, NO floating triangle row, NO duplicate upper roof behind them. Spikes use muted gunmetal with small brass mounting collars, not bright ivory or white triangles.
Column 1: idle, cannon forward, armor closed, all three integrated spikes visible.
Column 2: firing posture, cannon recoils on its own barrel slide, a small breech gap is visible, supports remain planted. Preserve the same body/upper-spike registration and muzzle emission point. Do NOT paint a muzzle flash.
Column 3: recovery/exposed front housing with a narrow amber core visible, but upper sloped carapace and THREE dangerous spikes remain attached and in the SAME position. Recovery must NOT look safe to jump on.
Column 4: depowered wreck, barrel lowered, pedestal collapsed slightly, same spikes still attached to the broken carapace, lens dark, SAME ground baseline, no scattered debris outside the cell.

All eight sprites belong to one art direction: dark navy outlines, deep oxidized teal panels, restrained warm brass edges, muted steel, one amber light source. Calm readable shapes, 20–30 purposeful color clusters rather than micro-greebles. Strong silhouettes, credible integrated hinges/pivots and cast armor. Preserve large transparent gaps between limbs and supports. The two enemies may have different heights but each one's four poses must share an identical logical canvas and attachment origin.

ABSOLUTELY NO UI overlays, floating health bars, labels, letters, numbers, clocks, decorative dials, giant gears stuck on top, flags, cloth, checkerboard pattern, scenery, ground, cast shadow, glow haze, extra parts, extra characters, photorealism, soft gradients, airbrush, 3D render or blurred edges. Genuine alpha transparency outside every sprite.
```

## Exact initial air generation prompt

```text
Use case: precise-object-edit.
Asset type: integrated production replacement sprite sheet for TWO flying enemies in the existing BRASSBOUND pixel action game.
Reference 1 is the old enemy atlas: the old small drone and large observatory guardian belong to this clocktower industrial world, but their upper cutting weapons must now be structurally part of their bodies. Reference 2 is the approved NEW ground-defender sheet: MATCH its deliberate hard pixel clusters, muted dark teal enamel, brass bands, gunmetal, amber optics, readable calm surfaces, bold mechanical outlines, and restrained commercial pixel-game art direction. Do not include any ground enemy or freight foreman in this sheet.

Output ONE genuinely transparent RGBA sprite sheet, landscape 2:1, about 1536 by 768. EXACTLY FOUR equal columns and TWO equal rows; eight invisible cells; no labels/numbers/grid. Generous transparent gutters around every sprite. Predominantly right-facing 2D side view, slight side-depth allowed only to distinguish structural supports. Every row is the SAME enemy across four poses, with the SAME central body/core pivot and nominal source canvas. Deliberately readable at actual gameplay sizes, not micro-detailed illustration.

TOP ROW — SMALL PATROL CUTTER DRONE, logical body 58 wide × 38 high.
A compact autonomous industrial flying mechanism, with ONE small amber forward lens in a deep-teal central motor pod. Around the pod is a substantial CIRCULAR CUTTING SHROUD mechanically connected to the motor by THREE visible short stout radial support arms. The outer shroud has a few short asymmetric steel saw teeth, including clearly dangerous teeth at the very top. The shroud is part of the motor housing; it must not look like a saw icon floating above a separate flying character. A small pair of side stabilizer fins is attached to the same hub, simple and sturdy, NOT elaborate bird wings. No separate rotor crown. Silhouette approximately 1.53 times wider than tall; a different shape from the large winged guardian below.
Column 1: active hover, shroud and teeth clear, amber lens forward.
Column 2: attack/dive configuration, side stabilizers angled back, housing braced, SAME hub pivot. All dangerous cutting teeth remain part of the upper silhouette. No movement streaks.
Column 3: recovery or damaged configuration, one small body panel exposes amber winding, upper cutting shroud STILL ACTIVE and visibly sharp. It is NOT safe to stomp. Same core pivot.
Column 4: powered-off drone wreck, lens dark, shroud and supports bent together as one recognizable assembly, resting low in its cell, no explosion, no debris outside the cell.

BOTTOM ROW — LARGE OBSERVATORY GUARDIAN, logical body 124 wide × 76 high.
A stern, imposing airborne surveying engine, visibly larger and structurally different from the drone. Its broad central deep-teal motor housing carries ONE amber observation aperture, two small inset shield-energy chambers, and a large machined brass hub. Attached to this hub are TWO long articulated swept steel/teal cutter WINGS, each with a very clear round hinge and one broad blade section, substantial negative space between wings and body. No tiny feather clusters. These are functional folding mechanical cutters, not angel wings, not a bird face, not a clock. Upper edges and wing roots form a coherent protective carapace.
CRITICAL: In active poses, its dangerous cutting edges form the UPPER silhouette and are visibly connected to hinge bearings. In its exposed pose the same cutter wings FOLD DOWN AND BACK BESIDE THE BODY so ALL sharp tips sit BELOW a broad flat central brass service surface. The vulnerable pose must visibly present a safe flat upper landing area with no spike, blade, horn or thin mast above it. There must be a convincing hinge path between the open and folded wings. The central core location is constant.
Column 1: shielded active hover, swept cutter wings spread, upper cutting edges exposed, shield chambers lit a restrained amber, core mostly armored. Wide imposing silhouette.
Column 2: attack configuration, cutter wings angle forward/down for a diving stroke, roots and steel edges braced, amber aperture bright. Do NOT move the central body/core origin or draw an unrelated shape.
Column 3: vulnerable recovery: BOTH cutter wings deliberately folded down alongside the body, pointed edges below the flat central service cover; front armor open with a clear amber core, inset shield chambers dark. This is the ONE safe-to-stomp flying-guardian pose. Preserve source body/core position.
Column 4: fully depowered wreck of this same guardian, both wings folded and collapsed low around the dark central hub, optical aperture and shield chambers dark, coherent fallen machinery, no energy glow or explosion.

Cohesive material: muted navy/gunmetal dark outlines, broad oxidized teal enamel panels, restrained warm brass borders and hinge collars, small amber illumination. Sharp intentional pixels with limited clusters, lightly worn edges. All hinges, teeth, wings and housings must share the same pixel scale, lighting, material shadows and occlusion. NO weapons merely pasted above or outside the character. The small drone and large guardian must have clearly different silhouettes.

Do NOT paint external shield bubbles or floating rings: only physical structural cutting rings and inset shield chambers. No UI, healthbars, names, numbers, clocks, banners, cloth, smoke, light rays, particles, backgrounds, floor, shadows, checkerboard, smooth gradients, vector strokes, painterly texture, photorealism or 3D render. Genuine transparent alpha around each complete isolated sprite; do not crop extremities.
```

## Exact air correction prompt

Reference image: [air-defenders-initial.png](./air-defenders-initial.png).

```text
Use case: precise-object-edit.
Edit ONLY this existing eight-sprite air-defender atlas to correct its gameplay proportions and hazard-pose clarity. Preserve the SAME two machine identities, dark teal/brass/gunmetal/amber palette, hard pixel style, materials, details, 4-column × 2-row layout, and genuine transparent alpha. Do not invent new enemies. Do not introduce new effects or background.

Three tightly scoped corrections:
1. TOP ROW, all four small patrol drones: their current cutting-shroud silhouette is too tall. Redesign the shroud as a compact horizontally oval industrial cutting guard seen in side view, with shorter upper/lower arcs and two longer sideways stabilizer fins. Keep the central motor pod and amber optic recognizable. The COMPLETE live silhouette must be about 1.5 to 1.6 times wider than tall, appropriate to a 58×38 game body, not a near-circle. Top cutting teeth remain visibly connected to the same guard. All three live poses must retain sharp dangerous upper edges. Keep a common central pod pivot across the row. Do not simply blur or stretch pixels.
2. BOTTOM ROW, SECOND COLUMN ONLY, guardian ATTACK pose: the current downward-folded wings are too similar to the vulnerable pose. Raise and sweep both blade wings UP AND OUT into an aggressive attack brace. Their sharp upper edges must clearly project ABOVE the central brass housing, visibly hinged to the same two round shoulder bearings. Keep the central body/core fixed and shield chambers lit. This pose is dangerous to jump onto. It must not present a flat safe top. The bottom-row THIRD column remains the ONLY vulnerable pose, with both blades folded down and beside the body, dark shield chambers, visible amber core, and a broad flat safe top. Preserve that distinction.
3. Layout registration and margins: give every sprite at least 24 image pixels of transparent margin from its cell boundaries and at least 48 between neighboring sprites. The guardian currently reaches across the first/second cell boundary: reduce all four guardian pose footprints equally and recenter each on the same cell-local core position. Keep their proportions identical across the row. Preserve full wings, no clipping. Keep every live central core/pod at the same cell-local position.

Bottom-row first active-hover and third vulnerable poses should otherwise remain as designed. The fourth column of both rows remains a powered-off recognizable wreck with dark optics, not a different robot. Final output is ONE clean 4×2 transparent sheet, same wide 2:1 composition, no labels, no grid, no shadows, no ground, no UI, no floating hazard icons, no ghosted previous poses, no new decorative parts. All functional blades must remain part of the machine's painted structure.
```

