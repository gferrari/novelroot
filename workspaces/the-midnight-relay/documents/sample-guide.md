---
title: "Sample guide"
type: document
---

# Sample guide

The Midnight Relay is a short original English visual novel designed to exercise NovelRoot without becoming a large authoring project.

## Suggested playthrough

1. Open Inicio and confirm the workspace name and synopsis.
2. Browse Estructura and open any scene card. Notice the custom Clue section.
3. Open Guion and follow the six main scenes in order.
4. Use Mapa to inspect the visible branch nodes, conditional options and five endings. Each early choice opens a different scene before rejoining the main route.
5. Inspect Elenco and switch between Sheet and Voice.
6. Open Locaciones to see the visual location cards.
7. Open Media and filter by Backgrounds, Characters or Audio.
8. Export the script to PDF from Guion.
9. Use Quick Capture to record playtest notes without editing canon.

## Tags to look for

- `[background]` and `[sound]` appear throughout the script and resolve to Media assets.
- `[effect]` marks visible story beats such as `signal_turns_green`, `clock_advances` and `seed_planted`.
- `[transition]` uses `fade`, `dissolve` and `cut_to_black`.
- `[choice]` / `[option]` show branches, flags and conditional options in Fuente .md and Mapa.
- `[set]` changes `relay_repaired`; flags record `has_clue`, `trusted_ivo`, `trusted_lina` and `brass_key`.
- `[jump]` with `if:` demonstrates conditional flow without a loop.

## Intended route

Inspect the envelope in `e1_2`, help Lina in `e1_3`, take the brass key in `e2_1`, then give the letter to Lina in `e2_2`. This sets all three flags required by `final_right`.

## Other endings

- Ask Ivo for the rules, then give him the letter: `final_stationmaster`.
- Give the letter to the conductor: `final_conductor`.
- Let the train leave: `final_empty`.
- Open the letter: `final_open`.

## Movement arc

### Chapter 1

- **Ki:** arrival and the frozen clock.
- **Sho:** clues, Ivo and the first branch nodes.
- **Ten:** the specimen case crisis on the platform.
- **Ketsu:** the case is secured or left behind, then the story moves to chapter 2.

### Chapter 2

- **Ki:** the signal box and the repair log.
- **Sho:** the brass-key branch and its consequence.
- **Ten:** the impossible final choice.
- **Ketsu:** five distinct endings.
