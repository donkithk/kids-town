# Painted town map and road / plant placement

Art preview stays off unless `?art=abc` or the saved `ktArtAbc` flag is on. `?art=off` wins. With the preview on, the town ground matches the approved open-grass look. With the preview off, the tan 8×8 plots stay.

The live board stays 8×8 plus one locked outer ring. Plaza B is not applied. The review screenshot is not the live map background.

Players can place and remove roads and trees. Existing costs stay: road 10 gold, tree 5 gold. Fence is not added to the four-scene placement UI. A road or tree occupies its cell, blocks a building footprint on that cell, survives reload, and can be removed.

| ID | What |
| --- | --- |
| TC-TOWN-PAINT-01 | Source keeps 8×8, does not apply plaza B, and does not use the review screenshot as the map background. Painted meadow, cobble, stone, and plant cutouts are referenced only for the art-preview look. |
| TC-TOWN-PAINT-02 | Art preview on serves the painted meadow and plant cutouts. Building cutouts stay the locked files. |
| TC-API-TOWN-TILE-01 | POST road on an empty 8×8 cell costs 10, occupies the cell, and GET `/town` still lists it after a fresh read. |
| TC-API-TOWN-TILE-02 | POST tree costs 5, occupies the cell, and survives reload. |
| TC-API-TOWN-TILE-03 | A second POST on the same cell removes the tile. Gold is not refunded. |
| TC-API-TOWN-TILE-04 | A tile on any cell of a 2×2 footprint blocks building placement. |
| TC-API-TOWN-TILE-05 | A tile cannot be placed on a building footprint, outside 0–7, or without enough gold. |
| TC-FE-TOWN-TILE-01 | 「裝飾小鎮」 places a road and a tree on the live map. Adjacent roads both render. Reload keeps them. A second click removes one. A building cannot be confirmed on the occupied cell. |
| TC-FE-TOWN-PAINT-01 | With `?art=abc`, buildable plots are not the tan `ground-plot.svg` diamonds, the meadow is painted, locked cells use warm stone, plants use the painted cutouts, and locked buildings are drawn at about 81% of the previous cutout width. Art off keeps `ground-plot.svg`. |
