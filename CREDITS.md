# Credits

Third-party art and fonts used in the game. The model packs and textures are CC0 (public domain); the fonts are under the SIL Open Font License, which allows bundling them with the game as long as their license files ship too. The logo and the UI frames (`godot/assets/ui/`, made by `tools/make_ui_art.py`) are the project's own.

| Pack | Author | License | Used for | Files |
|---|---|---|---|---|
| KayKit Character Pack: Adventurers 2.0 (free tier) | Kay Lousberg (kaylousberg.itch.io) | CC0 1.0 | Unit figures, hand-held items, idle/walk/hit/death animations | `godot/assets/free/kaykit/` |
| Cinzel | Natanael Gama (The Cinzel Project Authors) | SIL OFL 1.1 | Headings and buttons | `godot/assets/fonts/Cinzel.ttf` |
| EB Garamond | Georg Duffner, Octavio Pardo (The EB Garamond Project Authors) | SIL OFL 1.1 | Body text | `godot/assets/fonts/EBGaramond*.ttf` |
| Ground textures: leafy_grass, rock_ground, rock_ground_02, snow_02, excavated_soil_wall, dark_wooden_planks | Poly Haven (polyhaven.com) | CC0 1.0 | Hex tops and sides, stone and snow on terrain pieces, the table | `godot/assets/free/polyhaven/textures/` |
| Nature Kit 2.1 | Kenney (kenney.nl) | CC0 1.0 | Trees, boulders and mountain peaks (recolored to the board's palette; stone and snow wear the Poly Haven textures) | `godot/assets/free/kenney/` |
| Linkward Guard figure, generated with TripoSR (VAST-AI-Research and Stability AI, MIT) from a photo of *Armor for Field and Tournament*, The Metropolitan Museum of Art, object 24696 | The Met (metmuseum.org), Open Access | Public domain (CC0 1.0) | The Linkward Guard squad's figures (simplified and straightened by `tools/prepare_generated_model.py`) | `godot/assets/generated/` |
| Ruinmaw figure, generated with TripoSR from a photo of *Dragon* (statuette), The Metropolitan Museum of Art, object 195357 | The Met (metmuseum.org), Open Access | Public domain (CC0 1.0) | Ruinmaw, the Loosed Wyrm (pedestal trimmed off by `tools/prepare_generated_model.py`) | `godot/assets/generated/` |

Each folder keeps the pack's own license file (`License.txt`, or `*-OFL.txt` for the fonts). Run the game with `--models=primitive` to see the original placeholder models built in code, and `--tiles=flat` for flat-colored hexes.
