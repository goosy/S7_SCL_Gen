# 设计：PI 转换器

行为规格见 [spec-converters.zh-cn.md](spec-converters.zh-cn.md#pi)；
所有转换器共用的接口与生命周期见
[design-converters.zh-cn.md](design-converters.zh-cn.md)。

## 1. 文件

| 文件 | 内容 |
|---|---|
| `src/converters/converter_PI.js` | `platforms = ['step7']`；`NAME = 'PI_Proc'`、`LOOP_NAME = 'PI_Loop'`、`FM3502_CNT_NAME = 'FM350-2'`；`is_feature` 不区分大小写地匹配 `PI` |
| `src/converters/PI.yaml` | 内置符号 `[{{NAME}}, FB350, ...]`、`[{{LOOP_NAME}}, FC350, ...]`、`[{{FM3502_CNT_NAME}}, UDT350, ...]` |
| `src/converters/PI.template` | FM350-2 专用数据块与 `PI_Loop` 函数 |
| `PI_Proc/`（子模块） | `PI_Proc.scl` |

## 2. `initialize_list`

每个 YAML 条目（一个计数模块）成为一个 `module` 对象，`index` 为其在
`list` 中的序号：

- `comment`：`STRING`，默认空串。
- `model`：`STRING`，默认 `FM350-2`；只接受 `FM350-2`（同时置
  `options.has_FM3502 = true`，背景 DB 类型取 `NAME`），否则
  `elog('<CPU>: PI: module<comment> 的类型 "<model>" 不支持')`。
- `DB` 为必填项（`assert`）：
  `make_s7_expression(DB, { disallow_s7express: true, force: { type: NAME } })`。
- 模块地址：`module` 与 `module_addr`（`PINT`）至少有一个（`assert`）。
  未给 `module` 时以 `[PI<index+1>_addr, IW<module_addr>]` 新建符号；
  两种情况都以 `force: { type: 'WORD' }`、默认注释 `HW module address`
  解析，不允许 S7 表达式。
- `count_DB` 为必填项（`assert`）：`make_s7_expression`，
  `force: { type: FM3502_CNT_NAME }`，即一个基于 UDT `FM350-2` 的共享 DB。

## 3. `build_list`

对每个模块：

- `module.module.block_no` 须为数字（即地址已解析为外设字地址），否则
  断言失败 `<CPU>:PI 的模块(<comment>) 模块地址有误!`。
- `module_no = new PINT(block_no)`，`channel_no = new PDINT(block_no * 8)`
  ——FM350-2 的通道地址按模块地址乘 8 计算。

## 4. 模板

- 每个模块生成 `DATA_BLOCK {{module.count_DB.value}} "{{FM3502_CNT_NAME}}"`，
  `BEGIN` 段写入 `MOD_ADR := {{module_no.wordHEX}}` 与
  `CH_ADR := {{channel_no.dwordHEX}}`。`PI_Proc` 的背景 DB 不在输出中
  定义。
- `PI_Loop` 支持 `loop_begin`/`loop_end`；每个模块输出
  `// <序号>. <model> <comment>` 注释和一条调用
  `"{{NAME}}".{{module.DB.value}}(DB_NO := {{module.count_DB.block_no}});`。

## 5. `gen` / `gen_copy_list`

`gen` 输出 `<output_dir>/PI_Loop.scl`（可由 `options.output_file` 覆盖），
`tags` 为 `NAME`、`LOOP_NAME`、`FM3502_CNT_NAME`；`gen_copy_list` 把
`PI_Proc/PI_Proc.scl` 复制为 `<output_dir>/PI_Proc.scl`，`IE: 'utf8'`。

## 6. 测试

`test/pi_test.js` 覆盖：专用数据块中的模块与通道地址、`PI_Loop` 调用、`module_addr` 生成的地址符号、复制的库文件、内置符号、只支持 step7，以及型号、模块地址、`DB`、`count_DB` 的校验，`module` 不接受 S7 表达式。
