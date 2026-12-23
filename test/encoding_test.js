/* eslint-disable no-undef */
import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { readFile, rm } from 'node:fs/promises';
import { posix } from 'node:path';
import { mock, suite, test } from 'node:test';
import { convert } from '../src/index.js';
import { match_all } from '../src/rules/index.js';
import { context, write_file } from '../src/util.js';

process.chdir(import.meta.dirname);
context.work_path = process.cwd().replaceAll('\\', '/');
context.silent = true;
context.no_convert = true;
context.no_copy = true;

const yaml = `
name: S7CPU-CPU
platform: step7
files:
- test.yaml
- {filename: test.yaml, line_ending: LF}
- {filename: test.yaml, IE: gbk}
- {filename: test.yaml, OE: utf8}
- {filename: test.yaml, IE: utf8, line_ending: CRLF}
---
name: TPCPU-CPU
platform: portal
files:
- {filename: test.yaml, IE: gbk}
- missing/no_such_file.scl
---
name: OECPU-CPU
platform: portal
options:
  OE: gbk
  line_ending: CRLF
---
name: OECPU-timer
list:
- {DB: [T1, DB+], PV: 1000}
`;

const warnings = [];
mock.method(console, 'error', (msg) => warnings.push(msg));
const list = await convert({ yaml, filename: 'encoding.yaml' });
mock.restoreAll();

function copies_of(cpu_name) {
    return match_all(list, { type: 'copy', cpu_name, source: 'test.yaml' });
}

suite('output encoding', () => {
    test('CPU.OE defaults by platform', () => {
        const [s7_symbol] = match_all(list, { type: 'convert', cpu_name: 'S7CPU', feature: 'symbol' });
        strictEqual(s7_symbol.OE, 'gbk');
        const [tp_symbol] = match_all(list, { type: 'convert', cpu_name: 'TPCPU', feature: 'symbol' });
        strictEqual(tp_symbol.OE, 'utf8bom');
    });

    test('options.OE overrides the platform default', () => {
        const [symbol] = match_all(list, { type: 'convert', cpu_name: 'OECPU', feature: 'symbol' });
        strictEqual(symbol.OE, 'gbk');
        const [loop] = match_all(list, { type: 'convert', cpu_name: 'OECPU', feature: 'timer' });
        strictEqual(loop.OE, 'gbk');
        const [lib] = match_all(list, { type: 'copy', cpu_name: 'OECPU', feature: 'timer' });
        strictEqual(lib.IE, 'utf8');
        strictEqual(lib.OE, 'gbk');
    });

    test('files entries without IE and OE are copied verbatim', () => {
        const [plain, with_le] = copies_of('S7CPU');
        strictEqual(plain.IE, null);
        strictEqual(with_le.IE, null);
    });

    test('files entries with IE or OE are converted', () => {
        const [, , ie_only, oe_only] = copies_of('S7CPU');
        deepStrictEqual([ie_only.IE, ie_only.OE], ['gbk', 'gbk']);
        deepStrictEqual([oe_only.IE, oe_only.OE], ['utf8', 'utf8']);
        const [tp_ie_only] = copies_of('TPCPU');
        deepStrictEqual([tp_ie_only.IE, tp_ie_only.OE], ['gbk', 'utf8bom']);
    });

    test('ignored line_ending emits a warning', () => {
        const hits = warnings.filter(msg => /line_ending/.test(msg));
        strictEqual(hits.length, 1);
        ok(hits[0].includes('test.yaml'));
    });
});

suite('files source', () => {
    test('an entry matching no source file emits a warning', () => {
        const hits = warnings.filter(msg => /no source file/.test(msg));
        strictEqual(hits.length, 1);
        ok(hits[0].includes('missing/no_such_file.scl'));
    });
});

suite('output line ending', () => {
    test('CPU.line_ending defaults to CRLF on every platform', () => {
        for (const cpu_name of ['S7CPU', 'TPCPU']) {
            const [symbol] = match_all(list, { type: 'convert', cpu_name, feature: 'symbol' });
            strictEqual(symbol.line_ending, 'CRLF');
        }
        const [, , ie_only] = copies_of('S7CPU');
        strictEqual(ie_only.line_ending, 'CRLF');
    });

    test('options.line_ending overrides the default', () => {
        for (const feature of ['symbol', 'timer']) {
            const [item] = match_all(list, { type: 'convert', cpu_name: 'OECPU', feature });
            strictEqual(item.line_ending, 'CRLF');
        }
        const [lib] = match_all(list, { type: 'copy', cpu_name: 'OECPU', feature: 'timer' });
        strictEqual(lib.line_ending, 'CRLF');
    });

    test('files entry line_ending takes precedence', () => {
        const [, , , , own] = copies_of('S7CPU');
        strictEqual(own.line_ending, 'CRLF');
    });
});

suite('write_file encoding', () => {
    const dir = posix.join(context.work_path, 'dist_encoding');
    const content = 'A中';

    test('utf8bom and utf8-bom prepend a BOM', async () => {
        for (const encoding of ['utf8bom', 'utf8-bom']) {
            const filename = posix.join(dir, `${encoding}.txt`);
            await write_file(filename, content, { encoding, line_ending: 'LF' });
            const buff = await readFile(filename);
            deepStrictEqual([...buff], [0xEF, 0xBB, 0xBF, 0x41, 0xE4, 0xB8, 0xAD]);
        }
    });

    test('defaults to utf8 without BOM', async () => {
        const filename = posix.join(dir, 'default.txt');
        await write_file(filename, content, { line_ending: 'LF' });
        const buff = await readFile(filename);
        deepStrictEqual([...buff], [0x41, 0xE4, 0xB8, 0xAD]);
    });

    test('line ending defaults to CRLF', async () => {
        const filename = posix.join(dir, 'line_ending.txt');
        await write_file(filename, 'a\r\nb\n');
        strictEqual((await readFile(filename)).toString('latin1'), 'a\r\nb\r\n');
        await write_file(filename, 'a\r\nb\n', { line_ending: 'LF' });
        strictEqual((await readFile(filename)).toString('latin1'), 'a\nb\n');
        await rm(dir, { recursive: true, force: true });
    });
});
