"""Turn a TripoSR mesh into a game-ready figure model.

TripoSR writes a dense, vertex-colored mesh with Z up. This script (and tools/generate_textured_model.py, which
uses its functions to make a textured figure straight from an image):
  * cuts it down to about --faces triangles (keeping each vertex's color from the nearest original vertex),
  * turns it so Y is up and the figure faces +Z (the game's convention), using --yaw to set which way is front,
  * optionally cuts off a pedestal (--trim-bottom) and straightens a lean (--straighten),
  * stands it on y = 0, centered on x = z = 0, one unit tall (the game scales it), and
  * writes a .glb, plus a preview sheet (front, right, back, left, as colored point splats) to check the result.

It needs trimesh, fast-simplification, scipy and Pillow, which TripoSR's own environment has:
    C:\\Tools\\TripoSR\\.venv\\Scripts\\python tools/prepare_generated_model.py in.glb out.glb --yaw 0 --preview sheet.png

The figures in godot/assets/generated were made with:
    linkward_guard.glb  --yaw -90 --faces 4000 --straighten
    ruinmaw.glb         by tools/generate_hunyuan_model.py (see there)
"""
import argparse

import numpy as np
import trimesh
from PIL import Image
from scipy.spatial import cKDTree


def simplify(vertices: np.ndarray, faces: np.ndarray, target: int) -> tuple[np.ndarray, np.ndarray]:
    """Cuts a mesh down to about <target> triangles."""
    import fast_simplification

    ratio = max(0.0, 1.0 - target / len(faces))
    return fast_simplification.simplify(vertices, faces, target_reduction=ratio)


def prepare(path: str, faces: int, yaw: float, trim_bottom: float, straighten: bool) -> trimesh.Trimesh:
    """A vertex-colored TripoSR mesh, simplified (each vertex keeping the nearest original vertex's color) and oriented."""
    src = trimesh.load(path, force="mesh")
    colors = np.asarray(src.visual.vertex_colors)
    verts, tris = simplify(src.vertices, src.faces, faces)
    _, nearest = cKDTree(src.vertices).query(verts)
    mesh = trimesh.Trimesh(verts, tris, vertex_colors=colors[nearest], process=True)
    return orient(mesh, yaw, trim_bottom, straighten)


def orient(mesh: trimesh.Trimesh, yaw: float, trim_bottom: float = 0.0, straighten: bool = False,
           z_up: bool = True) -> trimesh.Trimesh:
    """
    Turns a mesh to the game's convention: Y up, facing +Z, one unit tall on y = 0. Keeps UVs. TripoSR's meshes are
    Z up (<z_up>); Hunyuan3D-2's are already Y up.
    """
    # Z up -> Y up, then turn about the new vertical axis so the figure looks down +Z.
    if z_up:
        mesh.apply_transform(trimesh.transformations.rotation_matrix(-np.pi / 2, [1, 0, 0]))
    mesh.apply_transform(trimesh.transformations.rotation_matrix(np.radians(yaw), [0, 1, 0]))

    lo, hi = mesh.bounds
    mesh.apply_translation([-(lo[0] + hi[0]) / 2, -lo[1], -(lo[2] + hi[2]) / 2])
    mesh.apply_scale(1.0 / mesh.extents[1])

    if trim_bottom > 0:
        # Drop every triangle that dips into the bottom slice (a sculpture's pedestal); the game supplies the base.
        keep = (mesh.vertices[mesh.faces][:, :, 1] >= trim_bottom).all(axis=1)
        mesh.update_faces(keep)
        mesh.remove_unreferenced_vertices()
        lo, hi = mesh.bounds
        mesh.apply_translation([-(lo[0] + hi[0]) / 2, -lo[1], -(lo[2] + hi[2]) / 2])
        mesh.apply_scale(1.0 / mesh.extents[1])

    if not straighten:
        return mesh
    # Photos of statues often lean a little; shear the top back over the feet so the miniature stands straight.
    v = mesh.vertices
    feet = v[v[:, 1] < 0.1][:, [0, 2]].mean(0)
    head = v[v[:, 1] > 0.9][:, [0, 2]].mean(0)
    lean = (head - feet) / 0.9
    v = v.copy()
    v[:, 0] -= lean[0] * v[:, 1]
    v[:, 2] -= lean[1] * v[:, 1]
    mesh.vertices = v
    lo, hi = mesh.bounds
    mesh.apply_translation([-(lo[0] + hi[0]) / 2, 0, -(lo[2] + hi[2]) / 2])
    return mesh


def preview(mesh: trimesh.Trimesh, path: str, size: int = 256) -> None:
    """Four orthographic splats of the vertices, viewed from +Z (front), +X, -Z and -X, nearest point drawn last."""
    pts = mesh.vertices / max(mesh.extents)  # fit the widest side, for long or winged models
    visual = mesh.visual.to_color() if mesh.visual.kind == "texture" else mesh.visual
    cols = np.asarray(visual.vertex_colors)[:, :3]
    panels = []
    for ang in (0, 90, 180, 270):
        a = np.radians(ang)
        # Camera on the +Z side, turned about Y; screen x right, screen y up, depth toward the camera.
        x = pts[:, 0] * np.cos(a) - pts[:, 2] * np.sin(a)
        depth = pts[:, 0] * np.sin(a) + pts[:, 2] * np.cos(a)
        y = pts[:, 1]
        img = np.full((size, size, 3), 255, np.uint8)
        px = ((x + 0.5) * (size - 1)).astype(int).clip(0, size - 1)
        py = ((1 - y) * (size - 1)).astype(int).clip(0, size - 1)
        for i in np.argsort(depth):
            img[max(py[i] - 1, 0):py[i] + 2, max(px[i] - 1, 0):px[i] + 2] = cols[i]
        panels.append(Image.fromarray(img))
    sheet = Image.new("RGB", (size * 4, size), "white")
    for i, p in enumerate(panels):
        sheet.paste(p, (i * size, 0))
    sheet.save(path)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("input")
    ap.add_argument("output")
    ap.add_argument("--faces", type=int, default=4000)
    ap.add_argument("--yaw", type=float, default=0.0, help="degrees to turn about the vertical so the figure faces +Z")
    ap.add_argument("--trim-bottom", type=float, default=0.0, help="cut off this fraction of the height from the bottom")
    ap.add_argument("--straighten", action="store_true", help="shear the top back over the feet")
    ap.add_argument("--preview")
    args = ap.parse_args()
    m = prepare(args.input, args.faces, args.yaw, args.trim_bottom, args.straighten)
    m.export(args.output)
    print(f"{len(m.vertices)} vertices, {len(m.faces)} faces, extents {np.round(m.extents, 3)}")
    if args.preview:
        preview(m, args.preview)
