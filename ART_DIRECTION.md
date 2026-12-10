# BRASSBOUND · 태엽의 심장

An original browser physics adventure by 강서준/Joy K · Ionic Studio.

## Visual direction

A broken clocktower hangs above an abandoned industrial city. A lone repairer with a worn vermilion coat and a brass monocular helmet carries a magnetic tether. The tower's dark stone, oxidized brass, iron beams and occasional pale teal power cores form a restrained palette. The game fills the screen; its interface reads like a finished game, with a short title screen, restrained in-game HUD, chapter transitions, checkpoints, and a complete ending.

Production assets are generated specifically for this game using the built-in image generator: a character animation atlas, a separate machinery atlas, and two layered environment paintings in a coherent crisp pixel-art style. The actual game draws these assets, rather than displaying a concept image as a substitute for gameplay. Physics-driven ropes, moving weights, light particles, sparks and parallax are rendered at runtime.

## Play direction

Four authored chambers teach moving and jumping, magnetic swinging, moving a weight onto a pressure plate, navigating suspended platforms, and reaching the clocktower's heart. Matter.js handles rigid-body collisions and constraints. Magnetic ropes retain momentum and do not push when slack. Cores are optional score collectibles so the main route remains approachable. Checkpoints and immediate restarts make mistakes inexpensive.

Controls: A/D or arrows to move, Space to jump, hold pointer to attach the magnetic tether, release to detach, W/S or mouse wheel to reel. An additional keyboard tether and on-screen controls keep the game playable without precise pointer input.

## Asset prompts

The exact production prompts and source image paths are recorded in ASSETS.md after generation.
