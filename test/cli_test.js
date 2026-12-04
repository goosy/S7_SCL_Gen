import { strictEqual } from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, suite, test } from 'node:test';

const cli = join(import.meta.dirname, '..', 'src', 'cli.js');

suite('cli --rules', () => {
    let dir;

    before(async () => {
        dir = await mkdtemp(join(tmpdir(), 's7scl-cli-'));
        await writeFile(join(dir, 'gcl.yaml'), `---
name: T-CPU
---
name: T-timer
list:
- {DB: [tm_0, DB11], comment: T0}
`);
        await writeFile(join(dir, 'names.template'), '{{for item in list}}_\n{{item.DB.name}}\n{{endfor}}_\n');
        await writeFile(join(dir, 'names.rml'), `---
rules:
- pattern: {feature: timer, type: convert}
  actions:
  - {template: names.template, distance: names.txt, output_dir: out, line_ending: LF}
`);
    });

    after(() => rm(dir, { recursive: true, force: true }));

    function run(rules_file, cwd) {
        execFileSync(process.execPath, [cli, '--rules', rules_file, '--no-copy', '--silent'], { cwd, stdio: 'pipe' });
        return readFile(join(dir, 'out', 'names.txt'), 'utf8');
    }

    test('a relative path', async () => {
        strictEqual((await run('names.rml', dir)).trim(), 'tm_0');
        await rm(join(dir, 'out'), { recursive: true });
    });

    test('an absolute path, from another folder', async () => {
        strictEqual((await run(join(dir, 'names.rml'), import.meta.dirname)).trim(), 'tm_0');
        await rm(join(dir, 'out'), { recursive: true });
    });
});
