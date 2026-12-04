import { match, ok, rejects, strictEqual } from "node:assert/strict";
import { suite, test } from 'node:test';
import { convert as gc } from 'gooplate';
import { gen_data } from '../src/gen_data.js';
import { context } from '../src/util.js';

context.silent = true;

/**
 * Build a CPU document.
 * @param {string} extra extra top-level lines of the CPU document
 * @param {string} [platform='step7']
 */
function make_yaml(extra, platform = 'step7') {
    return `---
name: T-CPU
platform: ${platform}
${extra}
`;
}

const BLOCKS = `symbols:
- [Main, OB1]
- [Work, FC10]
list:
- {block: Main, title: Cycle, code: 'Work();'}
- {block: Work, title: Ignored, code: '"a" := TRUE;'}`;

async function cpu_items(extra, platform) {
    const list = await gen_data({ yaml: make_yaml(extra, platform) });
    return list.filter(item => item.feature === 'CPU');
}

async function render(extra, platform) {
    const [cpu] = await cpu_items(extra, platform);
    ok(cpu, 'CPU convert item is missing');
    return gc(cpu.tags, cpu.template);
}

async function symbol_table(extra) {
    const list = await gen_data({ yaml: make_yaml(extra) });
    const symbol = list.find(item => item.feature === 'symbol');
    return { text: gc(symbol.tags, symbol.template), list: symbol.tags.list };
}

suite('CPU blocks', () => {
    test('OB and FC blocks are written with their code', async () => {
        const scl = await render(BLOCKS);
        match(scl, /\nORGANIZATION_BLOCK "Main"\nTITLE = "Cycle"\nBEGIN\nWork\(\);\nEND_ORGANIZATION_BLOCK\n/);
        match(scl, /\nFUNCTION "Work" : VOID\nBEGIN\n"a" := TRUE;\nEND_FUNCTION\n/);
    });

    test('portal OBs use optimized access', async () => {
        match(await render(BLOCKS, 'portal'), /\nTITLE = "Cycle"\n\{ S7_Optimized_Access := 'TRUE' \}\nBEGIN\n/);
    });

    test('CPU.scl is generated only with includes or blocks', async () => {
        strictEqual((await cpu_items('')).length, 0);
        strictEqual((await cpu_items('includes: "// head"')).length, 1);
    });

    test('options.output_dir is rendered with the CPU tags', async () => {
        const [cpu] = await cpu_items(`options:\n  output_dir: 'out/{{cpu_name}}-{{platform}}'\n${BLOCKS}`, 'portal');
        strictEqual(cpu.distance, 'out/T-portal/CPU.scl');
    });
});

suite('CPU symbols', () => {
    test('Clock_Byte derives the clock bit symbols', async () => {
        const { list } = await symbol_table('symbols:\n- [Clock_Byte, MB10]');
        const find = name => list.find(symbol => symbol.name === name);
        match(find('Clock_10Hz')?.address, /^M\s+10\.0\s*$/);
        match(find('Clock_1Hz')?.address, /^M\s+10\.5\s*$/);
        match(find('Clock_0.5Hz')?.address, /^M\s+10\.7\s*$/);
        strictEqual(find('Clock_Byte')?.comment, 'clock memory');
    });

    test('GET/PUT are FB14/FB15 on S7-300 and SFB14/SFB15 on S7-400', async () => {
        const symbols = 'symbols:\n- [get_db, DB5, GET]\n- [put_db, DB6, PUT]';
        let { text } = await symbol_table(`device: CPU315T-3_PN/DP\n${symbols}`);
        match(text, /get_db +DB +5 +FB +14 /);
        match(text, /put_db +DB +6 +FB +15 /);
        ({ text } = await symbol_table(`device: CPU416-3_PN/DP\n${symbols}`));
        match(text, /get_db +DB +5 +SFB +14 /);
        match(text, /put_db +DB +6 +SFB +15 /);
    });
});

suite('CPU checks', () => {
    test('Clock_Byte must be a memory byte', async () => {
        await rejects(render('symbols:\n- [Clock_Byte, IB10]'), /符号 Clock_Byte 的地址 "IB10" 无效/);
    });

    test('a block is required and must be an OB or FC', async () => {
        await rejects(render("list:\n- {code: ''}"), /缺少必填配置项 "block"/);
        await rejects(render("symbols:\n- [Data, DB10]\nlist:\n- {block: Data, code: ''}"), /block必须是一个 OB 或 FC 符号/);
    });
});

suite('CPU defaults', () => {
    test('without device GET/PUT are the S7-300 FB14/FB15', async () => {
        const { text } = await symbol_table('symbols:\n- [get_db, DB5, GET]\n- [put_db, DB6, PUT]');
        match(text, /get_db +DB +5 +FB +14 /);
        match(text, /put_db +DB +6 +FB +15 /);
    });

    test('options.output_dir can use the device tag', async () => {
        const [cpu] = await cpu_items(`device: CPU410-5H\noptions:\n  output_dir: '{{device}}'\n${BLOCKS}`);
        strictEqual(cpu.distance, 'CPU410-5H/CPU.scl');
    });
});
