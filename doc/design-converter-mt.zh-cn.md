# 设计：MT 转换器

行为规格见 [spec-converters.zh-cn.md](spec-converters.zh-cn.md#mt-modbustcp)；
所有转换器共用的接口与生命周期见
[design-converters.zh-cn.md](design-converters.zh-cn.md)。

`MT` 的每个 `list` 条目是一个 TCP 连接（`MT_Poll` 背景 DB），其下有一组
Modbus 轮询。全部连接的轮询表与生成器自建的请求报文打包进一个共享 DB
`MT_polls_DB`，结构与 [SC](design-converter-sc.zh-cn.md) 平行。

## 1. 文件

| 文件 | 内容 |
|---|---|
| `src/converters/converter_MT.js` | `platforms = ['step7']`；`NAME = 'MT_Poll'`、`LOOP_NAME = 'MT_Loop'`、`POLLS_NAME = 'MT_polls_DB'`、`TRY_TIMES = 10`；`device_id` 通信设备号表；`is_feature` 不区分大小写地匹配 `MT` 或 `modbusTCP` |
| `src/converters/MT.yaml` | 内置符号 `[{{NAME}}, FB344, ...]`、`[{{LOOP_NAME}}, FC344, ...]`、`[{{POLLS_NAME}}, DB881, ...]` |
| `src/converters/MT.template` | 连接背景 DB、`MT_polls_DB` 与 `MT_Loop` 函数 |
| `MT_Poll/`（子模块） | `MT_Poll.scl` |

功能名即转换器文件名，因此 `document.feature` 为 `MT`。

## 2. `initialize_list`

### 2.1 连接

每个 YAML 条目成为一个 `conn` 对象：

- `ID`：`PINT` 或 `undefined`；`name`：`STRING` 或 `undefined`（仅用于
  报错）；`comment`：`STRING`，默认空串。
- `DB` 为必填项（`assert`）：
  `make_s7_expression(DB, { disallow_s7express: true, force: { type: NAME } })`。
  在其 `.then()` 中检查 DB 名称是合法标识符
  （`/^[\p{L}_][\p{L}\p{N}_]*$/u`），并以 `CPU.conn_DBs` 保证同一 CPU 内
  不重复——DB 名称同时用作 `MT_polls_DB` 中该连接轮询数组的成员名。
- `host`：数组时以 `.` 连接，否则取字符串；须为点分四段数字，每段
  `< 256`。结果存为 `conn.host`（字符串）与 `conn.IP`（4 个 `PINT`）。
- `port`：`PINT`。第 2 遍直接读取 `conn.port.value`，所以实际上必填。
- `local_device_id`：配置时须匹配 `/^B#16#[0-9A-F]{1,2}$/i`，原样保存。
- `device`：`STRING` 值或 `undefined`；`rack`、`xslot`（旧键名 `XSlot`）
  为 `PINT`，分别存为 `conn.R = 'R<n>'`、`conn.X = 'X<n>'`，未配置时为
  空串。
- `$interval_time`：`TIME` 或 `undefined`；`interval_time`：
  `make_s7_expression`，`force: { type: 'DINT' }`，允许 S7 表达式。
- `polls` 须为序列（`assert`），每项见 §2.2。

### 2.2 轮询

每个 `polls` 项成为一个 `poll` 对象：

- `enable`、`custom_trigger`：`BOOL` 或 `undefined`；`comment`：
  `STRING`；`extra_code`：`STRING` 或 `undefined`；`try_times`：`PINT`，
  默认 `TRY_TIMES`。
- `recv_start`：必填 `PINT`。`recv_DB`：`make_s7_expression`，不允许
  S7 表达式，不强制类型。
- `send_DB`：未配置时解析为符号 `MT_polls_DB`，并置
  `extra_send_DB = false`；配置时 `extra_send_DB = true`。
- 外部发送块（`extra_send_DB`）：`send_start` 为必填 `PINT`，报文由用户
  维护。
- 否则由生成器构建请求报文：`unit_ID`、`func_code` 为必填 `PINT`；
  `address` 取 `started_addr ?? address`，`data` 取 `data ?? length`，
  均为必填 `PINT`。功能码 15/16 另需 `extra_data`（空格分隔的十六进制
  字节串，经 `parse_hex_array` 解析），并设
  `extra_data_length = new PINT(字节数)`。

## 3. `build_list`

### 3.1 连接参数

对每个连接：

- `conn.device` 缺省取 `CPU.device`（由 `CPU` 转换器在第 1 遍设定，
  所以这里要等到第 2 遍）。
- 通信设备号：已配置的 `local_device_id` 优先；否则
  `get_device_id(device, R, X)` 以 `[device, R, X]` 中非空部分用 `_`
  连接后精确查 `device_id` 表，例如 `CPU410-5H_R1_X8` → `B#16#18`。
  查不到且有 `device` 时
  `elog('指定的通信设备号"<device R X>"不存在！')`；结果为 SCL 字节字面量。
- 端口：`CPU.conn_host_list[host]` 是该主机的 `IntHashList(502)`，
  `push(port)` 在同一主机端口重复时报错。
- 连接 ID：`CPU.conn_ID_list`（`IntHashList(16)`）`push(ID)`，未给 `ID`
  时自动分配下一个未用编号，重复时报错；结果以
  `fixed_hex(..., 4)` 存回 `conn.ID`。
- `IP1`…`IP4`、`port1`（高字节）、`port2`（低字节）：`fixed_hex(..., 2)`。

`conn_ID_list`、`conn_host_list` 是 `CPU` 级的分配器（见
[design-pipeline.zh-cn.md](design-pipeline.zh-cn.md)），连接 ID 与主机端口
在整个 CPU 范围内唯一。

### 3.2 `extra_code: FB`

`extra_code` 的值为 `FB` 时，为该轮询的 `send_DB` 与 `recv_DB`（二者
相同则只取一个）中类型为 FB 背景 DB 的那些生成调用
`"<FB>"."<DB>"(); // <comment>`，替换 `extra_code`；没有 FB 背景 DB 时
`extra_code` 置为 `null`。同一功能内同一个 DB 被生成两次调用时报错
`DB "<FB>"."<DB>" is called repeatedly!`。其它值原样输出。

### 3.3 报文偏移

`MT_polls_DB` 先放各连接的轮询数组，每条轮询占 16 字节，所以报文区从
`轮询总数 * 16` 开始。对每个不使用外部发送块的轮询：

- `send_start = poll_index`；`MBAP_protocol = 0`。
- `MBAP_length = 6`，有 `extra_data` 时加 `1 + extra_data_length`。
- `poll_index += 6 + MBAP_length + MBAP_length % 2`——6 字节为
  `MBAP_seq`/`MBAP_protocol`/`MBAP_length` 三个字，末尾补齐使下一个
  报文结构从偶数地址开始。

这个计算必须与模板中 `MT_polls_DB` 的 `STRUCT` 布局一致。

## 4. 模板

- 每个连接一个 `DATA_BLOCK {{conn.DB.value}} "{{NAME}}"`，写入
  `TCON_Parameters`：`block_length = W#16#40`、`id`、
  `connection_type = B#16#11`（TCP native）、`active_est = TRUE`、
  `local_device_id`、`rem_staddr[1..4]`（IP）、`rem_tsap_id[1..2]`
  （端口），其余长度字段为固定值；已定义时写入以 `DINT` 表示的
  `interval_time`。
- `MT_polls_DB`：
  - `STRUCT` 中先为每个连接声明成员 `{{conn.DB.name}}`：
    `ARRAY [0 .. n-1] OF STRUCT`（`enable`、`timeout`、`continuous`、
    `periodicity`、`is_modbus`、`custom_trigger`、`request`、
    `request_fo`、`try_times`、`send_DB`、`send_start`、`recv_DB`、
    `recv_start`、`status`、`wait_count`）。
  - 再为每个自建报文的轮询声明 `p<序号>_data : STRUCT`（`MBAP_seq`、
    `MBAP_protocol`、`MBAP_length`、`unit_ID`、`func_code`、`address`、
    `data`，以及可选的 `extra_data_length`/`extra_data`）。序号由
    `stepper` 在所有连接的所有轮询上连续递增，外部发送块的轮询也占号。
  - `BEGIN` 段为每条轮询写入：已配置时 `enable`；`periodicity`
    （未配置 `custom_trigger` 时为 `TRUE`）；已配置时 `custom_trigger`；
    `try_times`、`send_DB`/`recv_DB`（块号）、`send_start`、`recv_start`；
    自建报文另写 `p<序号>_data` 的各字段。
- `MT_Loop` 支持 `loop_begin`/`loop_end`；每个连接生成
  `"{{NAME}}".{{conn.DB.value}} (interval_time := ..., data := "{{POLLS_NAME}}".{{conn.DB.name}});`
  （`interval_time` 仅在已配置时传入），随后输出该连接各轮询的
  `extra_code`。

## 5. `gen` / `gen_copy_list`

`gen` 输出 `<output_dir>/MT_Loop.scl`（可由 `options.output_file` 覆盖），
`tags` 为 `NAME`、`LOOP_NAME`、`POLLS_NAME`；`gen_copy_list` 把
`MT_Poll/MT_Poll.scl` 复制为 `<output_dir>/MT_Poll.scl`，`IE: 'utf8'`。

## 6. 已知问题

当前实现与上述设计有以下偏差：

- 缺少 `port` 时，第 2 遍读取 `conn.port.value` 抛出 `TypeError`，
  不是定位到配置项的配置错误。
- DB 名合法性与唯一性的检查在 `make_s7_expression(...).then()` 回调中
  `throw`，成为未处理的 Promise 拒绝，转换不会因此停止。

## 7. 测试

`test/mt_test.js` 覆盖通信设备号的确定：无机架/槽位的型号、CPU 文档未给
`device` 时的缺省型号、多接口型号省略 `xslot`、冗余型号的 `rack` 与
`xslot` 组合、旧键名 `XSlot`、连接 `device` 覆盖 CPU `device`、
`local_device_id` 优先、型号不接受的 `rack`/`xslot`、未知型号，以及
`local_device_id` 的格式校验；此外还覆盖连接 DB 的 `TCON_Parameters`、连接 ID 的自动分配、连接 ID 与主机端口的重复检查、IP 地址越界、Modbus 请求报文、功能码 15/16 的 `extra_data`、`custom_trigger`/`enable`/`try_times`、报文偏移与偶数对齐、`MT_Loop` 调用，以及复制的库文件；还覆盖功能名与只支持 step7、内置符号、数组形式的 `host` 与 `host` 格式校验、缺少 `DB`、`polls` 必须为数组、`started_addr`/`data` 别名、各轮询必需键的校验、`extra_code` 原样输出、`extra_code: FB` 调用发送与接收 DB 的 FB 实例及重复调用报错。§6 缺少 `port` 的问题有一个标为 `todo` 的测试；DB 名唯一性的测试标为 `skip`，因为未处理的拒绝即使在 `todo` 下也会使整个测试文件失败。
