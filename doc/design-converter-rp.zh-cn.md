# 设计：RP 转换器

行为规格见 [spec-converters.zh-cn.md](spec-converters.zh-cn.md#rp)；
所有转换器共用的接口与生命周期见
[design-converters.zh-cn.md](design-converters.zh-cn.md)。

## 1. 文件

| 文件 | 内容 |
|---|---|
| `src/converters/converter_RP.js` | `platforms = ['step7', 'portal', 'pcs7']`；`CP_NAME = 'CP'`、`DP_NAME = 'DP'`、`LOOP_NAME = 'RP_Loop'`；`is_feature` 不区分大小写地匹配 `RP`、`RELAY` 或 `PULSE` |
| `src/converters/RP.yaml` | 内置符号 `[{{CP_NAME}}, FB824, ...]`、`[{{DP_NAME}}, FB823, ...]`、`[{{LOOP_NAME}}, FC521, ...]` |
| `src/converters/RP.template` | 背景 DB 与 `RP_Loop` 函数 |
| `RP_Trigger/`（子模块） | `CP.scl`、`DP.scl` |

`TON`/`TOF`/`TP` 不在 `RP.yaml` 中，而是 `CPU.yaml` 的
`reference_symbols`（`SFB4`/`SFB5`/`SFB3`），见
[design-converter-cpu.zh-cn.md §1](design-converter-cpu.zh-cn.md#1-文件)。

## 2. `initialize_list`

沿用 [design-converters.zh-cn.md §3](design-converters.zh-cn.md#3-通用的逐条目生命周期)
的逐条目骨架，每个 YAML 条目成为一个 `RP` 对象：

- `comment`：`STRING`，默认 `信号近期有变化`。
- `type`：`STRING`，须是 `FB_dict` 的键，否则
  `elog('<CPU>:RP (<comment>) 的类型 "<type>" 不支持')`。`RP.FB` 由
  `FB_dict` 查得：

  | `type` | `RP.FB` | `IncludeFallingEdge` |
  |---|---|---|
  | `onDelay` | `TON` | — |
  | `offDelay` | `TOF` | — |
  | `onPulse` | `TP` | — |
  | `onDPulse` | `DP` | `false` |
  | `changePulse` | `CP` | — |
  | `changeDPulse` | `DP` | `true` |

- `DB` 为必填项：缺失时 `elog('RP转换必须有DB块!')`。
  `make_s7_expression(DB, { disallow_s7express: true, force: { type: RP.FB } })`——
  背景 DB 的类型逐条取 `RP.FB`，而不是固定的 `NAME`。
- `input`、`output`：`make_s7_expression`，`force: { type: 'BOOL' }`，
  允许 S7 表达式。模板无条件读取 `RP.input.value`，因此 `input` 实际上
  是必填项。
- `$PT`：`ensure_value(TIME, $time ?? 0)`，所以总有值。
- 运行期时长输入 `PT` 尚未实现（代码中留有 `@TODO`），`RP.PT` 始终为
  `undefined`。

## 3. `build_list`

对每个配置了 `output` 的条目，用 `is_assignable(output)` 检查它是符号或
单个变量，否则
`elog('<CPU>:RP (<comment>) 的 output "<value>" 必须是可赋值的 BOOL 变量，不能是常量或表达式')`。
必须放在第 2 遍，因为此时 `output` 的符号才已解析。

## 4. 模板

- 每个条目生成一个类型为 `"{{RP.FB}}"` 的 `DATA_BLOCK {{RP.DB.value}}`：
  Portal 上加 `{ S7_Optimized_Access := 'FALSE' }`，其它平台加
  `{ S7_m_c := 'true' }`。`BEGIN` 段写入 `PT := {{RP.$PT}};`，对
  `DP` 类型另写 `IncludeFallingEdge`。
- `RP_Loop` 支持 `loop_begin`/`loop_end`；每个条目生成一条调用
  `{{RP.DB.value}}(IN := {{RP.input.value}});`（Step 7/PCS7 前缀
  `"{{RP.FB}}".`），行尾带 `// {{RP.comment}}` 注释；配置了 `output` 时
  紧接着生成 `{{RP.output.value}} := {{RP.DB.value}}.Q;`。

## 5. `gen` / `gen_copy_list`

`gen` 输出 `<output_dir>/RP_Loop.scl`（可由 `options.output_file` 覆盖），
`tags` 只有 `LOOP_NAME`。`gen_copy_list` 无论用到哪些类型，都把
`RP_Trigger/CP.scl` 与 `RP_Trigger/DP.scl` 复制到 `<output_dir>/` 下同名
文件，`IE: 'utf8'`；与平台无关。

## 6. 已知问题

- 缺少 `input` 时，模板读取 `RP.input.value` 抛出 `TypeError`，不是定位
  到配置项的配置错误。

## 7. 测试

`test/rp_test.js` 覆盖 `output`：调用之后从背景 DB 的 `Q` 赋值、未配置
时不生成赋值、接受符号引用与单个变量、拒绝常量与表达式；以及各 `type` 对应的 FB、`$time` 与 `IncludeFallingEdge`、Portal 的优化访问属性、不支持的 `type`，以及总是复制 `CP.scl`/`DP.scl`；还覆盖功能名 `RP`/`RELAY`/`PULSE`、缺省注释、PCS7 的调用形式与 `S7_m_c`、缺少 `DB` 时报错。§6 的问题有一个标为 `todo` 的测试。
