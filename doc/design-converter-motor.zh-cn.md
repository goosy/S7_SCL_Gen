# 设计：motor 转换器

行为规格见 [spec-converters.zh-cn.md](spec-converters.zh-cn.md#motor)；
所有转换器共用的接口与生命周期见
[design-converters.zh-cn.md](design-converters.zh-cn.md)。

## 1. 文件

| 文件 | 内容 |
|---|---|
| `src/converters/converter_motor.js` | `platforms = ['step7', 'portal', 'pcs7']`；`NAME = 'Motor_Proc'`、`LOOP_NAME = 'Motor_Loop'`；`is_feature` 不区分大小写地匹配 `motor` |
| `src/converters/motor.yaml` | 内置符号 `[{{NAME}}, FB514, ...]`、`[{{LOOP_NAME}}, FC514, ...]` |
| `src/converters/motor.template` | 背景 DB 与 `Motor_Loop` 函数 |
| `Motor_Proc/`（子模块） | `Motor_Proc(<platform>).scl` |

## 2. `initialize_list`

沿用 [design-converters.zh-cn.md §3](design-converters.zh-cn.md#3-通用的逐条目生命周期)
的逐条目骨架，每个 YAML 条目成为一个 `motor` 对象：

- `comment`：`STRING`，默认空串。
- 没有 `DB` 的条目只保留 `node`/`comment`，不做其它处理；模板只输出其
  注释。
- `DB`：
  `make_s7_expression(DB, { disallow_s7express: true, force: { type: NAME } })`。
- 状态输入 `enable`/`run`/`error`/`remote` 与命令输出
  `run_action`/`start_action`/`stop_action`/`estop_action`：仅在已配置时
  `make_s7_expression`，`force: { type: 'BOOL' }`，默认注释为
  `<comment> <键名>`（`comment` 为空时不加默认注释），允许 S7 表达式。
  输出键的可赋值性目前不做检查。
- `$over_time`：`TIME` 或 `undefined`。

## 3. `build_list`

参数列表的拼接在这里按 `document.CPU.platform` 分支完成，模板只负责
逐行输出：

- 输入参数按固定顺序取已配置的键并改名为 FB 形参：`remote`、
  `enable` → `enable_run`、`run`、`error`。
- 输出参数同样按固定顺序：`run_action` → `run_coil`、`start_action` →
  `start_coil`、`stop_action` → `stop_coil`、`estop_action` →
  `E_stop_coil`。
- `paras_len`：Portal 为输入与输出参数个数之和，其它平台只计输入参数。
  个数大于 1 时形参名用 `pad_right(name, 12)` 对齐。
- Portal：`input_paras` 为 `name := value`，`output_paras` 为
  `name => value`，`paras` 把两者连成一个列表，除最后一个外都带 `,`，
  供一次 FB 调用使用。
- Step 7/PCS7：`input_paras` 为 `name := value`（只在输入参数之间加 `,`），
  `output_paras` 为独立的赋值语句 `<value> := <DB>.<name>;`。

## 4. 模板

- 每个有 `DB` 的条目生成一个类型为 `"{{NAME}}"` 的
  `DATA_BLOCK {{motor.DB.value}}`，Portal 上另加
  `{ S7_Optimized_Access := 'FALSE' }`；`BEGIN` 段在未配置 `run` 时写入
  `run_wired := FALSE;`（没有配置运行反馈即视为未接线），仅在已定义时以 `DINT`
  写入 `over_time`。
- `Motor_Loop` 支持 `loop_begin`/`loop_end`；每个条目输出
  `// {{motor.comment}}`，有 `DB` 的条目再输出调用：
  - Portal：`{{motor.DB.value}}(` 后接 `paras`；`paras_len > 1` 时每个
    参数单独一行并缩进。
  - Step 7/PCS7：`"{{NAME}}".{{motor.DB.value}}(` 后接 `input_paras`，
    调用之后逐行输出 `output_paras` 赋值语句。

## 5. `gen` / `gen_copy_list`

`gen` 输出 `<output_dir>/Motor_Loop.scl`（可由 `options.output_file`
覆盖）；`gen_copy_list` 把 `Motor_Proc/Motor_Proc(<platform>).scl` 复制为
`<output_dir>/Motor_Proc.scl`，`IE: 'utf8'`。

## 6. 测试

`test/motor_test.js` 覆盖：背景 DB 的 `run_wired` 与静态参数、Step 7 调用后赋值输出、Portal 一次调用传入输入与输出、单个参数不换行、无 `DB` 条目只输出注释、复制的库文件、PCS7 的调用与 Step 7 相同，以及内置符号。
