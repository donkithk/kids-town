# How the batch 2 cutouts were made

Originals in `originals/` are the locked PNGs. SHA-256:

| File | SHA-256 | Take |
| --- | --- | --- |
| `building-hospital.png` | `b451b4681702a824183d5f20e0e72fa5c279240260308636d88a1b32adb35cdc` | first take |
| `building-workshop.png` | `d1b0f255f8e885f4b7fcf90c4833fd9205cd0c7581e1b200368b4e0c5bc33745` | first take |
| `building-lighthouse.png` | `c15e84316aef804b3b1a79ca7970156b7244d242d49c4a6cbed1fe075a39d9d5` | first take |
| `building-arena.png` | `263e6821461ee97b97ee7c26b467ad7aa086582ff461305b3747aacdaf5c28c4` | take 2 |
| `building-observatory.png` | `5e4bd6bc480b3251b92238dc7393e93f2b4a3ebc2f4a27b3e987cbd408a33b15` | first take |

`scripts/derive_art_abc.py` rewrites only `derived/`. It does not edit the PNGs.

These files are already 1024×1024 RGBA. The field outside the building is alpha 0. They are not cream JPEGs, so the guild cream flood is not applied: that flood measures distance from the corner color, and the corner here is black, which would eat dark stone and timber.

Each `derived/building-*-cutout.png` is the alpha bounding box of the locked PNG. That is the same last step as the guild cutout and the same crop used for batch 1: the sprite is the building, not a transparent square. Pixels inside the box are copied. Nothing is redrawn.

Accepted leftovers stay in the pixels: the hospital has more timber framing and a clearer gable than the cream/stone-led brief, and the door reads as one leaf rather than a double door; the workshop roof is a regular gable rather than a strong saltbox, and some window panes are slightly blue; the arena is more circular than a strong oval, has a mid-wall wood band, and some outer window panes are slightly blue.

The town sprite pins the bottom of that crop to the bottom of the origin pad and sets the width to the pad width. The existing CSS contact shadow is not replaced.
