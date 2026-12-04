import { deepStrictEqual, doesNotMatch, match, ok, rejects } from "node:assert/strict";
import { suite, test } from 'node:test';
import { convert as gc } from 'gooplate';
import { gen_data } from '../src/gen_data.js';
import { context } from '../src/util.js';

context.silent = true;

/**
 * Build a CPU document plus an RP document with one item per entry.
 * @param {string} platform platform of the CPU document
 * @param {string[]} items extra flow-mapping keys of each item, e.g. 'output: [Y1, Q0.0]'
 * @param {string} [type='onDelay'] type of every item
 */
function make_yaml(platform, items, type = 'onDelay') {
    const list = items.map((extra, i) => {
        const keys = [`DB: [rp_${i}, DB${11 + i}]`, `type: ${type}`, `input: [X${i}, I0.${i}]`];
        if (extra) keys.push(extra);
        return `- {${keys.join(', ')}}`;
    });
    return `---
name: T-CPU
platform: ${platform}
---
name: T-RP
list:
${list.join('\n')}
`;
}

async function render(items, platform = 'step7', type) {
    const list = await gen_data({ yaml: make_yaml(platform, items, type) });
    const rp = list.find(item => item.feature === 'RP' && item.type === 'convert');
    ok(rp, 'RP convert item is missing');
    return gc(rp.tags, rp.template);
}

suite('RP output', () => {
    test('output is assigned from the instance Q after the call', async () => {
        match(
            await render(['output: [Y0, Q0.0]']),
            /"TON"\."rp_0"\(IN := "X0"\); \/\/ [^\n]*\n"Y0" := "rp_0"\.Q;\n/,
        );
        match(
            await render(['output: [Y0, Q0.0]'], 'portal'),
            /\n"rp_0"\(IN := "X0"\); \/\/ [^\n]*\n"Y0" := "rp_0"\.Q;\n/,
        );
    });

    test('no assignment without output', async () => {
        const scl = await render(['', 'output: [Y1, Q0.1]']);
        doesNotMatch(scl, /"rp_0"\.Q/);
        match(scl, /"Y1" := "rp_1"\.Q;/);
    });

    test('output accepts a symbol reference or a single variable', async () => {
        const scl = await render(['output: X1', 'output: \'"DB9".flag\'']);
        match(scl, /"X1" := "rp_0"\.Q;/);
        match(scl, /"DB9"\.flag := "rp_1"\.Q;/);
    });

    test('output must not be a constant or an expression', async () => {
        for (const output of ['TRUE', 'false', '1', '\'"a" AND "b"\'', '\'NOT "a"\'']) {
            await rejects(
                render([`output: ${output}`]),
                { name: 'SyntaxError', message: /output .* 必须是可赋值的 BOOL 变量/ },
                `output: ${output}`,
            );
        }
    });
});

suite('RP types', () => {
    test('each type selects its FB', async () => {
        const fbs = {
            onDelay: 'TON', offDelay: 'TOF', onPulse: 'TP',
            onDPulse: 'DP', changePulse: 'CP', changeDPulse: 'DP',
        };
        for (const [type, FB] of Object.entries(fbs)) {
            const scl = await render([''], 'step7', type);
            match(scl, new RegExp(String.raw`\nDATA_BLOCK "rp_0"\n\{ S7_m_c := 'true' \}\nAUTHOR:Goosy\nFAMILY:GooLib\n"${FB}"\n`), type);
            match(scl, new RegExp(String.raw`\n"${FB}"\."rp_0"\(IN := "X0"\);`), type);
        }
    });

    test('$time and IncludeFallingEdge go to the instance DB', async () => {
        match(await render(['']), /\nBEGIN\n {4}PT := TIME#0;[^\n]*\nEND_DATA_BLOCK/);
        match(
            await render(['$time: T#3s'], 'step7', 'changeDPulse'),
            /\nBEGIN\n {4}PT := TIME#3S;[^\n]*\n {4}IncludeFallingEdge := true;[^\n]*\nEND_DATA_BLOCK/,
        );
        match(await render([''], 'step7', 'onDPulse'), /\n {4}IncludeFallingEdge := false;/);
        doesNotMatch(await render([''], 'step7', 'changePulse'), /IncludeFallingEdge/);
    });

    test('portal DBs disable optimized access', async () => {
        match(await render([''], 'portal'), /\nDATA_BLOCK "rp_0"\n\{ S7_Optimized_Access := 'FALSE' \}\n/);
    });

    test('an unsupported type is an error', async () => {
        await rejects(render([''], 'step7', 'onEdge'), /的类型 "onEdge" 不支持/);
    });

    test('CP.scl and DP.scl are always copied', async () => {
        const list = await gen_data({ yaml: make_yaml('step7', ['']) });
        const copies = list.filter(item => item.feature === 'RP' && item.type === 'copy');
        deepStrictEqual(copies.map(item => [item.source, item.distance]), [
            ['RP_Trigger/CP.scl', 'T/CP.scl'],
            ['RP_Trigger/DP.scl', 'T/DP.scl'],
        ]);
    });
});

suite('RP feature names', () => {
    test('RP, RELAY and PULSE are accepted case-insensitively', async () => {
        for (const feature of ['RP', 'relay', 'RELAY', 'Pulse', 'PULSE']) {
            const yaml = make_yaml('step7', ['']).replace('name: T-RP', `CPU: T\nfeature: ${feature}`);
            const list = await gen_data({ yaml });
            ok(list.find(item => item.feature === 'RP' && item.type === 'convert'), feature);
        }
    });
});

suite('RP items', () => {
    test('the comment defaults to a recent-change note', async () => {
        const scl = await render(['']);
        match(scl, /\n\/\/ RP背景块: 信号近期有变化\nDATA_BLOCK "rp_0"\n/);
        match(scl, /\n"TON"\."rp_0"\(IN := "X0"\); \/\/ 信号近期有变化\n/);
    });

    test('pcs7 calls through the FB name and keeps S7_m_c', async () => {
        const scl = await render(['output: [Y0, Q0.0]'], 'pcs7');
        match(scl, /\nDATA_BLOCK "rp_0"\n\{ S7_m_c := 'true' \}\n/);
        match(scl, /\n"TON"\."rp_0"\(IN := "X0"\); \/\/ [^\n]*\n"Y0" := "rp_0"\.Q;\n/);
    });
});

suite('RP checks', () => {
    test('DB is required', async () => {
        const yaml = make_yaml('step7', ['']).replace(/DB: \[rp_0, DB11\], /, '');
        await rejects(gen_data({ yaml }), /缺少必填配置项 "DB"/);
    });

    test('a missing input is a located configuration error', async () => {
        const yaml = make_yaml('step7', ['']).replace(/, input: \[X0, I0\.0\]/, '');
        await rejects(gen_data({ yaml }), { name: 'SyntaxError', message: /缺少必填配置项 "input".*位置:/s });
    });

    test('a missing type is a located configuration error', async () => {
        const yaml = make_yaml('step7', ['']).replace(', type: onDelay', '');
        await rejects(gen_data({ yaml }), { name: 'SyntaxError', message: /缺少必填配置项 "type".*位置:/s });
    });
});
