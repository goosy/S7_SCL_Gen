import { match, ok, rejects, strictEqual } from "node:assert/strict";
import { suite, test } from 'node:test';
import { convert as gc } from 'gooplate';
import { gen_data } from '../src/gen_data.js';
import { context } from '../src/util.js';

context.silent = true;

/**
 * Build a CPU document plus a PI document with one module per entry.
 * @param {string[]} items flow-mapping keys of each module, e.g. 'module_addr: 512'
 * @param {string} [platform='step7']
 */
function make_yaml(items, platform = 'step7') {
    const list = items.map((extra, i) => {
        const keys = [`DB: [pi_${i}, DB${11 + i}]`, `count_DB: [cnt_${i}, DB${21 + i}]`, `comment: P${i}`];
        if (extra) keys.push(extra);
        return `- {${keys.join(', ')}}`;
    });
    return `---
name: T-CPU
platform: ${platform}
---
name: T-PI
list:
${list.join('\n')}
`;
}

async function convert_items(items, platform) {
    return gen_data({ yaml: make_yaml(items, platform) });
}

async function render(items, platform) {
    const list = await convert_items(items, platform);
    const pi = list.find(item => item.feature === 'PI' && item.type === 'convert');
    ok(pi, 'PI convert item is missing');
    return gc(pi.tags, pi.template);
}

function find_symbol(list, name) {
    return list.find(item => item.feature === 'symbol').tags.list.find(symbol => symbol.name === name);
}

suite('PI output', () => {
    test('the count DB holds the module and channel addresses', async () => {
        const scl = await render(['module_addr: 512', 'module: [FM1, IW528]']);
        match(
            scl,
            /\nDATA_BLOCK "cnt_0" "FM350-2"\nBEGIN\n {4}MOD_ADR := W#16#200;[^\n]*\n {4}CH_ADR := DW#16#1000;[^\n]*\nEND_DATA_BLOCK\n/,
        );
        match(scl, /\n {4}MOD_ADR := W#16#210;[^\n]*\n {4}CH_ADR := DW#16#1080;/);
    });

    test('PI_Loop calls each instance with its count DB number', async () => {
        const scl = await render(['module_addr: 512', 'module_addr: 528']);
        match(scl, /\n\/\/ 1\. FM350-2 P0\n"PI_Proc"\."pi_0"\(DB_NO := 21\);[^\n]*\n\/\/ 2\. FM350-2 P1\n"PI_Proc"\."pi_1"\(DB_NO := 22\);/);
    });

    test('module_addr creates a module address symbol', async () => {
        const list = await convert_items(['module_addr: 512']);
        match(find_symbol(list, 'PI1_addr')?.address, /^IW\s+512\s*$/);
    });

    test('the PI_Proc library is copied', async () => {
        const list = await convert_items(['module_addr: 512']);
        const copy = list.find(item => item.feature === 'PI' && item.type === 'copy');
        ok(copy);
        strictEqual(copy.source, 'PI_Proc/PI_Proc.scl');
        strictEqual(copy.distance, 'T/PI_Proc.scl');
    });

    test('built-in symbols are PI_Proc FB350, PI_Loop FC350 and FM350-2 UDT350', async () => {
        const list = await convert_items(['module_addr: 512']);
        match(find_symbol(list, 'PI_Proc')?.address, /^FB\s+350\s*$/);
        match(find_symbol(list, 'PI_Loop')?.address, /^FC\s+350\s*$/);
        match(find_symbol(list, 'FM350-2')?.address, /^UDT\s+350\s*$/);
    });

    test('only step7 is supported', async (t) => {
        // An unsupported platform is reported and skipped
        const error = t.mock.method(console, 'error', () => { });
        for (const platform of ['portal', 'pcs7']) {
            const list = await convert_items(['module_addr: 512'], platform);
            ok(!list.some(item => item.feature === 'PI'), platform);
        }
        strictEqual(error.mock.callCount(), 2);
    });
});

suite('PI checks', () => {
    test('only the FM350-2 model is supported', async () => {
        await rejects(render(['module_addr: 512, model: FM450']), /的类型 "FM450" 不支持/);
    });

    test('module or module_addr is required', async () => {
        await rejects(render(['']), /缺少必填配置项 "module" 或 "module_addr"/);
    });

    test('DB and count_DB are required', async () => {
        const no_db = make_yaml(['module_addr: 512']).replace(/DB: \[pi_0, DB11\], /, '');
        await rejects(gen_data({ yaml: no_db }), /缺少必填配置项 "DB"/);
        const no_count = make_yaml(['module_addr: 512']).replace(/count_DB: \[cnt_0, DB21\], /, '');
        await rejects(gen_data({ yaml: no_count }), /缺少必填配置项 "count_DB"/);
    });
});

suite('PI module address', () => {
    test('module must be a symbol, not an S7 expression', async () => {
        await rejects(render(["module: '\"cfg\".addr'"]), /未定义，且此处不允许非符号 S7 表达式/);
    });
});
