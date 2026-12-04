# Design: Tests

The requirement is in [spec.md §4](spec.md#4-tools-dependencies-build); how to
handle snapshot differences after a change is in
[process-testing.md](process-testing.md).

`node --test` runs everything under `test/` (`node:test`,
`node:assert/strict`). What the tests of a feature converter cover is described
in its `design-converter-<feature>.md`.

## 1. Snapshot test of `example/`

The snapshots are unchanged copies of the subfolders of `example/`, made when the
output was last confirmed to be correct. `test/example_test.js` deletes the
subfolders of `example/`, converts `example/` in place (the rules file
`alarms.rml` included) and compares the new output with the snapshots.

All output files are in subfolders of `example/`, and all of them are compared,
copied library files included.

| Snapshot | Content |
|---|---|
| `test/snapshots/example/` | An unchanged copy of every output file, in the same folder structure as `example/` |
| `test/snapshots/example-formats.txt` | The actual encoding, BOM and line ending of every output file |

- Snapshots keep the encoding and line endings of the output files;
  `.gitattributes` turns off line ending conversion for them.
- Both files are read into memory, decoded and given the same line endings, and
  then their text is compared. Changes of encoding, BOM and line endings are
  checked by `example-formats.txt`; a file with only ASCII characters is listed
  as `ascii`.
- The MD5 of the GCL file in the header of generated files is ignored, so editing
  only a comment in the configuration does not fail the test.
- Updating the snapshots replaces `test/snapshots/example/` with all subfolders of
  `example/`.
- Both the test and `pnpm dev` convert with `work_path` set to `.`, so their output
  is the same and contains no machine-specific paths.
- A snapshot without a matching output file also fails the test.
