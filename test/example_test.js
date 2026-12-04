/**
 * Convert example/ and compare its subfolders, i.e. every file written,
 * copied ones included, with the copies in test/snapshots/example/.
 * See doc/process-testing.md before updating the snapshots.
 */
import { deepStrictEqual, strictEqual } from 'node:assert/strict';
import { isAscii, isUtf8 } from 'node:buffer';
import { cp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { suite, test } from 'node:test';
import { globby } from 'globby';
import { context, convert, get_rules } from '../src/index.js';

const example_dir = join(import.meta.dirname, '..', 'example');
const snapshot_dir = join(import.meta.dirname, 'snapshots', 'example');
const formats_file = join(import.meta.dirname, 'snapshots', 'example-formats.txt');

/** Decode a file in memory, so that files can be compared whatever their format is */
async function read_text(path) {
    const bytes = await readFile(path);
    const bom = bytes.subarray(0, 3).equals(Buffer.from([0xEF, 0xBB, 0xBF]));
    const encoding = isAscii(bytes) ? 'ascii' : isUtf8(bytes) ? 'utf8' : 'gbk';
    const text = new TextDecoder(encoding).decode(bytes);
    const line_ending = /(?<!\r)\n/.test(text) ? 'LF' : 'CRLF';
    return {
        format: `${encoding}${bom ? ' BOM' : ''} ${line_ending}`,
        // The MD5 of the GCL file changes even when only a comment was edited
        content: text.replaceAll('\r\n', '\n').replace(/[0-9a-f]{32}/g, '<MD5>'),
    };
}

// The sources are all at the top level of example/, the output is in subfolders
const list_folders = () => globby('*', { cwd: example_dir, onlyDirectories: true });
for (const folder of await list_folders()) await rm(join(example_dir, folder), { recursive: true });

// A relative work_path keeps the generated text free of machine-specific paths
process.chdir(example_dir);
Object.assign(context, { silent: true, work_path: '.' });
await convert();
for (const { rules, attributes } of await get_rules('alarms.rml')) {
    await convert({ rules, attributes });
}

if (process.execArgv.includes('--test-update-snapshots')) {
    await rm(snapshot_dir, { recursive: true, force: true });
    for (const folder of await list_folders()) {
        await cp(join(example_dir, folder), join(snapshot_dir, folder), { recursive: true });
    }
}

const outputs = (await globby('*/**', { cwd: example_dir })).sort();

suite('example/ output', () => {
    for (const file of outputs) {
        test(file, async () => {
            const output = await read_text(join(example_dir, file));
            const snapshot = await read_text(join(snapshot_dir, file));
            strictEqual(output.content, snapshot.content);
        });
    }

    test('encodings and line endings', async t => {
        let formats = '';
        for (const file of outputs) formats += `${file}: ${(await read_text(join(example_dir, file))).format}\n`;
        t.assert.fileSnapshot(formats, formats_file, { serializers: [text => text] });
    });

    test('every snapshot has an output file', async () => {
        const snapshots = await globby('**', { cwd: snapshot_dir });
        deepStrictEqual(snapshots.sort(), outputs);
    });
});
