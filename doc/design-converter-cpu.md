# Design: CPU converter

For the behavioral specification see
[spec-converters.md](spec-converters.md#cpu); for the interface and
lifecycle shared by all converters see
[design-converters.md](design-converters.md); for the `CPU` object itself
and the synthesis of a missing CPU document see
[design-pipeline.md](design-pipeline.md).

`CPU` differs from the other features: it has no FB library block, and its
`list` items are user-written `OB`/`FC` blocks. Its main job is to set, in
pass 1, the CPU-level state that every document of the same CPU uses
(device model, clock bit symbols, output directory, encoding and line
ending). The pipeline parses a CPU's `CPU` document before its other
feature documents.

## 1. Files

| File | Contents |
|---|---|
| `src/converters/converter_CPU.js` | `platforms = ['step7', 'portal', 'pcs7']`; `NAME = 'CPU'`; the `devices` model list; `is_feature` matches `CPU` case-insensitively |
| `src/converters/CPU.yaml` | Only `reference_symbols`: `TP`/`TON`/`TOF` (`SFB3`/`SFB4`/`SFB5`), `GET`/`PUT` (`SFB14`/`SFB15`), `P_RCV`/`P_SEND`/`P_RCV_RK`/`P_SND_RK`, `TSEND`/`TRCV`/`TCON`/`TDISCON`, `CNT2_CTR`/`CNT2_WR`/`CNT2_RD`/`DIAG_RD` |
| `src/converters/CPU.template` | The user's `OB`/`FC` blocks |

`reference_symbols` are system blocks that can be referenced but are not
written to the output symbol table (see
[design-symbols.md §3](design-symbols.md#3-built-in-symbols)). The
`devices` list is for reference only; `initialize_list` does not validate
`device` against it. No library files are copied.

## 2. `initialize_list`

Steps, in order:

1. **Clock bits**: when the CPU symbols have `Clock_Byte`, its address
   must match `/^mb\d+$/i`, otherwise the assertion
   `<CPU>-CPU:符号 Clock_Byte 的地址 "<address>" 无效！` fails; its comment
   defaults to `clock memory`. Then `add_symbols` derives 8 bit symbols:
   `Clock_10Hz` (`.0`), `Clock_5Hz`, `Clock_2.5Hz`, `Clock_2Hz`,
   `Clock_1.25Hz`, `Clock_1Hz` (`.5`), `Clock_0.625Hz`, `Clock_0.5Hz`
   (`.7`). The `timer` feature's `PPS` defaults to `Clock_1Hz`.
2. **Device**: `CPU.device` takes the document's `device`, default
   `CPU31x-2_PN/DP`. When the model starts with `CPU31` (S7-300),
   `add_symbols` changes `GET`/`PUT` to `FB14`/`FB15`, replacing the
   `SFB14`/`SFB15` of `CPU.yaml`. `MT` reads `CPU.device` in pass 2 as the
   default of a connection's `device`.
3. **`list`**: each item becomes an `FN` object:
   - `comment`: `STRING`, default empty.
   - `block` is required; when missing,
     `elog('<CPU>-CPU: 转换配置项必须有block!')`. It resolves with
     `make_s7_expression(block, { disallow_s7express: true })`, with no
     forced type.
   - `title`: `STRING` or `undefined`; `code`: `STRING`, default empty.

## 3. `build_list`

- Each `FN.block.block_name` must be `OB` or `FC`, otherwise
  `elog('<CPU>-CPU: 转换配置项block必须是一个 OB 或 FC 符号!')`. The block
  type is known only after symbol resolution, hence pass 2.
- `options.output_dir`: when configured, rendered with gooplate `convert`
  using the tags `cpu_name`, `platform`, `device`, and stored in
  `CPU.output_dir` (which defaults to the CPU name, set by the `CPU`
  object's constructor).
- `options.OE`, `options.line_ending`: when configured, override `CPU.OE`
  and `CPU.line_ending`; for defaults and precedence see
  [design-pipeline.md §4.1](design-pipeline.md#41-output-encoding) and
  [§4.2](design-pipeline.md#42-output-line-ending).

These three are set in `build_list`, so every feature can read them in
the `gen` stage.

## 4. Template

For each `FN`:

- `OB`: `ORGANIZATION_BLOCK "{{FN.block.name}}"`, `TITLE = "<title>"` when
  `title` is given, `{ S7_Optimized_Access := 'TRUE' }` on Portal, then
  `code` verbatim after `BEGIN`.
- `FC`: `FUNCTION "{{FN.block.name}}" : VOID`, then `code` verbatim after
  `BEGIN`; `title` is ignored.

`code` is neither parsed nor checked.

## 5. `gen` / `gen_copy_list`

`gen` writes `<output_dir>/CPU.scl` (overridable by `options.output_file`)
only when `includes` or `list` is non-empty, and otherwise returns an
empty array; `tags` is empty. `gen_copy_list` always returns an empty
array.

## 6. Tests

`test/cpu_test.js` covers: the `OB`/`FC` block output, the Portal OB optimized access attribute, `CPU.scl` generated only with `includes` or blocks, rendering `options.output_dir` (including the `{{device}}` tag), the clock bit symbols, the S7-300/S7-400 `GET`/`PUT` mapping (S7-300 when `device` is omitted), and the checks on the `Clock_Byte` address and `block`. `options.OE`/`options.line_ending` are covered by `test/encoding_test.js`.
