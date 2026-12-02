# Design: timer converter

For the behavioral specification see
[spec-converters.md](spec-converters.md#timer); for the interface and
lifecycle shared by all converters see
[design-converters.md](design-converters.md).

## 1. Files

| File | Contents |
|---|---|
| `src/converters/converter_timer.js` | `platforms = ['step7', 'portal', 'pcs7']`; `NAME = 'Timer_Proc'`, `LOOP_NAME = 'Timer_Loop'`; `is_feature` matches `timer` case-insensitively |
| `src/converters/timer.yaml` | Built-in symbols `[{{NAME}}, FB520, ...]`, `[{{LOOP_NAME}}, FC520, ...]` |
| `src/converters/timer.template` | Instance DBs (Portal only) and the `Timer_Loop` function |
| `Timer_Proc/` (submodule) | `Timer_Proc.scl`, `Timer_Proc(portal).scl` |

## 2. `initialize_list`

Follows the per-item skeleton of
[design-converters.md §3](design-converters.md#3-common-per-item-lifecycle);
each YAML item becomes a `timer` object:

- `comment`: `STRING`, default empty.
- `DB` is required: when missing, `elog('timer转换必须有DB块!')` stops the
  conversion.
  `make_s7_expression(DB, { disallow_s7express: true, force: { type: NAME } })`.
- `enable`, `reset`: `make_s7_expression` with `force: { type: 'BOOL' }`,
  S7 expressions allowed (described as `timer <comment>`); `undefined`
  when not configured.
- `PPS`: the same; when not configured it resolves the symbol name
  `Clock_1Hz`, which the `CPU` converter derives from `Clock_Byte` (see
  [design-converter-cpu.md §2](design-converter-cpu.md#2-initialize_list)).

There are no `$`-prefixed static parameters; the instance DB gets no
initial values.

## 3. `build_list`

Not exported. The template reads every field directly.

## 4. Template

- Only on Portal, each item with a `DB` gets a
  `DATA_BLOCK {{timer.DB.value}}` (`{ S7_Optimized_Access := 'FALSE' }`,
  type `"{{NAME}}"`, empty `BEGIN` section); Step 7/PCS7 output has no
  instance DBs.
- `Timer_Loop` supports `loop_begin`/`loop_end`; each item emits a
  `// {{timer.comment}}` comment and one FB call (prefixed `"{{NAME}}".`
  off Portal). `enable` and `reset` are passed only when configured;
  `PPS` is always passed.

## 5. `gen` / `gen_copy_list`

`gen` writes `<output_dir>/Timer_Loop.scl` (overridable by
`options.output_file`); `gen_copy_list` copies
`Timer_Proc/Timer_Proc(portal).scl` on Portal and
`Timer_Proc/Timer_Proc.scl` elsewhere, both to
`<output_dir>/Timer_Proc.scl`, `IE: 'utf8'`.

## 6. Tests

`test/timer_test.js` covers: `PPS` defaulting to `Clock_1Hz`, `enable`/`reset` passed only when configured, instance DBs only on Portal, the library copied per platform, the built-in symbols, and the error for a missing `DB`.
