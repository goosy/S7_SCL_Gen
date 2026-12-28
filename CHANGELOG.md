# Changelog

Notable changes of each release, starting from 2.0.1. Each release lists
the English notes first, followed by the Chinese notes.

本文件记录各版本的重要改动，从 2.0.1 开始。每个版本先列英文说明，随后是
中文说明。

## 2.2.0 - 2026-12-28

### Features

- The interlock, MT and SC features now support pcs7. They generate the same
  SCL as on step7, and MT and SC copy the PCS7 version of their library block.
- `MT_Poll` is updated to v1.7. Responses are taken from the TCP stream frame
  by frame, and the polling, timeout and send area handling are corrected.
- **Breaking:** the instance DB layout of `MT_Poll` changes. Generate
  `MT_Loop` again and download it together with the block.
- **Breaking:** `try_times` now counts the consecutive lost responses of one
  poll, not the intervals of all polls. A timeout takes about
  (`try_times` + 1) × number of active polls × `interval_time`. The default of
  the MT generator drops from 10 to 5; a configured value is kept and takes
  the new meaning.
- **Breaking:** the received flag (+0.2 of the receive area) of `MT_Poll`
  lasts for one call: read it in the same cycle, after the call of the block.
- `CP_Poll` (`CP340_Poll`, `CP341_Poll`) is updated to v0.10. A telegram
  reaches the receive area only after it passes the check, and a late or
  stray telegram no longer shifts the following rounds.
- **Breaking:** the instance DB layout of `CP340_Poll` and `CP341_Poll`
  changes. Generate their instance DBs again and download them together with
  the blocks. Telegrams longer than 256 bytes are no longer supported.
- **Breaking:** the `watch` subcommand and its alias `monitor` are removed.
  Use `nodemon --ext yaml,yml --exec s7scl` instead.

### Fixes

- **Breaking:** configurations that used to be converted into wrong SCL are
  now rejected:
  - GCL and rules files with YAML syntax errors;
  - interlock data names that are not identifiers;
  - a TIME literal without digits, such as `T#`;
  - `merge` or nested `inner_rules` written as a shorthand in inner rules.
- Negative TIME literals are accepted.
- More configuration errors carry the GCL file, line and column.
- `--no-convert` and `--no-copy` take effect.
- Sorting in rules is consistent when values are missing or of different
  types: missing values go last in both directions.
- The `gcl` subcommand prints the folder correctly.

### Package

- The license changes from MIT to MPL-2.0, and the `LICENSE` file is added.
- The npm package only contains what is listed in `files`: issue files, test
  tools and developer documents are no longer shipped.

### 新功能

- interlock、MT、SC 功能支持 pcs7。生成的 SCL 与 step7 相同，MT 和 SC 复制
  库块的 PCS7 版本。
- `MT_Poll` 升级到 v1.7。从 TCP 字节流中逐帧取出响应，并修正轮询、超时和发送区
  的处理。
- **不兼容：** `MT_Poll` 的背景 DB 布局已改变。需重新生成 `MT_Loop`，并与功能块
  一起下载。
- **不兼容：** `try_times` 改为一个轮询连续丢失的响应次数，不再按所有轮询的间隔
  计数。超时约需 (`try_times` + 1) × 未暂停的轮询个数 × `interval_time`。MT
  生成器的默认值由 10 改为 5；已配置的值保持不变，按新含义解释。
- **不兼容：** `MT_Poll` 的已收到标志（接收区 +0.2）只保持一次调用：需在同一
  周期内、调用功能块之后读取。
- `CP_Poll`（`CP340_Poll`、`CP341_Poll`）升级到 v0.10。报文通过校验后才写入
  接收区，迟到或无关的报文不再使后续轮次错位。
- **不兼容：** `CP340_Poll`、`CP341_Poll` 的背景 DB 布局已改变。需重新生成背景
  DB，并与功能块一起下载。不再支持超过 256 字节的报文。
- **不兼容：** 删除 `watch` 子命令及其别名 `monitor`。请改用
  `nodemon --ext yaml,yml --exec s7scl`。

### 修复

- **不兼容：** 以前会转换出错误 SCL 的配置现在直接报错：
  - 有 YAML 语法错误的 GCL 和 rules 文件；
  - 不是合法标识符的 interlock data 项名称；
  - 没有数字的 TIME 字面量，如 `T#`；
  - 内层规则中用简写形式写出的 `merge` 或嵌套 `inner_rules`。
- 支持负的 TIME 字面量。
- 更多配置错误会指明 GCL 文件、行号和列号。
- `--no-convert`、`--no-copy` 现在生效。
- rules 排序在值缺失或类型不同时结果一致：缺失值在两个方向上都排在最后。
- `gcl` 子命令打印的目录不再重复。

### 发布包

- 许可证由 MIT 改为 MPL-2.0，并增加 `LICENSE` 文件。
- npm 包只包含 `files` 列出的内容：不再附带 issue 文件、测试工具和开发文档。

## 2.1.0 - 2026-12-17

### Features

- `Motor_Proc` is updated to v1.2. Its control logic is rewritten as a
  state machine. The motor feature now supports pcs7, which calls the block
  like step7.
- **Breaking:** motor no longer reads `$stateless`. The block input
  `stateless` is replaced by its inverse `run_wired`, which is derived from
  `run`: an item without `run` is a motor without run feedback. Remove
  `$stateless` from the configuration, and leave out `run` for a motor that
  had it set to `true`. The instance DBs of `Motor_Proc` must be regenerated
  in existing projects.
- `Valve_Proc` is updated to v1.4. Its control logic is rewritten as a state
  machine, and it adds the inputs `CP_wired` and `OP_wired`. An item without
  `CP` or `OP` sets the matching input to FALSE in its instance DB, and that
  end is then taken from the valve position. A move that does not end at a
  limit switch now stops through the stop output, which fixes positioning
  of three-coil valves (open, close, stop). In local mode a valve between the
  ends is now UNKNOWN instead of STOPED, since it may be moved locally. The
  block interface changes, so the instance DBs of `Valve_Proc` must be
  regenerated in existing projects.

### Fixes

- `AI_Proc` is updated to v2.0, which brings its PCS7 version in line with the
  other two. The limit flags are cleared at once on `SP_error`, also when
  `FT_time` is not 0. The default of `dead_zone` is 0.5 instead of 2.0, so a
  pcs7 item without `$dead_zone` gets a smaller dead zone.
- Configuration errors carry the GCL file, line and source text: undefined
  symbols where S7 expressions are not allowed, invalid expressions, missing
  required items and items of the wrong type. Errors found in the first pass
  stop the conversion and the CLI exits with a non-zero code; they used to
  crash later with a `TypeError` or an unhandled rejection.
- A DB used by more than one list item is rejected, also across features
  of the same CPU. It used to generate the DATA_BLOCK and its calls twice.
- SC: the configured `custom_trigger` is written as the initial value
  instead of always FALSE, and function codes 15/16 get the right
  `send_bytes` and `extra_data` bytes.
- AI and limit no longer throw a `TypeError` on an item with `input` but
  no `DB`.
- `--rules` accepts an absolute path with a drive letter; the CLI used to
  crash on it.
- PI numbers its missing module address error from 1, like its other
  errors.
- The npm package no longer contains local files: the `.local/` notes and
  the agent instructions `AGENTS.md` and `CLAUDE.md`.

### Documentation

- Every converter has its own design document.
- The spec maps GET/PUT to FB14/FB15 on S7-300 and keeps SFB14/SFB15 on
  S7-400.

### 新功能

- `Motor_Proc` 升级到 v1.2。控制逻辑改写为状态机。motor 功能新增 pcs7 支持，
  调用方式与 step7 相同。
- **不兼容：** motor 不再读取 `$stateless`。块输入 `stateless` 改为取反的
  `run_wired`，由 `run` 决定：未配置 `run` 的条目就是无运行反馈的电机。请从配置
  中删除 `$stateless`，原来设为 `true` 的电机不要配置 `run`。已有项目需要重新
  生成 `Motor_Proc` 的背景 DB。
- `Valve_Proc` 升级到 v1.4。控制逻辑改写为状态机，新增输入 `CP_wired` 和
  `OP_wired`。未配置 `CP` 或 `OP` 的条目会在背景 DB 中把对应输入设为 FALSE，
  该端改由阀位判断。不在限位开关处结束的动作改为经停止输出停下，修正了
  开、关、停三线圈阀门的定位。就地时处于中间位置的阀门改为 UNKNOWN，不再是
  STOPED，因为它可能正被就地操作。块接口有变化，已有项目需要重新生成
  `Valve_Proc` 的背景 DB。

### 修复

- `AI_Proc` 升级到 v2.0，PCS7 版与另两版保持一致：出现 `SP_error` 时，即使
  `FT_time` 不为 0，超限标志也立即清零；`dead_zone` 默认值由 2.0 改为 0.5，
  未配置 `$dead_zone` 的 pcs7 条目死区会变小。
- 配置错误会指明 GCL 文件、行号和源文本，包括：不允许 S7 表达式处引用了
  未定义符号、表达式无效、缺少必填项、配置项类型错误。第一遍发现的错误会
  中止转换，CLI 以非零退出码结束；以前会在后面以 `TypeError` 或未处理的
  rejection 崩溃。
- 多个列表项使用同一个 DB 时报错，同一 CPU 的不同功能之间也是如此。以前会
  把 DATA_BLOCK 及其调用生成两次。
- SC：`custom_trigger` 的初值按配置写入，不再总是 FALSE；功能码 15/16 的
  `send_bytes` 和 `extra_data` 字节改为正确值。
- AI 和 limit 的条目有 `input` 而没有 `DB` 时不再抛出 `TypeError`。
- `--rules` 可以使用带盘符的绝对路径，以前 CLI 会因此崩溃。
- PI 缺少模块地址的报错改为从 1 开始编号，与其它报错一致。
- npm 包不再包含本地文件：`.local/` 笔记，以及代理指令文件 `AGENTS.md` 和
  `CLAUDE.md`。

### 文档

- 每个转换器都有了自己的设计文档。
- 规格中 S7-300 的 GET/PUT 对应 FB14/FB15，S7-400 仍为 SFB14/SFB15。

## 2.0.2 - 2026-12-02

### Fixes

- Relative paths in `includes` and `files` resolve against the directory of
  the GCL file they are written in, as the spec states; they were resolved
  against the GCL folder. Existing configurations are not affected, since
  only GCL files directly in the GCL folder are loaded.

### Documentation

- The `files` section of the README is rewritten to match the current
  behavior: encoding conversion uses `IE`/`OE`/`line_ending` (the old
  `encoding` key is ignored for `files`), `filename` is a single path, and
  the `//` path-preservation example is corrected.

### 修复

- `includes` 与 `files` 中的相对路径按规格以所在 GCL 文件的目录为基准，
  以前以 GCL 文件夹为基准。由于只加载 GCL 文件夹顶层的 GCL 文件，现有配置
  不受影响。

### 文档

- 重写 README 中 `files` 一节，与当前行为一致：编码转换使用
  `IE`/`OE`/`line_ending`（`files` 不再识别旧的 `encoding` 键），
  `filename` 只能是单个路径，并更正了 `//` 保留路径的示例。

## 2.0.1 - 2026-11-21

This is the first official release after 1.20.4. The version number 2.0.0
was never published; its changes are included here.

### Breaking changes

- **`alarm` feature renamed to `limit`.** The feature only checks limits;
  whether an exceedance raises an alarm is decided by the upper system.
  The GCL feature is now `limit` with aliases `limitcheck` and `LC`; the
  library `Alarm_Proc` becomes `Limit_Proc`, with the blocks `Limit_Proc`
  (FB519) and `Limit_Loop` (FC519). The names `alarm`, `pv`, `pv_alarm`
  and `pvalarm` are no longer accepted. Migration: rename the GCL
  documents to `limit` (or `limitcheck`, `LC`), change `feature: alarm` in
  rules to `feature: limit`, and change SCL references to
  `Alarm_Proc`/`Alarm_Loop` to `Limit_Proc`/`Limit_Loop`.
- **Interlock config is organized by DB.** Each list item is one DB;
  `groups` holds its interlock groups, or the item itself is the single
  group. A repeated DB, or `groups` mixed with DB-level
  `input`/`reset`/`output`/`extra_code`, is an error. The DB symbol is
  forced to a global DB and must be a DB block. Validation is stricter:
  names are compared case-insensitively, `enable` must be an assignable
  address and may not be used in `input`/`reset`/`output`, trigger types
  are validated, non-BOOL data cannot be used as a boolean, and `inputs`
  is rejected in a group `reset`. Migration: merge list items sharing a DB
  into one item with `groups`.
- **AI/limit limit keys renamed.** GCL keys now share the names of the
  `AI_Proc`/`Limit_Proc` limit-check members. Old keys are ignored.
  Migration: rename `$AH/$WH/$WL/$AL_limit` to `$HH/$H/$L/$LL_limit`,
  and `$enable_AH/WH/WL/AL` / `enable_AH/WH/WL/AL` to
  `$enable_HH/H/L/LL` / `enable_HH/H/L/LL`.
- **`$enable_AH/WH/WL/AL` have a new meaning.** They are now alarm
  switches read only by rules (see Features) and no longer disable a limit
  check in the PLC. Migration: a config that used them to disable a limit
  must use `$enable_HH/H/L/LL` instead.
- **Generated AI/limit instance DB members renamed.** They expose
  `HH/H/L/LL_flag`, `HH/H/L/LL_PV` and `no_limit` instead of
  `AH/WH/WL/AL_flag`, `AH/WH/WL/AL_PV` and `no_alarm`. Migration: update
  SCL expressions and rule templates that reference the old members.
- **Output encoding is set per CPU.** The CPU document's `options.OE`
  sets the encoding of every output file of that CPU, including the
  symbol table. Defaults: `gbk` for step7/pcs7, `utf8bom` (UTF-8 with BOM)
  for portal. The CLI `--OE` option is removed. Migration: portal output
  is now UTF-8 with BOM; set `options.OE` in the CPU document to keep
  another encoding.
- **Line ending is set per CPU.** The CPU document's
  `options.line_ending` (`CRLF` or `LF`) sets the line ending of every
  output file of that CPU; the default stays `CRLF`. The CLI
  `--line-ending` option is removed. Migration: replace `--line-ending LF`
  with `options.line_ending: LF` in the CPU document.
- **`files` entry syntax.** An object entry is
  `{ filename, IE, OE, line_ending }`; the documented
  `{ filename, encoding }` form was never honored. An entry with neither
  `IE` nor `OE` is copied verbatim (a warning is printed if it sets
  `line_ending`). Otherwise `IE` defaults to `utf8`, and `OE` and
  `line_ending` default to the CPU's settings. Migration: an entry that
  only sets `IE` is now written in the CPU's encoding.
- **Rules output defaults.** An entry without `OE`/`line_ending`, such as
  one created by a rules `add` action, is written as `utf8`/`CRLF`. A
  `merge` of entries with different `OE` (e.g. step7 and portal CPUs) is
  written as `utf8`, and one with different `line_ending` as `CRLF`.
  Migration: set `OE`/`line_ending` in the rule action when another
  format is needed.
- **Inner rules no longer write `cpu_name`, `feature` and `platform` into
  items.** These values are still available in inner rule templates as
  `{{cpu_name}}`, `{{feature}}` and `{{platform}}`, taken from the outer
  item. Migration: replace `{{$.cpu_name}}`, `{{$.feature}}` and
  `{{$.platform}}` in inner rules with `{{cpu_name}}`, `{{feature}}` and
  `{{platform}}`; to use pre-merge values after a merge, write them into
  the elements explicitly before the merge.
- **Rules `attributes` may not define `cpu_name`, `feature` or
  `platform`.** Such a key is a parse error naming the rules file and the
  key. Migration: set these values in a rule action instead.
- **Library API.** `context.OE`, `context.line_ending` and `context.IE`
  are removed. Rules attributes are no longer joined into item tags;
  `convert()` takes them as the `attributes` option and `apply_rules()`
  as its third argument. Migration: configure output in GCL or rules;
  pass an encoding to `read_file` explicitly; pass the task's
  `attributes` from `get_rules()` on to `convert()`/`apply_rules()`.

### Features

- New `AO` feature backed by the `AO_Proc` library: instance DB initial
  values, PV assignment, `extra_code`, the FB call and the output
  assignment in `AO_Loop`, with conversion-time checks on the output,
  range and clamp limits.
- AI `$overflow_SP`/`$underflow_SP` accept the `<n>%` form like AO,
  relative to the raw range (`zero_raw` = 0%, `span_raw` = 100%). AI gains
  conversion-time checks: setpoints within -32767..32766, overflow above
  underflow, and `zero_raw` different from `span_raw`.
- The keys used by these checks are always written to the instance DB,
  with common defaults when omitted (`zero` 0.0, `span` 100.0, `zero_raw`
  0, `span_raw` 27648, `overflow_SP` 28000, `underflow_SP` -500), so the
  checks never depend on the defaults declared in the FBs. For AO this also
  covers `mode` (default 0), `underflow_SP` (the category default of the
  mode: -500, 0 or -28000) and `PV`.
- Interlock: data items take their initial value from `$value`, and reset
  items accept symbol definitions. Data is parsed before all groups, so
  every group can reference any data item.
- `$enable_AH/WH/WL/AL` alarm switches for rules: they decide whether a
  limit exceedance raises an alarm on the upper system. They default to
  `true` and are never written to the PLC.
- A `files` entry that matches no source file (missing path, or a glob
  that matches nothing) prints a warning naming the GCL file and the
  entry, also under `--no-copy`.

### Fixes

- Rules `attributes` can be read in every action of their task, inner
  rules included, and in the output templates. They are the lowest lookup
  layer: item tags win on a name clash, with a warning naming the key and
  the item.
- A rule's `sort_by` sorts on every application. It used to be emptied
  after its first use, so inner rules sorted only the first item they
  acted on.
- `s7scl watch` runs the globally installed `nodemon` command, so the CLI
  no longer fails to load when nodemon is absent, and it watches only
  `.yaml`/`.yml` files, so its own `.scl` output no longer restarts the
  watch endlessly.

### Build

- iconv-lite is upgraded to 0.7 and bundled into `lib/`; it is no longer
  a runtime dependency.
- The bundled library sources (`AI_Proc`, `AO_Proc`, `Limit_Proc`, ...)
  are UTF-8 with LF line endings.

### 破坏性改动

- **`alarm` 功能改名为 `limit`。** 该功能只做限值检查，超限是否报警由上位
  系统决定。GCL 功能名现为 `limit`，别名为 `limitcheck` 和 `LC`；库
  `Alarm_Proc` 改为 `Limit_Proc`，块为 `Limit_Proc`（FB519）和
  `Limit_Loop`（FC519）。名称 `alarm`、`pv`、`pv_alarm`、`pvalarm` 不再
  被接受。迁移方法：将 GCL 文档改为 `limit`（或 `limitcheck`、`LC`），
  规则中的 `feature: alarm` 改为 `feature: limit`，SCL 中对
  `Alarm_Proc`/`Alarm_Loop` 的引用改为 `Limit_Proc`/`Limit_Loop`。
- **联锁配置按 DB 组织。** 每个列表项是一个 DB；`groups` 存放该 DB 的联锁
  组，或者列表项本身就是唯一的一组。DB 重复，或 `groups` 与 DB 级的
  `input`/`reset`/`output`/`extra_code` 混用，都会报错。DB 符号强制为全局
  DB，且必须是 DB 块。校验更严格：名称不区分大小写比较，`enable` 必须是
  可赋值地址且不能用于 `input`/`reset`/`output`，校验触发类型，非 BOOL
  数据不能当作布尔量使用，组级 `reset` 中不允许 `inputs`。迁移方法：把
  共用同一个 DB 的列表项合并为一项，使用 `groups`。
- **AI/limit 限值键改名。** GCL 键名与 `AI_Proc`/`Limit_Proc` 的限值检查
  成员名保持一致，旧键名会被忽略。迁移方法：将 `$AH/$WH/$WL/$AL_limit`
  改为 `$HH/$H/$L/$LL_limit`，将 `$enable_AH/WH/WL/AL` /
  `enable_AH/WH/WL/AL` 改为 `$enable_HH/H/L/LL` / `enable_HH/H/L/LL`。
- **`$enable_AH/WH/WL/AL` 含义改变。** 它们现在是只供规则读取的报警开关
  （见"新功能"），不再在 PLC 中关闭限值检查。迁移方法：原来用它们关闭
  限值检查的配置，须改用 `$enable_HH/H/L/LL`。
- **生成的 AI/limit 背景 DB 成员改名。** 改为 `HH/H/L/LL_flag`、
  `HH/H/L/LL_PV` 和 `no_limit`，取代 `AH/WH/WL/AL_flag`、
  `AH/WH/WL/AL_PV` 和 `no_alarm`。迁移方法：修改引用旧成员名的 SCL
  表达式和规则模板。
- **输出编码按 CPU 设置。** CPU 文档的 `options.OE` 决定该 CPU 所有输出
  文件（包括符号表）的编码。默认值：step7/pcs7 为 `gbk`，portal 为
  `utf8bom`（UTF-8 带 BOM）。删除 CLI 的 `--OE` 选项。迁移方法：portal
  输出现在是 UTF-8 带 BOM；需要其他编码时，在 CPU 文档中设置
  `options.OE`。
- **行尾按 CPU 设置。** CPU 文档的 `options.line_ending`（`CRLF` 或
  `LF`）决定该 CPU 所有输出文件的行尾，默认仍为 `CRLF`。删除 CLI 的
  `--line-ending` 选项。迁移方法：把 `--line-ending LF` 改为在 CPU 文档中
  设置 `options.line_ending: LF`。
- **`files` 条目语法。** 对象条目为 `{ filename, IE, OE, line_ending }`；
  原文档中的 `{ filename, encoding }` 写法实际从未生效。`IE`、`OE` 都不写
  的条目按字节原样复制（若写了 `line_ending` 会输出警告）。否则 `IE`
  默认为 `utf8`，`OE` 和 `line_ending` 默认取 CPU 的设置。迁移方法：只写
  `IE` 的条目现在按 CPU 的编码写出。
- **规则输出的默认值。** 没有 `OE`/`line_ending` 的条目（例如规则 `add`
  动作新建的条目）按 `utf8`/`CRLF` 写出。`merge` 合并 `OE` 不同的条目
  （例如 step7 与 portal CPU 的条目）时按 `utf8` 写出，合并 `line_ending`
  不同的条目时按 `CRLF` 写出。迁移方法：需要其他格式时，在规则动作中设置
  `OE`/`line_ending`。
- **内层规则不再把 `cpu_name`、`feature`、`platform` 写入条目。** 内层
  规则的模板中仍可用 `{{cpu_name}}`、`{{feature}}`、`{{platform}}` 取得
  这些值，它们来自外层条目。迁移方法：把内层规则中的 `{{$.cpu_name}}`、
  `{{$.feature}}`、`{{$.platform}}` 改为 `{{cpu_name}}`、`{{feature}}`、
  `{{platform}}`；合并后要用合并前的值时，在合并前把它们显式写入元素。
- **规则 `attributes` 不能定义 `cpu_name`、`feature`、`platform`。** 出现
  这些键时解析报错，并指明规则文件和键名。迁移方法：改在规则动作中设置
  这些值。
- **库 API。** 删除 `context.OE`、`context.line_ending` 和 `context.IE`。
  规则 attributes 不再并入条目的 tags；`convert()` 通过 `attributes` 选项、
  `apply_rules()` 通过第三个参数接收它们。迁移方法：在 GCL 或规则中配置
  输出格式；调用 `read_file` 时显式传入编码；把 `get_rules()` 返回的任务
  `attributes` 传给 `convert()`/`apply_rules()`。

### 新功能

- 新增 `AO` 功能，基于 `AO_Proc` 库：背景 DB 初值、PV 赋值、`extra_code`、
  `AO_Loop` 中的 FB 调用和输出赋值，并在转换时检查输出、量程和限幅。
- AI 的 `$overflow_SP`/`$underflow_SP` 与 AO 一样支持 `<n>%` 写法，相对于
  原始量程（`zero_raw` = 0%，`span_raw` = 100%）。AI 新增转换期检查：
  设定值在 -32767..32766 内、overflow 大于 underflow、`zero_raw` 不等于
  `span_raw`。
- 这些检查用到的键总是写入背景 DB，省略时使用通用默认值（`zero` 0.0、
  `span` 100.0、`zero_raw` 0、`span_raw` 27648、`overflow_SP` 28000、
  `underflow_SP` -500），检查因此不再依赖 FB 中声明的默认值。对 AO 还包括
  `mode`（默认 0）、`underflow_SP`（按 mode 的类别默认值：-500、0 或
  -28000）和 `PV`。
- 联锁：数据项的初值取自 `$value`，复位项接受符号定义。数据先于所有组解析，
  因此每个组都能引用任意数据项。
- 供规则使用的 `$enable_AH/WH/WL/AL` 报警开关：决定超限时是否在上位系统
  报警。默认 `true`，不会写入 PLC。
- `files` 条目没有匹配到源文件（路径不存在，或 glob 未匹配到任何文件）时
  输出警告，指明 GCL 文件和条目；`--no-copy` 下同样输出。

### 修复

- 规则 `attributes` 可在其任务的所有动作（包括内层规则）和输出模板中读取。
  它是查找的最低层：与条目 tags 同名时以 tags 为准，并输出警告，指明键名和
  条目。
- 规则的 `sort_by` 每次应用都会排序。以前它在第一次使用后被清空，导致内层
  规则只对第一个作用条目排序。
- `s7scl watch` 改为调用全局安装的 `nodemon` 命令，未安装 nodemon 时 CLI
  不再加载失败；并且只监视 `.yaml`/`.yml` 文件，自身输出的 `.scl` 不再导致
  无限重启。

### 构建

- iconv-lite 升级到 0.7 并打包进 `lib/`，不再是运行时依赖。
- 随包提供的库源文件（`AI_Proc`、`AO_Proc`、`Limit_Proc` 等）为 UTF-8、
  LF 行尾。
