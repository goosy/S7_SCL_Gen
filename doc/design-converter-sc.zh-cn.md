# 设计：SC 转换器

行为规格见 [spec-converters.zh-cn.md](spec-converters.zh-cn.md#sc)；
所有转换器共用的接口与生命周期见
[design-converters.zh-cn.md](design-converters.zh-cn.md)。

`SC` 的每个 `list` 条目是一个 CP340/CP341 串口模块（`CP34x_Poll` 背景
DB），其下有一组轮询。全部模块的轮询表与生成器自建的发送报文打包进一个
共享 DB `SC_polls_DB`，结构与 [MT](design-converter-mt.zh-cn.md) 平行。

## 1. 文件

| 文件 | 内容 |
|---|---|
| `src/converters/converter_SC.js` | `platforms = ['step7', 'pcs7']`；`CP340_NAME = 'CP340_Poll'`、`CP341_NAME = 'CP341_Poll'`、`LOOP_NAME = 'SC_Loop'`、`CRC = 'CRC16'`、`POLLS_NAME = 'SC_polls_DB'`；`is_feature` 不区分大小写地匹配 `SC`、`MB` 或 `modbusRTU` |
| `src/converters/SC.yaml` | 内置符号 `[{{CP340_NAME}}, FB340, ...]`、`[{{CP341_NAME}}, FB341, ...]`、`[{{CRC}}, FC464, ...]`、`[{{LOOP_NAME}}, FC341, ...]`、`[{{POLLS_NAME}}, DB880, ...]` |
| `src/converters/SC.template` | `SC_polls_DB` 与 `SC_Loop` 函数 |
| `CP_Poll/`（子模块） | `CRC16.awl`、`CP340_Poll(<platform>).scl`、`CP341_Poll(<platform>).scl` |

功能名即转换器文件名，因此 `document.feature` 为 `SC`。

## 2. `initialize_list`

### 2.1 模块

每个 YAML 条目成为一个 `module` 对象，`index` 为其在 `list` 中的序号：

- `name`：取 `name ?? polls_name`，`STRING` 或 `undefined`；`comment`：
  `STRING`，默认空串；`try_times`、`retry_times`：`PINT` 或
  `undefined`。
- `model`：`STRING`，默认 `CP341`。`CP341` 置 `options.has_CP341`，背景
  DB 类型为 `CP341_Poll`；`CP340` 置 `options.has_CP340`，类型为
  `CP340_Poll`；其它值
  `elog('<CPU>:SC:module<comment> 的类型 "<model>" 不支持')`。
- 模块地址：`module` 与 `module_addr`（`PINT`）至少有一个。
  未给 `module` 时以 `[CP<index+1>_addr, IW<module_addr>]` 新建符号；
  两种情况都以 `force: { type: 'WORD' }`、默认注释
  `HW module address` 解析，不允许 S7 表达式。
- `DB` 为必填项：`make_s7_expression`，
  `disallow_s7express: true`，`force: { type: <上面的类型> }`。DB 名称
  同时用作 `SC_polls_DB` 中该模块轮询数组的成员名，因此 `build_list` 检查它
  是合法标识符。名称是否重复由流水线检查（见
  [design-pipeline.zh-cn.md §3](design-pipeline.zh-cn.md#3-两遍处理)）。
- `polls` 为必填项，须为序列（`assert`），每项见 §2.2。

### 2.2 轮询

每个 `polls` 项成为一个 `poll` 对象：

- `enable`、`custom_trigger`：`BOOL` 或 `undefined`；`comment`：
  `STRING`；`extra_code`：`STRING` 或 `undefined`；`timeout`：`PINT` 或
  `undefined`。
- `recv_start`：必填 `PINT`。`recv_DB` 也必填，并以
  `make_s7_expression` 解析，不允许 S7 表达式，不强制类型。
- `mode`：`STRING`，默认 `continuous`。`periodicity` → `poll.periodicity`，
  `custom` → `poll.custom`，其它任何值都视为 `continuous`。
- `send_DB`：未配置时解析为符号 `SC_polls_DB`，`extra_send_DB = false`；
  配置时 `extra_send_DB = true`。
- `is_modbus`：已配置时取其值，否则为 `!send_data`。
- 发送内容三选一，依次判断：
  1. 外部发送块（`extra_send_DB`）：不得同时有 `send_data` 或 `unit_ID`
     （`assert`）；`send_start` 为必填 `PINT`。
  2. `send_data`：不得同时有 `unit_ID`（`assert`）；以
     `parse_hex_array` 解析为两位十六进制字符串数组（至少 2 字节），
     原样发送，不追加 CRC。
  3. `unit_ID`：`is_modbus` 须为真（`assert`）；`unit_ID`、`func_code`
     为必填 `PINT`，`address` 取 `started_addr ?? address`，`data` 取
     `data ?? length`，均为必填 `PINT`。功能码 15/16 另需 `extra_data`，
     同样以 `parse_hex_array` 解析，并设
     `extra_data_length = new PINT(字节数)`。

  三者皆无时 `elog('send_DB、poll.unit_ID 和 poll.send_data 必须提供且只提供一个!')`。

## 3. `build_list`

### 3.1 模块

- `module.module.block_no` 须为数字，否则断言失败
  `<CPU>:SC:module(<comment>) 模块地址有误!`；它就是传给 FB 的
  `module_addr`。
- `module.name` 缺省为 `polls_<block_no>`。模板不读取它，轮询数组以 DB
  名称命名。

### 3.2 `extra_code: FB`

与 [MT §3.2](design-converter-mt.zh-cn.md#32-extra_code-fb) 相同：为
`send_DB`/`recv_DB` 中的 FB 背景 DB 生成无参调用并替换 `extra_code`，
同一 DB 重复时报错。

### 3.3 报文偏移

`SC_polls_DB` 先放各模块的轮询数组，每条轮询占 16 字节，所以报文区从
`轮询总数 * 16` 开始。对每个不使用外部发送块的轮询：

- `send_start = poll_index`。
- `send_length`：有 `send_data` 时为其字节数；否则（Modbus 帧）置
  `send_data = null`，`send_length` 为 8（`unit_ID` 1 + `func_code` 1 +
  `address` 2 + `data` 2 + CRC 2），有 `extra_data` 时为
  `9 + <extra_data 字节数>`（在上述 8 字节外加 `extra_data_length` 1 与
  `extra_data`）。
- `poll_index += send_length + 2 + send_length % 2`——2 字节为报文结构
  开头的 `send_bytes`，末尾补齐使下一个报文结构从偶数地址开始。

这个计算必须与模板中 `SC_polls_DB` 的 `STRUCT` 布局一致。

## 4. 模板

- `SC_polls_DB`：
  - `STRUCT` 中先为每个模块声明成员 `{{module.DB.name}}`：
    `ARRAY [0 .. n-1] OF STRUCT`（`enable`、`pause`、`continuous`、
    `periodicity`、`is_modbus`、`custom_trigger`、`request`、
    `request_fo`、`timeout`（默认 2000 ms）、`send_DB`、`send_start`、
    `recv_DB`、`recv_start`、`status`、`wait_count`）。
  - 再为每个自建报文的轮询声明 `p<序号>_data : STRUCT`：`send_data`
    方式为 `send_bytes` 加字节数组 `send_data`；Modbus 方式为
    `send_bytes`、`unit_ID`、`func_code`、`address`、`data`、可选的
    `extra_data_length`/`extra_data`，以及 `CRC_H`/`CRC_L`（由 FB 在运行
    时用 `CRC16` 计算）。外部发送块的轮询只输出一行注释，但同样占用
    序号；序号由 `stepper` 在所有模块的所有轮询上连续递增。
  - `BEGIN` 段为每条轮询写入：已配置时 `enable`；`continuous`、
    `periodicity`；`custom_trigger`（取配置值，未配置时为
    `FALSE`）；已配置时 `timeout`；
    `is_modbus`；`send_DB`/`recv_DB`（块号）、`send_start`、
    `recv_start`；自建报文另写 `send_bytes := <send_length>` 与报文内容，
    `extra_data` 各字节与 `MT` 一样写成 `B#16#<hex>` 字面量。
- 不生成 `CP34x_Poll` 的背景 DB。
- `SC_Loop` 支持 `loop_begin`/`loop_end`；每个模块输出
  `// <序号>. <model> <comment>` 注释和一条调用
  `"CP341_Poll"`（或 `"CP340_Poll"`）`.{{module.DB.value}}(...)`：
  已配置时传 `try_times`、`retry_times`，总是传
  `module_addr := <block_no>` 与
  `DATA := "{{POLLS_NAME}}".{{module.DB.name}}`；随后输出该模块各轮询的
  `extra_code`。

## 5. `gen` / `gen_copy_list`

`gen` 输出 `<output_dir>/SC_Loop.scl`（可由 `options.output_file` 覆盖），
`tags` 为 `LOOP_NAME`、`invoke_code`、`CP340_NAME`、`CP341_NAME`、
`POLLS_NAME`。`gen_copy_list` 总是复制 `CP_Poll/CRC16.awl`，
`options.has_CP340`/`has_CP341` 为真时再分别复制
`CP_Poll/CP340_Poll(<platform>).scl`/`CP_Poll/CP341_Poll(<platform>).scl`，
目标为 `<output_dir>/` 下的 `CRC16.awl`、`CP340_Poll.scl`、`CP341_Poll.scl`，
`IE: 'utf8'`。

## 6. 测试

`test/sc_test.js` 覆盖：功能名、Modbus 请求报文、`send_data` 原样发送、外部发送块、报文偏移与偶数对齐、`mode`/`enable`/`timeout`、功能码 15/16 的 `extra_data` 声明及其 `send_bytes`、后续报文偏移与字节字面量、`custom_trigger` 设置触发初值、`SC_Loop` 调用、`extra_code: FB`、按型号和平台复制的库文件（源文件必须存在）、pcs7 生成与 step7 相同的 `SC_Loop`、地址与内置符号，以及型号和发送内容三选一的校验；还覆盖 `module` 符号代替 `module_addr`、两者都缺、缺少 `DB` 与 `recv_DB`、`polls` 必须为数组、不支持 portal、`started_addr`/`data` 别名、`is_modbus` 显式标记 `send_data`、各轮询必需键的校验、`extra_code` 原样输出、`extra_code: FB` 调用发送与接收 DB 的 FB 实例及重复调用报错，以及 DB 名的合法性与唯一性检查。
