# GEN-M0-003 paper-traces

**Manual paper-traces and static JSON checks. No runtime engine exists yet.**

These traces are walked by hand from `GEN-M0-003-genome-v0-and-simulation-contract.md`. Nothing in this repository executes `initialState`, `legalActions`, `step`, or `observe`. No parser or validator library checks the fixtures. The only executable check available here is that the sample files are JSON. M1-004 is the first milestone that may turn these walks into replay tests. That milestone has not been started.

Shared rules for every trace:

- Seed is `1`. `initialState` stores `rngState = 1` and does not draw.
- `turn` starts at `0`. Phase 9 increments `turn` only when the outcome is still `ongoing`. A terminal step leaves `turn` unchanged.
- Coordinates are 0-indexed. `x` increases east. `y` increases south. `move_n` decreases `y`.
- `legalActions(genome, state)` uses the canonical filter `move_n`, `move_s`, `move_e`, `move_w`, `wait`, `interact`. Phase 2 checks that list before phases 3 and 4. None of these four genomes has an `on_turn_start` rule, so phase 4 never cancels a move that phase 2 allowed.
- A synthesized trigger is dispatched only when at least one rule structurally matches its op and its id filter. Each such dispatch increments `eventsDispatched` by 1. An unmatched synthesized trigger is not dispatched and adds 0. `emit_event` always attempts to enqueue.
- `cascadeTruncated` becomes true only when an enqueue or a dispatch is attempted while `eventsDispatched >= maxEventsPerStep`. Ending a step exactly at the cap, with no further attempt, leaves the flag false. The flag is step-trace data. It is not a `SimState` field.
- Phase 7 runs in every step. In these four traces it changes no resource, because every raw value is already inside `[min, max]`.
- `SimState` fields used below are `spentRuleIds`, `spawnSerial`, `outcome`, and `outcomeReason`. `spentRuleIds` stays `[]` in sections 1 to 4. No sample fixture sets `once: true`. The manual micro-trace in section 6 sets `once: true`. `spawnSerial` starts at `1`.
- `outcomeReason` for one matching objective is `objective:<id>`. When win and lose requests both exist, `lose_before_win` selects the earliest lose request, and that reason is `objective:<id>`.
- Digest fields are the placeholder `<computed-by-M1-canonicalizer>`. M0-003 does not publish machine-generated hash hex. The hash projection includes `genomeBehaviorHash` and the dynamic fields from RFC section 3.7. It omits `patrol` when the API value is `null`.

| Fixture | Seed | Accepted steps | Final `turn` | Outcome | `eventsDispatched` by step |
| --- | --- | --- | --- | --- | --- |
| `01-beacon-relay.json` | `1` | 5 | 4 | `win` | `0, 0, 1, 0, 1` |
| `02-ember-harvest.json` | `1` | 6 | 5 | `win` | `2, 1, 2, 1, 1, 2` |
| `03-clockwork-vault.json` | `1` | 6 | 5 | `lose` | `2, 1, 1, 1, 1, 1` |
| `04-spore-containment.json` | `1` | 2 | 2 | `ongoing` | `4, 4` |

The four valid files include every materialized default from RFC section 1.6, including `"priority": 0` on every objective and `blocksPlayer` on every entity definition. Materializing those defaults does not add keys. `behaviorHash` still sorts registries, and this document does not publish that digest. For fixture 03, `initial.entities` sorts from authored order `key_1`, `guard_a`, `guard_b` into `guard_a`, `guard_b`, `key_1`, and `entities` sorts from `key`, `automaton` into `automaton`, `key`.

---

## 1. Beacon Relay — win inside a turn budget

File: `docs/rfc/fixtures/genome-v0/01-beacon-relay.json`.

Map (`#` wall, `.` floor, `b` beacon). Player start `P` at `(0, 4)`.

```text
y0  . . . . .
y1  . # . # .
y2  . b . b .
y3  . # . # .
y4  P . . . .
```

Initial `SimState`: `turn = 0`, `rngState = 1`, `spawnSerial = 1`, `spentRuleIds = []`, `player = (0, 4)`, `beacons_lit = 0`, no entities, `outcome = "ongoing"`, `outcomeReason = null`, grid equal to `grid.rows`. `maxTurns = 8`. The only rule is `light_beacon` on `on_player_enter_tile` / `beacon`: `set_tile_at_player(lit)`, then `modify_resource(beacons_lit, +1)`. There is no `on_turn_start`, `on_player_move`, or `on_turn_end` listener. An enter-tile envelope is dispatched only when the sampled tile is `beacon`.

### Step 1 — `move_n`

- Legal set: `move_n`, `move_e`, `wait`, `interact`. `move_s` and `move_w` leave the board.
- No turn-start listener, so that envelope is not dispatched.
- Move `(0, 4)` to `(0, 3)`. Sampled tile `floor`. `on_player_move` has no listener. `on_player_enter_tile` listens only for `beacon`. Neither envelope is dispatched.
- No turn-end listener. `light_both` is false (`beacons_lit` is 0). Outcome stays `ongoing`, so `turn` becomes `1`.
- Step trace: `eventsDispatched = 0`, `cascadeTruncated = false`.
- Result: `player (0, 3)`, `beacons_lit = 0`, `turn = 1`, `rngState = 1`, `spawnSerial = 1`.

### Step 2 — `move_n`

- Legal set: `move_n`, `move_s`, `wait`, `interact`. `move_w` leaves the board. `move_e` would enter wall `(1, 3)`.
- Move `(0, 3)` to `(0, 2)`, tile `floor`. No envelope is dispatched.
- Result: `player (0, 2)`, `beacons_lit = 0`, `turn = 2`. Step trace: `eventsDispatched = 0`, `cascadeTruncated = false`.

### Step 3 — `move_e`

- Legal set: `move_n`, `move_s`, `move_e`, `wait`, `interact`. `move_w` leaves the board.
- Move `(0, 2)` to `(1, 2)`, sampled tile `beacon`.
- `on_player_enter_tile` / `beacon` is dispatched (`eventsDispatched = 1`). `light_beacon` runs:
  1. `set_tile_at_player(lit)` so `rows[2][1]` becomes `lit`.
  2. `beacons_lit` goes from `0` to `1`.
- No turn-end listener. `light_both` needs `beacons_lit >= 2`. Still false. `turn` becomes `3`.
- Result: `player (1, 2)` on `lit`, `beacons_lit = 1`, `turn = 3`. `cascadeTruncated = false`.

### Step 4 — `move_e`

- Legal set: `move_e`, `move_w`, `wait`, `interact`. North and south are walls.
- Move `(1, 2)` to `(2, 2)`, tile `floor`. No envelope is dispatched.
- Result: `player (2, 2)`, `beacons_lit = 1`, `turn = 4`. Step trace: `eventsDispatched = 0`, `cascadeTruncated = false`.

### Step 5 — `move_e` (win)

- Legal set: `move_n`, `move_s`, `move_e`, `move_w`, `wait`, `interact`.
- The step starts at `turn = 4`. Move `(2, 2)` to `(3, 2)`, sampled tile `beacon`.
- `light_beacon` is dispatched again (`eventsDispatched = 1`; the rule is not `once`):
  1. `rows[2][3]` becomes `lit`.
  2. `beacons_lit` goes from `1` to `2`.
- No turn-end listener. Clamp leaves `2` inside `[0, 2]`.
- `light_both` passes. No lose objective. `4 + 1 = 5`, which is below `maxTurns` `8`, so the turn limit is not the reason either. The win is `resource_cmp` on `beacons_lit`.
- `outcome = "win"`, `outcomeReason = "objective:light_both"`. Phase 9 does not increment `turn`. `turn` stays `4`. `rngState` stays `1`. `spawnSerial` stays `1`.
- Step trace: `eventsDispatched = 1`, `cascadeTruncated = false`.

Dispatch counts for the five actions are `[0, 0, 1, 0, 1]`.

Final grid row `y = 2` is `floor, lit, floor, lit, floor`. Other rows are unchanged. `isTerminal` is true and `legalActions` is `[]`.

```json
{
  "replayVersion": "0.1.0",
  "genomeSchemaVersion": "0.1.0",
  "genomeBehaviorHash": "<computed-by-M1-canonicalizer>",
  "seed": 1,
  "actions": ["move_n", "move_n", "move_e", "move_e", "move_e"],
  "expectedOutcome": "win",
  "expectedTurns": 4,
  "expectedFinalStateHash": "<computed-by-M1-canonicalizer>"
}
```

### Turn-limit lose (not this replay)

`maxTurns` is `8`. Phase 8 consults the limit only when no objective matched and no `end_game` ran. The comparison is `turn + 1 >= 8` while `turn` is still the pre-increment value, so it fires on the step that starts at `turn = 7`. The contract's reason is `turn_limit`. There is no genome field that selects another limit outcome.

Eight `wait` actions from the start never enter a beacon. Each `wait` dispatches nothing: there is no turn-start listener, `wait` emits nothing in phase 4, and there is no turn-end listener. `eventsDispatched` is `0` and `cascadeTruncated` stays false on every one of those steps. `beacons_lit` stays `0`. The first seven waits are non-terminal and leave `turn` at `1` through `7`. The eighth wait starts at `turn = 7`, becomes terminal, and does not increment `turn`.

Final state: `outcome = "lose"`, `outcomeReason = "turn_limit"`, `turn = 7`, player still `(0, 4)`, `rngState = 1`, grid unchanged.

Lighting only the west beacon and then waiting loses the same way. After step 3 above, the state is player `(1, 2)`, `rows[2][1] = lit`, `beacons_lit = 1`, `turn = 3`, east cell still `beacon`. Five further `wait` actions reach the same `turn_limit` terminal at `turn = 7`.

### Rejection illustration (not a replay step)

From the initial state, `move_s` is absent from `legalActions` (`move_n`, `move_e`, `wait`, `interact`). `step` returns `ok: false`, code `E_SIM_INVALID_ACTION`, path `"/action"`, message `Action is not legal in this state.`, `details.action = "move_s"`. `turn` stays `0`. `rngState` stays `1`. No rule runs.

---

## 2. Ember Harvest — heat arithmetic and `wait`

File: `docs/rfc/fixtures/genome-v0/02-ember-harvest.json`.

```text
y0  # # # # #
y1  # . ^ . #
y2  # ^ . ^ #
y3  # . . . #
y4  # # # # #
```

`^` is the `vent` glyph. Player start `(2, 2)` on `floor`. `embers = 0`, `heat = 0`, both clamped to `[0, 9]`. `maxTurns = 12`. `spawnSerial = 1`. `outcome = "ongoing"`.

`harvest_vent` (priority `0`) on enter `vent`: `embers + 1`, then `heat + 3`. `dissipate` (priority `0`) on `on_turn_end`: `heat - 1`. Objectives read the post-dissipation value. `fill_quota` wins at `embers >= 3`. `overheat` loses at `heat >= 4`. Both objectives have priority `0`.

Listeners are enter-tile `vent` and turn end. `on_turn_start` and `on_player_move` are not dispatched. An enter-tile envelope for `floor` is not dispatched, because the only enter rule filters on `vent`.

| Step | Action | Player | After enter effects | After `dissipate` | `turn` after | `eventsDispatched` | Objectives |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `move_n` | `(2, 2)` to `(2, 1)` vent | `embers 1`, `heat 3` | `heat 2` | 1 | 2 | neither |
| 2 | `move_s` | `(2, 1)` to `(2, 2)` floor | no harvest; `heat` still `2` | `heat 1` | 2 | 1 | neither |
| 3 | `move_w` | `(2, 2)` to `(1, 2)` vent | `embers 2`, `heat 4` | `heat 3` | 3 | 2 | `overheat` sees `3`, not `4` |
| 4 | `move_e` | `(1, 2)` to `(2, 2)` floor | no harvest; `heat` still `3` | `heat 2` | 4 | 1 | neither |
| 5 | `wait` | stays `(2, 2)` | no move triggers | `heat 1` | 5 | 1 | neither |
| 6 | `move_e` | `(2, 2)` to `(3, 2)` vent | `embers 3`, `heat 4` | `heat 3` | 5 | 2 | `fill_quota` true, `overheat` false |

Legal sets, in order:

1. All six actions.
2. `move_s`, `move_e`, `move_w`, `wait`, `interact`. `move_n` is the north wall.
3. All six.
4. `move_n`, `move_s`, `move_e`, `wait`, `interact`. `move_w` is the west wall.
5. All six.
6. All six.

Steps 1, 3, and 6 dispatch enter-`vent` and then turn end. Steps 2 and 4 dispatch only turn end. Step 5's `wait` dispatches only turn end. Counts are `[2, 1, 2, 1, 1, 2]`. `cascadeTruncated` stays false. `rngState` stays `1`. `spawnSerial` stays `1`.

Step 6 sets `outcome = "win"` and `outcomeReason = "objective:fill_quota"`. The step is terminal, so `turn` stays `5`. Player `(3, 2)`. `embers = 3`, `heat = 3`. Grid unchanged.

The trace shows why phase order matters. On steps 3 and 6 the raw heat is `4` before turn end. Dissipation runs in phase 6, and objectives run in phase 8, so the lose check sees `3`.

### Overheat lose (not this replay)

After step 4 the state is player `(2, 2)`, `embers = 2`, `heat = 2`, `turn = 4`. Replace step 5's `wait` and do not play step 6. The alternate action list is five actions: `move_n`, `move_s`, `move_w`, `move_e`, `move_e`. The fifth action is `move_e` onto vent `(3, 2)`:

- `harvest_vent`: `embers` goes from `2` to `3`, and raw `heat` goes from `2` to `5`.
- `dissipate`: `heat` goes from `5` to `4`.
- `eventsDispatched = 2` (enter `vent`, then turn end). `cascadeTruncated = false`.
- `fill_quota` is true (`3 >= 3`). `overheat` is true (`4 >= 4`).
- Both have priority `0`. Request order is id ascending: `fill_quota`, then `overheat`.
- Policy `lose_before_win` selects the earliest lose request.

`outcome = "lose"`, `outcomeReason = "objective:overheat"`. The fifth action is terminal, so `turn` stays `4`. Player `(3, 2)`. `embers = 3`, `heat = 4`.

The played trace waits on step 5, so step 6 starts at heat `1` and ends at heat `3`. Only `fill_quota` matches.

```json
{
  "replayVersion": "0.1.0",
  "genomeSchemaVersion": "0.1.0",
  "genomeBehaviorHash": "<computed-by-M1-canonicalizer>",
  "seed": 1,
  "actions": ["move_n", "move_s", "move_w", "move_e", "wait", "move_e"],
  "expectedOutcome": "win",
  "expectedTurns": 5,
  "expectedFinalStateHash": "<computed-by-M1-canonicalizer>"
}
```

---

## 3. Clockwork Vault — patrol order and `lose_before_win`

File: `docs/rfc/fixtures/genome-v0/03-clockwork-vault.json`.

```text
y0  # # # # #
y1  # a . b #
y2  # . . . #
y3  # k P . #
y4  # # # # #
```

The vault tile's glyph is `"$"`. In the map, `b` is the instance `guard_b` standing on vault `(3, 1)`, and `a` is `guard_a` on floor `(1, 1)`. `k` is `key_1` on floor `(1, 3)`. Player start `(2, 3)`. `keys = 0`. `spawnSerial = 1`.

`SimState` keeps entities sorted by `instanceId`: `guard_a`, `guard_b`, `key_1`. The file's authored `initial.entities` order is `key_1`, `guard_a`, `guard_b`. `key` has `blocksPlayer: false`. `automaton` has `blocksPlayer: true`. `blocksPlayer` does not constrain patrol. Two entities must not share a cell. The player's presence does not make a patrol cell illegal.

Patrols, both `axis: "x"`, `min: 1`, `max: 3`:

| Instance | Start | Initial `dir` |
| --- | --- | --- |
| `guard_a` | `(1, 1)` | `+1` |
| `guard_b` | `(3, 1)` | `-1` |

`move_entities_patrol` on `on_turn_end` steps `guard_a` before `guard_b` because `"guard_a" < "guard_b"`. The earlier instance is already on its new cell when the later instance tests occupancy. A step onto the other guard is illegal. The instance then reverses `dir` and tries one step the other way. If that cell is also illegal, it stays and keeps the reversed dir.

`collect_key` on `on_entity_overlap` / `key`: remove key instances on the player cell, then `keys + 1`. The overlap list is snapshotted when the move trigger is synthesized. `unlock_vault` is win when the player is on `vault` and `keys >= 1`. `caught` is lose when any `automaton` shares the player cell. Both objectives have priority `0`. Policy is `lose_before_win`.

Listeners are overlap-`key` and turn end. `on_player_move` and `on_player_enter_tile` have no listeners, including when the sampled tile is `vault`.

### Step 1 — `move_w`

- Legal set: `move_n`, `move_e`, `move_w`, `wait`, `interact`. South is the wall row.
- Move `(2, 3)` to `(1, 3)`, tile `floor`. The overlap snapshot is `[key_1]`.
- Dispatches: `on_entity_overlap` / `key`, then `on_turn_end`. `eventsDispatched = 2`.
- `collect_key` removes `key_1` and sets `keys` from `0` to `1`. The snapshot is not rescanned.
- Patrol, `guard_a` then `guard_b`:
  - `guard_a` `(1, 1)` dir `+1` steps to empty `(2, 1)`. Dir stays `+1`.
  - `guard_b` `(3, 1)` dir `-1` would step to `(2, 1)`, which `guard_a` now occupies. That cell is illegal. Dir becomes `+1`. The other way, `(4, 1)`, is outside `[1, 3]`. `guard_b` stays at `(3, 1)` with dir `+1`.
- Player `(1, 3)` is not on `vault` and not on a guard. Neither objective matches. `turn` becomes `1`.
- Result: `keys = 1`, `guard_a (2, +1)`, `guard_b (3, +1)`. They do not share a cell.

### Step 2 — `move_e`

- Legal set: `move_n`, `move_e`, `wait`, `interact`. West is a wall.
- Move `(1, 3)` to `(2, 3)`, tile `floor`. No entity is on the cell, so no overlap envelope. Only turn end is dispatched. `eventsDispatched = 1`.
- Patrol:
  - `guard_a` `(2, 1)` dir `+1` would step to `(3, 1)`, where `guard_b` still stands. Illegal. Dir becomes `-1`. `(1, 1)` is empty. `guard_a` moves there with dir `-1`.
  - `guard_b` `(3, 1)` dir `+1` would step to `(4, 1)`, outside `[1, 3]`. Dir becomes `-1`. `(2, 1)` is empty because `guard_a` has left. `guard_b` moves there with dir `-1`.
- Result: `turn = 2`, player `(2, 3)`, `guard_a (1, -1)`, `guard_b (2, -1)`.

### Step 3 — `move_e`

- Legal set: `move_n`, `move_e`, `move_w`, `wait`, `interact`.
- Move `(2, 3)` to `(3, 3)`, tile `floor`. Only turn end is dispatched. `eventsDispatched = 1`.
- Patrol:
  - `guard_a` `(1, 1)` dir `-1` would step to `(0, 1)`, outside `[1, 3]`. Dir becomes `+1`. `(2, 1)` is occupied by `guard_b`. `guard_a` stays at `(1, 1)` with dir `+1`.
  - `guard_b` `(2, 1)` dir `-1` would step to `(1, 1)`, occupied by `guard_a`. Dir becomes `+1`. `(3, 1)` is empty vault. `guard_b` moves there with dir `+1`.
- Result: `turn = 3`, player `(3, 3)`, `guard_a (1, +1)`, `guard_b (3, +1)`.

### Step 4 — `move_n`

- Legal set: `move_n`, `move_w`, `wait`, `interact`. East is a wall. Destination `(3, 2)` is empty floor. `guard_b` is on `(3, 1)`, not on `(3, 2)`.
- Move `(3, 3)` to `(3, 2)`. Only turn end is dispatched. `eventsDispatched = 1`.
- Patrol:
  - `guard_a` `(1, 1)` dir `+1` steps to empty `(2, 1)`. Dir stays `+1`.
  - `guard_b` `(3, 1)` dir `+1` would step outside `[1, 3]`. Dir becomes `-1`. `(2, 1)` is now occupied by `guard_a`. `guard_b` stays at `(3, 1)` with dir `-1`.
- The player is not on the vault. `caught` is false.
- Result: `turn = 4`, player `(3, 2)`, `guard_a (2, +1)`, `guard_b (3, -1)`.

### Step 5 — `wait`

- Legal set: `move_s`, `move_w`, `wait`, `interact`. `move_n` is illegal: `(3, 1)` holds `guard_b`, and `automaton.blocksPlayer` is true. `move_e` is the east wall.
- `wait` dispatches no move trigger. Only turn end is dispatched. `eventsDispatched = 1`.
- Patrol:
  - `guard_a` `(2, 1)` dir `+1` would step to `(3, 1)`, occupied by `guard_b`. Dir becomes `-1`. `(1, 1)` is empty. `guard_a` moves there with dir `-1`.
  - `guard_b` `(3, 1)` dir `-1` steps to empty `(2, 1)`. Dir stays `-1`.
- This patrol is what makes `(3, 1)` empty for step 6.
- Result: `turn = 5`, player still `(3, 2)`, `guard_a (1, -1)`, `guard_b (2, -1)`.

### Step 6 — `move_n` (simultaneous win and lose)

- Legal set: `move_n`, `move_s`, `move_w`, `wait`, `interact`. Destination `(3, 1)` is `vault`, walkable, and empty. `blocksPlayer` does not forbid this move.
- Move `(3, 2)` to `(3, 1)`. No entity is on the cell yet, so no overlap envelope. Enter-tile `vault` has no listener. Only turn end is dispatched. `eventsDispatched = 1`. `cascadeTruncated = false`.
- Patrol, before objectives:
  - `guard_a` `(1, 1)` dir `-1` would leave `[1, 3]`. Dir becomes `+1`. `(2, 1)` is occupied by `guard_b`. `guard_a` stays at `(1, 1)` with dir `+1`.
  - `guard_b` `(2, 1)` dir `-1` would step onto `guard_a`. Dir becomes `+1`. `(3, 1)` is in range, the vault is walkable, and the player does not block patrol. `guard_b` moves to `(3, 1)` with dir `+1`.
- Positions after patrol: `guard_a (1, +1)`, `guard_b (3, +1)`. `guard_b` shares the vault cell with the player.
- Phase 8:
  - `unlock_vault`: player is on `vault` and `keys = 1`. True.
  - `caught`: `guard_b` shares `(3, 1)`. True.
  - Priority is `0` for both. Id order appends `caught`, then `unlock_vault`.
  - `lose_before_win` selects the earliest lose request.
- `outcome = "lose"`, `outcomeReason = "objective:caught"`. The step is terminal, so `turn` stays `5`. `keys = 1`. `rngState = 1`. `spawnSerial = 1`. Grid unchanged. `key_1` is absent. `isTerminal` is true.

Dispatch counts are `[2, 1, 1, 1, 1, 1]`.

```json
{
  "replayVersion": "0.1.0",
  "genomeSchemaVersion": "0.1.0",
  "genomeBehaviorHash": "<computed-by-M1-canonicalizer>",
  "seed": 1,
  "actions": ["move_w", "move_e", "move_e", "move_n", "wait", "move_n"],
  "expectedOutcome": "lose",
  "expectedTurns": 5,
  "expectedFinalStateHash": "<computed-by-M1-canonicalizer>"
}
```

`unlock_vault` is true on this step and is not the reported reason. `guard_a` is stepped first, and the occupancy rule is what sends `guard_b` onto the player instead of stacking both guards. Entering the vault with `keys = 0` would satisfy only `caught`. Staying off the vault through `maxTurns` `12` loses with `outcomeReason` `turn_limit`.

---

## 4. Spore Containment — Mulberry32 and immediate cascade drain

File: `docs/rfc/fixtures/genome-v0/04-spore-containment.json`.

Player start `(2, 2)` on `console`. No entities. `pulses = 0`, `seals = 0`, `spores = 0`. `maxEventsPerStep = 4`. `maxTurns = 12`. Seed `1`. `spawnSerial = 1`. `outcome = "ongoing"`.

Both played actions are `interact`. From `(2, 2)` every canonical action is legal. The player never moves, so `on_player_move` is not queued. The interact snapshot is tile `console` and the entities on or orthogonally adjacent to `(2, 2)`. `begin_scan` matches that tile and emits `scan`. No `on_turn_start` or `on_turn_end` rule exists, so those envelopes are not attempted, including after the budget is full.

On `scan`, `scan_to_spawn` (priority `10`) runs before `scan_to_assess` (priority `0`). `emit_event` drains immediately, before the next effect and before the next rule. `scan_to_assess` therefore sees the spore count written by the spawn cascade. Its condition is `spores >= 1` at that later moment.

`do_spawn` effects, in order: one random spore, then `spores + 1`, then emit `settled`. `settled` sees the new spore count. On `settled`, `settled_mark` (priority `10`) runs before `settled_mutate` (priority `0`). `settled_mutate` requires `spores >= 2` and emits `mutate`. `do_mutate` would add one more spore. It runs only if `mutate` is dispatched. `seal_assess` on `assess` does `seals + 1`.

Win `contained` is `seals >= 1`. Lose `outbreak` is `spores >= 3`. Both objectives have priority `0`.

### Candidate cells

Spawn candidates are walkable cells with no entity and not the player cell, row-major `(x, y)`. The console is walkable, and the player occupies `(2, 2)`, so that cell is excluded. The initial eight cells are:

| Index | Cell |
| --- | --- |
| 0 | `(1, 1)` |
| 1 | `(2, 1)` |
| 2 | `(3, 1)` |
| 3 | `(1, 2)` |
| 4 | `(3, 2)` |
| 5 | `(1, 3)` |
| 6 | `(2, 3)` |
| 7 | `(3, 3)` |

Mulberry32 from the RFC, starting at `rngState = 1`:

| Draw | `value` | Next `rngState` | Modulus | Index | Cell |
| --- | --- | --- | --- | --- | --- |
| 1 | `2693262067` | `1831565814` | 8 | `2693262067 % 8 = 3` (`8 * 336657758 = 2693262064`, remainder `3`) | `(1, 2)` |
| 2 | `11749833` | `3663131627` | 7 | `11749833 % 7 = 4` (`7 * 1678547 = 11749829`, remainder `4`) | `(1, 3)` |

After draw 1 the index-3 cell is removed. The next list is `(1,1)`, `(2,1)`, `(3,1)`, `(3,2)`, `(1,3)`, `(2,3)`, `(3,3)`. Index `4` is `(1, 3)`.

### Step 1 — `interact` (the fourth dispatch drops `assess`)

The step starts at `turn = 0`, `spores = 0`, `rngState = 1`, `spawnSerial = 1`.

1. No turn-start listener. Not attempted.
2. Interact matches `begin_scan`. Dispatch `on_player_interact`. `eventsDispatched = 1`. It emits `scan`.
3. `d` is `1`, which is below `4`, so `scan` is enqueued and drained immediately. Dispatch `scan`. `eventsDispatched = 2`. `scan_to_spawn` emits `spawn` and that queue drains before `scan_to_assess` is tested.
4. Dispatch `spawn`. `eventsDispatched = 3`. `do_spawn`:
   - Draw 1 places `sys_spawn_1` at `(1, 2)`. `spawnSerial` becomes `2`. `rngState` becomes `1831565814`.
   - `spores` goes from `0` to `1`.
   - Emits `settled` while `d` is `3`.
5. Dispatch `settled`. `eventsDispatched = 4`. `settled_mark` sets `pulses` from `0` to `1`. `settled_mutate` sees `spores = 1` and does not attempt `mutate`.
6. `scan_to_assess` now sees `spores >= 1` and attempts `emit_event assess`. `d` is already `4`, so `assess` is not enqueued. `cascadeTruncated` becomes true.
7. No turn-end listener. Phase 6 is not an attempt and does not change the flag.
8. `contained` is false (`seals` is 0). `outbreak` is false (`spores` is 1). Outcome stays `ongoing`, so `turn` becomes `1`.

Result: player `(2, 2)`, `pulses = 1`, `seals = 0`, `spores = 1`, entities `[sys_spawn_1 at (1, 2)]`, `rngState = 1831565814`, `spawnSerial = 2`. Step trace: `eventsDispatched = 4`, `cascadeTruncated = true`.

The four dispatches are `on_player_interact`, `scan`, `spawn`, and `settled`. `assess` is the refused attempt.

### Step 2 — `interact` (the fourth dispatch drops `mutate`, then `assess`)

The step starts at `turn = 1`, `spores = 1`, `pulses = 1`, `seals = 0`, `rngState = 1831565814`, `spawnSerial = 2`.

1. Dispatch `on_player_interact`. `eventsDispatched = 1`. Emit `scan` and drain it.
2. Dispatch `scan`. `eventsDispatched = 2`. `scan_to_spawn` emits `spawn` and drains it before `scan_to_assess`.
3. Dispatch `spawn`. `eventsDispatched = 3`. `do_spawn`:
   - Draw 2 places `sys_spawn_2` at `(1, 3)`. `spawnSerial` becomes `3`. `rngState` becomes `3663131627`.
   - `spores` goes from `1` to `2`.
   - Emits `settled` while `d` is `3`.
4. Dispatch `settled`. `eventsDispatched = 4`. `settled_mark` sets `pulses` from `1` to `2`. `settled_mutate` sees `spores >= 2` and attempts `emit_event mutate`. `d` is `4`, so `mutate` is not enqueued. `cascadeTruncated` becomes true. `do_mutate` does not run.
5. `scan_to_assess` then attempts `emit_event assess`. `d` is still `4`, so `assess` is not enqueued. The flag stays true.
6. No turn-end listener. Not attempted.
7. `contained` is false. `outbreak` is false (`2 >= 3` is false). Outcome stays `ongoing`, so `turn` becomes `2`.

Result: player `(2, 2)`, `pulses = 2`, `seals = 0`, `spores = 2`. Entities, in `instanceId` order: `sys_spawn_1` at `(1, 2)`, `sys_spawn_2` at `(1, 3)`. Both have API `patrol: null`, which the hash projection omits. `rngState = 3663131627`. `spawnSerial = 3`. `outcome = "ongoing"`, `outcomeReason = null`. Grid unchanged. Step trace: `eventsDispatched = 4`, `cascadeTruncated = true`.

```json
{
  "replayVersion": "0.1.0",
  "genomeSchemaVersion": "0.1.0",
  "genomeBehaviorHash": "<computed-by-M1-canonicalizer>",
  "seed": 1,
  "actions": ["interact", "interact"],
  "expectedOutcome": "ongoing",
  "expectedTurns": 2,
  "expectedFinalStateHash": "<computed-by-M1-canonicalizer>"
}
```

### Counterfactuals (not the fixture outcome)

No alternate state hash is part of this RFC.

If `maxEventsPerStep` were `5` for the whole genome, step 1 would dispatch `assess` as the fifth envelope. `seal_assess` would set `seals` from `0` to `1`. `settled_mutate` would still not attempt `mutate`, because `spores` is `1`. Nothing further would be attempted, so `cascadeTruncated` would stay false. `contained` would win, `turn` would stay `0`, and step 2 would not be played. The committed cap is `4`, so that fifth dispatch does not happen.

If the cap stayed `4` on step 1 and only step 2 were replayed from that played state with `maxEventsPerStep` `5`:

- Authored `do_spawn` order dispatches `mutate` as the fifth envelope. `spores` goes from `2` to `3`. `assess` is still attempted at `d = 5` and is refused, so `cascadeTruncated` is true and `seals` stays `0`. `outbreak` matches. `outcome = "lose"`, `outcomeReason = "objective:outbreak"`. The step is terminal, so `turn` stays `1`.
- Swapping `do_spawn` to spawn, then `emit_event(settled)`, then `modify_resource(spores, +1)` makes `settled` observe `spores` still `1`. `settled_mutate` does not emit. The modify then raises `spores` to `2`. `assess` dispatches as the fifth envelope, `seals` becomes `1`, and no further attempt is made, so `cascadeTruncated` stays false. `contained` wins with `outcomeReason` `objective:contained`. `spores` is `2`. This swapped order is not the fixture. It is the section 2.1 witness that effect order is behavioral only when the drain runs before the next effect.

Waiting until every rule on the `scan` trigger has been tested, instead of draining each emit immediately, also fails the played step 1. `scan_to_assess` would see `spores` still `0` and would not attempt `assess`. The four dispatches would still be interact, `scan`, `spawn`, and `settled`, but `cascadeTruncated` would stay false. Draining after the whole rule matches the played trace, because every authored `emit_event` in this file is the last effect of its rule. The normative rule remains drain-after-each-effect.

---

## 5. Expected validation errors

File: `docs/rfc/fixtures/genome-v0/invalid-01-validation-errors.json`.

The file is JSON. It is not a legal Genome v0 document. No validator in this repository produces the report. A conforming validator reports **exactly** the five errors in RFC section 1.7, in that canonical walk order, and no others. This table is the same inventory. Validation has two passes (RFC section 1.7). Pass 1 pre-indexes the valid registry declarations and emits no diagnostic. For this file it indexes tile `floor`, resource `score`, rule `bad_rule`, and objective `reach_score`. It does not index entity `sys_guard`, which is reserved. Pass 2 then emits every diagnostic in one canonical walk, with object keys in ascending UTF-16 code-unit order, not in source order. The file places `tiles` before `callbackUrl`. The walk still reports `/callbackUrl` first. `initial` sorts before `rules`, so `/initial/player/x` is error 3 and the two rule errors are 4 and 5. Pass 1 does not change this order, because it emits nothing. Error 5 resolves `missing_res` against the pre-indexed `resources` registry, which contains only `score`. Moving root keys of this file, for example `callbackUrl` or `tiles`, does not change this table.

`meta.summary` is present. Objective id `reach_score` matches the id regex. `initial.entities` is `[]`. Every grid cell is `floor`. Effect 0 is `{ "op": "exec_shell" }` and has no sibling, so there is no forbidden `script` key. There is no third effect and no broken tile reference. `sys_guard` matches the id regex and is `E_RESERVED_ID`, not `E_INVALID_ID`. It is not registered. Nothing references it, so it is not also `E_BROKEN_REF`. Player `y` is `0` and is not a second bounds error. The `callbackUrl` value is `https://webhook.invalid/genesis-hook`. The key is rejected before that value is scanned, so the URL is not a second error. Omitted defaults on the rule, the objective, the resource, and the tile are not errors.

| # | Code | Path | Message |
| --- | --- | --- | --- |
| 1 | `E_FORBIDDEN_CONSTRUCT` | `/callbackUrl` | `Key "callbackUrl" is forbidden.` |
| 2 | `E_RESERVED_ID` | `/entities/0/id` | `Identifier "sys_guard" uses a reserved prefix.` |
| 3 | `E_OUT_OF_BOUNDS` | `/initial/player/x` | `Coordinate -1 is outside [0, 2].` |
| 4 | `E_UNKNOWN_OPCODE` | `/rules/0/effects/0/op` | `Opcode "exec_shell" is not in the effect allowlist.` |
| 5 | `E_BROKEN_REF` | `/rules/0/effects/1/resourceId` | `Reference "missing_res" does not resolve in resources.` |

`details` may be present. It is not part of this acceptance check. The grid width is `3`, so the inclusive maximum `x` in error 3 is `2`. Error 4 names the effect allowlist, which is the slot of that `op`. Error 5 names the `resources` registry. No engine in this repository produces the array yet. The table is the static expectation for M1-001.

---

## 6. Manual micro-trace — `once` is marked spent before the first effect

**This is a manual paper trace, not a fixture and not a runtime result.** No engine, parser, or validator produced it. It is an inline micro-example written only with v0 opcodes, actions, and phases. It is not one of the five JSON fixtures.

### Setup

- Grid 3 by 3 (the minimum grid size in RFC section 1.2), every cell `floor`, player at `(0, 0)`, no entities. Seed `1`. No rule draws the PRNG.
- Resources: `hits`, `initial` `0`, default `min`, `max`, and `clamp`.
- Events: `ping`.
- `simulation.maxTurns` `10`, `simulation.maxEventsPerStep` `3`, default `lose_before_win`.
- Objectives: none. No `on_turn_start` or `on_turn_end` rule.

```json
"rules": [
  {
    "id": "ping_on_interact",
    "trigger": { "op": "on_player_interact" },
    "effects": [ { "op": "emit_event", "eventId": "ping" } ]
  },
  {
    "id": "ping_echo",
    "once": true,
    "trigger": { "op": "on_event", "eventId": "ping" },
    "effects": [
      { "op": "modify_resource", "resourceId": "hits", "delta": 1 },
      { "op": "emit_event", "eventId": "ping" }
    ]
  }
]
```

Initial state: `turn = 0`, `hits = 0`, `spentRuleIds = []`. Action: `interact`, which is legal.

### Normative timing: mark spent before the first effect

| Dispatch | Envelope | `d` at dispatch start | What happens | `hits` | `spentRuleIds` |
| --- | --- | --- | --- | --- | --- |
| #1 | `on_player_interact` | 1 | `ping_on_interact` matches and emits `ping`. `d = 1 < 3`, so `ping` is enqueued and drained immediately. | 0 | `[]` |
| #2 | `ping` | 2 | `ping_echo` matches `on_event ping`, is not spent, and has no conditions, so all conditions pass. It is marked spent **before effect #1**. Effect #1 `modify_resource(hits, +1)`: `hits` `0 -> 1`. Effect #2 emits `ping`. `d = 2 < 3`, so `ping` is enqueued and drained immediately. | 1 | `["ping_echo"]` |
| #3 | `ping` | 3 | This envelope still starts a dispatch and **consumes the third budget slot**, even though its only rule is skipped. `ping_echo` is already in `spentRuleIds`, so it is skipped: no condition test and no effect. Nothing is emitted. | 1 | `["ping_echo"]` |

No further enqueue or dispatch is attempted. Phase 6 has no `on_turn_end` rule. Phase 7 clamps nothing. Phase 8 finds no objective. Phase 9 sets `turn = 1`.

**Result (normative):** `hits = 1`, `eventsDispatched = 3`, `cascadeTruncated = false` (no truncation), `spentRuleIds = ["ping_echo"]`, outcome `ongoing`, `turn = 1`.

The third envelope is the point to check: a dispatch whose rules are all skipped still costs budget. It does not attempt a fourth event, because the spent rule emits nothing.

### Non-conforming timing: mark spent at the end of the rule

Same setup, but `ping_echo` is marked spent only after its last effect.

| Dispatch | Envelope | `d` at dispatch start | What happens | `hits` | `spentRuleIds` |
| --- | --- | --- | --- | --- | --- |
| #1 | `on_player_interact` | 1 | `ping_on_interact` emits `ping`, drained immediately. | 0 | `[]` |
| #2 | `ping` | 2 | `ping_echo` is not spent. `hits` `0 -> 1`. It emits `ping`, drained immediately **while `ping_echo` is still not spent**, because its effect list has not ended. | 1 | `[]` |
| #3 | `ping` | 3 | `ping_echo` fires a second time. `hits` `1 -> 2`. It emits `ping` again. `d = 3 >= 3`, so the enqueue is refused and `cascadeTruncated = true`. The effect list ends and `ping_echo` is marked spent. | 2 | `["ping_echo"]` |

**Result (non-conforming):** `hits = 2`, `eventsDispatched = 3`, `cascadeTruncated = true` (truncated).

The two timings give different `hits` and different `cascadeTruncated` for the same input, so this trace separates them. A failed condition never consumes `once` under either timing; that part is unchanged.

---

## 7. Manual micro-trace — immediate drain versus end-of-rule drain

**This is a manual paper trace, not a fixture and not a runtime result.** No engine produced it. It uses only v0 opcodes, actions, and phases.

### Setup

- Grid 3 by 3 (the minimum grid size in RFC section 1.2), every cell `floor`, player at `(0, 0)`, no entities. Seed `1`. No rule draws the PRNG.
- Resources: `hits`, `initial` `0`; `goal_flag`, `initial` `0`. Both use default bounds. `goal_flag` is an ordinary integer resource; v0 has no boolean flags.
- Events: `check`.
- `simulation.maxTurns` `10`, default `maxEventsPerStep` `32`. Objectives: none.

```json
"rules": [
  {
    "id": "interact_check",
    "trigger": { "op": "on_player_interact" },
    "effects": [
      { "op": "emit_event", "eventId": "check" },
      { "op": "modify_resource", "resourceId": "hits", "delta": 1 }
    ]
  },
  {
    "id": "check_goal",
    "trigger": { "op": "on_event", "eventId": "check" },
    "conditions": [ { "op": "resource_cmp", "resourceId": "hits", "cmp": "eq", "value": 0 } ],
    "effects": [ { "op": "set_resource", "resourceId": "goal_flag", "value": 1 } ]
  }
]
```

Initial state: `hits = 0`, `goal_flag = 0`. Action: `interact`.

### Normative: drain immediately after `emit_event`

1. Phase 4, `interact`: dispatch #1 `on_player_interact`. `eventsDispatched = 1`. `interact_check` runs.
2. Effect #1 `emit_event(check)` enqueues `check` and drains it immediately, **before effect #2**.
3. Dispatch #2 `check`. `eventsDispatched = 2`. `check_goal` tests `hits == 0`, which is true. `set_resource(goal_flag, 1)`: `goal_flag` `0 -> 1`.
4. The queue is empty. Effect #2 of `interact_check` runs: `modify_resource(hits, +1)`, `hits` `0 -> 1`.
5. Phases 6 to 9 change nothing else. `turn = 1`.

**Result (normative):** `goal_flag = 1` (flag ON), `hits = 1`, `eventsDispatched = 2`, `cascadeTruncated = false`.

### Non-conforming: drain at the end of the rule

1. Dispatch #1 `on_player_interact`. `interact_check` runs effect #1 `emit_event(check)`, which is queued but not drained yet.
2. Effect #2 runs: `hits` `0 -> 1`. The rule ends, and only then is `check` drained.
3. Dispatch #2 `check`. `check_goal` tests `hits == 0`, which is false because `hits` is already `1`. `goal_flag` stays `0`.

**Result (non-conforming):** `goal_flag = 0` (flag OFF), `hits = 1`.

The flag differs, so this trace separates immediate drain from end-of-rule drain. Fixture 04 cannot separate them, because every `emit_event` there is the last effect of its rule.

---

## 8. Static check — forward references and top-level key order

**This is a static reading of the JSON files, not a validator run.** No validator exists in this repository.

All four valid fixtures write `grid` before `tiles`. In `01-beacon-relay.json` the source root key order is `schemaVersion, engineVersionRange, meta, grid, tiles, entities, resources, events, rules, objectives, initial, simulation`, and `grid.rows` names `floor`, `wall`, and `beacon`, which are declared later in `tiles`. Under RFC section 1.7, pass 1 indexes `tiles` before pass 2 visits `grid`, so these references resolve.

Expected invariance: rewriting any fixture with its root keys in a different order, for example `tiles` before `grid`, or the invalid fixture with `callbackUrl` last, keeps a valid document valid and keeps an invalid document's diagnostic list and order unchanged. For the invalid fixture that list stays the five-row table in section 5. This expectation is an acceptance target for M1-001.
