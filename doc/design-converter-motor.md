# Design: motor converter

For the behavioral specification see
[spec-converters.md](spec-converters.md#motor); for the interface and
lifecycle shared by all converters see
[design-converters.md](design-converters.md).

## 1. Files

| File | Contents |
|---|---|
| `src/converters/converter_motor.js` | `platforms = ['step7', 'portal', 'pcs7']`; `NAME = 'Motor_Proc'`, `LOOP_NAME = 'Motor_Loop'`; `is_feature` matches `motor` case-insensitively |
| `src/converters/motor.yaml` | Built-in symbols `[{{NAME}}, FB514, ...]`, `[{{LOOP_NAME}}, FC514, ...]` |
| `src/converters/motor.template` | Instance DBs and the `Motor_Loop` function |
| `Motor_Proc/` (submodule) | `Motor_Proc(<platform>).scl` |

## 2. `initialize_list`

Follows the per-item skeleton of
[design-converters.md §3](design-converters.md#3-common-per-item-lifecycle);
each YAML item becomes a `motor` object:

- `comment`: `STRING`, default empty.
- An item without a `DB` keeps only `node`/`comment` and is not processed
  further; the template emits only its comment.
- `DB`:
  `make_s7_expression(DB, { disallow_s7express: true, force: { type: NAME } })`.
- Status inputs `enable`/`run`/`error`/`remote` and command outputs
  `run_action`/`start_action`/`stop_action`/`estop_action`: only when
  configured, `make_s7_expression` with `force: { type: 'BOOL' }`, default
  comment `<comment> <key>` (no default comment when `comment` is empty),
  S7 expressions allowed. Output keys are not checked for assignability.
- `$over_time`: `TIME` or `undefined`.

## 3. `build_list`

The parameter lists are built here, branching on `document.CPU.platform`;
the template only prints them line by line:

- Input parameters, in fixed order, take the configured keys renamed to
  FB formal parameters: `remote`, `enable` → `enable_run`, `run`, `error`.
- Output parameters, also in fixed order: `run_action` → `run_coil`,
  `start_action` → `start_coil`, `stop_action` → `stop_coil`,
  `estop_action` → `E_stop_coil`.
- `paras_len`: the input plus output count on Portal, only the input count
  elsewhere. When it is greater than 1, names are aligned with
  `pad_right(name, 12)`.
- Portal: `input_paras` are `name := value`, `output_paras` are
  `name => value`, and `paras` joins both into one list with `,` after all
  but the last, for a single FB call.
- Step 7/PCS7: `input_paras` are `name := value` (`,` only between inputs);
  `output_paras` are separate assignments `<value> := <DB>.<name>;`.

## 4. Template

- Each item with a `DB` gets a `DATA_BLOCK {{motor.DB.value}}` of type
  `"{{NAME}}"`, plus `{ S7_Optimized_Access := 'FALSE' }` on Portal; the
  `BEGIN` section writes `run_wired := FALSE;` when `run` is not configured
  (no run feedback configured means not wired), and `over_time` (as `DINT`)
  only when defined.
- `Motor_Loop` supports `loop_begin`/`loop_end`; each item emits
  `// {{motor.comment}}`, and items with a `DB` also emit the call:
  - Portal: `{{motor.DB.value}}(` followed by `paras`; with
    `paras_len > 1` each parameter goes on its own indented line.
  - Step 7/PCS7: `"{{NAME}}".{{motor.DB.value}}(` followed by `input_paras`,
    then the `output_paras` assignments after the call.

## 5. `gen` / `gen_copy_list`

`gen` writes `<output_dir>/Motor_Loop.scl` (overridable by
`options.output_file`); `gen_copy_list` copies
`Motor_Proc/Motor_Proc(<platform>).scl` to `<output_dir>/Motor_Proc.scl`,
`IE: 'utf8'`.

## 6. Tests

`test/motor_test.js` covers: `run_wired` and static parameters in the instance DB, Step 7 output assignments after the call, the single Portal call with inputs and outputs, a single parameter staying on the call line, an item without `DB` emitting only its comment, the copied library, PCS7 calling like Step 7, and the built-in symbols.
