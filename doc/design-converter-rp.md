# Design: RP converter

For the behavioral specification see
[spec-converters.md](spec-converters.md#rp); for the interface and
lifecycle shared by all converters see
[design-converters.md](design-converters.md).

## 1. Files

| File | Contents |
|---|---|
| `src/converters/converter_RP.js` | `platforms = ['step7', 'portal', 'pcs7']`; `CP_NAME = 'CP'`, `DP_NAME = 'DP'`, `LOOP_NAME = 'RP_Loop'`; `is_feature` matches `RP`, `RELAY` or `PULSE` case-insensitively |
| `src/converters/RP.yaml` | Built-in symbols `[{{CP_NAME}}, FB824, ...]`, `[{{DP_NAME}}, FB823, ...]`, `[{{LOOP_NAME}}, FC521, ...]` |
| `src/converters/RP.template` | Instance DBs and the `RP_Loop` function |
| `RP_Trigger/` (submodule) | `CP.scl`, `DP.scl` |

`TON`/`TOF`/`TP` are not in `RP.yaml`; they are `reference_symbols` of
`CPU.yaml` (`SFB4`/`SFB5`/`SFB3`), see
[design-converter-cpu.md §1](design-converter-cpu.md#1-files).

## 2. `initialize_list`

Follows the per-item skeleton of
[design-converters.md §3](design-converters.md#3-common-per-item-lifecycle);
each YAML item becomes an `RP` object:

- `comment`: `STRING`, default `信号近期有变化`.
- `type`: `STRING`, must be a key of `FB_dict`, otherwise
  `elog('<CPU>:RP (<comment>) 的类型 "<type>" 不支持')`. `RP.FB` comes from
  `FB_dict`:

  | `type` | `RP.FB` | `IncludeFallingEdge` |
  |---|---|---|
  | `onDelay` | `TON` | — |
  | `offDelay` | `TOF` | — |
  | `onPulse` | `TP` | — |
  | `onDPulse` | `DP` | `false` |
  | `changePulse` | `CP` | — |
  | `changeDPulse` | `DP` | `true` |

- `DB` is required: when missing, `elog('RP转换必须有DB块!')`.
  `make_s7_expression(DB, { disallow_s7express: true, force: { type: RP.FB } })`:
  the instance DB type is `RP.FB` per item, not a fixed `NAME`.
- `input`, `output`: `make_s7_expression` with `force: { type: 'BOOL' }`,
  S7 expressions allowed. The template reads `RP.input.value`
  unconditionally, so `input` is effectively required.
- `$PT`: `ensure_value(TIME, $time ?? 0)`, so it always has a value.
- A run-time duration input `PT` is not implemented yet (the code has a
  `@TODO`); `RP.PT` is always `undefined`.

## 3. `build_list`

For each item with an `output`, `is_assignable(output)` checks that it is
a symbol or a single variable, otherwise
`elog('<CPU>:RP (<comment>) 的 output "<value>" 必须是可赋值的 BOOL 变量，不能是常量或表达式')`.
This runs in pass 2 because only then is the `output` symbol resolved.

## 4. Template

- Each item gets a `DATA_BLOCK {{RP.DB.value}}` of type `"{{RP.FB}}"`, with
  `{ S7_Optimized_Access := 'FALSE' }` on Portal and
  `{ S7_m_c := 'true' }` elsewhere. The `BEGIN` section writes
  `PT := {{RP.$PT}};`, plus `IncludeFallingEdge` for the `DP` types.
- `RP_Loop` supports `loop_begin`/`loop_end`; each item emits one call
  `{{RP.DB.value}}(IN := {{RP.input.value}});` (prefixed `"{{RP.FB}}".` on
  Step 7/PCS7) with a trailing `// {{RP.comment}}` comment; when `output`
  is configured it is followed by
  `{{RP.output.value}} := {{RP.DB.value}}.Q;`.

## 5. `gen` / `gen_copy_list`

`gen` writes `<output_dir>/RP_Loop.scl` (overridable by
`options.output_file`), with `LOOP_NAME` as the only tag. `gen_copy_list`
copies both `RP_Trigger/CP.scl` and `RP_Trigger/DP.scl` to files of the
same name under `<output_dir>/`, whichever types are used, `IE: 'utf8'`,
on every platform.

## 6. Known issues

- A missing `input` makes the template throw a `TypeError` on
  `RP.input.value` instead of a located configuration error.

## 7. Tests

`test/rp_test.js` covers `output`: assigned from the instance `Q` after
the call, no assignment without `output`, symbol references and single
variables accepted, constants and expressions rejected; plus the FB of
each `type`, `$time` and `IncludeFallingEdge`, the Portal optimized access
attribute, an unsupported `type`, and `CP.scl`/`DP.scl` always copied;
and the feature names `RP`/`RELAY`/`PULSE`, the default comment, the PCS7
call and `S7_m_c`, and the error for a missing `DB`. The issue of §6 has a
test marked `todo`.
