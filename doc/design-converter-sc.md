# Design: SC converter

For the behavioral specification see
[spec-converters.md](spec-converters.md#sc); for the interface and
lifecycle shared by all converters see
[design-converters.md](design-converters.md).

Each `SC` `list` item is one CP340/CP341 serial module (a `CP34x_Poll`
instance DB) with a set of polls under it. The poll tables of all modules
and the send telegrams the generator builds are packed into one shared
DB, `SC_polls_DB`, in parallel with [MT](design-converter-mt.md).

## 1. Files

| File | Contents |
|---|---|
| `src/converters/converter_SC.js` | `platforms = ['step7']`; `CP340_NAME = 'CP340_Poll'`, `CP341_NAME = 'CP341_Poll'`, `LOOP_NAME = 'SC_Loop'`, `CRC = 'CRC16'`, `POLLS_NAME = 'SC_polls_DB'`; `is_feature` matches `SC`, `MB` or `modbusRTU` case-insensitively |
| `src/converters/SC.yaml` | Built-in symbols `[{{CP340_NAME}}, FB340, ...]`, `[{{CP341_NAME}}, FB341, ...]`, `[{{CRC}}, FC464, ...]`, `[{{LOOP_NAME}}, FC341, ...]`, `[{{POLLS_NAME}}, DB880, ...]` |
| `src/converters/SC.template` | `SC_polls_DB` and the `SC_Loop` function |
| `CP_Poll/` (submodule) | `CRC16.awl`, `CP340_Poll.scl`, `CP341_Poll.scl` |

The feature name is the converter file name, so `document.feature` is
`SC`.

## 2. `initialize_list`

### 2.1 Modules

Each YAML item becomes a `module` object; `index` is its position in
`list`:

- `name`: `name ?? polls_name`, `STRING` or `undefined`; `comment`:
  `STRING`, default empty; `try_times`, `retry_times`: `PINT` or
  `undefined`.
- `model`: `STRING`, default `CP341`. `CP341` sets `options.has_CP341`
  and the instance DB type `CP341_Poll`; `CP340` sets
  `options.has_CP340` and the type `CP340_Poll`; any other value raises
  `elog('<CPU>:SC:module<comment> 的类型 "<model>" 不支持')`.
- Module address: at least one of `module` and `module_addr` (`PINT`)
  (`assert`). Without `module`, a new symbol
  `[CP<index+1>_addr, IW<module_addr>]` is created; either way it
  resolves with `force: { type: 'WORD' }`, default comment
  `HW module address`, no S7 expressions.
- `DB` is required (`assert`): `make_s7_expression` with
  `disallow_s7express: true` and `force: { type: <the type above> }`. Its
  `.then()` checks that the DB name is a valid identifier and, through
  `CPU.SC_DBs`, unique within the CPU: the DB name is also the member
  name of this module's poll array in `SC_polls_DB`.
- `polls` must be a sequence (`assert`); each item is described in §2.2.

### 2.2 Polls

Each `polls` item becomes a `poll` object:

- `enable`, `custom_trigger`: `BOOL` or `undefined`; `comment`: `STRING`;
  `extra_code`: `STRING` or `undefined`; `timeout`: `PINT` or
  `undefined`.
- `recv_start`: required `PINT`. `recv_DB`: `make_s7_expression`, no S7
  expressions, no forced type.
- `mode`: `STRING`, default `continuous`. `periodicity` →
  `poll.periodicity`, `custom` → `poll.custom`; any other value counts as
  `continuous`.
- `send_DB`: when not configured it resolves to the symbol `SC_polls_DB`
  and `extra_send_DB = false`; when configured, `extra_send_DB = true`.
- `is_modbus`: its value when configured, otherwise `!send_data`.
- The send content is one of three, checked in order:
  1. External send block (`extra_send_DB`): `send_data` and `unit_ID` must
     be absent (`assert`); `send_start` is a required `PINT`.
  2. `send_data`: `unit_ID` must be absent (`assert`); parsed by
     `parse_hex_array` into an array of two-digit hex strings (at least 2
     bytes), sent as is, with no CRC appended.
  3. `unit_ID`: `is_modbus` must be true (`assert`); `unit_ID` and
     `func_code` are required `PINT`s, `address` takes
     `started_addr ?? address` and `data` takes `data ?? length`, both
     required `PINT`s. Function codes 15/16 also need `extra_data`, parsed
     the same way, and set `extra_data_length = new PINT(<byte count>)`.

  With none of the three,
  `elog('send_DB、poll.unit_ID 和 poll.send_data 必须提供且只提供一个!')`.

## 3. `build_list`

### 3.1 Modules

- `module.module.block_no` must be a number, otherwise the assertion
  `<CPU>:SC:module(<comment>) 模块地址有误!` fails; it is the
  `module_addr` passed to the FB.
- `module.name` defaults to `polls_<block_no>`. The template does not read
  it; poll arrays are named after the DB.

### 3.2 `extra_code: FB`

Same as [MT §3.2](design-converter-mt.md#32-extra_code-fb): FB instance
DBs among `send_DB`/`recv_DB` get a parameterless call that replaces
`extra_code`, and a repeated DB is an error.

### 3.3 Telegram offsets

`SC_polls_DB` begins with the poll arrays of all modules, 16 bytes per
poll, so the telegram area starts at `<total polls> * 16`. For each poll
without an external send block:

- `send_start = poll_index`.
- `send_length`: the byte count of `send_data` when present; otherwise
  (Modbus frame) `send_data = null` and `send_length` is 8 (`unit_ID` 1 +
  `func_code` 1 + `address` 2 + `data` 2 + CRC 2), or
  `9 + extra_data_length` with `extra_data`.
- `poll_index += send_length + 2 + send_length % 2`: the 2 bytes are the
  leading `send_bytes` of the telegram struct, and the padding makes the
  next telegram struct start at an even address.

This calculation must match the `STRUCT` layout of `SC_polls_DB` in the
template.

## 4. Template

- `SC_polls_DB`:
  - The `STRUCT` first declares, per module, a member
    `{{module.DB.name}}`: `ARRAY [0 .. n-1] OF STRUCT` (`enable`, `pause`,
    `continuous`, `periodicity`, `is_modbus`, `custom_trigger`,
    `request`, `request_fo`, `timeout` (default 2000 ms), `send_DB`,
    `send_start`, `recv_DB`, `recv_start`, `status`, `wait_count`).
  - Then, per poll with a generated telegram, `p<n>_data : STRUCT`: for
    `send_data`, `send_bytes` plus the byte array `send_data`; for Modbus,
    `send_bytes`, `unit_ID`, `func_code`, `address`, `data`, optional
    `extra_data_length`/`extra_data`, and `CRC_H`/`CRC_L` (computed by the
    FB at run time with `CRC16`). A poll with an external send block emits
    only a comment line but still takes a number; `stepper` numbers all
    polls of all modules consecutively.
  - The `BEGIN` section writes, per poll: `enable` when configured;
    `continuous`, `periodicity`; `custom_trigger := FALSE`; `timeout` when
    configured; `is_modbus`; `send_DB`/`recv_DB` (block numbers),
    `send_start`, `recv_start`; and, for generated telegrams,
    `send_bytes := <send_length>` and the telegram content.
- No `CP34x_Poll` instance DBs are generated.
- `SC_Loop` supports `loop_begin`/`loop_end`; each module emits a
  `// <n>. <model> <comment>` comment and one call
  `"CP341_Poll"` (or `"CP340_Poll"`) `.{{module.DB.value}}(...)`, passing
  `try_times` and `retry_times` when configured, and always
  `module_addr := <block_no>` and
  `DATA := "{{POLLS_NAME}}".{{module.DB.name}}`; followed by the
  `extra_code` of its polls.

## 5. `gen` / `gen_copy_list`

`gen` writes `<output_dir>/SC_Loop.scl` (overridable by
`options.output_file`), with tags `LOOP_NAME`, `invoke_code`,
`CP340_NAME`, `CP341_NAME`, `POLLS_NAME`. `gen_copy_list` always copies
`CP_Poll/CRC16.awl`, and also `CP_Poll/CP340_Poll.scl` /
`CP_Poll/CP341_Poll.scl` when `options.has_CP340` / `has_CP341` is true,
to files of the same name under `<output_dir>/`, `IE: 'utf8'`.

## 6. Known issues

The current implementation deviates from the design above:

- `custom_trigger` is parsed, but the template always writes
  `custom_trigger := FALSE`.
- Function codes 15/16: `extra_data_length` is a `PINT` object, so
  `9 + extra_data_length` concatenates strings (`94` instead of `13` for
  4 bytes), which corrupts that poll's `send_bytes` and the `send_start`
  of every later poll.
- Function codes 15/16: the template prints `extra_data` with
  `{{databyte.byteHEX}}`, but `parse_hex_array` returns strings, so the
  result is `undefined`; the `MT` template uses `B#16#{{databyte}}`.
- The DB name identifier and uniqueness checks `throw` inside the
  `make_s7_expression(...).then()` callback, which becomes an unhandled
  promise rejection and does not stop the conversion (as in `MT`).

## 7. Tests

`test/sc_test.js` covers: the feature names, the Modbus request telegram,
`send_data` sent as is, external send blocks, telegram offsets with even
alignment, `mode`/`enable`/`timeout`, the `extra_data` declaration for
function codes 15/16, the `SC_Loop` call, `extra_code: FB`, the library
copied per model, the address and built-in symbols, and the checks on the
model and the one-of-three send content. It also covers `module` as a
symbol instead of `module_addr`, both missing, a missing `DB`, `polls`
being a sequence, step7 being the only platform, the `started_addr`/`data`
aliases, `is_modbus` marking `send_data` explicitly, the checks on the
required poll keys, `extra_code` written as is, and `extra_code: FB`
calling the FB instances of the send and receive DBs, including the error
for a repeated call. Each of the first three known issues of §6 has a test
marked `todo`, which should pass once the issue is fixed; the DB name
uniqueness test is marked `skip`, since its unhandled rejection would fail
the whole test file even as `todo`.
