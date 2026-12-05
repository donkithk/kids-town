# How the batch 1 cutouts were made

Originals in `originals/` are the locked PNGs. SHA-256:

| File | SHA-256 |
| --- | --- |
| `building-library.png` | `a6c2c21038125fe5e714088d5177e6ed927164180f47da4b7f6bc2cb3bc9af7f` |
| `building-shop.png` | `4d9a9e33ab969a406d81ca631734ef34310afff7567146d63b4fc54bf50624ec` |
| `building-bank.png` | `cf856cdd4f386056b6b2cb96ccf837825172dc7ca7d8020b9bd80b2861fd3da2` |
| `building-gym.png` | `a8976b21fe321c6a8014804fbdb43336f5233c04bee42ae3af07e1cbababfa64` |
| `building-farm.png` | `bf9453d908b3d6dd9d74b46b8ffb2e9d54efc3136e02233fde827c2e8dc7ae93` |

`scripts/derive_art_abc.py` rewrites only `derived/`. It does not edit the PNGs.

These files are already 1024×1024 RGBA. The field outside the building is alpha 0. They are not cream JPEGs, so the guild cream flood is not applied: that flood measures distance from the corner color, and the corner here is black, which would eat dark stone and wood.

Each `derived/building-*-cutout.png` is the alpha bounding box of the locked PNG. That is the same last step as the guild cutout: the sprite is the building, not a transparent square. Pixels inside the box are copied. Nothing is redrawn.

Accepted leftovers stay in the pixels: the farm roof is a plain gable rather than a gambrel, plus an extra stone chimney; the bank porch and pediment sit slightly off-centre toward the front-left.

The town sprite pins the bottom of that crop to the bottom of the origin pad and sets the width to the pad width. The existing CSS contact shadow is not replaced.
