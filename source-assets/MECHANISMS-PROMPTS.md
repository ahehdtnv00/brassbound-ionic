# BRASSBOUND — mechanisms atlas

Generated with the built-in image generation tool. This is a new transparent 4×2 atlas, with the existing project sprites inspected as a visual style reference. No image editing or resampling is applied to the original.

## Exact prompt

```text
Use case: stylized-concept.
Asset type: production-ready transparent sprite atlas for BRASSBOUND, a polished 2D side-view pixel-art clocktower physics game. Create ONE new seamless-style asset sheet with exactly EIGHT separate complete mechanical objects, laid out in a STRICT EVEN 4-column by 2-row grid, 2:1 overall aspect ratio. Every cell is exactly one quarter of canvas width and half of canvas height. Leave generous fully transparent margins inside each cell; never overlap cells; no separators, letters, numerals, labels, watermark or background.

Style: exquisite restrained hand-drawn 16/32-bit pixel game art, deliberate square pixel clusters and selective dark outlines, gently weathered material detail, not smooth digital painting, not 3D render. Match the project's established miniature iron crate / brass gear / brass lantern sprites: solid navy gunmetal, aged oxidized brass, worn copper, warm cream highlights, only tiny pale teal glass accents. Palette #111c26 #25323a #9a7142 #b68b4c #dfc991 #8fc6b4 and muted copper #955b3f. Orthographic 2D side view, straight horizontal walking surfaces, consistent light from upper left, no cast shadows on the transparent background. Objects must remain readable when scaled to approximately 30–100 screen pixels. Refined material wear, chunky well-placed rivets, mechanically believable joints.

EXACT order, read left to right:
ROW 1 / CELL 1: A long low-profile industrial conveyor belt section. Approximately 3:1 width to height. Dark segmented tread across a dead-straight horizontal top surface, two brass end rollers and four small idler rollers under the tread, copper-rimmed steel side housing. No supporting legs, no arrows, no items on the belt. The top segmented belt is visibly continuous.
ROW 1 / CELL 2: A long low-profile industrial freight-lift platform. Approximately 3.5:1 width to height. Flat straight iron walking surface, a reinforced navy iron girder underneath, aged brass corner fittings and two tiny upward cable eyelets near its ends. No cabin, no tall posts, no cables extending outside the platform. This is the movable platform alone; external rails will be drawn in the game.
ROW 1 / CELL 3: An upright floor-mounted pull lever. Compact heavy iron pedestal with brass bolts, a visible circular brass pivot at the lower middle, long narrow dark iron lever arm leaning slightly left, a muted copper-red round grip, a small pale teal indicator glass on the pedestal. Clear silhouette, approximately 1:1.7 width to height.
ROW 1 / CELL 4: An upward-pointing steam nozzle with an attached red-copper valve wheel and short bent pipe. A broad vent mouth points straight up, sturdy dark iron base, brass collar and readable circular valve wheel on its right. No emitted steam or smoke in the image. Approximately 1.6:1 width to height.

ROW 2 / CELL 1: A long weathered fragile iron beam. Approximately 4:1 width to height. Flat dead-straight horizontal top surface, dark iron body with rusty brass brackets at either end, one clear branching fracture across the centre, a few hairline cracks in the plating. The intact beam is still one connected solid object. No debris detached outside it.
ROW 2 / CELL 2: A round pressure gauge. Warm ivory dial with sparse dark tick marks but NO numerals or lettering, bronze circular rim, a simple black centre hub with NO needle (the game draws the moving needle), a short copper pipe socket below. One tiny muted teal safe sector and one tiny rust-red pressure sector. Clean readable face, about 1:1.15 width to height.
ROW 2 / CELL 3: A small ornate brass checkpoint sign on a short navy iron post and broad base. Rectangular plaque containing ONLY a simple lantern silhouette pictogram, no text. A tiny teal indicator jewel. About 1:1.4 width to height.
ROW 2 / CELL 4: A compact triangular mechanical bridge support bracket. A heavily riveted navy iron right-angle brace with a diagonal strut, worn brass corner shoes and a small central gear bearing. Side view, approximately 1.5:1 width to height.

Maintain the exact eight-object arrangement. All sprites are individually isolated with true clean alpha transparency, no black backdrop, no floor, no checkerboard. Every object complete and uncropped. Preserve practical walking-surface geometry on the conveyor, elevator platform and fragile beam.
```

## Cell order

0. Conveyor belt
1. Freight lift platform
2. Pull lever
3. Steam nozzle and valve
4. Fragile beam
5. Pressure gauge
6. Checkpoint sign
7. Bridge bracket

Runtime cell crops and alpha-derived content bounds are recorded in `assets/mechanisms-atlas.json`. The full original is preserved in `source-assets/mechanisms-atlas-original.png` and copied without modification into `assets/mechanisms-atlas.png`.
