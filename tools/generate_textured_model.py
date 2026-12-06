"""Make a textured, game-ready figure from one image with TripoSR.

Unlike run.py's vertex colors, the colors here are baked into a texture image, sampled from TripoSR's own color
field for every texel of the simplified mesh, so they stay sharp however few triangles the mesh keeps. Steps:
  * cut the background away (rembg) and fit the subject to the frame, as TripoSR's run.py does,
  * run TripoSR, and extract the mesh at --mc-resolution,
  * simplify it to about --faces triangles, unwrap it and bake a --texture sized color texture onto it,
  * orient it like tools/prepare_generated_model.py (Y up, facing +Z, one unit tall on y = 0), and write a .glb.

Run it with TripoSR's own Python, pointing --triposr at its checkout:
    C:\\Tools\\TripoSR\\.venv\\Scripts\\python tools/generate_textured_model.py image.png out.glb --yaw 0 --preview sheet.png

The figures in godot/assets/generated made this way:
    ruinmaw.glb  from the project owner's AI-generated red dragon (three-quarter view):
                 --yaw -45 --faces 16000 --texture 2048 --mc-resolution 320
"""
import argparse
import os
import sys

import numpy as np
import trimesh
from PIL import Image


def bake(mesh: trimesh.Trimesh, model, scene_code, resolution: int, device: str) -> dict:
    """
    TripoSR's own atlas and rasterizer, then the colors looked up on <device> in chunks (its bake_texture queries
    on the CPU against a GPU scene code, which fails). Empty texels take the nearest baked color, so the texture
    has no dark seams when it is filtered or mipmapped.
    """
    import torch
    from scipy import ndimage
    from tsr.bake_texture import make_atlas, rasterize_position_atlas

    padding = round(max(2, resolution / 256))
    atlas = make_atlas(mesh, resolution, padding)
    positions = rasterize_position_atlas(mesh, atlas["vmapping"], atlas["indices"], atlas["uvs"], resolution, padding)
    flat = positions.reshape(-1, 4)
    filled = flat[:, 3] > 0
    colors = np.zeros((len(flat), 3), np.float32)
    points = torch.tensor(flat[filled, :3], dtype=torch.float32, device=device)
    with torch.no_grad():
        for start in range(0, len(points), 262144):
            chunk = points[start:start + 262144]
            rgb = model.renderer.query_triplane(model.decoder, chunk, scene_code)["color"]
            colors[np.flatnonzero(filled)[start:start + len(chunk)]] = rgb.float().cpu().numpy()
    colors = colors.reshape(resolution, resolution, 3)
    empty = ~filled.reshape(resolution, resolution)
    _, (iy, ix) = ndimage.distance_transform_edt(empty, return_indices=True)
    colors = colors[iy, ix]
    return {"vmapping": atlas["vmapping"], "indices": atlas["indices"], "uvs": atlas["uvs"], "colors": colors.clip(0, 1)}


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("image")
    ap.add_argument("output")
    ap.add_argument("--triposr", default="C:/Tools/TripoSR", help="the TripoSR checkout")
    ap.add_argument("--mc-resolution", type=int, default=320)
    ap.add_argument("--faces", type=int, default=12000)
    ap.add_argument("--texture", type=int, default=2048)
    ap.add_argument("--yaw", type=float, default=0.0, help="degrees to turn about the vertical so the figure faces +Z")
    ap.add_argument("--trim-bottom", type=float, default=0.0)
    ap.add_argument("--straighten", action="store_true")
    ap.add_argument("--foreground-ratio", type=float, default=0.85)
    ap.add_argument("--preview")
    args = ap.parse_args()

    sys.path.insert(0, args.triposr)
    import rembg
    import torch
    from tsr.system import TSR
    from tsr.utils import remove_background, resize_foreground

    from prepare_generated_model import orient, preview, simplify

    device = "cuda" if torch.cuda.is_available() else "cpu"
    model = TSR.from_pretrained("stabilityai/TripoSR", config_name="config.yaml", weight_name="model.ckpt")
    model.renderer.set_chunk_size(8192)
    model.to(device)

    image = remove_background(Image.open(args.image), rembg.new_session())
    image = resize_foreground(image, args.foreground_ratio)
    rgba = np.array(image).astype(np.float32) / 255.0
    rgb = rgba[:, :, :3] * rgba[:, :, 3:4] + (1 - rgba[:, :, 3:4]) * 0.5
    image = Image.fromarray((rgb * 255.0).astype(np.uint8))

    with torch.no_grad():
        codes = model([image], device=device)
    dense = model.extract_mesh(codes, False, resolution=args.mc_resolution)[0]
    verts, tris = simplify(dense.vertices, dense.faces, args.faces)
    low = trimesh.Trimesh(verts, tris, process=True)

    baked = bake(low, model, codes[0], args.texture, device)
    texture = Image.fromarray((baked["colors"] * 255.0).astype(np.uint8)).transpose(Image.FLIP_TOP_BOTTOM)
    material = trimesh.visual.material.PBRMaterial(baseColorTexture=texture, metallicFactor=0.0, roughnessFactor=0.8)
    mesh = trimesh.Trimesh(low.vertices[baked["vmapping"]], baked["indices"], process=False,
                           visual=trimesh.visual.TextureVisuals(uv=baked["uvs"], material=material))
    mesh = orient(mesh, args.yaw, args.trim_bottom, args.straighten)

    os.makedirs(os.path.dirname(os.path.abspath(args.output)), exist_ok=True)
    mesh.export(args.output)
    print(f"{len(mesh.vertices)} vertices, {len(mesh.faces)} faces, extents {np.round(mesh.extents, 3)}, "
          f"texture {texture.size[0]}x{texture.size[1]}")
    if args.preview:
        preview(mesh, args.preview)


if __name__ == "__main__":
    main()
