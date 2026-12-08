# Node Map Biome Backdrops

Eight full-bleed portrait backdrops drawn behind the node map (`src/components/field/NodeMapView.tsx`). The biome list is `FIELD_BIOMES` in `src/systems/fieldBiome.ts`; the middle ground of each is left open so the screen can draw its own paths and nodes on top.

- Generated: 2026-12-06 with OpenAI image generation (`gpt-image-2`, `/v1/images/edits`, 1024 x 1536, quality high)
- Style references: `public/assets/intro/aetheria-starting-village.webp`, `docs/design/overhaul-2026-12/concept-a.webp`, and the matching cell of the approved comparison sheet `docs/design/overhaul-2026-12/biome-backgrounds-sheet.webp`
- Direction: dark high-fantasy chibi pixel art, high three-quarter bird's-eye view, no roads or trails, scenery pushed to the left and right edges and the top, calm darker ground in the middle, no characters, text, UI or frame
- Masters: `scripts/art_sources/node-map-biomes/<biome>.webp` (lossless, pixel-identical to the generated PNG)
- Runtime outputs: `public/assets/node-map/<biome>.webp` (768 x 1152, `cwebp -q 82 -m 6 -sharp_yuv`)

The prompts, references and conversion live in `scripts/node_map_biomes.py`:

```bash
python3 scripts/node_map_biomes.py generate [biome ...]   # needs OPENAI_API_KEY, overwrites the masters
python3 scripts/node_map_biomes.py build                   # masters -> runtime webp
```

The runtime image is 25% taller than the map pane and moves with the map's scroll position (parallax, `--ae-node-parallax` in `src/index.css`); with reduced motion it stays still and fits the pane.
