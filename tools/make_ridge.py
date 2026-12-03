"""Generates data/maps/ridge.json (Chainridge). Re-run after editing the layout below."""
import json, pathlib
W, H = 16, 12
h = [[0]*W for _ in range(H)]
t = [['G']*W for _ in range(H)]
def setc(c, r, height, terr=None):
    if 0 <= c < W and 0 <= r < H:
        h[r][c] = max(h[r][c], height)
        if terr: t[r][c] = terr
# gentle flanks
for r in range(H):
    for c in range(W):
        if c in (2, 3, 12, 13): h[r][c] = 1
# central ridge running north-south, with a low pass in the middle
for r in range(2, 10):
    pass_row = r in (5, 6)
    for c in (6, 9): setc(c, r, 1 if pass_row else 2)
    for c in (7, 8): setc(c, r, 1 if pass_row else 3, None if pass_row else ('R' if r in (3, 8) else None))
# outcrops of height 4, one nearer each side
for (c, r) in [(4, 2), (5, 2), (4, 3)]: setc(c, r, 4, 'R' if (c, r) == (4, 2) else None)
for (c, r) in [(11, 9), (10, 9), (11, 8)]: setc(c, r, 4, 'R' if (c, r) == (11, 9) else None)
# shoulders around outcrops
for (c, r) in [(3, 2), (5, 3), (4, 4), (12, 9), (10, 8), (11, 10)]: setc(c, r, 2)
# a small pond
for (c, r) in [(3, 9), (4, 9)]: h[r][c] = 0; t[r][c] = 'W'
zones = [
    [[c, r] for r in range(3, 9) for c in (0, 1)],
    [[c, r] for r in range(3, 9) for c in (14, 15)],
    [[c, r] for c in range(5, 11) for r in (0, 1)],
    [[c, r] for c in range(5, 11) for r in (10, 11)],
]
out = {
    "name": "Chainridge",
    "heights": ["".join(str(x) for x in row) for row in h],
    "terrain": ["".join(row) for row in t],
    "startZones": zones,
}
p = pathlib.Path(__file__).resolve().parent.parent / "data" / "maps" / "ridge.json"
p.write_text(json.dumps(out, indent=1) + "\n")
print("\n".join(out["heights"]))
