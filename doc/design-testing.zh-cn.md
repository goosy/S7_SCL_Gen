# 设计：测试

测试要求见 [spec.zh-cn.md §4](spec.zh-cn.md#4-工具依赖构建)；修改代码后如何
处理快照差异见 [process-testing.zh-cn.md](process-testing.zh-cn.md)。

`node --test` 运行 `test/` 下的全部测试（`node:test`、`node:assert/strict`）。
各功能转换器的测试覆盖范围写在各自的 `design-converter-<feature>.zh-cn.md` 中。

## 1. `example/` 快照测试

快照是上一次确认正确后，`example/` 各子目录的原样副本。`test/example_test.js`
先删除 `example/` 的子目录，再直接转换 `example/`（包括规则文件 `alarms.rml`），
然后把新产出与快照比对。

所有产出文件都在 `example/` 的子目录中，全部参与比对，包括复制的库文件。

| 快照 | 内容 |
|---|---|
| `test/snapshots/example/` | 每个产出文件的原样副本，目录结构与 `example/` 相同 |
| `test/snapshots/example-formats.txt` | 每个产出文件实际的编码、BOM 和行尾 |

- 快照保留产出文件的编码和行尾，`.gitattributes` 对它们关闭了行尾转换。
- 比对时把两个文件都读入内存，解码并统一行尾后比较文本。编码、BOM 和行尾的变化
  由 `example-formats.txt` 检查；只含 ASCII 字符的文件记为 `ascii`。
- 比较时忽略生成文件头部的 GCL 文件 MD5，所以只修改配置中的注释不会使测试失败。
- 更新快照就是用 `example/` 的全部子目录替换 `test/snapshots/example/`。
- 测试和 `pnpm dev` 转换时 `work_path` 都是 `.`，所以两者的产出相同，也不含本机
  路径。
- 快照没有对应的产出文件时，测试同样失败。
