"""Generates data/maps/emberfrost.json (Emberfrost Pass). Re-run after editing the layout below.

The map is drawn as its north-west quarter and mirrored both ways, so all four corners play the same.
Rows are odd-r offset: odd rows sit half a hex to the right. Mirroring east-west maps an even row's column c to
W-1-c and an odd row's to W-2-c, so each odd row is one hex shorter (its last column is a hole). Mirroring north-south
maps row r to H-1-r, which keeps the hex layout because H is odd.

Quarter legend, one cell per hex: height digit, terrain letter (G ground, R rock, W water, L lava, I ice),
feature (. none, T tree, B boulder, M mountain peak).
"""
import json, pathlib

W, H = 20, 15
MID = H // 2  # row 7, the middle row: the lava channel and the pass

# North-west quarter: rows 0..7. Even rows give columns 0..9 (9 mirrors to 10); odd rows give columns 0..9, where 9
# is the middle column and mirrors onto itself.
QUARTER = [
    # 0     1     2     3     4     5     6     7     8     9
    ["1G.", "1G.", "1G.", "1G.", "1G.", "2R.", "3R.", "2R.", "0I.", "0W."],  # row 0: start zone, a rocky knoll, the frozen tarn
    ["1G.", "1G.", "1G.", "1G.", "1G.", "2G.", "2RB", "1G.", "0I.", "0W."],  # row 1
    ["1G.", "1G.", "1G.", "1G.", "1GT", "1GT", "1G.", "0I.", "0I.", "0I."],  # row 2: a stand of pines and the ice shelf
    ["0G.", "0G.", "1G.", "1GT", "1GT", "1G.", "0GB", "0I.", "1G.", "1G."],  # row 3: the climb to the pass starts
    ["0W.", "0G.", "0G.", "0G.", "1G.", "1GB", "1GB", "2R.", "3R.", "2G."],  # row 4: a meltwater pool, a boulder field
    ["0G.", "0GB", "1G.", "1G.", "0L.", "1G.", "2R.", "3R.", "4R.", "3G."],  # row 5: the lava's north bank
    ["0L.", "0L.", "1G.", "1G.", "0L.", "0L.", "3R.", "5RM", "5R.", "4G."],  # row 6: the causeway, the spine and its peaks
    ["0L.", "0L.", "1G.", "0L.", "0L.", "0L.", "5R.", "6RM", "5R.", "4G."],  # row 7: the middle row; the saddle of the pass
]

heights = [["."] * W for _ in range(H)]
terrain = [["G"] * W for _ in range(H)]
features = [["."] * W for _ in range(H)]


def put(c, r, cell):
    heights[r][c], terrain[r][c], features[r][c] = cell[0], cell[1], cell[2]


for r, row in enumerate(QUARTER):
    for c, cell in enumerate(row):
        mc = W - 1 - c if r % 2 == 0 else W - 2 - c
        for rr in {r, H - 1 - r}:
            put(c, rr, cell)
            put(mc, rr, cell)

zone = lambda cols, rows: [[c, r] for r in rows for c in cols]
north, south = range(0, 3), range(H - 3, H)
west = range(0, 4)
east_even, east_odd = range(W - 4, W), range(W - 5, W - 1)


def east(rows):
    return [[c, r] for r in rows for c in (east_odd if r % 2 else east_even)]


zones = [
    zone(west, north),  # 0: north-west
    east(south),        # 1: south-east, across the lava from zone 0 (the two-player game)
    east(north),        # 2: north-east
    zone(west, south),  # 3: south-west
]

out = {
    "name": "Emberfrost Pass",
    "heights": ["".join(row) for row in heights],
    "terrain": ["".join(row) for row in terrain],
    "features": ["".join(row) for row in features],
    "startZones": zones,
}
p = pathlib.Path(__file__).resolve().parent.parent / "data" / "maps" / "emberfrost.json"


def write_json(board):
    """The map's JSON as BoardWriter writes it: one line per row string, one compact line of [c,r] pairs per zone."""
    lines = ["{", f' "name": {json.dumps(board["name"])},']
    for key in ("heights", "terrain", "features"):
        lines.append(f' "{key}": [')
        lines += [f'  "{row}"' + ("," if i + 1 < len(board[key]) else "") for i, row in enumerate(board[key])]
        lines.append(" ],")
    lines.append(' "startZones": [')
    zone_list = board["startZones"]
    lines += ["  [" + ",".join(f"[{c},{r}]" for c, r in z) + "]" + ("," if i + 1 < len(zone_list) else "")
              for i, z in enumerate(zone_list)]
    lines.append(" ]")
    lines.append("}")
    return "\n".join(lines) + "\n"


p.write_text(write_json(out), newline="\n")
for r in range(H):
    print(("  " if r % 2 else "") + "  ".join(heights[r][c] + terrain[r][c] + features[r][c] for c in range(W)))
