# Process: Regression Check

Do a regression check after changing any of these:

- code or templates in `src/` that affect the output
- the `example/` configuration
- the version of a library submodule
- `README.zh-cn.md` (copied by `example/CPU.yml`)

How the snapshot test works is described in
[design-testing.md](design-testing.md).

## Steps

1. If a template or built-in symbols in `src/converters/` (files other than
   `.js`) changed, run `pnpm build` first; the change has no effect before that.
2. Run `node --test`.
3. Find the cause of every difference from the snapshots. Fix unintended
   differences until none is left. Never update the snapshots just to make the
   test pass. Tools such as WinMerge can compare `test/snapshots/example/` (the
   snapshots) with `example/` (the new output).
4. When only intended differences are left, update the snapshots:

   ```bash
   node --test --test-update-snapshots test/example_test.js
   ```

   This command takes all current output as correct, without judging it, so
   finish the comparison before running it.
5. Commit the snapshots together with the change that caused the difference.
