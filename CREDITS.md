# Credits

Third-party art and fonts used in the game. The model packs and textures are CC0 (public domain); the fonts are under the SIL Open Font License, which allows bundling them with the game as long as their license files ship too. The logo and the UI frames (`godot/assets/ui/`, made by `tools/make_ui_art.py`) are the project's own.

| Pack | Author | License | Used for | Files |
|---|---|---|---|---|
| KayKit Character Pack: Adventurers 2.0 (free tier) | Kay Lousberg (kaylousberg.itch.io) | CC0 1.0 | Unit figures, hand-held items, idle/walk/hit/death animations | `godot/assets/free/kaykit/` |
| Cinzel | Natanael Gama (The Cinzel Project Authors) | SIL OFL 1.1 | Headings and buttons | `godot/assets/fonts/Cinzel.ttf` |
| EB Garamond | Georg Duffner, Octavio Pardo (The EB Garamond Project Authors) | SIL OFL 1.1 | Body text | `godot/assets/fonts/EBGaramond*.ttf` |
| Ground textures: leafy_grass, rock_ground, rock_ground_02, snow_02, excavated_soil_wall, dark_wooden_planks | Poly Haven (polyhaven.com) | CC0 1.0 | Hex tops and sides, stone and snow on terrain pieces, the table | `godot/assets/free/polyhaven/textures/` |
| Nature Kit 2.1 | Kenney (kenney.nl) | CC0 1.0 | Trees, boulders and mountain peaks (recolored to the board's palette; stone and snow wear the Poly Haven textures) | `godot/assets/free/kenney/` |
| Linkward Guard figure, generated with Hunyuan3D-2 (shape and painted texture, by `tools/generate_hunyuan_model.py`) from a photo of *Armor for Field and Tournament*, The Metropolitan Museum of Art, object 24696 | The Met (metmuseum.org), Open Access | Public domain (CC0 1.0); the model is subject to the Tencent Hunyuan 3D 2.0 Community License (see below) | The Linkward Guard squad's figures | `godot/assets/generated/` |
| Ruinmaw figure, generated with Hunyuan3D-2 (shape and painted texture, by `tools/generate_hunyuan_model.py`) from an AI-generated red dragon image supplied by the project's owner | Project owner; made with Tencent Hunyuan 3D 2.0 | The project's own, subject to the Tencent Hunyuan 3D 2.0 Community License (see below) | Ruinmaw, the Loosed Wyrm | `godot/assets/generated/` |

Each folder keeps the pack's own license file (`License.txt`, or `*-OFL.txt` for the fonts). Run the game with `--models=primitive` to see the original placeholder models built in code, and `--tiles=flat` for flat-colored hexes.

Tencent Hunyuan 3D 2.0 is licensed under the Tencent Hunyuan 3D 2.0 Community License Agreement, Copyright © 2025 Tencent. All Rights Reserved. That license does not cover use in the European Union, the United Kingdom or South Korea, and a product with more than 1 million monthly active users needs a separate license from Tencent.
