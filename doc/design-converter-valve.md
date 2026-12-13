# Design: valve converter

For the behavioral specification see
[spec-converters.md](spec-converters.md#valve); for the interface and
lifecycle shared by all converters see
[design-converters.md](design-converters.md).

## 1. Files

| File | Contents |
|---|---|
| `src/converters/converter_valve.js` | `platforms = ['step7', 'pcs7', 'portal']`; `NAME = 'Valve_Proc'`, `LOOP_NAME = 'Valve_Loop'`; `is_feature` matches `valve` case-insensitively |
| `src/converters/valve.yaml` | Built-in symbols `[{{NAME}}, FB513, ...]`, `[{{LOOP_NAME}}, FC513, ...]` |
| `src/converters/valve.template` | Instance DBs and the `Valve_Loop` function |
| `Valve_Proc/` (submodule) | `Valve_Proc(<platform>).scl` |

## 2. `initialize_list`

Follows the per-item skeleton of
[design-converters.md §3](design-converters.md#3-common-per-item-lifecycle);
each YAML item becomes a `valve` object:

- `comment`: `STRING`, default empty.
- An item without a `DB` keeps only `node`/`comment` and is not processed
  further; the template emits only its comment.
- `DB`:
  `make_s7_expression(DB, { disallow_s7express: true, force: { type: NAME } })`.
- `AI`: `make_s7_expression` with `force: { type: 'WORD' }`, default
  comment `<comment> AI`; `undefined` when not configured.
- `CP`/`OP`/`error`/`remote` (inputs) and
  `close_action`/`open_action`/`stop_action`/`control_action` (outputs):
  only when configured, `make_s7_expression` with
  `force: { type: 'BOOL' }`, default comment `<comment> <key>`, S7
  expressions allowed. Output keys are not checked for assignability.
- Static parameters are all optional and are `undefined` when not
  configured: `$zero_raw`/`$span_raw`/`$overflow_SP`/`$underflow_SP` are
  `INT`, `$FT_zone` is `REAL`, `$action_time`/`$signal_time` are `TIME`.
  Unlike `AI`, there are no filled-in defaults, no `%` notation and no
  range checks; the defaults come from the `Valve_Proc` declaration.

## 3. `build_list`

Not exported. All platform differences branch in the template.

## 4. Template

- Each item with a `DB` gets a `DATA_BLOCK {{valve.DB.value}}` of type
  `"{{NAME}}"`, plus `{ S7_Optimized_Access := 'FALSE' }` on Portal. The
  `BEGIN` section:
  - writes `zero_raw`, `span_raw`, `overflow_SP`, `underflow_SP`,
    `FT_zone`, and `action_time`/`signal_time` (as `DINT`) when defined;
  - always writes `AI := W#16#8000;`;
  - writes `remote := TRUE;` when `remote` is not configured (no remote
    signal means remote);
  - writes `CP_wired := FALSE;` when `CP` is not configured and
    `OP_wired := FALSE;` when `OP` is not configured (no limit switch
    configured means not wired).
- `Valve_Loop` first declares the AI bound constants (`S7_ZERO`,
  `S7_SPAN`, `S7_AI_MIN(_WORD)`, `S7_AI_MAX(_WORD)`): typed
  `VAR CONSTANT` on Portal, `CONST` on Step 7/PCS7.
- It supports `loop_begin`/`loop_end`; each item emits
  `// {{valve.comment}}`, and items with a `DB` also emit the call. When
  `AI` is not configured, `S7_AI_MIN_WORD` is passed (`#S7_AI_MIN_WORD` on
  Portal); `CP`/`OP`/`error`/`remote` are passed only when configured.
  - Portal: `{{valve.DB.value}}(...)`, with the four output keys as `=>`
    output parameters in the same call.
  - Step 7/PCS7: `"{{NAME}}".{{valve.DB.value}}(...)` passes only inputs;
    after the call each configured output key gets
    `<value> := <DB>.<key>;`.

## 5. `gen` / `gen_copy_list`

`gen` writes `<output_dir>/Valve_Loop.scl` (overridable by
`options.output_file`); `gen_copy_list` copies
`Valve_Proc/Valve_Proc(<platform>).scl` to `<output_dir>/Valve_Proc.scl`,
`IE: 'utf8'`.

## 6. Tests

`test/valve_test.js` covers: the `AI`/`remote`/`CP_wired`/`OP_wired` initial values and static parameters of the instance DB, the Portal optimized access attribute, the constant declarations and calls on both platforms, the PCS7 call matching Step 7, an item without `DB` emitting only its comment, `S7_AI_MIN_WORD` passed when `AI` is missing, the copied library, and the built-in symbols.
