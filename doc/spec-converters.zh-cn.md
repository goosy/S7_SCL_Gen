# 功能（转换器）规格说明

> 本文是 [spec-converters.md](spec-converters.md) 的中文译本。

每个 GCL 文档声明一种**功能**（feature）。本文描述 12 种受支持功能各自的
用途、平台支持、关键 `list` 条目配置键以及生成内容。它们共用的底层机制
见 [design-converters.zh-cn.md](design-converters.zh-cn.md)。

除 `CPU` 外，所有功能都遵循相同的输出约定：

- `<Feature>_Loop.scl` —— 生成的主循环 `FUNCTION`，为每个配置条目实例化/
  调用一次该功能的功能块，外加该功能所需的每条目 `DATA_BLOCK`（参数/实例
  数据）。
- `<Feature>_Proc.scl`（或该功能自己的库文件名）—— 从该功能的外部 SCL
  库子模块原样复制（带编码转换）而来（见
  [spec.zh-cn.md §5](spec.zh-cn.md#5-外部依赖)）；不是由 GCL 生成的。

在一个 CPU 内，每个由 `list` 条目生成或调用的 DB（`DB`，以及 `PI` 的
`count_DB`）只能属于一个条目，不同功能之间也不例外；重复使用即报错。

## CPU

**用途**：同一 CPU 的所有其他功能文档共享的 CPU 级设置（平台、设备型号、
输出目录、共享的 symbols/includes/files），同时也是声明由原始 SCL 构成的
任意自定义 `OB`/`FC` 块的地方。

- 平台：`step7`、`portal`、`pcs7`。
- `device`：固定列表中的某个西门子 CPU 型号字符串（见
  `src/converters/converter_CPU.js` 中的 `devices`）；它会影响内置符号的
  默认值（例如 `GET`/`PUT` 在 S7-400 上为 `SFB14`/`SFB15`，在 S7-300
  （CPU31x）上为 `FB14`/`FB15`），以及
  （对 `MT` 而言）`TCON` 中使用的通信设备 ID。
- `list` 条目各需一个 `block`（`OB` 或 `FC` 符号）和一个 `code` 字符串
  （块体的原始 SCL 语句）；`title` 可选（仅 `OB`）。
- 若 CPU 有 `Clock_Byte` 内置符号地址，会自动派生标准时钟位子符号
  （`Clock_10Hz` … `Clock_0.5Hz`）。
- 输出：`CPU.scl`（或 `options.output_file`），仅当存在 `includes` 或非空
  `list` 时才生成。不复制库文件。

## AI

**用途**：模拟量输入通道处理——原始值到工程单位的量程转换，以及超上/下限
和高高/高/低/低低超限判断，由 `AI_Proc` FB 支撑。

- 平台：`step7`、`portal`、`pcs7`。
- 别名：无（必须为 `AI`）。
- 关键 `list` 条目键：`DB`（实例 DB）、`input`（源 WORD，如某个 `PIW`
  通道），以及 [limit](#limit) 下记述的共享超限判断/量程键（`$zero`、`$span`、
  `$HH_limit`/`$H_limit`/`$L_limit`/`$LL_limit` 及其对应的
  `enable_*`/`$enable_*`、`$dead_zone`、`$FT_time`）。
- 原始值键，总是写入实例 DB 的同名成员，省略时写入默认值（与 [AO](#ao)
  相同，不依赖 FB 声明中的默认值）：
  - `$zero_raw`/`$span_raw`：整数，`$zero`/`$span` 所对应的通道原始值
    （默认 `0`/`27648`）。
  - `$overflow_SP`/`$underflow_SP`：上/下溢出阈值，原始值超出即置
    `overflow`/`underflow`（默认 `28000`/`-500`）。与 AO 一样有两种写法：
    - 数字：即原始值，如 `28000`、`-500`。
    - 带 `%` 的字符串：以原始量程为基准的百分比，`$zero_raw` 为 `0%`、
      `$span_raw` 为 `100%`（省略时按默认值计），即
      `zero_raw + pct × (span_raw − zero_raw) / 100`，四舍五入为原始值。如
      默认量程下 `'105%'` 即 `29030`、`'-5%'` 即 `-1382`；
      `$zero_raw: 5530` 时 `'-5%'` 即 `4424`。
- 转换时校验（仅对有 `DB` 的条目）：
  - `$overflow_SP`/`$underflow_SP` 的 `%` 字符串格式错误、或数字不是整数，
    为配置错误。
  - `$overflow_SP`/`$underflow_SP` 换算后的原始值不在 `-32767`–`32766`
    之内为配置错误——`-32768`/`32767` 是 `AI_Proc` 的非测量值（断线等）
    标志。
  - 上溢出阈值不大于下溢出阈值为配置错误（省略时按默认值计）。
  - `zero_raw` 与 `span_raw` 相等为配置错误（FB 会除以零；省略时按默认值计）。
- 库文件名：`AI_Proc(<platform>).scl`。

## limit

**用途**：为**不是**来自已由 `AI` 文档处理的原始 AI 通道的过程值（例如
经串口/Modbus 接收的值）做超限判断，由 `Limit_Proc` 支撑。超限是否成为
报警由上位机决定（见下方报警开关），不属于本功能。

- 平台：`step7`、`portal`、`pcs7`。
- 别名：`limitcheck`、`LC`（与 `limit` 一样不区分大小写）。原名 `alarm`、
  `pv_alarm`、`pv`、`pvalarm` 不再支持。
- 内置符号：`Limit_Proc`（`FB519`）、`Limit_Loop`（`FC519`），其地址可在
  文档的 `symbols` 中重新定义。
- 关键 `list` 条目键：`DB`、`input`（REAL 工程单位值，而非原始计数值）、
  `invalid`（可选的质量/有效性位），以及共享超限判断键（`$zero`、`$span`、
  `$HH_limit`/`$H_limit`/`$L_limit`/`$LL_limit`、
  `enable_HH`/`enable_H`/`enable_L`/`enable_LL` 及其对应的 `$enable_*`
  初始值、`$dead_zone`、`$FT_time`）。限值必须满足
  `LL <= L <= H <= HH`；违反即为配置错误。
- 报警开关 `$enable_AH`/`$enable_WH`/`$enable_WL`/`$enable_AL`：布尔，
  默认 `true`，分别表示 HH/H/L/LL 超限时上位机是否报警。它们不写入 PLC，
  只供 rules 提取（如生成上位机报警列表）。`AI` 同样适用。
- 上述超限判断 GCL 键写入实例 DB 的同名成员。实例 DB 的输出为
  `HH_flag`/`H_flag`/`L_flag`/`LL_flag`、`HH_PV`/`H_PV`/`L_PV`/`LL_PV` 与
  `no_limit`，表示超限而非报警。`AI` 同样适用。
- 库文件名：`Limit_Proc(<platform>).scl`。
- 实现：[design-converter-limit.zh-cn.md](design-converter-limit.zh-cn.md)。

## AO

**用途**：模拟量输出通道处理——把工程单位值线性转换为 AO 模块通道的原始
值（`zero` 对应零点原始值，`span` 对应 `27648`），超出由 `overflow_SP`/
`underflow_SP` 确定的范围时限幅并置 `overflow`/`underflow`，由 `AO_Proc` FB
支撑。输出量程由 `mode` 选择，须与硬件组态一致：

| `mode` | 名称 | 量程 | 类别 | 零点原始值 | 硬件下限 | `underflow_SP` 默认值 |
|---|---|---|---|---|---|---|
| `0` | `4-20mA` | 4 ~ 20 mA | 1 单极性带偏置 | `0` | `-6912` | `-500` |
| `1` | `0-20mA` | 0 ~ 20 mA | 2 单极性 | `0` | `0` | `0` |
| `2` | `0-10V` | 0 ~ 10 V | 2 单极性 | `0` | `0` | `0` |
| `3` | `1-5V` | 1 ~ 5 V | 1 单极性带偏置 | `0` | `-6912` | `-500` |
| `4` | `+-10V` | ±10 V | 3 双极性 | `-27648` | `-32512` | `-28000` |
| `5` | `+-20mA` | ±20 mA | 3 双极性 | `-27648` | `-32512` | `-28000` |

三类的硬件上限都是 `32511`，`overflow_SP` 的默认值都是 `28000`。

- 平台：`step7`、`portal`、`pcs7`。
- 别名：无（必须为 `AO`）。
- 内置符号：`AO_Proc`（`FB515`）、`AO_Loop`（`FC515`），可在文档
  `symbols` 中重新定义地址。
- `list` 条目键：
  - `DB`：实例 DB，类型固定为 `AO_Proc`。没有 `DB` 的条目不做处理（与
    `AI` 相同）。
  - `comment`（可选）：注释，用于 DB 注释和循环中的条目注释。
  - `PV`（可选）：REAL 值（符号、变量或 SCL 表达式），即要输出的工程单位
    值。配置后，每周期在调用 FB 之前生成 `<DB>.PV := <PV>;`；省略时 PV
    由上位机（HMI）直接写实例 DB。
  - `$PV`/`$mode`/`$zero`/`$span`/`$overflow_SP`/`$underflow_SP` 总是写入
    实例 DB 的同名成员，省略时写入下述默认值（与 `AI` 相同，不依赖 FB
    声明中的默认值）。
  - `$PV`（可选）：REAL，实例 DB 中 `PV` 的初值。默认取原始值 `0` 所对应
    的工程值——单极性为 `zero`，双极性为 `(zero + span) / 2`（量程中点）
    ——即各量程的零信号（4–20 mA 为 4 mA，其余为 0 mA 或 0 V），作为安全
    的初始输出。
  - `$mode`（可选）：输出量程，默认 `0`（4 ~ 20 mA）。可写上表中的整数
    `0`–`5`，或名称（不区分大小写），名称由转换器换成整数后写入。
  - `$zero`/`$span`（可选）：REAL，零点原始值/`27648` 所对应的工程值，
    默认 `0.0`/`100.0`。转换关系固定为 `zero` 对应零点原始值（单极性
    `0`、双极性 `-27648`）、`span` 对应 `27648`；`$span` 小于 `$zero` 即为
    反向输出，是允许的。
  - `$overflow_SP`/`$underflow_SP`（可选）：限幅上/下限，换算为通道原始值
    （INT）。`$overflow_SP` 默认 `28000`；`$underflow_SP` 默认为当前
    `mode` 在上表中的类别默认值。有两种写法：
    - 数字：即原始值，如 `28000`、`-500`。
    - 带 `%` 的字符串：以标称满量程 `27648` 为 `100%` 的百分比，四舍五入
      换算为原始值，如 `'105%'` 即 `29030`、`'-105%'` 即 `-29030`。

    结果必须在当前 `mode` 的硬件下限与硬件上限 `32511` 之间。上限低于
    `27648` 或下限高于零点原始值可把输出限制在量程之内（如变频器最低
    频率），是允许的。
  - `output`（可选）：可赋值的 `WORD`——符号定义、符号引用或单个变量，
    不能是常量或复合表达式（转换时报错）。其主要用途是 AO 模块的通道
    （`PQW` 地址或其符号）。配置后，在 FB 调用之后生成
    `<output> := <DB>.AO;`。
  - `extra_code`（可选）：字符串，原样插入的 SCL 代码，用于该条目的附加
    逻辑（例如就地时让给定跟随反馈）。
- 每个条目在 `AO_Loop` 中按以下固定顺序生成，各步未配置则省略：
  1. `<DB>.PV := <PV>;`
  2. `extra_code`
  3. FB 调用（Step 7/PCS7：`"AO_Proc".<DB>();`，Portal：`<DB>();`），
     不带参数——所有输入都经由实例 DB 成员传递。
  4. `<output> := <DB>.AO;`

  `extra_code` 位于 PV 赋值之后、FB 调用之前，因此它可以覆盖 `PV` 的赋值，
  且所写的值在本周期即生效。这与 `interlock` 的 `extra_code`（位于逻辑
  之后）不同。
- 转换时校验：
  - `zero` 与 `span`（省略时按默认值计）相等为配置错误（FB 运行时
    只会输出 `0` 并置 `invalid`）。
  - `$mode` 不是上表中的整数或名称，为配置错误（FB 运行时只会输出 `0`
    并置 `invalid`）。
  - `$overflow_SP`/`$underflow_SP` 换算后的原始值超出当前 `mode` 的硬件
    范围，或 `%` 字符串格式错误，为配置错误。
  - 限幅上限不大于下限为配置错误（省略时按默认值计）。
  - `$PV`（显式配置时）会被限幅——即超出限幅上下限换算回的工程值区间——时
    发出警告，不报错；FB 运行时会限幅并置 `overflow`/`underflow`/`invalid`。
- 库文件名：`AO_Proc(<platform>).scl`，复制为 `AO_Proc.scl`。

## interlock

**用途**：最简单的保护联锁模式——一个或多个输入条件（触发类型可配置为
上升沿/下降沿/变化/电平，可选地进行 AND 组合）相 OR，置位一个或多个 BOOL
输出，并支持可选的复位条件和 `enable` 使能门控。

- 平台：`step7`、`portal`、`pcs7`。pcs7 的输出与 step7 相同。
- 别名：`il`。
- 组织方式：`list` 的每一项对应一个联锁 DB，该 DB 下有一个或多个联锁组。
  DB 是使能、数据和 HMI 可见性的单元，组是"输入 → 输出"的逻辑单元；
  几组相关的联锁（如液位高启泵、低停泵）放在同一个 DB 下。
- DB 级键：`DB`（必需；为全局 DB，其符号类型被强制为它自己，用户定义的
  其它类型如 FB 会被纠正并警告；在一个文档中不得重复，重复即报错）、`comment`、
  `enable`/`$enable`（整个 DB 唯一的使能，作用于其下所有组；`enable` 必须
  是可赋值的地址）、`data`（DB 携带的命名字段，带 `S7_m_c`，各自可带
  `read`/`write` 表达式与初值 `$value`，可被其下所有组按名称引用；名称是标识符，只含英文字母、数字和 `_`，且不以
  数字开头）、`groups`。
- 组级键：`comment`、`input`（必需，至少 1 项；每项可以是数据字段引用、
  符号、SCL 表达式，或带有 `trigger: rising|falling|change|on|off`、
  `and: [...]`、`value`、`comment` 的对象）、`reset`、`output`（每项可
  设置 `inversion`、`default` 以及自己的 `reset`）、`extra_code`。
- `groups` 为组的数组（至少 1 项）。简写：没有 `groups` 时，该 `list`
  项本身的组级键构成唯一的一组。`groups` 与 DB 层的组级键（`input`/
  `reset`/`output`/`extra_code`）不能同时出现，否则报错。
- 注释：`list` 项的 `comment` 总是 DB 注释（简写形式下也是，此时那唯一
  一组没有自己的注释）。生成代码中的 DB 注释取 `comment`，没有时取 DB
  符号的注释；DB 符号没有注释时取上述 DB 注释。组没有 `comment` 时取 DB
  注释。
- 不设组级使能。某一组需要独立启停时，可放到单独的 DB；或用一个 data 项
  与 `and` 输入组合出条件。
- 内部数据模型见
  [design-converter-interlock.zh-cn.md](design-converter-interlock.zh-cn.md)。
- 无外部库文件——生成的 `Interlock_Loop.scl` 完全自包含（没有
  `Interlock_Proc` 子模块）。

## motor

**用途**：标准的电机启动/停止/急停控制与状态反馈，由 `Motor_Proc` 支撑。

- 平台：`step7`、`portal`、`pcs7`。
- 关键 `list` 条目键：`DB`、`enable`、`run`、`error`、`remote`（状态
  输入）、`run_action`/`start_action`/`stop_action`/`estop_action`（命令
  输出）、`$over_time`。
- 输出参数的布局因平台而异：Portal 以一个位置参数列表调用 FB，包含全部
  参数（输入+输出）；Step 7/PCS7 在 FB 调用中只传入输入参数，然后逐个从
  DB 中为各输出参数赋值。
- 未配置 `run` 视为没有运行反馈：背景 DB 把 `run_wired` 设为 FALSE，
  `Motor_Proc` 不再根据运行反馈判断启停，启动和停止经超时回到 UNKNOWN。
- 命令只在当前周期有效，块结束时复位。就地模式或电机故障时只有急停命令有效，
  没有运行允许时启动命令无效。只有停止命令与启动命令在同一周期同时存在时，停止
  命令才优先；否则启动过程与停止过程以最后到达的命令为准，但启动命令不能取消进行中的
  急停。
- 启动失败不阻止停止命令，正常停止失败不阻止启动命令。急停失败后，必须等电机停下
  才能启动。
- 就地模式会取消进行中的启动和正常停止，失去运行允许会取消进行中的启动；电机
  故障不会：启动或停止过程等待运行反馈变化，超时后按运行反馈判定电机为运行或
  停止。
- 急停输出急停线圈，同时输出停止线圈、断开运行线圈，正常停止随之执行；单线和
  双线回路都需要另接急停线圈才能实现急停。急停不会因就地模式或电机故障而取消；
  电机超时仍未停止时，运行线圈保持断开。
- 库文件名：`Motor_Proc(<platform>).scl`。

## MT (ModbusTCP)

**用途**：通过 CPU 板载 PN 接口进行 Modbus TCP 主站轮询，每个 `list`
条目对应一个基于 `TCON` 的连接，每个连接有自己的 Modbus 轮询列表，由
`MT_Poll` 支撑。

- 平台：`step7`、`pcs7`。两者生成的 SCL 相同，只有库文件不同。
- 别名：`modbusTCP`。
- 连接级关键键：`DB`（连接实例 DB，类型为 `MT_Poll`）、`host`（点分四段
  IP 字符串或 4 元素数组）、`port`、`local_device_id`/`device`/`rack`/`xslot`
  （确定供 `TCON` 使用的通信设备 ID）、`$interval_time`/`interval_time`。
- 通信设备 ID 优先级：连接的 `local_device_id`（SCL 字节字面量，如
  `B#16#02`，原样使用）；否则取连接的 `device`，缺省时取 CPU 文档的
  `device`，再配合 `rack`/`xslot` 查内置表（组合不存在则报错）。查表按
  `device`/`rack`/`xslot` 完整组合精确匹配：表中有缺省项时 `rack`/`xslot`
  可省略，为不需要的型号填写 `rack`/`xslot` 会报错。
- 每条轮询的关键键：要么是 `send_DB` + `send_start`（轮询报文位于外部
  管理的 DB 中），要么是 `unit_ID` + `func_code` + `address`/`started_addr`
  + `data`/`length`（功能码 15/16 另加 `extra_data`），由生成器自行构建
  Modbus 请求报文并打包进共享的 `MT_polls_DB`；此外还有
  `recv_DB`/`recv_start`、`try_times`、`enable`、`custom_trigger`、
  `extra_code: FB`（若 send/recv 为 FB 类型，则自动调用其实例）。
- 连接 ID 和 TCP 端口按 CPU 分配/检查（`conn_ID_list`、`conn_host_list`）
  以避免重复。
- 库文件名：`MT_Poll(<platform>).scl`，复制为 `MT_Poll.scl`。

## PI

**用途**：通过西门子 FM350-2 计数模块进行高速脉冲计数，由 `PI_Proc`
支撑。

- 平台：仅 `step7`。
- 关键 `list` 条目键：`DB`（通道实例，类型为 `PI_Proc`）、`module`
  （硬件模块地址符号）或 `module_addr`（原始地址，自动包装为符号）、
  `count_DB`（FM350-2 专用参数 DB，类型为 `FM350-2`）、`model`（目前仅
  支持 `FM350-2`）。
- 库文件名：`PI_Proc.scl`（与平台无关）。

## RP

**用途**："近期变化"信号整形——基于标准 `TON`/`TOF`/`TP`（以及本项目
自己的变化脉冲 FB `CP`/`DP`）构建的接通延时、断开延时和脉冲（单脉冲或
包含下降沿）定时器。

- 平台：`step7`、`portal`、`pcs7`。
- 别名：`RELAY`、`PULSE`。
- 关键 `list` 条目键：`DB`、`type`（`onDelay`、`offDelay`、`onPulse`、
  `onDPulse`、`changePulse`、`changeDPulse` 之一——决定使用哪个 FB）、
  `input`、`output`、`$time`（脉冲/延时时长，`TIME` 字面量）。
- `output`（可选）：可赋值的 `BOOL`——符号定义、符号引用或单个变量，
  不能是常量或复合表达式（转换时报错）。配置后，`RP_Loop` 在该项 FB
  调用之后紧接着生成 `<output> := <DB>.Q;`。
- 库文件：`CP.scl`、`DP.scl`（来自 `RP_Trigger`）；`TON`/`TOF`/`TP` 来自
  CPU 内置的 `SFB` 库，而非复制的文件。

## SC

**用途**：通过 CP340/CP341 串口模块进行 Modbus RTU（或原始串口）主站
轮询，结构上与 `MT` 平行，但走 RS232/422/485，由 `CP_Poll`
（`CP340_Poll`/`CP341_Poll`/`CRC16`）支撑。

- 平台：`step7`、`pcs7`。两者生成的 SCL 相同，只有库文件不同。
- 别名：`MB`、`modbusRTU`。
- `list` 条目（模块）关键键：`DB`（模块实例，类型视 `model` 而定为
  `CP340_Poll`/`CP341_Poll`）、`module`/`module_addr`、
  `try_times`/`retry_times`。
- 每条轮询的关键键：`mode`（`continuous`（默认）| `periodicity` |
  `custom`），以及以下三者之一：`send_data`（原始十六进制字节串，非
  Modbus 帧格式）、`unit_ID`+`func_code`+`address`/`started_addr`+
  `data`/`length`（Modbus 帧格式，自动追加 CRC）、`send_DB`+`send_start`
  （外部报文）；另有 `recv_DB`、`timeout`、`enable`、`custom_trigger`、
  `extra_code: FB`。
- 库文件：始终复制 `CRC16.awl`；`CP340_Poll(<platform>).scl`/
  `CP341_Poll(<platform>).scl` 仅在存在对应型号的模块时才复制，复制为
  `CP340_Poll.scl`/`CP341_Poll.scl`。

## timer

**用途**：由时钟脉冲（`PPS`，默认 `Clock_1Hz`）驱动的简单计数/计时工具
块，由 `Timer_Proc` 支撑。

- 平台：`step7`、`portal`、`pcs7`。
- 关键 `list` 条目键：`DB`、`enable`、`reset`、`PPS`。
- 库文件名：Portal 上为 `Timer_Proc(portal).scl`，其他平台为
  `Timer_Proc.scl`。

## valve

**用途**：开关型或调节型阀门控制，带反馈、远程/就地模式以及开/关/停命令
输出，并可选基于 AI 的阀位量程转换，由 `Valve_Proc` 支撑。

- 平台：`step7`、`pcs7`、`portal`。
- 关键 `list` 条目键：`DB`、`AI`（阀位反馈 WORD，可选）、`CP`/`OP`
  （关到位/开到位限位开关输入）、`error`、`remote`、
  `close_action`/`open_action`/`stop_action`/`control_action`（命令
  输出——方向取决于平台：Portal 上为 `=>` FB 输出参数，Step 7/PCS7 上为
  DB 字段到符号的赋值语句）、`$zero_raw`/`$span_raw`/`$overflow_SP`/
  `$underflow_SP`（AI 量程转换）、`$FT_zone`、`$action_time`、
  `$signal_time`。
- 未配置的限位开关（缺少 `CP` 或 `OP`）视为未接线：背景 DB 把
  `CP_wired`/`OP_wired` 设为 FALSE，`Valve_Proc` 改由阀位在 `FT_zone` 以内
  判定到达该端。既没有限位开关、阀位也无效时，动作到 `action_time` 后进入
  UNKNOWN。
- 凡不是停在限位开关上的动作，都经停止输出（持续 `signal_time`）结束。就地
  模式立即取消动作；阀门故障经停止结束动作。换向直接切换线圈。
- 就地模式下处于中间位置的阀门为 UNKNOWN，因为它可能正被就地操作：UNKNOWN
  表示不知道阀门处于什么状态，STOPED 只用于远程模式下的中间位置。
- 库文件名：`Valve_Proc(<platform>).scl`。
