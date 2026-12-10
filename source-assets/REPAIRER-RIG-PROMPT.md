# Repairer articulated rig — v4.4

Date: 2026-12-10. BRASSBOUND, creator credit 강서준 / Joy K.

## Intent and identity

This rig keeps the existing repairer: a weathered brass diving helmet with pale-teal viewport, faded vermilion coat and scarf, dark trousers, leather/brass work boots and heavy gloves. It separates that same character into overlapping limbs for full-body running, jumping, kicking, wrench swings, wrist grappling and hanging. It does not introduce a new costume or a differently proportioned hero.

The original reference was `../assets/repairer-atlas.png`, inspected before generation. The new image was created with the built-in image generation tool using that file as a reference. No image editing or alpha cleanup was applied after generation.

- Preserved generated original: [repairer-rig-original.png](./repairer-rig-original.png).
- Runtime image: `assets/repairer-rig.png`.
- Runtime metadata: `assets/repairer-rig.json`.
- Dimensions: 1448 × 1086 RGBA; 4 columns × 3 rows; nominal cell size 362 × 362.
- Bytes: 557,471.
- SHA-256: `a2acc8acbfc88b0d8a5ed7aa1defe8fb90f6504c21aeea9e2182bb8ca419c93c`.
- Alpha range 0–255, with 82.67% fully transparent pixels.
- The runtime image and preserved original have identical bytes.

## Metadata contract

The part names are the root renderer contract. **rect values are absolute source-image pixels; pivot, tip and attachment coordinates are relative to the part's own rect.** Do not treat these pivots as image-global coordinates.

| Part | rect [x,y,w,h] | Local pivot | Local tip |
| --- | --- | --- | --- |
| helmet | [86,96,202,220] | [106,196] | [109,12] |
| torso | [440,76,192,295] | [109,157] | [111,28] |
| upperArm | [820,115,150,205] | [94,49] | [45,171] |
| forearm | [1168,158,186,109] | [30,52] | [132,58] |
| thigh | [90,458,194,221] | [59,45] | [148,189] |
| shinBoot | [452,456,190,251] | [55,39] | [68,194] |
| scarf | [756,508,275,142] | [226,51] | [23,115] |
| launcher | [1153,521,219,115] | [52,56] | [204,56] |
| wrench | [43,854,282,108] | [68,59] | [269,54] |
| openHand | [449,832,195,134] | [27,74] | [185,46] |
| fist | [818,847,155,113] | [29,62] | [133,58] |
| sole | [1180,838,183,135] | [24,94] | [162,38] |

The metadata also records a few local `attachments`: viewport/vent, torso neck/shoulder/hips, wrist/grip, sole/heel/toe, launcher muzzle and hand grips. They are supporting anchors, not separate painted UI marks.

- Helmet pivot is its neck-base overlap; its tip points toward the crown.
- Torso pivot is the belt/hip region and its tip is the neck. Long coat tails extend beyond the hip into the upper-leg area, as in the existing character.
- The painted rounded shoulder area is a coat overlap cap. Register the upper arm at the torso shoulder attachment so the shared material covers the joint during rotation.
- Upper arm is shoulder → elbow. Forearm is elbow → neutral glove grip; a separate wrist attachment is available.
- Thigh is hip → knee. Shin/boot is knee → ankle. The shin source knee-to-ankle length is approximately 155px, and its painted sole is 49px below the ankle. With a 13px knee-to-ankle bone, this leaves approximately 4.1px of boot below the ankle.
- Scarf attaches at the right-side neck wrap and trails left.
- Launcher attaches at the wrist/grip and ends at the visible right-facing barrel opening. Use that same transformed tip for the rope origin so the rope leaves the wrist device, not the torso center.
- Wrench attaches at its dark handle grip and points to its open jaw. The open/clenched hands share the original glove identity.
- The forearm sprite already contains a neutral closed glove. When using a different hand, clip at the wrist or cover the original glove with the selected matching hand rather than drawing two visible hands.
- The sole sprite is a separate shallow underside view of the original boot for a readable kick pose.

The torso slightly crosses its nominal cell-row boundary, but there is clear transparent space before the next part. The explicit torso crop includes the complete coat hem. The shin/boot crop deliberately excludes the tiny coat pixels above its own part. Do not derive part bounds from integer cells alone.

At initial delivery, the generated art and metadata were handed to the player-pose implementation. The table above records that authoring handoff; the current runtime JSON is the authority for subsequently refined pivots and crops.

## Runtime authoring note · v4.4

The rig is now consumed by [game-player-motion.js](../game-player-motion.js), [game-renderer.js](../game-renderer.js), [game-combat.js](../game-combat.js) and [game-physics.js](../game-physics.js). The original PNG is unchanged. The current [repairer-rig.json](../assets/repairer-rig.json) adds overlapping `shin` and `boot` crops from the original `shinBoot` region, allowing the ankle and planted sole to move independently. The `fist` pivot is refined to its palm grip so the tool sits in the glove. These are runtime registration changes, not new painted parts or altered image bytes.

`getPlayerPose` solves the complete pose from actual motion, attack, rope and death state. Running uses travelled distance and a planted-foot interval; arms and legs use two-bone joints. The three-strike sequence is wrench swing, backhand and kick. The first two strikes use a downward wrench arc when airborne. `getPlayerStrike` provides the same contact path to the visible wrench/boot and to the physical attack sensor. `getGrappleGrip` provides the launcher muzzle to both the rendered wrist and the real rope constraint. When attacking while attached, the rear hand keeps the cable and the front hand performs the strike.

The renderer reuses these source parts with continuous transforms; it does not load thousands of complete character PNGs. The published source module remains the authority for joint lengths, stride and attack timings, which may be tuned without changing the generated image. Preserve the crop-local coordinate contract, overlapping collars and distinct shin/boot pivots when authoring additional motions. Do not fit each part independently to its opaque bounds.

[ANIMATION-SYSTEM.md](ANIMATION-SYSTEM.md) describes the runtime contracts and relevant regression files. [player-motion.test.mjs](../tests/player-motion.test.mjs) covers joint continuity, planted feet, actual kick contact, aerial strike and wrist-to-rope registration. Root owns the final assembled 1× visual, camera and browser review; this note records implementation and test scope without claiming an unperformed device review.

## Exact generation prompt

Reference image: existing `../assets/repairer-atlas.png`. The built-in call used `referenced_image_paths` and `transparent_background: true`.

```text
Use case: precise-object-edit.
Asset type: articulated player-character production rig sheet for BRASSBOUND.
The attached image is the EXISTING repairer hero animation atlas. Preserve this EXACT character's identity, proportions, clothing colors, material style and hand-crafted pixel detail. This is the same anonymous adult clocktower repairer, not a redesign: weathered round brass diving helmet with a pale teal circular side viewport and a small dark right-facing vent; faded rusty vermilion long work coat, red scarf, leather waist belt and small tool pouch, dark charcoal trousers, leather/brass work boots and heavy gloves. No face or eyes visible. No chibi proportions or new armor. Match the original's muted palette and pixel clusters.

Convert the existing character into TWELVE isolated modular parts for fluid full-body run, jump, kick, wrench-swing, grappling and hanging animation. All components are 2D SIDE VIEW FACING RIGHT, at a common source pixel scale, with enough hidden joint overlap to rotate without gaps. The complete assembled hero remains around 60–64 game pixels tall. Think of roughly 6–8 enlarged image pixels per game pixel; helmet is roughly 16 game pixels tall, torso/waist about 23, thigh about 12 and shin/boot about 15, with overlap at the joints. Preserve the original adult repairer's silhouette rather than exaggerating the head.

Output ONE transparent RGBA sheet, exactly FOUR columns × THREE rows, twelve invisible equal cells, roughly 1536×1152. Generous transparent padding between cells. Draw ONE specified isolated component per cell. Do not draw a grid. Do not enlarge each small hand separately to fill a cell: keep a common consistent source scale and clear proportions. No full assembled hero anywhere on the sheet.

CELL ORDER, left to right:
ROW 1:
0. HEAD / HELMET: complete round worn brass diving helmet facing right, pale teal circular viewport, right-side dark vent, lower dark neck collar and a short hidden neck plug for overlap. NO shoulders, torso, scarf or loose decoration.
1. TORSO + WAIST COAT: the rusty-red work coat body from collar to belt/hips with the original dark leather belt, brass buckle and small side tool pouch. Complete side-view torso silhouette, short overlapping coat hem over the hip socket. NO head, arms, hands or legs. Shoulder and hip attachment regions must have sufficient painted coat material to hide rotating limb seams. Do not add a separate human neck.
2. UPPER ARM: one rusty-red coat sleeve from a rounded shoulder overlap cap to a rounded elbow overlap, slightly bent relaxed right-facing construction. Small seam and restrained worn edge; NO hand, forearm or torso. Include 2–3 game pixels of overlapping sleeve material beyond both joint centers.
3. FOREARM + CUFF + NEUTRAL GLOVED HAND: one short sturdy forearm, original cream/brass wrist cuff and dark work glove at the right end. Elbow overlap on left, wrist cuff and compact neutral closed hand on right. Side view, elbow-to-wrist axis mostly horizontal so the joint centers are clear. The glove can be replaced by the separate hand poses below.

ROW 2:
4. UPPER LEG: one dark charcoal trouser thigh from broad rounded hip overlap to knee overlap, slightly angled down-right. Cloth folds and seam matching original pants. NO shin, boot or torso.
5. LOWER LEG + BOOT: one matching dark trouser shin with a round knee-overlap at top, worn leather/brass ankle cuff and large RIGHT-facing work boot with a flat dark sole. Keep the original boot shape, not a futuristic armored foot. Enough ankle and knee material for rotation.
6. RED SCARF / TAILS: the original faded red scarf as an isolated neck wrap with two short trailing cloth tails extending to the LEFT. One coherent fabric piece with a clear attachment root at the RIGHT. It will be layered behind the helmet and coat. Preserve ragged pixel edges but do not add smoke, ribbons or particles.
7. WRIST GRAPPLE LAUNCHER: one compact worn brass/steel magnetic launcher that can attach to the hero's wrist. Clearly visible short barrel points RIGHT with a dark muzzle opening at the far-right tip. Left attachment collar for the wrist, small functional bolts, subtle teal insert. NO cable, rope, chain, projectile, hand or whole arm. Its emission point must be a clear painted part of the muzzle.

ROW 3:
8. HANDHELD WRENCH: one sturdy long workshop wrench laid horizontally toward the RIGHT. Dark worn grip at LEFT, forged warm-grey metal handle, open wrench jaw at RIGHT. This is a physical handheld repair tool, no energy blade, no attached hand, no arm. Preserve readable silhouette at about 25–30 game pixels long.
9. OPEN HAND: one dark leather work glove with visible palm and separated but compact fingers extended toward the RIGHT for reaching/grabbing. Wrist cuff/overlap at LEFT, matching exactly the hand size of cell 3. No arm.
10. CLENCHED GLOVE: the same hand as a compact closed fist facing RIGHT, matching size and cuff position of cell 9; no arm.
11. KICKING BOOT SOLE DETAIL: the same work boot's underside in a shallow side/underside view, heel LEFT and toe RIGHT, dark tread blocks, restrained brass/leather edge. Matching cell 5 boot size. No leg. It is a physical sole sprite for a kick pose, not a motion effect.

Render all parts with the same pixel grid, dark navy/gunmetal outlines, original warm-brass patina, muted red coat, charcoal fabric, pale teal viewport. Light consistently from upper-left. Large enough joint overlap collars that shoulder/elbow/hip/knee rotations stay covered. Individual parts should have natural hidden rounded ends rather than abruptly cut transparent straight joints. Every extremity fully visible inside its own cell.

ABSOLUTELY NO labels, numbers, letters, grid, arrows, pivot markers, UI, ground, cast shadows, background, checkerboard, glow haze, action trails, sparks, ropes, detached duplicate parts, cute/cartoon facial features, vector smoothness, photorealism, airbrush or 3D rendering. Genuine alpha transparency between all components.
```

