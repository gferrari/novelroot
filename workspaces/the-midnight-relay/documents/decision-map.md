---
title: "Decision map"
type: document
---

# Decision map

## Main route

`e1_1` → `e1_2` → `e1_3` → `e2_1` → `e2_2`.

## Early branches

- `e1_2`: inspect the envelope → `e1_2a` (`has_clue`), or ask Ivo → `e1_2b` (`trusted_ivo`).
- `e1_3`: help Lina → `e1_3a` (`trusted_lina`), or prioritize the letter → `e1_3b`.
- `e2_1`: take the brass key → `e2_1a` (`brass_key`), or leave it → `e2_1b`.

Each pair of branch scenes rejoins at the next main decision, so the Map shows a visible split and convergence instead of two arrows pointing to the same node.

## Final branches

- Lina → `e2_3`, available with `trusted_lina`.
- Ivo → `final_stationmaster`, available with `trusted_ivo`.
- Conductor → `final_conductor`.
- Empty platform → `final_empty`.
- Open letter → `final_open`.

## Correct ending

`e2_3` reaches `final_right` only when `trusted_lina && has_clue && brass_key`. Otherwise it reaches `final_empty`.

There is no loop or reset in this sample. Every final choice leads directly to a different terminal scene.
