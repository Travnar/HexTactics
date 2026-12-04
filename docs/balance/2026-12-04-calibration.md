# Unit cost calibration, 2026-12-04

The tool is `dotnet run --project tools/Balance -c Release -- --games 400 --seed 1`. Every round used 400 drafted games plus 200 preset games (600 games in all). A round took 76 to 103 s in Release on a 12-thread machine, with games running in parallel. Only `points` in `data/cards.json` changed. The budget stayed at 300, and no ability or stat changed.

Targets: every card's win rate when included between 45% and 55%; the presets' head-to-head between 40% and 60%; both presets valid under the budget (12-hex zone).

## How the drafter shapes the result

`ArmyDrafter` picks uniformly among valid armies that cost at least 85% of the best reachable cost. So a card's price mostly changes *which armies get drafted*, not just how often a card is picked. Raising a card's price can even make it appear more often, because it pushes its armies to the top of the 85% band (round 1: Kesh 110 -> 130 went from 568 to 640 armies). Each round's candidate set was checked with a small enumeration before running games.

## Starting output (Task 1 costs)

```
HexTactics balance: 400 drafted games, seed 1, budget 300, board Chainridge
Win rate counts a win as 1, a draw as 1/2, a loss as 0, per army (each game has two armies).

Card                   Cost  Armies  WinIncl  WinExcl
ashmark_skirmishers     100     484    40.9%    63.9%
chainspeaker_orra        80     329    46.8%    52.2%
gaol_sentinels           70     295    46.9%    51.8%
kesh_brokenchain        110     568    59.7%    26.3%
vell_thornwise           80     330    49.2%    50.5%
warden_halveth           90     394    52.8%    47.3%

Drafted games: seat 0 wins 181, seat 1 wins 201, draws 18

Presets head-to-head (100 games each seat order):
  ironbound   240 pts  wins  28  win rate  16.3%
  unfettered  290 pts  wins 163  win rate  83.8%
  draws 9

Draw rate:   4.5% (27 of 600 games)
```

Kesh wins too much (59.7%, and armies without him win only 26.3%). Ashmark is weak in drafted armies (40.9%).

## Rounds

Costs are listed as Warden / Orra / Gaol / Kesh / Vell / Ashmark. Win rates are when included (seed 1).

| Round | Costs | Warden | Orra | Gaol | Kesh | Vell | Ashmark | Time | Why |
|---|---|---|---|---|---|---|---|---|---|
| 0 | 90 / 80 / 70 / 110 / 80 / 100 | 52.8 | 46.8 | 46.9 | **59.7** | 49.2 | **40.9** | 76 s | Start. |
| 1 | 95 / 75 / 65 / 130 / 80 / 85 | **42.3** | 50.8 | 51.5 | **56.2** | 50.0 | **43.9** | 76 s | Kesh +20 (too strong); Ashmark -15, Orra and Gaol -5 (weak); Warden +5. Kesh went into 80% of armies. |
| 2 | 90 / 75 / 65 / 140 / 80 / 75 | **65.3** | 47.6 | 47.7 | 52.0 | 49.1 | 45.3 | 90 s | Kesh +10, Ashmark -10, Warden back to 90. Kesh is now in 7 of 8 candidate armies (712 of 800), so his rate is near 50% mostly through mirrors. Warden appears only in Warden+Gaol+Kesh, which wins 65%. |
| 3 | 95 / 75 / 65 / 140 / 80 / 70 | **65.3** | 47.6 | 47.7 | 52.0 | 49.1 | 45.3 | 89 s | Warden +5, Ashmark -5. The candidate set did not change, so the games were identical. Wasted round; enumeration checked before every later round. |
| 4 | 100 / 85 / 75 / 120 / 85 / 80 | **44.3** | 46.4 | 47.2 | **61.0** | 48.8 | 50.7 | 77 s | Tried a wide, even candidate set (14 armies, Kesh in 8). Exposes Kesh: 3-card Kesh armies beat the Kesh-free 3-card armies. |
| 5 | 90 / 70 / 65 / 150 / 75 / 70 | 45.7 | 48.1 | 46.4 | 53.9 | 51.0 | 48.5 | 92 s | Kesh priced so a Kesh army has only two cheap cards, and Kesh-free armies get four cards. Warden+Gaol+Kesh priced out (305). All in range. Seed 2: Warden **42.6**, Kesh **55.2**, so not robust. |
| 6 | 85 / 70 / 65 / 155 / 75 / 70 | 51.0 | 47.5 | 47.7 | 51.6 | 52.8 | 49.0 | 103 s | Kesh +5 and Warden -5 add Warden+Orra+Vell+Ashmark (300) to the Kesh-free pool and drop one Kesh army: 11 candidates, Kesh in 6. All in range on seed 1 and on seed 2. **Final.** |

Round 6 candidate armies (cost): Orra+Gaol+Vell+Ashmark (280); Warden+Orra+Gaol+Ashmark (290); Orra+Gaol+Kesh (290); Gaol+Kesh+Ashmark (290); Warden+Orra+Gaol+Vell (295); Warden+Gaol+Vell+Ashmark (295); Orra+Kesh+Ashmark (295); Gaol+Kesh+Vell (295); Warden+Orra+Vell+Ashmark (300); Orra+Kesh+Vell (300); Kesh+Vell+Ashmark (300).

## Final output (round 6, seed 1)

```
HexTactics balance: 400 drafted games, seed 1, budget 300, board Chainridge
Win rate counts a win as 1, a draw as 1/2, a loss as 0, per army (each game has two armies).

Card                   Cost  Armies  WinIncl  WinExcl
ashmark_skirmishers      70     493    49.0%    51.6%
chainspeaker_orra        70     524    47.5%    54.7%
gaol_sentinels           65     532    47.7%    54.7%
kesh_brokenchain        155     415    51.6%    48.3%
vell_thornwise           75     509    52.8%    45.0%
warden_halveth           85     312    51.0%    49.4%

Drafted games: seat 0 wins 181, seat 1 wins 190, draws 29

Presets head-to-head (100 games each seat order):
  ironbound   220 pts  wins  28  win rate  16.3%
  unfettered  300 pts  wins 163  win rate  83.8%
  draws 9

Draw rate:   6.3% (38 of 600 games)
```

Check run on another seed (round 6 costs, seed 2):

```
HexTactics balance: 400 drafted games, seed 2, budget 300, board Chainridge
Win rate counts a win as 1, a draw as 1/2, a loss as 0, per army (each game has two armies).

Card                   Cost  Armies  WinIncl  WinExcl
ashmark_skirmishers      70     490    48.9%    51.8%
chainspeaker_orra        70     499    50.4%    49.3%
gaol_sentinels           65     520    46.7%    56.1%
kesh_brokenchain        155     444    50.7%    49.2%
vell_thornwise           75     517    52.3%    45.8%
warden_halveth           85     286    50.9%    49.5%

Drafted games: seat 0 wins 168, seat 1 wins 182, draws 50

Presets head-to-head (100 games each seat order):
  ironbound   220 pts  wins  28  win rate  16.8%
  unfettered  300 pts  wins 161  win rate  83.3%
  draws 11

Draw rate:  10.2% (61 of 600 games)
```

## Final costs

| Card | Before | After |
|---|---|---|
| Warden Halveth | 90 | 85 |
| Chainspeaker Orra | 80 | 70 |
| Gaol Sentinels | 70 | 65 |
| Kesh Brokenchain | 110 | 155 |
| Vell Thornwise | 80 | 75 |
| Ashmark Skirmishers | 100 | 70 |

Budget: 300 (unchanged). The Ironbound preset costs 220 and the Unfettered preset 300 (exactly the budget). Both have 5 figures, within the 12-hex zone.

## Targets

- **Card win rates 45-55%: met.** Seed 1 range is 47.5-52.8%; seed 2 range is 46.7-52.3%.
- **Presets head-to-head 40-60%: not met.** Ironbound 16.3%, Unfettered 83.8%. This cannot move with costs. The presets are fixed card lists in `data/armies.json`, and a card's cost only decides whether a preset is *valid*, never how it plays. Every round at seed 1 produced exactly the same 28 / 163 / 9 preset result. Closing this gap needs different preset armies (for example, the Ironbound spending its unused 80 points) or stat or ability changes, which this task does not allow.
- **Presets valid: met.** `RealCards_PresetsAreValid` passes.

Note that the Ironbound preset now underspends by 80 points while the Unfettered preset spends the whole budget. In a point-buy game, the preset list is the natural place to fix the head-to-head.
