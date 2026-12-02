# Design: PI converter

For the behavioral specification see
[spec-converters.md](spec-converters.md#pi); for the interface and
lifecycle shared by all converters see
[design-converters.md](design-converters.md).

## 1. Files

| File | Contents |
|---|---|
| `src/converters/converter_PI.js` | `platforms = ['step7']`; `NAME = 'PI_Proc'`, `LOOP_NAME = 'PI_Loop'`, `FM3502_CNT_NAME = 'FM350-2'`; `is_feature` matches `PI` case-insensitively |
| `src/converters/PI.yaml` | Built-in symbols `[{{NAME}}, FB350, ...]`, `[{{LOOP_NAME}}, FC350, ...]`, `[{{FM3502_CNT_NAME}}, UDT350, ...]` |
| `src/converters/PI.template` | FM350-2 count DBs and the `PI_Loop` function |
| `PI_Proc/` (submodule) | `PI_Proc.scl` |

## 2. `initialize_list`

Each YAML item (one counter module) becomes a `module` object; `index` is
its position in `list`:

- `comment`: `STRING`, default empty.
- `model`: `STRING`, default `FM350-2`; only `FM350-2` is accepted (it
  also sets `options.has_FM3502 = true`, and the instance DB type is
  `NAME`), otherwise
  `elog('<CPU>: PI: module<comment> 的类型 "<model>" 不支持')`.
- `DB` is required (`assert`):
  `make_s7_expression(DB, { disallow_s7express: true, force: { type: NAME } })`.
- Module address: at least one of `module` and `module_addr` (`PINT`)
  (`assert`). Without `module`, a new symbol
  `[PI<index+1>_addr, IW<module_addr>]` is created; either way it resolves
  with `force: { type: 'WORD' }`, default comment `HW module address`, no
  S7 expressions.
- `count_DB` is required (`assert`): `make_s7_expression` with
  `force: { type: FM3502_CNT_NAME }`, i.e. a shared DB based on the UDT
  `FM350-2`.

## 3. `build_list`

For each module:

- `module.module.block_no` must be a number (the address has resolved to
  a peripheral word address), otherwise the assertion
  `<CPU>:PI 的模块(<comment>) 模块地址有误!` fails.
- `module_no = new PINT(block_no)`,
  `channel_no = new PDINT(block_no * 8)`: the FM350-2 channel address is
  the module address times 8.

## 4. Template

- Each module gets
  `DATA_BLOCK {{module.count_DB.value}} "{{FM3502_CNT_NAME}}"`, whose
  `BEGIN` section writes `MOD_ADR := {{module_no.wordHEX}}` and
  `CH_ADR := {{channel_no.dwordHEX}}`. The `PI_Proc` instance DBs are not
  defined in the output.
- `PI_Loop` supports `loop_begin`/`loop_end`; each module emits a
  `// <n>. <model> <comment>` comment and one call
  `"{{NAME}}".{{module.DB.value}}(DB_NO := {{module.count_DB.block_no}});`.

## 5. `gen` / `gen_copy_list`

`gen` writes `<output_dir>/PI_Loop.scl` (overridable by
`options.output_file`), with tags `NAME`, `LOOP_NAME`, `FM3502_CNT_NAME`;
`gen_copy_list` copies `PI_Proc/PI_Proc.scl` to
`<output_dir>/PI_Proc.scl`, `IE: 'utf8'`.

## 6. Tests

`test/pi_test.js` covers: the module and channel addresses in the count DB, the `PI_Loop` calls, the address symbol created from `module_addr`, the copied library, the built-in symbols, step7 being the only platform, and the checks on the model, the module address, `DB` and `count_DB`, and `module` rejecting S7 expressions.
