# The room's models and paintings

Made with Meshy (meshy.ai) on 2 December 2026 for the attic games room (`src/battle-table/room/models.ts`). Each
model: a reference picture (Meshy text-to-image, `gpt-image-2-6-sunburst`), then image-to-3D with smart topology
(`meshy-t2.5`, about 6-8k triangles, PBR textures), then every texture shrunk to 1024 pixels (JPEG where there is no
transparency). The paintings are Meshy text-to-image pictures shrunk to 1024 wide. The work files, the prompts in full
and a ledger of every task and its credits live outside the repo, in `C:\AI\mc-room` on the PC that made them
(`meshy.py make|picture|shrink`).

| File               | What                                                                                       | Credits |
| ------------------ | ------------------------------------------------------------------------------------------ | ------- |
| `table-chair.glb`  | Red leather button-tufted swivel tub chair (the table)                                     | 24      |
| `chesterfield.glb` | Chestnut leather Chesterfield wingback armchair                                            | 24      |
| `floor-plant.glb`  | Fiddle-leaf fig in a terracotta pot                                                        | 24      |
| `floor-lamp.glb`   | Antique brass floor lamp, pleated linen shade                                              | 24      |
| `pendant.glb`      | Woven rattan pendant shade                                                                 | 24      |
| `harbour.jpg`      | Oil painting: an old harbour town at golden hour                                           | 9       |
| `study.jpg`        | Oil painting: chess by lamplight in a book-lined study                                     | 9       |
| `rug.jpg`          | An antique Persian rug, top-down                                                           | 9       |
| `radio.glb`        | 1940s walnut valve radio (Settings)                                                        | 24      |
| `spines1-3.jpg`    | Rows of old book spines, front on (invented titles)                                        | 9 each  |
| `bookcase.glb`     | Classic walnut bookcase, cupboard below (back wall; fitted to each section by `fitInto`)   | 24      |
| `frame.glb`        | Matching walnut cabinet frame, open (scenario and hero shelves; nine-sliced by `fitFrame`) | 24      |

A model added here keeps to the same shape: a stand-in built in code first, swapped for the model once loaded
(`swapIn`), under a megabyte, textures at most 1k, no Draco or KTX (the table loads plain glTF).
