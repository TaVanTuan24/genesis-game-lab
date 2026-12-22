# GEN-M0-003: Genome v0 and the Deterministic Simulation Contract

| Field | Value |
| --- | --- |
| RFC | `GEN-M0-003` |
| Title | Genome v0 data specification and deterministic simulation contract |
| Status | Proposed (Draft for Review) |
| Scope | Genome v0 data specification + Deterministic Simulation Contract + sample fixtures only |
| Schema | `schemaVersion` `"0.1.0"` |
| Engine range used by the fixtures | `>=0.1.0 <0.2.0` |
| Implementation | None. No game engine, parser, validator library, Studio UI, or runtime AI provider is implemented. The repository baseline remains offline JSON/mock. |

This document is the normative contract for a Genome v0 JSON document and for a pure deterministic simulation of that document. It is not an implementation. Sample genomes and the hand-walked traces live beside it:

- `docs/rfc/fixtures/genome-v0/`
- `docs/rfc/GEN-M0-003-paper-traces.md`

A later engine that claims conformance has to follow this contract, including the opcode allowlist, the phase order, the tie-breaks, and the PRNG. Milestones M1-001 through M1-004 have not been started. See section 6.

The words **must**, **must not**, and **required** are requirements. **Proposed** means the draft already uses that choice in the fixtures and paper-traces, and the choice is waiting for approval. Section 4 separates those choices from questions that are still open.

---

## 1. Genome v0 data-only specification

A Genome v0 document is one JSON value. It describes a grid puzzle. It is not a program, a script, or a network request.

### 1.1 Versioning and compatibility

| Field | Type | Required | Rule |
| --- | --- | --- | --- |
| `schemaVersion` | string | yes | Exactly `"0.1.0"`. If the key is present and its value parsed, every other value is `E_SCHEMA_VERSION`, including another string such as `"0.1.1"` or `"0.2.0"` and a value of another JSON type such as `42`, `null`, `{}`, `[]`, or `true` (see the precedence note below). |
| `engineVersionRange` | string | yes | A semver range in the grammar below. A malformed range is `E_SCHEMA_VERSION`. |

`schemaVersion` names this document shape. It is not itself a range.

**`schemaVersion` diagnostic precedence (M1-001 R1).** When `schemaVersion` is present and its value parsed successfully, a wrong JSON type or an unsupported value (anything other than the string `"0.1.0"`) is `E_SCHEMA_VERSION` at `/schemaVersion`. For this field only, that takes precedence over the general wrong-type rule of section 1.7, which would otherwise give `E_INVALID_DEFAULT_OR_RANGE`. These cases keep their own diagnostics:

- **Missing.** An absent `schemaVersion` is a missing required field: `E_INVALID_DEFAULT_OR_RANGE` at `/schemaVersion`, as section 1.7 specifies for missing required fields.
- **Parse error on the value.** The parse diagnostic is kept: a non-integer or otherwise malformed number such as `1.5`, a string with a control character or an unpaired surrogate, or a value that is itself past the depth cap.
- **Forbidden string.** A string value that is a forbidden construct under section 1.3, such as `"https://example.com"` or `"/etc"`, stays `E_FORBIDDEN_CONSTRUCT` at `/schemaVersion`.
- **Duplicate key.** A duplicated `schemaVersion` key is `E_DUPLICATE_ID` at `/schemaVersion`; the duplicated values are not schema-checked, as for other duplicated keys.
- **Depth inside a wrong-type container.** If the wrong-type value is an object or array that contains a value past the depth cap, `E_SCHEMA_VERSION` at `/schemaVersion` is reported together with each `E_MAX_DEPTH` inside it.

#### Engine-range grammar

Exactly one form, with a single ASCII space between the two comparators. Each component is a decimal integer without leading zeros (`0` is allowed, `01` is not):

```text
>=MAJOR.MINOR.PATCH <MAJOR.MINOR.PATCH
```

The lower triple must be strictly less than the upper triple under component-wise integer comparison. The four valid fixtures all use:

```text
>=0.1.0 <0.2.0
```

Operators `^`, `~`, `||`, `x`, and prerelease tags are not part of v0.

#### What the range means

`engineVersionRange` says which simulation-engine versions may load the genome. An engine identifies itself with a `MAJOR.MINOR.PATCH` version. It may load the genome only when its version is greater than or equal to the lower bound and strictly less than the upper bound.

| Engine version | Satisfies `>=0.1.0 <0.2.0` |
| --- | --- |
| `0.1.0` | yes |
| `0.1.9` | yes |
| `0.2.0` | no |
| `0.0.9` | no |
| `1.0.0` | no |

#### Compatibility policy

- **Major.** Incompatible. A `0.y.z` engine reads schema major `0` only. Schema `"1.0.0"` is a different contract and must be rejected with `E_SCHEMA_VERSION`.
- **Minor.** Backward-compatible data additions inside the same major. This RFC freezes the opcode set and the phase order for every engine in `>=0.1.0 <0.2.0`. Those engines must produce the same behavior hash and the same paper-trace outcomes for every valid v0.1.0 genome. A genome refuses newer minors by its upper bound.
- **Patch.** A patch must not change a behavior defined here. A patch may only correct an implementation that disagrees with this RFC. Patches must not retune tie-breaks, phase order, clamping, cascade accounting, or the PRNG.

No engine in this repository evaluates the range yet. The field is still required data.

### 1.2 Hard structural and resource limits

Bounds are inclusive. A count outside the interval, or a coordinate limit outside the interval, is `E_LIMIT_EXCEEDED` unless the table names a different code.

| Limit | Bound | Error |
| --- | --- | --- |
| Raw UTF-8 JSON byte size | `<= 65536` (64 KiB) | `E_SIZE_LIMIT` |
| JSON nesting depth | `<= 12` | `E_MAX_DEPTH` |
| `grid.width` | integer in `[3, 32]` | `E_LIMIT_EXCEEDED` |
| `grid.height` | integer in `[3, 32]` | `E_LIMIT_EXCEEDED` |
| Cells `width * height` | `<= 512` | `E_LIMIT_EXCEEDED` |
| Tile definitions | `[1, 32]` | `E_LIMIT_EXCEEDED` |
| Entity definitions | `[0, 32]` | `E_LIMIT_EXCEEDED` |
| Initial entity placements | `[0, 64]` | `E_LIMIT_EXCEEDED` |
| Live entity instances during a simulation | `<= 64` | spawn stops; not a file error |
| Resources / counters | `[0, 16]` | `E_LIMIT_EXCEEDED` |
| Rules | `[0, 64]` | `E_LIMIT_EXCEEDED` |
| Conditions per rule | `[0, 8]` | `E_LIMIT_EXCEEDED` |
| Effects per rule | `[1, 16]` | `E_LIMIT_EXCEEDED` |
| Objectives | `[0, 16]` | `E_LIMIT_EXCEEDED` |
| Conditions per objective | `[1, 8]` | `E_LIMIT_EXCEEDED` |
| `simulation.maxTurns` | integer in `[1, 1000]` | `E_LIMIT_EXCEEDED` |
| `simulation.maxEventsPerStep` | integer in `[1, 64]`, default `32` | `E_LIMIT_EXCEEDED` |
| Custom event types | `[0, 32]` | `E_LIMIT_EXCEEDED` |
| `spawn_entity_random_walkable.count` | integer in `[1, 16]` | `E_LIMIT_EXCEEDED` |
| `meta.tags` | `[0, 8]` | `E_LIMIT_EXCEEDED` |
| `rule.priority`, `objective.priority` | integer in `[-1000, 1000]` | `E_INVALID_DEFAULT_OR_RANGE` |
| Resource `initial`, `min`, `max`, deltas, `set_resource.value`, comparison `value` | integer in `[-999999, 999999]`, and `min <= max`, and `initial` inside `[min, max]` | `E_INVALID_DEFAULT_OR_RANGE` |

**Byte size.** Count the UTF-8 bytes of the JSON text presented to the validator, including insignificant whitespace and a trailing newline if one is present. The text must be UTF-8 and must not start with a BOM. A document of exactly `65536` bytes is legal. A larger document produces only `E_SIZE_LIMIT` at path `""` and is not parsed.

**Depth.** `depth(scalar) = 0`. `depth(object or array) = 1 + max(depth(children))`, or `1` when the container is empty. The root's depth must be `<= 12`. A deeper value produces `E_MAX_DEPTH` at that value's pointer and is not walked further. The fixtures in this RFC have root depth `5`.

Every JSON number in the document must be an integer in `[-999999, 999999]` written without an exponent and without a leading zero. `1e2`, `1.5`, and `01` are `E_INVALID_DEFAULT_OR_RANGE`. There are no floats in v0.

### 1.3 Explicit security prohibitions

The document is strictly declarative JSON.

The document must not contain, at any depth:

- `eval`, `Function`, or any other expression, script, or bytecode
- shell commands
- filesystem paths
- URL callbacks, webhooks, or network endpoints

Unknown keys are rejected. Every object is a closed schema (`additionalProperties: false`).

**Forbidden keys.** If an object key equals one of the following names, ASCII case-insensitive, the validator reports `E_FORBIDDEN_CONSTRUCT` and does not also report `E_UNKNOWN_FIELD`. The value of that key is not scanned further:

`eval`, `function`, `script`, `bytecode`, `command`, `shell`, `callbackUrl`, `webhook`, `url`, `href`, `endpoint`, `path`, `file`, `filename`, `filepath`, `module`, `require`, `import`, `exec`, `spawn`, `child_process`.

**Forbidden string values.** Any other string that matches a URI scheme prefix (`^[A-Za-z][A-Za-z0-9+.-]*:`), contains `../`, or begins with `/`, `./`, or `\` is `E_FORBIDDEN_CONSTRUCT` at that string's pointer. Cosmetic prose must not carry a URL.

**Embedded URI policy (v0 static heuristic, no I/O).** The forbidden-string check is a static text heuristic over the string value. It never opens, resolves, or fetches anything. It is deliberately narrower than RFC 3986 and does not claim to detect every theoretically valid URI, in particular not every empty-path form written in the middle of prose. A string is `E_FORBIDDEN_CONSTRUCT` when any of these holds:

1. **Scheme at the start.** The string matches `^[A-Za-z][A-Za-z0-9+.-]*:`.
2. **Embedded form with a payload.** Anywhere in the string, a colon is followed by `//`, or by a character that is not whitespace, and the run of ASCII letters, digits, `+`, `-`, and `.` immediately before the colon contains at least one ASCII letter. Here "whitespace" means a character matched by the ECMAScript regular expression `\s`: the ASCII whitespace characters, U+00A0, U+FEFF, and the Unicode space separators. U+FEFF is ECMAScript whitespace although it is not Unicode `White_Space`.
3. **Embedded explicit scheme without a payload.** Anywhere in the string, a colon is at the end of the string or is followed by whitespace, and either
   - the run of ASCII letters immediately before the colon, lowercased, is one of the known schemes `http`, `https`, `ftp`, `ftps`, `file`, `data`, `mailto`, `javascript`, `vbscript`, `tel`, `sms`, `urn`, `ws`, `wss`, `blob`, `about`, `irc`, `ssh`, `git`, `magnet`, `geo`, `sip`, `sips`, `xmpp`, `ldap`, `ldaps`, `news`, `nntp`, `did`, and that run is at the start of the string or is preceded by a character that is not an ASCII letter or digit; or
   - scanning left from the colon across the run of ASCII letters, digits, `+`, `-`, and `.` immediately before it, a `+` is passed and then an ASCII letter is reached before the run ends (for example `custom+1:` and `See 1abc+2:`). The run itself need not start with a letter.
4. **Path form.** The string contains `../`, or begins with `/`, `./`, or `\`.

A word followed by a colon inside prose is not treated as a URI just because of the colon. Prose such as `"Final score: 42"` stays valid.

| String | Result | Why |
| --- | --- | --- |
| `"https://example.com/hook"` | rejected | scheme at the start (rule 1) |
| `"sftp:"`, `"mailto:"` | rejected | scheme at the start (rule 1) |
| `"Note: remember this"` | rejected | the first word plus colon matches the anchored scheme regex (rule 1) |
| `"See about:blank"` | rejected | embedded `<scheme>:<non-whitespace>` (rule 2) |
| `"See ftp://host"` | rejected | embedded `<scheme>://` (rule 2) |
| `"See mailto:"`, `"See https: example"`, `"See data:"`, `"See javascript: alert(1)"` | rejected | known scheme, empty path or followed by whitespace (rule 3) |
| `"custom+1:"`, `"See custom+1:"`, `"See 1abc+2:"` | rejected | a `+` followed, further left, by an ASCII letter inside the run (rule 1 or 3) |
| `"Final score: 42"` | accepted | ordinary prose colon; `score` is not a known scheme and carries no payload |
| `"Bonus +HP: restore health."` | accepted | scanning left from the colon, `HP` comes before `+`, so no letter is reached after a `+` |
| `"Final score:"` followed by U+FEFF and `42` | accepted | U+FEFF is ECMAScript whitespace, so the colon has no payload |
| `"Reach the exit: collect all beacons."` | accepted | ordinary prose colon |
| `"See sftp:"`, `"See webcal:"`, `"See custom-1:"` | accepted | unknown scheme in the middle, empty path or followed by whitespace; outside this heuristic |
| `"Chapter 2: intro"`, `"Level 3: done"`, `"Time 10:30"` | accepted | no scheme token with a letter before the colon |

The invalid fixture puts `https://webhook.invalid/genesis-hook` under the forbidden key `callbackUrl`. That host is not a real endpoint. The `.invalid` top-level domain does not resolve, and the key is rejected before the value is scanned. That value is not a second error.

Control characters in strings are `E_INVALID_DEFAULT_OR_RANGE`.

### 1.4 Identifiers and referential integrity

#### Identifier syntax

User-authored ids use this regex:

```text
^[a-z][a-z0-9_-]{0,31}$
```

That is 1 to 32 characters, lowercase ASCII, starting with a letter.

Check order for a string that is supposed to be an id:

1. If it starts with `sys_` or `__`, the error is `E_RESERVED_ID`, even when the rest would also fail the regex.
2. Otherwise, if it fails the regex, the error is `E_INVALID_ID`.

`sys_core` matches the regex and is reserved, so it is `E_RESERVED_ID`, not `E_INVALID_ID`. `system` does not start with `sys_` and is a legal id. The match is case-sensitive: `Sys_core` does not have the reserved prefix and fails the regex, so it is `E_INVALID_ID`.

Runtime-minted instance ids use `sys_spawn_<decimal>` starting at `1` (`sys_spawn_1`, `sys_spawn_2`, …). They are not user-authored, they may use the `sys_` prefix, and they are not re-checked against the user regex. Authors must not declare an instance id with the `sys_` prefix. The validator rejects it before a simulation could collide with a minted id.

#### Registries

Uniqueness is per registry. The same string may appear in two different registries. A second id inside one registry is `E_DUPLICATE_ID` at the later pointer.

| Registry | Field |
| --- | --- |
| tiles | `tiles[].id` |
| entities | `entities[].id` |
| resources | `resources[].id` |
| events | `events[].id` |
| rules | `rules[].id` |
| objectives | `objectives[].id` |
| initial instances | `initial.entities[].instanceId` |

A reserved id is not inserted into its registry. Later references to it are `E_BROKEN_REF`. All registries are built by the pre-index pass in section 1.7 before any reference is checked, so a reference does not depend on whether its declaration appears before or after it in the file.

#### References that must resolve

| Reference field | Registry |
| --- | --- |
| `grid.rows[][]` | tiles |
| `trigger.tileId`, `condition.tileId`, `effect.tileId` | tiles |
| `trigger.entityTypeId`, `condition.entityTypeId`, `effect.entityTypeId`, `initial.entities[].entityTypeId` | entities |
| `trigger.eventId`, `effect.eventId` | events |
| `condition.resourceId`, `effect.resourceId` | resources |

A miss is `E_BROKEN_REF` at that field. Unused definitions are legal.

#### Coordinates and placement

- `x` is the column, `0` at the west edge, increasing east.
- `y` is the row, `0` at the north edge, increasing south.
- Cell `(x, y)` is `grid.rows[y][x]`.
- `rows.length` must equal `height`. Each row's length must equal `width`. A mismatch is `E_OUT_OF_BOUNDS` with `details.kind = "shape"`.
- Player start and every initial entity must satisfy `0 <= x < width` and `0 <= y < height`. The failing axis is `E_OUT_OF_BOUNDS`. If `x` is out of range, `y` is not given a second bounds error.
- The player start cell and every initial entity cell must be walkable. An impassable placement is `E_OUT_OF_BOUNDS` with `details.kind = "impassable"`.
- Two initial entities must not share a cell. That is `E_STACK_CONFLICT`. The player may start on the same cell as one entity.
- When a placement has `patrol`, its coordinate on `patrol.axis` must lie inside `[patrol.min, patrol.max]`, and that interval must lie inside the grid on that axis.

`set_tile_at` coordinates are constants and must already lie inside the grid. That check is `E_OUT_OF_BOUNDS` at the `x` or `y` field.

### 1.5 Closed opcode allowlist

v0 has one opcode set. All four valid fixtures use this set and no other. A fixture does not have to exercise every opcode. An opcode outside the set is `E_UNKNOWN_OPCODE`. There is no `flag_is` opcode and there are no boolean flags. Every counter is an integer resource. That choice is fixed for this draft.

`cmp` is always one of `eq`, `ne`, `lt`, `lte`, `gt`, `gte`, with integer comparison and no coercion.

Trigger, condition, and effect objects are discriminated by `op`. The validator reads `op` before sibling keys. If `op` is missing, the error is `E_INVALID_DEFAULT_OR_RANGE`. If `op` is unknown, the error is `E_UNKNOWN_OPCODE` and sibling keys of that object are not checked (a forbidden sibling key is still reported; see the invalid fixture, which has no forbidden sibling). If `op` is known, any key outside that row's fields is `E_UNKNOWN_FIELD`.

#### Triggers (`rule.trigger.op`)

| `op` | Extra fields | Match |
| --- | --- | --- |
| `on_turn_start` | none | Start of the step, before the action. |
| `on_player_move` | none | After a successful `move_n`, `move_s`, `move_e`, or `move_w`. Not after `wait` or `interact`. |
| `on_player_enter_tile` | `tileId` required | The destination tile id, sampled after the move and before effects. |
| `on_player_interact` | optional `tileId` or optional `entityTypeId`, never both | The player chose `interact`. See section 3.3 for the spatial filter. |
| `on_entity_overlap` | `entityTypeId` required | The player has just moved onto an instance of that type. One envelope per such instance. |
| `on_event` | `eventId` required | An `emit_event` of that id was dispatched. |
| `on_turn_end` | none | After the action and its event cascade, before clamping. |

#### Conditions (`condition.op`)

Conditions on one rule or objective are a conjunction, evaluated left to right. An empty rule condition list is true. An objective must have at least one condition.

| `op` | Fields | True when |
| --- | --- | --- |
| `resource_cmp` | `resourceId`, `cmp`, `value` | The resource's current integer matches. Mid-step checks see the unclamped value. |
| `turn_cmp` | `cmp`, `value` | `state.turn` matches. During a step, `turn` is still the pre-increment value. The first step sees `0`. |
| `player_on_tile` | `tileId` | The player's current cell has that tile id. |
| `entity_count_cmp` | `entityTypeId`, `cmp`, `value` | The number of living instances of that type matches. |
| `player_adjacent_entity` | `entityTypeId` | Some instance of that type has Manhattan distance exactly `1`. Diagonals and the same cell do not count. |
| `entity_at_player` | `entityTypeId` | Some instance of that type shares the player's cell. |

`player_adjacent_entity` and `entity_at_player` are mutually exclusive for a single instance.

#### Effects (`effect.op`)

Effects of one rule run in array order. Each effect's writes are visible to later effects, to the cascade that an `emit_event` starts immediately, and to later rules.

| `op` | Fields | Behavior |
| --- | --- | --- |
| `modify_resource` | `resourceId`, `delta` integer, `delta` may be `0` | Add `delta`. Do not clamp yet. |
| `set_resource` | `resourceId`, `value` integer | Replace the value. Do not clamp yet. |
| `set_tile_at_player` | `tileId` | Replace the tile under the player. |
| `set_tile_at` | `x`, `y`, `tileId` | Replace that cell. |
| `remove_entity_at_player` | `entityTypeId` | Remove every instance of that type on the player cell. Removing none is a no-op, not an error. |
| `spawn_entity_random_walkable` | `entityTypeId`, `count` | Spawn up to `count` instances. Section 3.3 defines the draw. |
| `move_entities_patrol` | `entityTypeId` | Patrol step for each instance of that type that has a `patrol` object. Section 3.3 defines the step. |
| `emit_event` | `eventId` | Append `on_event` to the FIFO queue, then drain that queue before the next effect. Section 3.6 defines the budget. |
| `end_game` | `outcome` `"win"` or `"lose"`, `reason` string of 1 to 120 printable ASCII characters | Append an outcome request. Do not stop the rest of the rule, later rules, or the queue. `"draw"` is not an `end_game` outcome. |

#### Player actions

The closed action set is fixed:

```text
move_n, move_s, move_e, move_w, wait, interact
```

| Action | Effect |
| --- | --- |
| `move_n` | `y` decreases by 1. |
| `move_s` | `y` increases by 1. |
| `move_e` | `x` increases by 1. |
| `move_w` | `x` decreases by 1. |
| `wait` | Position unchanged. No move, enter, overlap, or interact trigger. |
| `interact` | Position unchanged. May enqueue `on_player_interact`. |

A move is legal only when the destination is inside the grid, the destination tile is walkable, and no entity on that cell has `blocksPlayer: true`. `blocksPlayer` does not constrain patrol. `wait` is always legal in a non-terminal state. **Proposed:** `interact` is always legal in a non-terminal state. If no rule's spatial filter matches, the action is a no-op apart from turn-start and turn-end. Section 4 records the open alternative.

### 1.6 Bounds and explicit defaults

Omitted optional fields take these defaults. An explicit value equal to the default is also legal. The behavior hash materializes the defaults. The content hash does not.

| Field | Default |
| --- | --- |
| `meta.author` | absent |
| `meta.tags` | `[]` |
| `tile.walkable` | `true` |
| `entity.blocksPlayer` | `false` |
| `resource.min` | `-999999` |
| `resource.max` | `999999` |
| `resource.clamp` | `true` |
| `rule.priority` | `0` |
| `rule.once` | `false` |
| `rule.conditions` | `[]` |
| `objective.priority` | `0` |
| `simulation.maxEventsPerStep` | `32` |
| `simulation.simultaneousOutcomePolicy` | `"lose_before_win"` |
| `simulation.cascadeOverflowPolicy` | `"halt_cascade_and_record"` |
| placement `patrol` | absent, meaning the instance does not patrol |

`cascadeOverflowPolicy` has one legal value in v0: `"halt_cascade_and_record"`. Any other string is `E_INVALID_DEFAULT_OR_RANGE`.

`simultaneousOutcomePolicy` may be `"lose_before_win"`, `"win_before_lose"`, or `"draw"`.

There is no default for `schemaVersion`, `engineVersionRange`, `meta.title`, `meta.summary`, `grid`, ids, `resource.initial`, `rule.trigger`, `rule.effects`, `objective.outcome`, `objective.conditions`, `simulation.maxTurns`, or `initial.player`.

#### Root object

Required keys: `schemaVersion`, `engineVersionRange`, `meta`, `grid`, `tiles`, `entities`, `resources`, `events`, `rules`, `objectives`, `simulation`, `initial`.

#### `meta`

Required: `title` (1 to 80 characters), `summary` (1 to 400). Here and for the other prose fields, "characters" means Unicode code points (see "Character counting" below). Optional: `author` matching `^[a-z0-9][a-z0-9_-]{0,63}$`, `tags` of strings matching `^[a-z0-9-]{1,24}$` with no duplicates.

#### `grid`

Required: `width`, `height`, `rows`. `rows` is an array of arrays of tile-id strings.

#### Tile, entity, resource, event

Tiles require `id` and may include `displayName` (1 to 80), `glyph` (1 to 4 UTF-16 code units), `color` (`^#[0-9a-f]{6}$`), `description` (1 to 240), and `walkable`.

Entity definitions use the same cosmetic fields plus `blocksPlayer`. They do not carry patrol data. Patrol lives on the placement.

Resources require `id` and `initial`, and may include the cosmetic fields plus `min`, `max`, and `clamp`.

Events require `id` and may include `displayName` and `description`.

**Character counting.** The cosmetic prose fields `meta.title`, `meta.summary`, `displayName`, and `description` count Unicode code points, so one supplementary character such as U+1F600 counts as 1. `glyph` counts UTF-16 code units, so the same character counts as 2 toward its limit of 1 to 4.

#### Rule, objective, simulation, initial state

Rules require `id`, `trigger`, and `effects`, and may include cosmetic fields, `priority`, `once`, and `conditions`.

Objectives require `id`, `outcome` (`"win"` or `"lose"` only), and `conditions`, and may include cosmetic fields and `priority`.

`simulation` requires `maxTurns` and may include the three optional fields in the defaults table.

`initial` requires `player` (`x`, `y`) and `entities`. A placement requires `instanceId`, `entityTypeId`, `x`, and `y`. Optional `patrol` requires `axis` (`"x"` or `"y"`), `dir` (`1` or `-1` only), `min`, and `max`, with `min <= max`.

### 1.7 Structured validation error schema

A static error is one JSON object:

```json
{
  "code": "E_BROKEN_REF",
  "path": "/rules/0/effects/1/resourceId",
  "message": "Reference \"missing_res\" does not resolve in resources.",
  "details": { "registry": "resources", "id": "missing_res" }
}
```

`path` is an RFC 6901 JSON Pointer. The root pointer is `""`. `details` is optional and is not part of the invalid-fixture acceptance check. `message` is a single English sentence. The five messages in the acceptance inventory below are normative. The paper-traces repeat that inventory. Other messages must name the offending value. Their exact wording is not a fixture yet.

#### Canonical codes

| Code | When |
| --- | --- |
| `E_SIZE_LIMIT` | UTF-8 byte length is greater than `65536`. |
| `E_MAX_DEPTH` | Nesting depth is greater than `12`. |
| `E_SCHEMA_VERSION` | A present `schemaVersion` whose value parsed is not the string `"0.1.0"`, whether it is another string or another JSON type (precedence in section 1.1), or `engineVersionRange` is not in the v0 grammar, or the range bounds are not strictly increasing. |
| `E_UNKNOWN_FIELD` | The key is not in the closed schema for that object. |
| `E_FORBIDDEN_CONSTRUCT` | Forbidden key or forbidden string value. |
| `E_INVALID_ID` | The id fails the regex and does not use a reserved prefix. |
| `E_RESERVED_ID` | The id starts with `sys_` or `__`. |
| `E_DUPLICATE_ID` | Duplicate id in one registry, duplicate tag, or duplicate JSON object key. |
| `E_UNKNOWN_OPCODE` | `op` is not in the allowlist for that slot. |
| `E_BROKEN_REF` | A reference does not resolve. |
| `E_OUT_OF_BOUNDS` | Coordinate, row shape, or impassable placement. |
| `E_LIMIT_EXCEEDED` | A collection or a dimension exceeds the table in section 1.2. |
| `E_INVALID_DEFAULT_OR_RANGE` | Wrong JSON type, missing required field, non-integer, bad enum, value outside a numeric range, `min > max`, or initial resource outside `[min, max]`. Exception: a present `schemaVersion` with the wrong JSON type is `E_SCHEMA_VERSION` (section 1.1); a missing `schemaVersion` is still `E_INVALID_DEFAULT_OR_RANGE`. |
| `E_STACK_CONFLICT` | Two initial entity instances share a cell. |

Simulation errors are not static validation errors. They are specified in section 3.4:

| Code | When |
| --- | --- |
| `E_SIM_TERMINAL` | `step` was called on a terminal state. |
| `E_SIM_INVALID_ACTION` | The action is not in `legalActions(genome, state)`. |
| `E_SIM_INVALID_SEED` | `initialState` was given a seed outside the `uint32` range. |

#### Two passes: pre-index, then canonical diagnostic walk

Errors are collected, not stopped at the first fault, except for size (no parse) and for a value that is the wrong JSON type or past the depth cap (that value is not entered).

Static validation runs two passes over the parsed document. The size check and the depth check run before both passes.

**Pass 1 — pre-index (no diagnostics).** Pass 1 scans every registry declaration and builds the seven registries of section 1.4: `tiles`, `entities`, `resources`, `events`, `rules`, `objectives`, and `initial.entities` (`instanceId`). It emits no diagnostic of any kind. A declaration is indexed only when its id is a string that passes the identifier regex and does not use a reserved prefix. If the same valid id is declared more than once in one registry, the first declaration in array order is the entry, and pass 2 reports `E_DUPLICATE_ID` at each later one. Reserved, malformed, or non-string ids are not indexed. Because every registry is complete before any reference is checked, a reference resolves no matter where its declaration sits in the file, including when the declaration appears after the reference or under a top-level key written later.

**Pass 2 — canonical diagnostic walk.** Pass 2 walks the whole document once and emits every diagnostic, structural ones and reference ones alike. References are resolved against the registries built in pass 1. The walk never uses source key order:

- At every object, keys are visited in ascending UTF-16 code-unit order, whatever order they have in the file.
- Array elements are visited in index order.
- `op` is resolved before the other keys of a trigger, condition, or effect.

The **canonical top-level key order** is the ascending UTF-16 code-unit order of the root keys that are present. For the twelve required root keys it is exactly:

```text
engineVersionRange, entities, events, grid, initial, meta, objectives, resources, rules, schemaVersion, simulation, tiles
```

Unknown or forbidden root keys are interleaved into that same order. `callbackUrl` sorts before `engineVersionRange`, so it is the first root key visited.

The invalid fixture deliberately places `tiles` before `callbackUrl` in the file. The canonical order still visits `/callbackUrl` first. The same walk visits `initial` before `rules`, so `/initial/player/x` is reported before either `/rules/0/effects` error.

#### Forward references and top-level key order

Every valid fixture in this RFC writes `grid` before `tiles`. In `01-beacon-relay.json`, for example, `grid.rows` names the tiles `floor`, `wall`, and `beacon`, and those ids are declared later, in `tiles`:

```text
source key order: schemaVersion, engineVersionRange, meta, grid, tiles, entities, ...
grid.rows[0][0] = "floor"      -> declared later in tiles[0].id
grid.rows[1][1] = "wall"       -> declared later in tiles[1].id
grid.rows[2][1] = "beacon"     -> declared later in tiles[2].id
```

Pass 1 indexes `tiles` before pass 2 visits `grid`, so these forward references resolve and the document is valid.

**Key-order invariance.** Reordering the top-level JSON keys of a Genome v0 document does not change its validity, and it does not change the diagnostic list or the order of that list. This holds for valid documents and for invalid documents. Moving `tiles` ahead of `grid`, or moving the root key `callbackUrl` of the invalid fixture to the end of the file, yields exactly the same result as the authored order. Inside an object, reordering keys has the same property, because pass 2 sorts keys. Array order is not a key order and is not covered by this statement. Reordering the elements of a registry array may change which duplicate is reported as later, and reordering `grid.rows`, the cells inside a row, or `initial.entities` may change placement checks such as walkability or stacking. Any array reordering may change `contentHash`.

Message templates used by the invalid fixture:

| Code | Message |
| --- | --- |
| `E_FORBIDDEN_CONSTRUCT` | `Key "<key>" is forbidden.` |
| `E_UNKNOWN_OPCODE` | `Opcode "<op>" is not in the effect allowlist.` |
| `E_BROKEN_REF` | `Reference "<id>" does not resolve in <registry>.` |
| `E_OUT_OF_BOUNDS` | `Coordinate <n> is outside [0, <maxInclusive>].` |
| `E_RESERVED_ID` | `Identifier "<id>" uses a reserved prefix.` |

#### Acceptance inventory for `invalid-01-validation-errors.json`

A conforming validator reports exactly these five errors, in this order, and no others. This is the order of the canonical diagnostic walk (pass 2) in the subsection above, after the pre-index (pass 1) has built the registries. Reordering the root keys of this file, for example moving `callbackUrl` or `tiles`, does not change this list or its order. The paper-traces repeat this table.

| # | Code | Path | Message |
| --- | --- | --- | --- |
| 1 | `E_FORBIDDEN_CONSTRUCT` | `/callbackUrl` | `Key "callbackUrl" is forbidden.` |
| 2 | `E_RESERVED_ID` | `/entities/0/id` | `Identifier "sys_guard" uses a reserved prefix.` |
| 3 | `E_OUT_OF_BOUNDS` | `/initial/player/x` | `Coordinate -1 is outside [0, 2].` |
| 4 | `E_UNKNOWN_OPCODE` | `/rules/0/effects/0/op` | `Opcode "exec_shell" is not in the effect allowlist.` |
| 5 | `E_BROKEN_REF` | `/rules/0/effects/1/resourceId` | `Reference "missing_res" does not resolve in resources.` |

The file is otherwise a legal shape. `meta.summary` is present. `reach_score` is a legal objective id. `initial.entities` is `[]`. Every grid cell names the tile `floor`. Effect 0 is `{ "op": "exec_shell" }` and has no sibling key, so the unknown opcode does not come with a forbidden `script` key. There is no third effect and no broken tile reference. `sys_guard` matches the id regex and is rejected only as reserved, so it is not `E_INVALID_ID` and it is not registered. Nothing in the file references it, so it does not also produce `E_BROKEN_REF`. Player `y` is `0`, which is inside the grid, and is not a second bounds error. Omitted defaults (`rule.priority`, `rule.once`, `rule.conditions`, `objective.priority`, resource `min` / `max` / `clamp`, `tile.walkable`) are not errors.

---

## 2. Canonical content versus behavioral semantics

### 2.1 Two field classes

Changing a cosmetic field must not change legal actions, PRNG draws, rule firing, or the next state. Changing a behavioral field may.

| Class | Fields |
| --- | --- |
| Cosmetic | The whole `meta` object (`title`, `summary`, `author`, `tags`). On any object: `displayName`, `glyph`, `color`, `description`. |
| Behavioral | `schemaVersion`, `engineVersionRange`, `grid` including `rows` order, `tiles` except cosmetic keys (`walkable` is behavioral), `entities` except cosmetic keys (`blocksPlayer` is behavioral), `resources` except cosmetic keys, `events` except cosmetic keys (the id list is behavioral because `emit_event` must resolve), `rules` including `priority`, `once`, `trigger`, `conditions`, and **effect order**, `objectives`, `simulation`, and `initial` including patrol. |

`glyph` is not an id. Fixture 03 uses glyph `"$"` on the vault tile. That character is cosmetic.

#### Why effect order is behavioral

Effects in a rule do not all commute, and `emit_event` drains the FIFO queue before the next effect of the same rule. Later effects and later rules therefore observe the cascade.

Fixture 04's `do_spawn` rule is the witness. Its effects are `spawn_entity_random_walkable`, then `modify_resource(spores, +1)`, then `emit_event(settled)`. On the second interact, `spores` is already `1` before the rule. The modify makes it `2`, then `settled` runs. `settled_mutate` sees `spores >= 2` and attempts `emit_event(mutate)`.

If those effects ran as spawn, then `emit_event(settled)`, then the modify, `settled` would drain while `spores` was still `1`. `settled_mutate` would not emit. The modify would raise `spores` to `2` only after that branch. The paper-trace counterfactual records both orders under a hypothetical `maxEventsPerStep` of `5`, starting from the played step-1 state. The authored order loses with `outcomeReason` `objective:outbreak`. The swapped order wins with `outcomeReason` `objective:contained`. It is not a fifth fixture.

Every authored `emit_event` in fixture 04 is the last effect of its rule. An implementation that drains after the whole rule, rather than after each effect, therefore matches the played trace. An implementation that waits until every rule on the same trigger has been tested does not. On step 1, `scan_to_assess` would see `spores` still `0` and would not attempt `assess`, so `cascadeTruncated` would stay false. The normative rule is immediate drain after each effect. Section 7 of the paper-traces adds a manual trace where an `emit_event` is followed by `modify_resource` in the same rule: immediate drain sets the objective flag, and an end-of-rule drain would leave it off.

A second non-commuting pair is tile walkability against a spawn in the same rule. With seed `1`, the first draw is `2693262067`. On a 3 by 3 all-floor grid with the player at `(1, 1)`, the eight candidate cells in row-major order are `(0,0)`, `(1,0)`, `(2,0)`, `(0,1)`, `(2,1)`, `(0,2)`, `(1,2)`, `(2,2)`. `2693262067 % 8 = 3`, which is `(0, 1)`. If the same rule first sets `(0, 0)` to a non-walkable tile, seven candidates remain and `2693262067 % 7 = 6`, which is `(2, 2)`. This micro-example is not one of the fixtures. Fixture 04's own first draw uses the same value on eight candidates and selects `(1, 2)`, as the paper trace shows.

Rule order on one trigger is also behavioral. Fixture 04 gives `scan_to_spawn` priority `10` and `scan_to_assess` priority `0` on `scan`. The spawn cascade runs, and writes `spores`, before `scan_to_assess` is tested. Fixture 02 does not put two rules on one trigger. `harvest_vent` and `dissipate` both have priority `0`, on `on_player_enter_tile` and `on_turn_end`. The ember trace's ordering fact is phase order: objectives in phase 8 see heat after phase 6 dissipation. On the played win, raw heat is `4` and the checked heat is `3`. Fixture 03's rules are `collect_key` and `patrol_guards`. Its ordering fact is patrol: `guard_a` steps before `guard_b` because `"guard_a" < "guard_b"`, and the later instance treats the earlier instance's new cell as occupied. The two guards never share a cell. The vault glyph is `"$"`.

Clamping does not run between effects. A mid-step condition can see a value outside `[min, max]`. Objectives in phase 8 see the clamped value. None of the four traces rely on that split: every raw value is already inside its range. The split is still normative.

### 2.2 Canonicalization and dual hashing

Hashes are lowercase hex SHA-256 over the UTF-8 bytes of an RFC 8785 (JCS) document. They are defined only for a genome that has already passed static validation. This RFC does not publish digest values. M1-004 is the milestone that checks them. Publishing an unchecked digest here would be worse than omitting it.

Strings are Unicode NFC before either hash. ASCII fixtures are unchanged by NFC.

#### `contentHash`

1. Parse the genome.
2. Normalize strings to NFC.
3. Serialize with JCS. JCS sorts object keys and preserves array order. Whitespace and source key order do not matter.
4. SHA-256 the UTF-8 bytes.

Cosmetic fields remain. Omitted defaults are **not** filled in. Adding `"priority": 0` where the field was omitted changes `contentHash`. Reordering `rule.effects` or `grid.rows` changes `contentHash`.

#### `behaviorHash`

1. Start from the valid genome.
2. Delete `meta`. Delete every `displayName`, `glyph`, `color`, and `description`.
3. Materialize every default in section 1.6, including empty `rule.conditions` and `tile.walkable: true`.
4. Sort `tiles`, `entities`, `resources`, and `events` by `id` ascending, UTF-16 code units.
5. Sort `initial.entities` by `instanceId` ascending.
6. Sort `rules` by `priority` descending, then `id` ascending. Declaration order is not a tie-break. This is a proposed decision; section 4 records the alternative.
7. Sort `objectives` the same way.
8. Sort each rule's `conditions`, and each objective's `conditions`, by the JCS text of the condition object, ascending. Conjunction does not depend on order.
9. Do **not** sort `rule.effects`, `grid.rows`, or the cells inside a row.
10. JCS-serialize and SHA-256.

Two genomes that differ only by cosmetics, by explicit-versus-omitted defaults, by registry order, or by rule declaration order (when priority and id already determine firing) have the same `behaviorHash` and may have different `contentHash` values.

---

## 3. Deterministic simulation contract

The simulation is a pure function of the validated genome, the seed, and the action list. It does not read the clock, the filesystem, or the network. The genome is immutable during a run. Tile changes, resources, entities, and the PRNG live in `SimState`.

### 3.1 Pure functional API

The following TypeScript is a contract sketch inside this RFC. It is not a source file, and this repository does not ship it.

```typescript
type ActionId =
  | "move_n"
  | "move_s"
  | "move_e"
  | "move_w"
  | "wait"
  | "interact";

type Outcome = "ongoing" | "win" | "lose" | "draw";

interface GenomeV0 {
  readonly schemaVersion: "0.1.0";
  readonly engineVersionRange: string;
  // Remaining fields are the closed object in section 1.
}

interface SimState {
  readonly genomeBehaviorHash: string;
  readonly seed: number;
  readonly rngState: number;
  readonly turn: number;
  readonly player: { readonly x: number; readonly y: number };
  readonly rows: readonly (readonly string[])[];
  readonly resources: Readonly<Record<string, number>>;
  readonly entities: readonly EntityInstance[];
  readonly spentRuleIds: readonly string[];
  readonly outcome: Outcome;
  readonly outcomeReason: string | null;
  readonly spawnSerial: number;
}

interface EntityInstance {
  readonly instanceId: string;
  readonly entityTypeId: string;
  readonly x: number;
  readonly y: number;
  readonly patrol: null | {
    readonly axis: "x" | "y";
    readonly dir: 1 | -1;
    readonly min: number;
    readonly max: number;
  };
}

interface SimError {
  readonly code: "E_SIM_TERMINAL" | "E_SIM_INVALID_ACTION" | "E_SIM_INVALID_SEED";
  readonly path: string;
  readonly message: string;
  readonly details?: Readonly<Record<string, unknown>>;
}

interface StepResult {
  readonly ok: boolean;
  readonly state: SimState;
  readonly error?: SimError;
  readonly trace?: StepTrace;
}

function initialState(genome: GenomeV0, seed: number): SimState;
function legalActions(genome: GenomeV0, state: SimState): readonly ActionId[];
function step(genome: GenomeV0, state: SimState, action: ActionId): StepResult;
function observe(genome: GenomeV0, state: SimState): Observation;
function isTerminal(state: SimState): boolean;
```

`legalActions`, `step`, and `observe` take the validated `GenomeV0` explicitly. `SimState` does not embed a genome object and does not carry a hidden binding to one. `isTerminal` reads only `state.outcome`. The genome stays immutable for the run. Tile changes, resources, entities, and the PRNG live in `SimState`.

Serialization and `expectedFinalStateHash` project `genomeBehaviorHash` plus the dynamic fields in section 3.7. They do not embed the genome document. `genomeBehaviorHash` is computed once in `initialState` and then only copied. M0-003 does not publish digest hex. Paper traces write `<computed-by-M1-canonicalizer>` in every digest field.

`initialState` requires a genome that has already passed static validation and a seed that is an integer in `[0, 4294967295]`. Otherwise it throws `{ code: "E_SIM_INVALID_SEED", path: "/seed", message: "Seed is outside uint32.", details: { seed } }` or a static-validation error object. It does not run rules. It sets `rngState` to `seed >>> 0`, `turn` to `0`, `outcome` to `"ongoing"`, `outcomeReason` to `null`, `spawnSerial` to `1`, and `spentRuleIds` to `[]`. Resources take their `initial` values. Rows and `initial.entities` are copied. Entities in `SimState` are kept sorted by `instanceId`.

`isTerminal(state)` is `state.outcome !== "ongoing"`.

`legalActions(genome, state)` returns a subsequence of `["move_n", "move_s", "move_e", "move_w", "wait", "interact"]` in that order. A terminal state returns `[]`. Legality uses the genome's tiles, `blocksPlayer`, and the current dynamic grid and entities. It is decided before phase 3. See section 3.2 for a destination that phase 3 later makes impassable.

`observe(genome, state)` is perfect information for v0. It includes `turn`, `maxTurns` from the genome, the player, the full grid, resources sorted by id, entities sorted by `instanceId`, `spentRuleIds`, `rngState`, `legalActions(genome, state)`, `outcome`, and `outcomeReason`. It does not include the previous step's `cascadeTruncated` flag. That flag lives only on the step trace.

`step` must not mutate the input state or the genome. On rejection it returns that same state (deep-equal is the requirement; returning the same reference is allowed).

### 3.2 Exact step execution phase order

`maxEvents` means `simulation.maxEventsPerStep` after defaults. `d` is `eventsDispatched` for this step. It starts at `0`. `q` is the FIFO queue of `on_event` envelopes only. Synthesized triggers are not placed on that queue. Each synthesized trigger is attempted on its own. Any events it emits are drained before the next effect and before the next rule of that dispatch. Section 3.6 defines the budget check. That check runs before every dispatched envelope in phases 3, 4, 5, and 6.

```text
step(genome, state, action):
  1. If state.outcome is not "ongoing":
       return { ok: false, error: E_SIM_TERMINAL, state }.
  2. If action is not in legalActions(genome, state):
       return { ok: false, error: E_SIM_INVALID_ACTION, state }.
     Neither rejection draws the PRNG or changes the state.
     Legality is fixed here, before phases 3 and 4.
  3. Turn start. If any rule has trigger op on_turn_start,
       attempt that envelope under section 3.6. Its emits drain before phase 4.
       If no rule listens, do not attempt it.
  4. Apply the action.
       move_*: Phase 3 may have changed tiles or entities. Re-check the
         destination that phase 2 already accepted. If that tile is not
         walkable, or an entity on that cell has blocksPlayer true, cancel
         the move. The player stays on the current cell. Do not dispatch
         on_player_move, on_player_enter_tile, or on_entity_overlap.
         The step is still successful. Continue with phase 6.
       Otherwise write the new player coordinate. Snapshot the entity
         instances on the destination cell, in ascending instanceId, before
         any phase-4 rule runs. Then attempt, in order:
         on_player_move if any rule listens,
         on_player_enter_tile if any rule listens for the destination tile id
           sampled after the move,
         on_entity_overlap for each snapshotted instance whose type a rule
           listens for.
         A later effect may remove or spawn entities. That does not add,
         drop, or reorder envelopes from this snapshot.
       interact: Snapshot the player's tile id, and the entity instances on
         the player cell or at Manhattan distance 1, before any interact
         rule runs. Attempt one on_player_interact envelope when at least
         one rule's spatial filter matches that snapshot. Otherwise attempt
         nothing. Rules read the snapshot. They do not rescan.
       wait: attempt nothing in this phase.
  5. Phase 4's attempted dispatches are the action cascade. Each emit_event
       appends to q only when section 3.6 allows it, then drains q before
       the next effect of the same rule. The drain is immediate and
       recursive: nested emits run to completion, or until a further
       attempt is refused, before the next effect and before the next rule.
       Each dispatched envelope in phases 3, 4, 5, and 6 runs its rules as
       "run rule R" below: a once rule whose trigger matches and whose
       conditions all pass is marked spent BEFORE its first effect.
  6. Turn end. If any rule has trigger op on_turn_end, attempt that envelope
       under the same budget check. If no rule listens, do not attempt it
       and do not set cascadeTruncated because of that absence. A step that
       has already reached the cap does not gain an unmatched turn-end
       dispatch.
  7. Clamp. For each resource id in ascending order, if clamp is true,
       set the value into [min, max]. If clamp is false and the value is
       outside [min, max], append a lose request with reason
       "resource_out_of_range".
  8. Objectives and terminal outcome. Section 3.5.
  9. If the outcome is "ongoing", set turn to turn + 1.
     If the outcome is terminal, leave turn unchanged.
     Return the new state and the step trace.
```

A synthesized trigger is attempted only when at least one rule structurally matches its op and its id filter. Conditions and `once` are not part of that listen check. A spent `once` rule still causes the envelope to be attempted; the rule is then skipped and a dispatch that begins still costs budget. An unmatched synthesized trigger is not dispatched and does not increment `d`. Authored `emit_event` always attempts to enqueue, even when no rule listens for that event. A listener-less event that gets dispatched runs zero rules and still costs one from the budget.

`once`: a rule with `once: true` is considered for a dispatch only while its id is not in `spentRuleIds`. If its trigger matches, it is not spent, and every condition passes, its id is added to `spentRuleIds` **before its first effect runs**, even when every effect turns out to be a no-op. Its effects then run normally. If the trigger does not match, or any condition fails, the rule is not marked spent and none of its effects run. Because the mark happens before the first effect, an event that the rule itself emits, and that is drained immediately, already sees the rule as spent. Marking the rule spent at the end of its effect list is **not** conforming. Section 6 of the paper-traces walks both timings by hand.

```text
run rule R for the current dispatch:
  if R.once and R.id is in spentRuleIds:
    skip R                      (no condition test, no effect)
  else if R.trigger does not match the dispatch:
    skip R
  else if any condition of R is false (tested left to right):
    skip R                      (once is not consumed)
  else:
    if R.once:
      add R.id to spentRuleIds   (BEFORE the first effect, even if all effects are no-ops)
    for each effect of R in declared order:
      apply the effect
      if the effect is emit_event:
        drain immediately (section 3.6), before the next effect
```

The manual paper-trace in section 6 of the paper-traces uses a budget of `3`: `interact` emits `ping`, and a `once` rule on `ping` increments `hits` and emits `ping` again. Under this pre-effect mark the result is `hits = 1`, `eventsDispatched = 3`, `cascadeTruncated = false`. Under the non-conforming end-of-rule mark it would be `hits = 2` with truncation.

Rules selected for one dispatch are sorted by `priority` descending, then `id` ascending, UTF-16 code units. Conditions are tested just in time, immediately before that rule's effects, so an earlier rule's writes are visible. Trigger match uses the structural filter only.

### 3.3 Deterministic tie-break rules

| Choice | Rule |
| --- | --- |
| Rules on one trigger | Higher `priority` first. Equal priority: ascending `rule.id`. Declaration order is not consulted. |
| Objectives when several of one class match | Same sort, and that sort is the order in which their requests are appended. The earliest request of the chosen class supplies `outcomeReason`. |
| Entity iteration | Ascending `instanceId`, UTF-16 code units. Patrol, overlap enqueue, and removal use this order. |
| Legal actions | The fixed order in section 1.5, with illegal moves removed. |
| Spawn cell | The formula below. Modulo bias is accepted in v0. |

#### Spawn

Candidates are collected in row-major order: `y` from `0` upward, and for each `y`, `x` from `0` upward. A cell is a candidate when its tile is walkable, the player is not on it, and no entity is on it. For each of `count` attempts:

- If 64 entities are already alive, or the candidate list is empty, stop. Do not draw.
- Otherwise draw `value = nextUint32()`, set `idx = value % candidates.length`, and spawn at `candidates[idx]`.
- The new id is `sys_spawn_` plus the decimal `spawnSerial`, then `spawnSerial` increases by 1.
- The instance has `patrol: null`.
- Recompute candidates before the next attempt. A spawn occupies its cell.

The player cell is not a candidate. Patrol may enter the player cell later; spawn will not.

#### Patrol

`move_entities_patrol` visits instances of that type in ascending `instanceId`. An instance without `patrol` is skipped. For an instance with patrol:

1. Let `dir` be `patrol.dir`. The next cell is one step along `patrol.axis` by `dir` (`+1` is east or south, `-1` is west or north).
2. The cell is legal when it is inside the grid, its axis coordinate is inside `[min, max]`, its tile is walkable, and no **other** entity occupies it. The player's presence does not make it illegal.
3. If the cell is illegal, set `dir` to `-dir`, store that dir, and try one step the other way.
4. If the second cell is also illegal, the instance stays and keeps the reversed dir.
5. If a cell is legal, the instance moves there and keeps the dir that was used.

Instances earlier in `instanceId` order are already at their new cells when a later instance tests occupancy.

#### Interact filter

A rule `on_player_interact` with no `tileId` and no `entityTypeId` matches every interact. With `tileId`, it matches when the snapshotted player tile is that id. With `entityTypeId`, it matches when the snapshotted list contains an instance of that type. One interact action produces at most one envelope. The snapshot is the one taken in phase 4 before interact rules run.

### 3.4 Invalid action handling

Rejection is pure. The state is unchanged, the PRNG does not advance, and no turn is consumed. `trace` is omitted.

```json
{
  "ok": false,
  "state": "<the input state, unchanged>",
  "error": {
    "code": "E_SIM_INVALID_ACTION",
    "path": "/action",
    "message": "Action is not legal in this state.",
    "details": { "action": "move_w" }
  }
}
```

`path` is a pointer into the notional request `{ "action": "..." }`, not into the genome. Terminal rejection uses code `E_SIM_TERMINAL`, path `"/action"`, and message `The state is already terminal.` Phase 1 wins over phase 2: a terminal state returns `E_SIM_TERMINAL` even if the action would also have been illegal. The beacon paper-trace uses this shape with `"action": "move_s"`.

### 3.5 Simultaneous win/lose and terminal states

During the step, `end_game` and a clamp violation append outcome requests in execution order. In phase 8, every satisfied objective appends a request in priority-descending, id-ascending order. An objective request's reason is `objective:<id>`.

Let `wins` be the win requests and `losses` the lose requests.

| Situation | Outcome | Reason |
| --- | --- | --- |
| Both non-empty, policy `lose_before_win` | `lose` | Earliest lose request. |
| Both non-empty, policy `win_before_lose` | `win` | Earliest win request. |
| Both non-empty, policy `draw` | `draw` | `simultaneous_draw` |
| Only losses | `lose` | Earliest lose request. |
| Only wins | `win` | Earliest win request. |
| Neither, and `turn + 1 >= maxTurns` | `lose` | `turn_limit` |
| Neither, and turns remain | `ongoing` | `null` |

**Proposed:** a satisfied win suppresses the turn limit. The turn limit is not a lose request inside `lose_before_win`. An explicit lose on the last step still competes with a win through the policy. A win on the last step, with no lose request, stays a win. There is no `turnLimitOutcome` field. A turn-limit loss is always `outcome: "lose"` and `outcomeReason: "turn_limit"`. Fixture 01 wins on its fifth action. `turn` is still `4`, because the four earlier steps were non-terminal and phase 9 does not increment a terminal step. The winning objective is `resource_cmp` on `beacons_lit >= 2`. `maxTurns` is `8`, and `4 + 1 < 8`, so the turn limit is not the reason.

After a terminal step:

- `isTerminal(state)` is true
- `legalActions(genome, state)` is `[]`
- `step(genome, state, anyAction)` returns `E_SIM_TERMINAL` and the same state
- `turn` is the number of earlier non-terminal steps, not the number of actions

`expectedTurns` in a replay is this final `state.turn`. It equals `actions.length` when the outcome is `ongoing`. When the last action is the one that becomes terminal, `expectedTurns` is `actions.length - 1`. The beacon, ember, and clockwork traces end on a terminal action. The spore trace is still `ongoing` after two actions, so its `expectedTurns` is `2`.

### 3.6 Event cascade budget

`d` starts at `0` each step. `cascadeTruncated` starts false. Every envelope whose dispatch begins, synthesized or `on_event`, increments `d` by 1 at that start, before its rules run.

The budget check runs before every dispatch in phases 3, 4, 5, and 6, and before every `emit_event` enqueue:

```text
attempt dispatch:
  if this site requires a structural listener and none exists:
    do not attempt, do not change d, do not change cascadeTruncated
  else if d >= maxEvents:
    cascadeTruncated = true
    do not dispatch and do not increment d
  else:
    d = d + 1
    run the envelope

emit_event:
  if d >= maxEvents:
    cascadeTruncated = true
    do not enqueue
  else:
    append the on_event envelope
    drain immediately, before the next effect:
      while q is not empty:
        if d >= maxEvents:
          cascadeTruncated = true
          clear q
          stop
        else:
          attempt dispatch of the head
            (on_event does not require a listener)
```

`cascadeTruncated` is true if and only if an envelope was attempted to be enqueued or dispatched while `d >= maxEvents`. Reaching `d == maxEvents` with no further attempt does not set it. A listener-less synthesized trigger is not an attempt. `emit_event` is always an attempt, including when nobody listens for that event.

When an attempt is refused, later effects of the same rule still run, and phases 7, 8, and 9 still run. Execution does not throw and does not loop.

Fixture 04 sets `maxEventsPerStep` to `4`. Each played step dispatches four envelopes: `on_player_interact`, `scan`, `spawn`, and `settled`. Step 1 then attempts `assess` at `d = 4` and sets `cascadeTruncated`. `settled_mutate` does not attempt `mutate`, because `spores` is `1`. Step 2 attempts `mutate` at `d = 4` and then attempts `assess` at `d = 4`. Both are refused. No `on_turn_end` rule exists, so phase 6 is not an attempt and does not by itself set the flag. `seals` stays `0` and `spores` stays `2`, so the played trace remains `ongoing`.

If `maxEventsPerStep` were `5` for the whole genome, step 1 would dispatch `assess` as the fifth envelope, `seals` would become `1`, `contained` would win, and `cascadeTruncated` would stay false: the cap is reached and `settled_mutate`'s condition fails, so nothing further is attempted. `turn` would stay `0`. That is not the committed fixture. The paper trace also records the cap-5 continuation from the played step-1 state, which is the effect-order counterfactual in section 2.1.

A cycle of events is cut by this budget. v0 has no separate cycle detector.

### 3.7 Seeded PRNG and deterministic replay

The PRNG is Mulberry32. `rngState` is a `uint32` stored in `SimState`, so a snapshot can resume. Arithmetic uses ECMAScript `ToInt32` (`| 0` and `Math.imul`) and the stored state and returned value use `ToUint32` (`>>> 0`).

```typescript
function nextUint32(rngState: number): { value: number; rngState: number } {
  let a = (rngState + 0x6d2b79f5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return { value: (t ^ (t >>> 14)) >>> 0, rngState: a >>> 0 };
}
```

`initialState` does not draw. The first draw uses the seed as `rngState`. For seed `1`:

| Input `rngState` | `value` | Output `rngState` |
| --- | --- | --- |
| `1` | `2693262067` (`0xa087eaf3`) | `1831565814` (`0x6d2b79f6`) |
| `1831565814` | `11749833` (`0xb349c9`) | `3663131627` (`0xda56f3eb`) |

`1 + 0x6D2B79F5 = 0x6D2B79F6 = 1831565814`, which is the stored next state. Fixture 04 draws twice, once on each played interact. The first value modulo `8` is cell `(1, 2)`. The second value modulo `7` is cell `(1, 3)`. The paper trace shows the candidate lists. No other published step draws.

#### Replay document

```typescript
interface ReplayV0 {
  replayVersion: "0.1.0";
  genomeSchemaVersion: "0.1.0";
  genomeBehaviorHash: string; // 64 lowercase hex digits
  seed: number;
  actions: ActionId[];
  expectedOutcome?: "win" | "lose" | "draw" | "ongoing";
  expectedTurns?: number; // final SimState.turn
  expectedFinalStateHash?: string;
}
```

`expectedFinalStateHash` is SHA-256 of the JCS form of this projection. The projection is `genomeBehaviorHash` plus the dynamic fields below. It does not embed the genome document. Entities are sorted by `instanceId`. Resources are sorted by id. `patrol` is omitted when null, not written as `null`. `outcomeReason` is `null` when the outcome is `ongoing`.

```json
{
  "genomeBehaviorHash": "<computed-by-M1-canonicalizer>",
  "turn": 0,
  "rngState": 1,
  "player": { "x": 0, "y": 0 },
  "rows": [["floor"]],
  "resources": [{ "id": "embers", "value": 0 }],
  "entities": [{ "instanceId": "guard_a", "entityTypeId": "guard", "x": 2, "y": 0, "patrol": { "axis": "y", "dir": 1, "min": 0, "max": 4 } }],
  "spentRuleIds": [],
  "outcome": "ongoing",
  "outcomeReason": null,
  "spawnSerial": 1
}
```

The placeholder is not a digest. The paper traces give `expectedOutcome` and `expectedTurns` for each played action list. They write `<computed-by-M1-canonicalizer>` for `genomeBehaviorHash` and `expectedFinalStateHash`. M0-003 does not publish machine-generated hash hex. The algorithms above are the contract until M1-004 evaluates them.

#### Step trace

A successful step returns a trace with at least: `turn` before the step, the action, `rngState` before and after, `eventsDispatched`, `cascadeTruncated`, the dispatches in order with rule ids and effect results, the outcome requests, and the final outcome and reason. The paper traces are that record written out by hand.

---

## 4. Proposed decisions and genuinely open questions

### 4.1 Proposed decisions

These are the choices the fixtures and paper-traces already obey.

| Topic | Draft choice |
| --- | --- |
| Document shape | Closed JSON. No code, no paths, no URLs. |
| Versions | `schemaVersion` exactly `"0.1.0"`. Engine range uses the grammar in section 1.1. Fixtures use `>=0.1.0 <0.2.0`. |
| Counters | Integer resources only. No flags. No `flag_is`. |
| Ids | Regex in section 1.4. Prefixes `sys_` and `__` are reserved. Spawn ids are `sys_spawn_<n>`. |
| Opcodes | The allowlist in section 1.5, shared by every fixture. |
| Effect order | Significant. `emit_event` drains before the next effect. |
| Drain point | Immediate drain right after each `emit_event` effect, before the next effect of the same rule and before the next rule. End-of-rule drain and drain-after-all-rules-on-the-trigger are not conforming. See section 3.2 phase 5, section 3.6, and paper-trace section 7. |
| `once` consumption | After the trigger matches and every condition passes, the rule is marked spent before its first effect, even if all effects are no-ops. A failed condition does not consume `once`. See section 3.2 and paper-trace section 6. |
| Validation passes | Pass 1 pre-indexes valid registry declarations without diagnostics. Pass 2 emits diagnostics in one canonical walk with keys in ascending UTF-16 order. Top-level key order changes neither validity nor the diagnostic list or its order. See section 1.7. |
| Rule order | `priority` descending, then `id` ascending. Declaration order is not a firing tie-break. The behavior hash sorts the same way. |
| Conditions | Conjunction. The behavior hash sorts them because AND does not depend on order. |
| PRNG | Mulberry32, `value % candidates.length`, player cell excluded, empty list draws nothing. |
| Entity order | Ascending `instanceId`. |
| Legal actions | The fixed six-name order. |
| Adjacency | Orthogonal only. Distance `1` is adjacent. Distance `0` is overlap. |
| `interact` | Always legal when not terminal. No matching rule means a no-op. |
| `blocksPlayer` | Restricts player moves only. Patrol may enter the player cell and may not enter another entity. |
| Stacking | At most one entity per cell. The player may share a cell with that entity. |
| Budget | Every dispatched envelope counts, including matched synthesized triggers. Unmatched synthesized triggers are not dispatched. `emit_event` always tries to enqueue. The check is `eventsDispatched >= maxEventsPerStep` before every dispatch in phases 3 through 6 and before every enqueue. |
| Overflow | `cascadeTruncated` is true only when an enqueue or dispatch is attempted at that cap. Reaching the cap with no further attempt leaves it false. Then continue through clamp and objectives. No throw. The only policy value is `halt_cascade_and_record`. |
| Snapshots | Overlap instances and interact targets are snapshotted when the trigger is synthesized, before its rules run. Later effects do not rescan that list. |
| Canceled move | Phase 2 accepts the action. If phase 3 makes the destination impassable or `blocksPlayer`, phase 4 leaves the player in place and emits no move, enter, or overlap trigger. The step continues. |
| Clamp | Once, in phase 7, after the queue. Objectives see clamped values. |
| Turn | Starts at `0`. Increments in phase 9 only when the outcome is `ongoing`. |
| Turn limit | Applies only when no win and no lose was requested. A lone win on the last step stays a win. |
| Simultaneous outcomes | Default `lose_before_win`. The genome may say `win_before_lose` or `draw`. All four fixtures set `lose_before_win`. |
| `end_game` | Appends a request and does not abort the rule or the queue. |
| Observation | Perfect information, including `rngState` and `spentRuleIds`. |
| Seed | Argument of `initialState` and a replay field. It is not a genome field. |
| Rejection | Illegal and terminal steps return the same state and do not draw. |

### 4.2 Resolved v0 decisions (formerly open questions) and post-v0 deferrals

All v0 questions from the draft are now resolved for Genome v0 (recorded before M1-001 so implementers do not guess). The decisions match the fixtures and paper-traces already in this RFC, so no fixture or trace changes. Runtime simulation behaviors below are **not** implemented in M1-001 (parser, validator, and canonicalization only); they belong to M1-002 through M1-004.

Two earlier questions were resolved by M0-003 R1 and are recorded in section 4.1:

- **Drain point (formerly question 7).** Resolved for v0: `emit_event` drains immediately, before the next effect of the same rule. Paper-trace section 7 distinguishes this from end-of-rule drain.
- **`once` consumption (formerly question 9).** Resolved for v0: a `once` rule is marked spent after its trigger and all conditions pass and before its first effect, even if the effects are no-ops. A failed condition does not consume it. Paper-trace section 6 shows the difference from marking spent at the end of the rule.

The remaining eight questions are resolved for v0 as follows:

1. **Simultaneous policy.** Resolved for v0: keep the three-value enum (`"lose_before_win"`, `"win_before_lose"`, `"draw"`).
2. **`interact` legality.** Resolved for v0: `interact` is always legal in a non-terminal state.
3. **Behavior hash and rule order.** Resolved for v0: keep sorting rules by `(priority desc, id asc)` as specified in sections 2.2 and 3.3.
4. **Non-integers.** Resolved for v0: integers only in v0. Fixed-point quantities beyond v0 remain undecided.
5. **Turn limit versus a last-step win.** Resolved for v0: a lone win on the last turn beats the turn cap.
6. **Observation of `rngState`.** Resolved for v0: `observe` includes `rngState`.
7. **Modulo bias.** Resolved for v0: selection uses modulo (`nextUint32() % length`).
8. **Diagonals.** Resolved for v0: orthogonal adjacency only in v0. Diagonal adjacency beyond v0 remains undecided.

---

## 5. Verification scope

### What this RFC checks

- The four valid JSON documents are well-formed, inside the limits, and use only the allowlist, the id rules, and references that resolve.
- The invalid JSON document is syntactically valid JSON and is specified to produce the five errors in the paper-trace table, in that order, and no others.
- The paper-traces walk every published step by hand: coordinates, legal sets, rule order, effect order, resource arithmetic, dispatch counts, the two Mulberry32 draws, and the outcome of each trace. They are manual traces. No engine produced them.
- Paper-trace sections 6 and 7 are manual micro-traces for `once` consumption timing and for immediate versus end-of-rule drain. They use only v0 opcodes and phases, and they are not fixtures.
- The forward-reference example and the key-order invariance statement in section 1.7 are static reading of the fixtures. No validator checks them yet.

### What does not exist yet

- No runtime engine executes `initialState`, `legalActions`, `step`, `observe`, or `isTerminal`.
- No parser or validator library checks the schema, and no automated test asserts the error table.
- No replay runner compares behavior hashes or final state hashes.

Those belong to M1-001 through M1-004. A passing reading of this RFC is not a passing engine test.

### Fixtures

| File | What it is for |
| --- | --- |
| `docs/rfc/fixtures/genome-v0/01-beacon-relay.json` | 5 by 5 movement puzzle. Light two beacons within `maxTurns` 8. The played trace wins at `turn` 4. Dispatch counts are `0, 0, 1, 0, 1`. Eight waits lose at `turn` 7 with `outcomeReason` `turn_limit`. |
| `docs/rfc/fixtures/genome-v0/02-ember-harvest.json` | Vents grant embers and heat. Dissipation runs at turn end, before objectives. The played 6-action trace wins at `turn` 5 with `embers` 3 and `heat` 3. Dispatch counts are `2, 1, 2, 1, 1, 2`. An alternate 5-action trace loses at `turn` 4 with `outcomeReason` `objective:overheat`. |
| `docs/rfc/fixtures/genome-v0/03-clockwork-vault.json` | Two guards, `guard_a` and `guard_b`, a key, and a vault tile whose glyph is `"$"`. Patrol does not stack entities. The played trace loses at `turn` 5 when `guard_b` steps onto the player. `outcomeReason` is `objective:caught`. Dispatch counts are `2, 1, 1, 1, 1, 1`. |
| `docs/rfc/fixtures/genome-v0/04-spore-containment.json` | Console interacts emit `scan`, `spawn`, `settled`, `assess`, and `mutate`. Spawn excludes the player cell. Two interacts, immediate drains, budget 4. Both steps truncate. The trace stays `ongoing` at `turn` 2, with spores at `(1, 2)` and `(1, 3)`. |
| `docs/rfc/fixtures/genome-v0/invalid-01-validation-errors.json` | Exactly five static errors, in walk order: forbidden `callbackUrl`, reserved `sys_guard`, player `x` out of bounds, opcode `exec_shell`, broken resource `missing_res`. |

---

## 6. Post-RFC roadmap (M1 — not started)

None of the following work has been started. This RFC does not add their code, tests, or dependencies.

| Milestone | Work |
| --- | --- |
| M1-001 | Genome v0 parser and static validation: schema, bounds, references, opcode allowlist, and the RFC 6901 error codes. The invalid fixture's five-error table is an acceptance target. |
| M1-002 | Core state, `initialState`, `legalActions`, deterministic grid movement, and the Mulberry32 `rngState` field. |
| M1-003 | Resources, the event queue, the rule engine, and objectives: cascade budget, tie-breaks, clamp timing, and terminal states. |
| M1-004 | Fixture runner and deterministic replay parity for all 4 valid fixtures, the invalid fixture's error table, and replay hash parity. |

Until those milestones land, the only executable check available in this repository is that the sample files are JSON. The behavioral contract is the paper-traces.
