# 流程：回归检查

修改以下任何一项后，都要做回归检查：

- `src/` 中影响产出的代码或模板
- `example/` 的配置
- 库子模块的版本
- `README.zh-cn.md`（`example/CPU.yml` 会复制它）

快照测试的原理见 [design-testing.zh-cn.md](design-testing.zh-cn.md)。

## 步骤

1. 如果修改了 `src/converters/` 中的模板或内置符号（非 `.js` 文件），先运行
   `pnpm build`，否则修改不会生效。
2. 运行 `node --test`。
3. 查明与快照的每一处差异的原因。非预期的差异必须修复，直到消失。不得仅为了让
   测试通过而更新快照。可以用 WinMerge 之类的工具对比 `test/snapshots/example/`
   （快照）与 `example/`（新产出）。
4. 只剩预期的差异时，更新快照：

   ```bash
   node --test --test-update-snapshots test/example_test.js
   ```

   这个命令把当前产出全部当作正确结果，不做判断，所以要在更新之前完成对比。
5. 把快照与引起变化的修改放在同一个提交中。
