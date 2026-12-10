# BRASSBOUND — the clockwork engine boss

Generated with the built-in image generation tool as a new transparent 4×2 sprite atlas. The existing brass/iron/copper/teal project palette and pixel-art language are preserved. The original image is copied without image editing or resampling.

## Exact prompt

```text
Use case: stylized-concept.
Asset type: production transparent mechanical BOSS sprite atlas for BRASSBOUND, a refined 2D pixel-art clocktower action-puzzle game.
Create ONE new atlas with exactly EIGHT independently usable mechanical sprites in a strict EVEN FOUR-COLUMN by TWO-ROW GRID, 2:1 canvas aspect. Every cell is exactly one quarter of canvas width and half the canvas height. Each object fully inside its own cell, with real alpha-transparent margins. No background, no floor, no cast shadow, no labels or text.

Art direction: an original immense ancient clockwork engine, not a humanoid robot. Industrial Gothic clocktower craft: deep navy gunmetal #111c26 #25323a, dark oxidized brass #9a7142, warm worn brass #b68b4c, aged copper #955b3f, cream edge highlights #dfc991, small pale-teal #8fc6b4 energy apertures. Match exquisite hand-placed 16/32-bit game pixel art, square pixel clusters, restrained dither, selective dark outlines, tactile worn metal, perfectly readable silhouettes at gameplay scale. Orthographic front/side-elevation view, no isometric or perspective tilt. Every straight mechanical walking/striking surface remains actually straight. Consistent top-left light. No smooth airbrush, photorealism, shiny 3D, neon, logos, watermark, cartoon face or eyes. The mood is enormous, ancient and formidable, with beautiful precise mechanical workmanship.

EXACT atlas contents, left to right:

ROW 1, CELL 1 — THE MAIN ENGINE CHASSIS. A massive almost-square vertically mounted iron-and-brass clockwork reactor housing, approximately 1.05:1 width-to-height. A huge perfectly centred EMPTY CIRCULAR CHAMBER in the middle, around 35% of body width, with transparent interior for separately drawn core sprites. Elaborate concentric brass gear teeth frame this opening. Strong dark iron shoulder blocks with round arm-bearing sockets on both outer sides, hanging copper pipework, small pressure-vessel bulges, a tiered top with large fixed winding wheels, heavy symmetrical bottom feet. Entire machine is facing the viewer flat-on. NO limbs extending outside the chassis, NO piston heads, NO coloured glow filling the central hole. The centre hole must be exactly at the object centre. Magnificent readable layered engineering; the central hole and shoulder sockets are the hierarchy, not random little detail.

ROW 1, CELL 2 — CLOSED CORE ARMOUR. A circular heavy reactor iris, front-on and precisely round. Six closed interlocking gunmetal armour blades around a small brass central lock. Thick outer worn brass ring with eight practical rivets, tiny muted amber seams. About 1:1 ratio. Fully opaque closed centre, no exposed energy.

ROW 1, CELL 3 — OPEN CLOCKWORK HEART. A precisely round brilliant exposed reactor core, about 1:1 ratio. A faceted pale-teal-white luminous central heart inside a highly legible concentric aged-brass cog ring, delicate darker secondary gear teeth and three copper braces. Light is contained inside the physical circular object; NO large external bloom, NO smoke. A vulnerable glowing mechanical heart, clearly different from the closed iris but matching its outer diameter.

ROW 1, CELL 4 — DOWNWARD STRIKING PISTON HEAD. A massive low rectangular iron hammer ram, 1.8:1 width-to-height. A dead-straight horizontal bottom striking face, thick worn brass protective corner blocks, navy iron front panel with six bold rivets and a single understated copper inset stripe. Central round shaft coupling rises slightly from the upper edge. No shaft attached. Built to be stretched modestly to the exact game's rectangular hitbox.

ROW 2, CELL 1 — VERTICAL TELESCOPING PISTON SHAFT. A straight tall narrow mechanical rod with three nested navy-steel and tarnished-copper shaft sections, heavy brass collars at top and bottom, approximately 1:3.7 width-to-height. Vertical, not diagonal. Clear telescoping construction, no hammer head. Square industrial fittings rather than organic detail.

ROW 2, CELL 2 — LEFT HALF OF AN ARMOUR SHUTTER. A sturdy slightly semicircular tall iron cover plate, approximately 1:1.5 width-to-height, its inner right edge straight. Dark gunmetal panel framed by riveted worn brass, a small exposed hinge and cog on its LEFT outer edge. No hole, no energy glow. Designed as the left half of a pair of protective core doors; the game mirrors this sprite for the right half.

ROW 2, CELL 3 — LARGE CLOCKWORK RING GEAR. A single precisely round intricate brass gear, 1:1 ratio, twelve strong square teeth, dark inner bevel, six readable iron-and-copper spokes around a smaller hollow centre. Beautiful weathered concentric machinery, no glow. This will visibly turn with the music.

ROW 2, CELL 4 — ONE BROKEN MACHINE FRAGMENT. A single chunky irregular shard of the same gunmetal armour, brass trim and one torn copper pipe, approximately 1.2:1 width-to-height. Jagged but deliberately drawn silhouette, two old rivets, exposed fractured metal edge. Isolated one-piece debris, no separate floating particles, no sparks, no backdrop.

All eight cells contain exactly the requested one isolated object. Maintain generous transparent space between cells and preserve the exact ordering. Production quality matching a finished independently made pixel game, with every item usable directly as a game sprite. Clean alpha edges; no checkerboard baked into the pixels.
```

## Cell order

0. Main engine chassis with empty central chamber
1. Closed reactor iris
2. Exposed clockwork heart
3. Downward piston head
4. Vertical telescoping shaft
5. Left armour shutter (mirror for right)
6. Clockwork ring gear
7. Broken armour fragment

The untouched original is retained as `source-assets/boss-atlas-original.png`. The runtime image is `assets/boss-atlas.png`, with cell and alpha-derived content crop metadata in `assets/boss-atlas.json`.
