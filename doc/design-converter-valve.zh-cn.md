# 设计：valve 转换器

行为规格见 [spec-converters.zh-cn.md](spec-converters.zh-cn.md#valve)；
所有转换器共用的接口与生命周期见
[design-converters.zh-cn.md](design-converters.zh-cn.md)。

## 1. 文件

| 文件 | 内容 |
|---|---|
| `src/converters/converter_valve.js` | `platforms = ['step7', 'pcs7', 'portal']`；`NAME = 'Valve_Proc'`、`LOOP_NAME = 'Valve_Loop'`；`is_feature` 不区分大小写地匹配 `valve` |
| `src/converters/valve.yaml` | 内置符号 `[{{NAME}}, FB513, ...]`、`[{{LOOP_NAME}}, FC513, ...]` |
| `src/converters/valve.template` | 背景 DB 与 `Valve_Loop` 函数 |
| `Valve_Proc/`（子模块） | `Valve_Proc(<platform>).scl` |

## 2. `initialize_list`

沿用 [design-converters.zh-cn.md §3](design-converters.zh-cn.md#3-通用的逐条目生命周期)
的逐条目骨架，每个 YAML 条目成为一个 `valve` 对象：

- `comment`：`STRING`，默认空串。
- 没有 `DB` 的条目只保留 `node`/`comment`，不做其它处理；模板只输出其
  注释。
- `DB`：
  `make_s7_expression(DB, { disallow_s7express: true, force: { type: NAME } })`。
- `AI`：`make_s7_expression`，`force: { type: 'WORD' }`，默认注释
  `<comment> AI`；未配置时为 `undefined`。
- `CP`/`OP`/`error`/`remote`（输入）与
  `close_action`/`open_action`/`stop_action`/`control_action`（输出）：
  仅在已配置时 `make_s7_expression`，`force: { type: 'BOOL' }`，默认注释
  `<comment> <键名>`，允许 S7 表达式。输出键的可赋值性目前不做检查。
- 静态参数均为可选项，未配置时为 `undefined`：
  `$zero_raw`/`$span_raw`/`$overflow_SP`/`$underflow_SP` 为 `INT`，
  `$FT_zone` 为 `REAL`，`$action_time`/`$signal_time` 为 `TIME`。
  与 `AI` 不同，这里不补默认值、不支持 `%` 写法，也不做量程校验——
  缺省值由 `Valve_Proc` 的声明提供。

## 3. `build_list`

不导出。平台差异全部在模板中分支。

## 4. 模板

- 每个有 `DB` 的条目生成一个类型为 `"{{NAME}}"` 的
  `DATA_BLOCK {{valve.DB.value}}`，Portal 上另加
  `{ S7_Optimized_Access := 'FALSE' }`。`BEGIN` 段：
  - 已定义时写入 `zero_raw`、`span_raw`、`overflow_SP`、`underflow_SP`、
    `FT_zone`，以及以 `DINT` 写入的 `action_time`、`signal_time`。
  - 总是写入 `AI := W#16#8000;`。
  - 未配置 `remote` 时写入 `remote := TRUE;`（没有远程信号即视为远程）。
  - 未配置 `CP` 时写入 `CP_wired := FALSE;`，未配置 `OP` 时写入
    `OP_wired := FALSE;`（没有配置限位开关即视为未接线）。
- `Valve_Loop` 先声明 AI 边界常量（`S7_ZERO`、`S7_SPAN`、
  `S7_AI_MIN(_WORD)`、`S7_AI_MAX(_WORD)`）：Portal 用带类型的 `VAR CONSTANT`，Step 7/PCS7 用
  `CONST`。
- 支持 `loop_begin`/`loop_end`；每个条目输出 `// {{valve.comment}}`，
  有 `DB` 的条目再输出调用。`AI` 未配置时传入 `S7_AI_MIN_WORD`
  （Portal 写作 `#S7_AI_MIN_WORD`）；`CP`/`OP`/`error`/`remote` 仅在已
  配置时传入。
  - Portal：`{{valve.DB.value}}(...)`，四个输出键以 `=>` 作为输出参数
    写在同一调用中。
  - Step 7/PCS7：`"{{NAME}}".{{valve.DB.value}}(...)` 只传输入，调用之后
    为每个已配置的输出键生成 `<value> := <DB>.<键名>;`。

## 5. `gen` / `gen_copy_list`

`gen` 输出 `<output_dir>/Valve_Loop.scl`（可由 `options.output_file`
覆盖）；`gen_copy_list` 把 `Valve_Proc/Valve_Proc(<platform>).scl` 复制为
`<output_dir>/Valve_Proc.scl`，`IE: 'utf8'`。

## 6. 测试

`test/valve_test.js` 覆盖：背景 DB 的 `AI`/`remote`/`CP_wired`/`OP_wired` 初值与静态参数、Portal 的优化访问属性、两种平台的常量声明与调用、PCS7 与 Step 7 相同的调用、无 `DB` 条目只输出注释、缺少 `AI` 时传入 `S7_AI_MIN_WORD`、复制的库文件，以及内置符号。
