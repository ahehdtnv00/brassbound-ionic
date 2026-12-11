# BRASSBOUND — ending clocks

Created with the built-in image generation tool. The runtime PNG and this original preserve the exact generated RGBA bytes. No resampling or image editing was applied after generation. Source frames and alpha-derived content bounds are in `assets/ending-clocks.json`.

## References

`assets/objects-atlas.png` and `assets/mechanisms-atlas.png` were inspected and supplied as style references. The first sheet's clocksmith workbench, walnut crate, brass gear and the second sheet's iron machinery establish the material palette and upper-left lighting.

## Generation prompt

Use case: stylized-concept.
Asset type: transparent 2D pixel-art clock sprite atlas for the existing BRASSBOUND game.
Input images: Image 1 is the project's existing object atlas, STYLE REFERENCE ONLY, especially the bottom-right clocksmith workbench, brass gear and wooden crate. Image 2 is the mechanical atlas, STYLE REFERENCE ONLY. Do not reproduce either sheet.
Primary request: create exactly TWO separate new clock sprites in a strictly even TWO-COLUMN, ONE-ROW atlas, with true transparent background and generous transparent margins. Complete objects; nothing crosses the middle line. Both sprites should match the reference's detailed weathered 16/32-bit game art, same upper-left warm light, dark navy outlines, bronze/chipped brass, muted dark walnut, cream enamel, sharply stepped pixel clusters and restrained highlights. They will be displayed about 60–80 logical pixels tall beside the existing bench. No soft gradient edges, smooth vector icons, modern UI, 3D photorealism, blur, or glow.
LEFT CELL: a small antique clocksmith's mantel clock, strict frontal/side-scroller orthographic view, approximately 4:5 silhouette. A gently arched dark walnut cabinet with chunky stepped contours, tiny worn brass corner brackets, top cornice, two short feet on a heavy straight base, visibly layered side molding and subtle wood grain. Round aged cream enamel dial in its upper 60%, a worn brass circular bezel with sparse small black hour ticks all the way around. Important: NO clock hands; include ONLY one very small dark center axle. In the lower quarter a dark recessed vertical pendulum window, EMPTY black-green interior without a pendulum rod or bob; game animates these independently. A short tiny brass winding shaft protrudes from lower left cabinet side, near the bottom quarter. Warm but muted weathered brass trim. No text, logo or numeral lettering. Keep dial centered, and its center easily identifiable.
RIGHT CELL: a round matching antique street-clock head ONLY (no pole, no long bracket). A dark blue iron rear casing with chipped bronze rim and four rivets, tiny crown mounting lug, shallow bottom socket, subtly aged cream enamel dial with sparse black hour ticks around entire circumference. Important: NO hands, only a tiny center axle. Same texture/pixel density/color and left-upper lighting as the left mantel clock and references. No lettering or symbols, no red/green pressure-gauge sectors.
Output must be genuinely alpha transparent between and around sprites, no checkerboard graphic, no floor or scene. No shadow outside the objects. Coherent carefully drawn game assets, not a concept illustration.

## Targeted correction prompt

Use case: precise-object-edit. This is the transparent two-cell BRASSBOUND clock atlas. Make exactly ONE correction to the LEFT mantel clock: move its small protruding winding knob/shaft from its current mid-low position down to the LEFT SIDE of the heavy bottom base, at approximately 90 percent of the clock's total height (the shaft center just above the left bottom corner brass bolt, about 80 source pixels above the feet). Remove the old higher knob cleanly. The shaft should still protrude left and be the same small scale and material. Preserve the entire mantel cabinet, handless clock dial, empty pendulum window, colors, crisp pixel texture, lighting, borders, and proportions. Keep the RIGHT round clock entirely unchanged. Preserve canvas and exact two-cell layout, true transparent background, and all objects complete. NO new clock hands, NO background.

## Animation registration

The winding shaft is registered to the existing wrench target `(490, 377)`. The mantel clock sits on the bench; its lower edge is occluded by the bench's original textured front rail. Animated hands use discrete pixel segments and the pendulum starts only after the repair cue. Street heads share the same clock atlas and their posts use the existing metal-girder pixels.
