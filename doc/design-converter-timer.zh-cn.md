# 设计：timer 转换器

行为规格见 [spec-converters.zh-cn.md](spec-converters.zh-cn.md#timer)；
所有转换器共用的接口与生命周期见
[design-converters.zh-cn.md](design-converters.zh-cn.md)。

## 1. 文件

| 文件 | 内容 |
|---|---|
| `src/converters/converter_timer.js` | `platforms = ['step7', 'portal', 'pcs7']`；`NAME = 'Timer_Proc'`、`LOOP_NAME = 'Timer_Loop'`；`is_feature` 不区分大小写地匹配 `timer` |
| `src/converters/timer.yaml` | 内置符号 `[{{NAME}}, FB520, ...]`、`[{{LOOP_NAME}}, FC520, ...]` |
| `src/converters/timer.template` | 背景 DB（仅 Portal）与 `Timer_Loop` 函数 |
| `Timer_Proc/`（子模块） | `Timer_Proc.scl`、`Timer_Proc(portal).scl` |

## 2. `initialize_list`

沿用 [design-converters.zh-cn.md §3](design-converters.zh-cn.md#3-通用的逐条目生命周期)
的逐条目骨架，每个 YAML 条目成为一个 `timer` 对象：

- `comment`：`STRING`，默认空串。
- `DB` 为必填项：缺失时 `elog('timer转换必须有DB块!')`，转换停止。
  `make_s7_expression(DB, { disallow_s7express: true, force: { type: NAME } })`。
- `enable`、`reset`：`make_s7_expression`，`force: { type: 'BOOL' }`，
  允许 S7 表达式（描述为 `timer <comment>`）；未配置时为 `undefined`。
- `PPS`：同上；未配置时以符号名 `Clock_1Hz` 解析，该符号由 `CPU`
  转换器从 `Clock_Byte` 派生（见
  [design-converter-cpu.zh-cn.md §2](design-converter-cpu.zh-cn.md#2-initialize_list)）。

没有 `$` 开头的静态参数，背景 DB 不写初值。

## 3. `build_list`

不导出。所有字段在模板中直接读取。

## 4. 模板

- 仅 Portal 平台为每个有 `DB` 的条目生成
  `DATA_BLOCK {{timer.DB.value}}`（`{ S7_Optimized_Access := 'FALSE' }`，
  类型 `"{{NAME}}"`，`BEGIN` 段为空）；Step 7/PCS7 不生成背景 DB。
- `Timer_Loop` 支持 `loop_begin`/`loop_end`；每个条目输出
  `// {{timer.comment}}` 注释及一条 FB 调用（非 Portal 前缀
  `"{{NAME}}".`），`enable`、`reset` 仅在已配置时传入，`PPS` 总是传入。

## 5. `gen` / `gen_copy_list`

`gen` 输出 `<output_dir>/Timer_Loop.scl`（可由 `options.output_file`
覆盖）；`gen_copy_list` 在 Portal 上复制 `Timer_Proc/Timer_Proc(portal).scl`，
其他平台复制 `Timer_Proc/Timer_Proc.scl`，目标名均为
`<output_dir>/Timer_Proc.scl`，`IE: 'utf8'`。

## 6. 测试

`test/timer_test.js` 覆盖：`PPS` 缺省为 `Clock_1Hz`、`enable`/`reset` 仅在配置时传入、只在 Portal 上生成背景 DB、各平台复制的库文件、内置符号，以及缺少 `DB` 时报错。
