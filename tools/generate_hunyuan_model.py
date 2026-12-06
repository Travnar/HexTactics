"""Make a textured, game-ready figure from one image with Hunyuan3D-2 (sharper than TripoSR, and slower).

Steps:
  * cut the background away (Hunyuan3D-2's own remover),
  * generate the shape (hunyuan3d-dit-v2-0), drop floating bits and degenerate triangles, or load a shape made
    earlier with --shape,
  * cut it to about --faces triangles, then paint it (hunyuan3d-paint-v2-0-turbo: multiview images made from the
    input image, baked into a texture), moving models between CPU and GPU as needed so it fits a ~11 GB card,
  * orient it like tools/prepare_generated_model.py (Y up, facing +Z, one unit tall on y = 0), and write a .glb.

Run it with Hunyuan3D-2's own Python, pointing --hunyuan at its checkout (the texture step needs its
custom_rasterizer and differentiable_renderer built; see its README):
    C:\\Tools\\Hunyuan3D-2\\.venv\\Scripts\\python tools/generate_hunyuan_model.py image.png out.glb --preview sheet.png

Hunyuan3D-2 is under the Tencent Hunyuan 3D 2.0 Community License: not for use in the EU, UK or South Korea, and
products over 1 million monthly users need Tencent's permission. See its LICENSE before shipping what it makes.

The figures in godot/assets/generated made this way:
    ruinmaw.glb  from the project owner's AI-generated red dragon (three-quarter view): --faces 30000 --seed 1
                 (2.4 minutes for the texture on an RTX 2080 Ti, peaking at 7.1 GB)
    linkward_guard.glb  from The Met's photo of Armor for Field and Tournament (object 24696, CC0):
                 --faces 12000 --seed 1 --trim-bottom 0.02
"""
import argparse
import os
import sys
import time

import numpy as np
import trimesh
from PIL import Image


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("image")
    ap.add_argument("output")
    ap.add_argument("--hunyuan", default="C:/Tools/Hunyuan3D-2", help="the Hunyuan3D-2 checkout")
    ap.add_argument("--shape", help="a shape .glb made earlier, to skip shape generation")
    ap.add_argument("--save-shape", help="where to keep the generated shape, for --shape next time")
    ap.add_argument("--faces", type=int, default=30000)
    ap.add_argument("--seed", type=int, default=1)
    ap.add_argument("--octree-resolution", type=int, default=380)
    ap.add_argument("--yaw", type=float, default=0.0, help="degrees to turn about the vertical so the figure faces +Z")
    ap.add_argument("--trim-bottom", type=float, default=0.0, help="cut off this fraction of the height (a stand)")
    ap.add_argument("--preview")
    args = ap.parse_args()

    sys.path.insert(0, args.hunyuan)
    import torch
    from hy3dgen.rembg import BackgroundRemover
    from hy3dgen.shapegen import DegenerateFaceRemover, FaceReducer, FloaterRemover, Hunyuan3DDiTFlowMatchingPipeline
    from hy3dgen.texgen import Hunyuan3DPaintPipeline

    from prepare_generated_model import orient, preview

    image = BackgroundRemover()(Image.open(args.image).convert("RGB"))

    if args.shape:
        mesh = trimesh.load(args.shape, force="mesh")
    else:
        t = time.time()
        shapes = Hunyuan3DDiTFlowMatchingPipeline.from_pretrained("tencent/Hunyuan3D-2")
        mesh = shapes(image=image, num_inference_steps=50, octree_resolution=args.octree_resolution, num_chunks=20000,
                      generator=torch.manual_seed(args.seed), output_type="trimesh")[0]
        mesh = DegenerateFaceRemover()(FloaterRemover()(mesh))
        del shapes
        torch.cuda.empty_cache()
        print(f"shape: {len(mesh.faces)} faces in {time.time() - t:.0f} s")
        if args.save_shape:
            mesh.export(args.save_shape)
    mesh = FaceReducer()(mesh, max_facenum=args.faces)

    t = time.time()
    painter = Hunyuan3DPaintPipeline.from_pretrained("tencent/Hunyuan3D-2")
    painter.enable_model_cpu_offload()
    mesh = painter(mesh, image=image)
    print(f"texture: {time.time() - t:.0f} s, peak {torch.cuda.max_memory_allocated() / 1e9:.1f} GB")

    # glTF counts a material with no metallic factor as fully metal; a painted figure is not.
    mesh.visual.material.metallicFactor = 0.0
    mesh = orient(mesh, args.yaw, args.trim_bottom, z_up=False)
    os.makedirs(os.path.dirname(os.path.abspath(args.output)), exist_ok=True)
    mesh.export(args.output)
    print(f"{len(mesh.vertices)} vertices, {len(mesh.faces)} faces, extents {np.round(mesh.extents, 3)}")
    if args.preview:
        preview(mesh, args.preview)


if __name__ == "__main__":
    main()
