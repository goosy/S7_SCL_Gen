import { ok, strictEqual } from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, mock, suite, test } from 'node:test';
import iconv from 'iconv-lite';
import { convert } from '../src/index.js';
import { context } from '../src/util.js';

context.silent = true;

const SOURCE = '// 中文注释\n';

const yaml = `name: AS1-CPU
files:
- lib/plain.scl
- {filename: lib/gbk.scl, IE: gbk, OE: utf8, line_ending: LF}
- {filename: lib/utf8.scl, IE: utf8}
options:
  output_file: main_{{cpu_name}}.scl
includes: '// included'
---
name: AS1-timer
options:
  output_file: T_{{cpu_name}}.scl
list:
- {DB: [tm_0, DB11], comment: kept in the zyml} # dropped from the zyml
`;

suite('output files', () => {
    const { work_path } = context;
    let dir;
    const output = (...path) => readFile(join(dir, 'AS1', ...path));

    before(async () => {
        dir = await mkdtemp(join(tmpdir(), 's7scl-output-'));
        await mkdir(join(dir, 'lib'));
        await writeFile(join(dir, 'lib', 'plain.scl'), SOURCE);
        await writeFile(join(dir, 'lib', 'gbk.scl'), iconv.encode(SOURCE, 'gbk'));
        await writeFile(join(dir, 'lib', 'utf8.scl'), `\uFEFF${SOURCE}`);
        context.work_path = dir.replaceAll('\\', '/');
        context.output_zyml = true;
        // the zyml file names are printed even when silent
        mock.method(console, 'log', () => { });
        await convert({ yaml });
        mock.restoreAll();
    });

    after(async () => {
        context.work_path = work_path;
        context.output_zyml = false;
        await rm(dir, { recursive: true, force: true });
    });

    test('options.output_file names the generated file, with {{cpu_name}}', async () => {
        ok((await output('main_AS1.scl')).includes('// included'));
        ok((await output('T_AS1.scl')).includes('tm_0'));
    });

    test('a file without IE and OE is copied verbatim', async () => {
        ok((await output('plain.scl')).equals(Buffer.from(SOURCE)));
    });

    test('a file with IE is converted to OE and line_ending', async () => {
        strictEqual((await output('gbk.scl')).toString('utf8'), SOURCE);
    });

    test('OE and line_ending default to those of the CPU, the source BOM is dropped', async () => {
        ok((await output('utf8.scl')).equals(iconv.encode('// 中文注释\r\n', 'gbk')));
    });

    test('--output-zyml writes the configuration without comments', async () => {
        const zyml = (await output('AS1.zyml')).toString('utf8');
        ok(zyml.startsWith('# CPU AS1 configuration\n'));
        ok(zyml.includes('# feature: timer\n'));
        ok(zyml.includes('comment: kept in the zyml'));
        ok(!zyml.includes('dropped from the zyml'));
        ok(!zyml.includes('\r'));
    });
});
