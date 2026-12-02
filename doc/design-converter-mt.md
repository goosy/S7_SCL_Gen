# Design: MT converter

For the behavioral specification see
[spec-converters.md](spec-converters.md#mt-modbustcp); for the interface
and lifecycle shared by all converters see
[design-converters.md](design-converters.md).

Each `MT` `list` item is one TCP connection (an `MT_Poll` instance DB)
with a set of Modbus polls under it. The poll tables of all connections
and the request telegrams the generator builds are packed into one shared
DB, `MT_polls_DB`, in parallel with [SC](design-converter-sc.md).

## 1. Files

| File | Contents |
|---|---|
| `src/converters/converter_MT.js` | `platforms = ['step7']`; `NAME = 'MT_Poll'`, `LOOP_NAME = 'MT_Loop'`, `POLLS_NAME = 'MT_polls_DB'`, `TRY_TIMES = 10`; the `device_id` table; `is_feature` matches `MT` or `modbusTCP` case-insensitively |
| `src/converters/MT.yaml` | Built-in symbols `[{{NAME}}, FB344, ...]`, `[{{LOOP_NAME}}, FC344, ...]`, `[{{POLLS_NAME}}, DB881, ...]` |
| `src/converters/MT.template` | Connection instance DBs, `MT_polls_DB` and the `MT_Loop` function |
| `MT_Poll/` (submodule) | `MT_Poll.scl` |

The feature name is the converter file name, so `document.feature` is
`MT`.

## 2. `initialize_list`

### 2.1 Connections

Each YAML item becomes a `conn` object:

- `ID`: `PINT` or `undefined`; `name`: `STRING` or `undefined` (used only
  in error messages); `comment`: `STRING`, default empty.
- `DB` is required (`assert`):
  `make_s7_expression(DB, { disallow_s7express: true, force: { type: NAME } })`.
  Its `.then()` checks that the DB name is a valid identifier
  (`/^[\p{L}_][\p{L}\p{N}_]*$/u`) and, through `CPU.conn_DBs`, unique
  within the CPU: the DB name is also the member name of this
  connection's poll array in `MT_polls_DB`.
- `host`: a sequence is joined with `.`, otherwise the string is taken; it
  must be four dot-separated numbers, each `< 256`. Stored as `conn.host`
  (string) and `conn.IP` (four `PINT`s).
- `port`: `PINT`. Pass 2 reads `conn.port.value` directly, so it is
  effectively required.
- `local_device_id`: when configured, must match
  `/^B#16#[0-9A-F]{1,2}$/i`, and is stored verbatim.
- `device`: a `STRING` value or `undefined`; `rack` and `xslot` (legacy
  key `XSlot`) are `PINT`, stored as `conn.R = 'R<n>'` and
  `conn.X = 'X<n>'`, or empty strings when not configured.
- `$interval_time`: `TIME` or `undefined`; `interval_time`:
  `make_s7_expression` with `force: { type: 'DINT' }`, S7 expressions
  allowed.
- `polls` must be a sequence (`assert`); each item is described in §2.2.

### 2.2 Polls

Each `polls` item becomes a `poll` object:

- `enable`, `custom_trigger`: `BOOL` or `undefined`; `comment`: `STRING`;
  `extra_code`: `STRING` or `undefined`; `try_times`: `PINT`, default
  `TRY_TIMES`.
- `recv_start`: required `PINT`. `recv_DB`: `make_s7_expression`, no S7
  expressions, no forced type.
- `send_DB`: when not configured it resolves to the symbol
  `MT_polls_DB` and `extra_send_DB = false`; when configured,
  `extra_send_DB = true`.
- External send block (`extra_send_DB`): `send_start` is a required
  `PINT`; the user maintains the telegram.
- Otherwise the generator builds the request: `unit_ID` and `func_code`
  are required `PINT`s; `address` takes `started_addr ?? address` and
  `data` takes `data ?? length`, both required `PINT`s. Function codes
  15/16 also need `extra_data` (a space-separated hex byte string, parsed
  by `parse_hex_array`) and set
  `extra_data_length = new PINT(<byte count>)`.

## 3. `build_list`

### 3.1 Connection parameters

For each connection:

- `conn.device` defaults to `CPU.device` (set by the `CPU` converter in
  pass 1, which is why this waits for pass 2).
- Device ID: a configured `local_device_id` wins; otherwise
  `get_device_id(device, R, X)` joins the non-empty parts of
  `[device, R, X]` with `_` and looks the key up exactly in `device_id`,
  e.g. `CPU410-5H_R1_X8` → `B#16#18`. A miss with a `device` set raises
  `elog('指定的通信设备号"<device R X>"不存在！')`. The result is an SCL
  byte literal.
- Port: `CPU.conn_host_list[host]` is that host's `IntHashList(502)`;
  `push(port)` raises an error on a duplicate port for the same host.
- Connection ID: `CPU.conn_ID_list` (`IntHashList(16)`) `push(ID)`
  assigns the next free number when `ID` is absent and raises an error on
  a duplicate; the result is stored back in `conn.ID` via
  `fixed_hex(..., 4)`.
- `IP1`…`IP4`, `port1` (high byte), `port2` (low byte):
  `fixed_hex(..., 2)`.

`conn_ID_list` and `conn_host_list` are CPU-level allocators (see
[design-pipeline.md](design-pipeline.md)); connection IDs and host ports
are unique across the whole CPU.

### 3.2 `extra_code: FB`

When `extra_code` is `FB`, the poll's `send_DB` and `recv_DB` (only one
when both are the same) that are FB instance DBs each get a call
`"<FB>"."<DB>"(); // <comment>`, which replaces `extra_code`; with no FB
instance DB, `extra_code` becomes `null`. Generating a call for the same
DB twice within the feature raises
`DB "<FB>"."<DB>" is called repeatedly!`. Other values are emitted as is.

### 3.3 Telegram offsets

`MT_polls_DB` begins with the poll arrays of all connections, 16 bytes
per poll, so the telegram area starts at `<total polls> * 16`. For each
poll without an external send block:

- `send_start = poll_index`; `MBAP_protocol = 0`.
- `MBAP_length = 6`, plus `1 + extra_data_length` with `extra_data`.
- `poll_index += 6 + MBAP_length + MBAP_length % 2`: the 6 bytes are the
  three words `MBAP_seq`/`MBAP_protocol`/`MBAP_length`, and the padding
  makes the next telegram struct start at an even address.

This calculation must match the `STRUCT` layout of `MT_polls_DB` in the
template.

## 4. Template

- Each connection gets `DATA_BLOCK {{conn.DB.value}} "{{NAME}}"`, which
  writes `TCON_Parameters`: `block_length = W#16#40`, `id`,
  `connection_type = B#16#11` (TCP native), `active_est = TRUE`,
  `local_device_id`, `rem_staddr[1..4]` (IP), `rem_tsap_id[1..2]` (port),
  and fixed values for the other length fields; plus `interval_time` as
  `DINT` when defined.
- `MT_polls_DB`:
  - The `STRUCT` first declares, per connection, a member
    `{{conn.DB.name}}`: `ARRAY [0 .. n-1] OF STRUCT` (`enable`,
    `timeout`, `continuous`, `periodicity`, `is_modbus`,
    `custom_trigger`, `request`, `request_fo`, `try_times`, `send_DB`,
    `send_start`, `recv_DB`, `recv_start`, `status`, `wait_count`).
  - Then, per poll with a generated telegram, `p<n>_data : STRUCT`
    (`MBAP_seq`, `MBAP_protocol`, `MBAP_length`, `unit_ID`, `func_code`,
    `address`, `data`, and optional `extra_data_length`/`extra_data`).
    `stepper` numbers all polls of all connections consecutively; polls
    with an external send block also take a number.
  - The `BEGIN` section writes, per poll: `enable` when configured;
    `periodicity` (`TRUE` when `custom_trigger` is not configured);
    `custom_trigger` when configured; `try_times`, `send_DB`/`recv_DB`
    (block numbers), `send_start`, `recv_start`; and the fields of
    `p<n>_data` for generated telegrams.
- `MT_Loop` supports `loop_begin`/`loop_end`; each connection gets
  `"{{NAME}}".{{conn.DB.value}} (interval_time := ..., data := "{{POLLS_NAME}}".{{conn.DB.name}});`
  (`interval_time` only when configured), followed by the `extra_code` of
  its polls.

## 5. `gen` / `gen_copy_list`

`gen` writes `<output_dir>/MT_Loop.scl` (overridable by
`options.output_file`), with tags `NAME`, `LOOP_NAME`, `POLLS_NAME`;
`gen_copy_list` copies `MT_Poll/MT_Poll.scl` to
`<output_dir>/MT_Poll.scl`, `IE: 'utf8'`.

## 6. Known issues

The current implementation deviates from the design above:

- A missing `port` makes pass 2 throw a `TypeError` on
  `conn.port.value` instead of a located configuration error.
- The DB name identifier and uniqueness checks `throw` inside the
  `make_s7_expression(...).then()` callback, which becomes an unhandled
  promise rejection and does not stop the conversion.

## 7. Tests

`test/mt_test.js` covers the device ID: models without rack or slot, the
default model when the CPU document has no `device`, multi-interface
models with `xslot` omitted, redundant models combining `rack` and
`xslot`, the legacy key `XSlot`, a connection `device` overriding the CPU
`device`, `local_device_id` taking precedence, a `rack`/`xslot` the model
does not take, an unknown model, and the `local_device_id` format check. It
also covers the `TCON_Parameters` of the connection DB, automatic
connection IDs, duplicate connection IDs and host ports, out-of-range IP
addresses, the Modbus request telegram, `extra_data` for function codes
15/16, `custom_trigger`/`enable`/`try_times`, telegram offsets with even
alignment, the `MT_Loop` call, and the copied library. It also covers
the feature names and step7 being the only platform, the built-in symbols,
`host` as a sequence and the `host` format check, a missing `DB`, `polls`
being a sequence, the `started_addr`/`data` aliases, the checks on the
required poll keys, `extra_code` written as is, and `extra_code: FB`
calling the FB instances of the send and receive DBs, including the error
for a repeated call. The missing `port` issue of §6 has a test marked
`todo`; the DB name uniqueness test is marked `skip`, since its unhandled
rejection would fail the whole test file even as `todo`.
