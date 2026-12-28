import { match, ok, strictEqual } from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, beforeEach, suite, test } from 'node:test';
import pkg from '../package.json' with { type: 'json' };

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

suite('cli', () => {
    const version = `v${pkg.version}`;
    let dir;

    before(async () => {
        dir = await mkdtemp(join(tmpdir(), 's7scl-cli-'));
        await mkdir(join(dir, 'conf'));
        await writeFile(join(dir, 'conf', 'lib.scl'), '// lib\n');
        await writeFile(join(dir, 'conf', 'gcl.yaml'), `name: T-CPU
files: [lib.scl]
---
name: T-timer
list:
- {DB: [tm_0, DB11], comment: T0}
`);
    });

    after(() => rm(dir, { recursive: true, force: true }));
    beforeEach(() => rm(join(dir, 'conf', 'T'), { recursive: true, force: true }));

    function run(...args) {
        const { status, stdout, stderr } = spawnSync(process.execPath, [cli, ...args], { cwd: dir, encoding: 'utf8' });
        return { status, stdout, stderr };
    }
    const outputs = (name) => existsSync(join(dir, 'conf', 'T', name));

    test('the version options', () => {
        for (const option of ['--version', '-v', '-V']) {
            strictEqual(run(option).stdout.trim(), version);
        }
    });

    test('help, by option, by subcommand and for an unknown one', () => {
        for (const arg of ['--help', '-H', 'help', 'unknown']) {
            match(run(arg).stdout, /^usage:/);
        }
    });

    test('convert and conv take a path', () => {
        for (const cmd of ['convert', 'conv']) {
            const { status, stdout } = run(cmd, 'conf');
            strictEqual(status, 0);
            match(stdout, /All GCL files have been converted/);
            ok(outputs('Timer_Loop.scl'));
            ok(outputs('lib.scl'));
            ok(!outputs('T.zyml'));
        }
    });

    test('the silent options', () => {
        for (const option of ['--silent', '-s', '-S']) {
            strictEqual(run('conv', 'conf', option).stdout, '');
        }
    });

    test('--output-zyml', () => {
        strictEqual(run('conv', 'conf', '--output-zyml').status, 0);
        ok(outputs('T.zyml'));
    });

    test('--no-convert', () => {
        strictEqual(run('conv', 'conf', '--no-convert').status, 0);
        ok(outputs('lib.scl'));
        ok(!outputs('Timer_Loop.scl'));
    });

    test('--no-copy', () => {
        strictEqual(run('conv', 'conf', '--no-copy').status, 0);
        ok(outputs('Timer_Loop.scl'));
        ok(!outputs('lib.scl'));
    });

    test('gcl, init and template create a configuration folder', () => {
        for (const [cmd, folder] of [['gcl', undefined], ['init', 'Init'], ['template', 'Tpl']]) {
            const { status } = run(cmd, ...folder ? [folder] : []);
            strictEqual(status, 0);
            for (const file of ['CPU.yml', 'README.md', 'README.zh-cn.md']) {
                ok(existsSync(join(dir, folder ?? 'GCL', file)), `${cmd}: ${file}`);
            }
        }
    });

    test('gcl prints the folder it created', () => {
        const { stdout } = run('gcl', 'Shown');
        ok(stdout.includes(`folder ${join(dir, 'Shown').replaceAll('\\', '/')}.`), stdout);
    });
});

suite('cli stops on errors that end the process', () => {
    const CASES = {
        'a duplicated configuration': [2, 'is duplicated', 'name: T-timer\nlist: []\n---\nname: T-timer\nlist: []\n'],
        'an undefined symbol type': [10, 'is required, but not defined', 'name: T-CPU\nsymbols:\n- [a, DB1, FB_none]\n'],
        'an incompatible symbol type': [10, 'type incompatible', 'name: T-CPU\nsymbols:\n- [a, MW0, BOOL]\n'],
    };
    let dir;

    before(async () => {
        dir = await mkdtemp(join(tmpdir(), 's7scl-cli-'));
    });

    after(() => rm(dir, { recursive: true, force: true }));

    for (const [name, [code, message, yaml]] of Object.entries(CASES)) {
        test(name, async () => {
            await writeFile(join(dir, 'gcl.yaml'), yaml);
            const { status, stderr } = spawnSync(process.execPath, [cli, '--silent'], { cwd: dir, encoding: 'utf8' });
            strictEqual(status, code, stderr);
            ok(stderr.includes(message), stderr);
        });
    }
});
