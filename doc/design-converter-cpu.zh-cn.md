# 设计：CPU 转换器

行为规格见 [spec-converters.zh-cn.md](spec-converters.zh-cn.md#cpu)；
所有转换器共用的接口与生命周期见
[design-converters.zh-cn.md](design-converters.zh-cn.md)；`CPU` 对象本身
及缺失 CPU 文档时的合成见
[design-pipeline.zh-cn.md](design-pipeline.zh-cn.md)。

`CPU` 与其它功能不同：它没有 FB 库块，`list` 条目是用户手写的 `OB`/`FC`
块；它的主要作用是在第 1 遍为同一 CPU 的所有文档设定 CPU 级的状态
（设备型号、时钟位符号、输出目录、编码与行尾）。流水线保证每个 CPU 的
`CPU` 文档先于其它功能文档解析。

## 1. 文件

| 文件 | 内容 |
|---|---|
| `src/converters/converter_CPU.js` | `platforms = ['step7', 'portal', 'pcs7']`；`NAME = 'CPU'`；`devices` 型号列表；`is_feature` 不区分大小写地匹配 `CPU` |
| `src/converters/CPU.yaml` | 只有 `reference_symbols`：`TP`/`TON`/`TOF`（`SFB3`/`SFB4`/`SFB5`）、`GET`/`PUT`（`SFB14`/`SFB15`）、`P_RCV`/`P_SEND`/`P_RCV_RK`/`P_SND_RK`、`TSEND`/`TRCV`/`TCON`/`TDISCON`、`CNT2_CTR`/`CNT2_WR`/`CNT2_RD`/`DIAG_RD` |
| `src/converters/CPU.template` | 用户的 `OB`/`FC` 块 |

`reference_symbols` 是可供引用、但不写入输出符号表的系统块（见
[design-symbols.zh-cn.md §3](design-symbols.zh-cn.md#3-内置符号)）。`devices` 列表目前
只作参考，`initialize_list` 并不用它校验 `device`。没有复制的库文件。

## 2. `initialize_list`

按以下顺序处理：

1. **时钟位**：若 CPU 符号中有 `Clock_Byte`，其地址须匹配
   `/^mb\d+$/i`，否则断言失败
   `<CPU>-CPU:符号 Clock_Byte 的地址 "<address>" 无效！`；注释缺省为
   `clock memory`。随后以 `add_symbols` 派生 8 个位符号：
   `Clock_10Hz`（`.0`）、`Clock_5Hz`、`Clock_2.5Hz`、`Clock_2Hz`、
   `Clock_1.25Hz`、`Clock_1Hz`（`.5`）、`Clock_0.625Hz`、`Clock_0.5Hz`
   （`.7`）。`timer` 的 `PPS` 默认引用其中的 `Clock_1Hz`。
2. **设备**：`CPU.device` 取文档的 `device`，缺省 `CPU31x-2_PN/DP`。
   型号以 `CPU31` 开头（S7-300）时，以 `add_symbols` 把 `GET`/`PUT`
   改为 `FB14`/`FB15`，替换 `CPU.yaml` 中的 `SFB14`/`SFB15`。`MT` 在
   第 2 遍读取 `CPU.device` 作为连接 `device` 的缺省值。
3. **`list`**：每个条目成为一个 `FN` 对象：
   - `comment`：`STRING`，默认空串。
   - `block` 为必填项，缺失时 `elog('<CPU>-CPU: 转换配置项必须有block!')`；
     以 `make_s7_expression(block, { disallow_s7express: true })` 解析，
     不强制类型。
   - `title`：`STRING` 或 `undefined`；`code`：`STRING`，默认空串。

## 3. `build_list`

- 每个 `FN.block.block_name` 须为 `OB` 或 `FC`，否则
  `elog('<CPU>-CPU: 转换配置项block必须是一个 OB 或 FC 符号!')`。块类型
  要等符号解析后才能得知，所以放在第 2 遍。
- `options.output_dir`：配置时以 gooplate `convert` 渲染，可用 tags 为
  `cpu_name`、`platform`、`device`，结果写入 `CPU.output_dir`（缺省为
  CPU 名称，由 `CPU` 对象的构造函数设定）。
- `options.OE`、`options.line_ending`：配置时分别覆盖 `CPU.OE`、
  `CPU.line_ending`；缺省值与优先级见
  [design-pipeline.zh-cn.md §4.1](design-pipeline.zh-cn.md#41-输出编码)、
  [§4.2](design-pipeline.zh-cn.md#42-输出行尾)。

这三项在 `build_list` 中设定，`gen` 阶段的所有功能都已能读取。

## 4. 模板

对每个 `FN`：

- `OB`：`ORGANIZATION_BLOCK "{{FN.block.name}}"`，有 `title` 时写
  `TITLE = "<title>"`，Portal 上加 `{ S7_Optimized_Access := 'TRUE' }`，
  `BEGIN` 后原样写入 `code`。
- `FC`：`FUNCTION "{{FN.block.name}}" : VOID`，`BEGIN` 后原样写入
  `code`；`title` 被忽略。

`code` 不做任何解析或检查。

## 5. `gen` / `gen_copy_list`

`gen` 仅在 `includes` 或 `list` 非空时输出
`<output_dir>/CPU.scl`（可由 `options.output_file` 覆盖），否则返回空
数组；`tags` 为空。`gen_copy_list` 总是返回空数组。

## 6. 测试

`test/cpu_test.js` 覆盖：`OB`/`FC` 块的输出、Portal 上 OB 的优化访问属性、`CPU.scl` 仅在有 `includes` 或块时生成、`options.output_dir` 渲染（含 `{{device}}` 标签）、时钟位符号、S7-300/S7-400 的 `GET`/`PUT` 映射（未给 `device` 时按 S7-300），以及 `Clock_Byte` 地址与 `block` 的校验。`options.OE`/`options.line_ending` 由 `test/encoding_test.js` 覆盖。
