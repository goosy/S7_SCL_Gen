import { doesNotMatch, match, ok, rejects, strictEqual } from "node:assert/strict";
import { suite, test } from 'node:test';
import { convert as gc } from 'gooplate';
import { gen_data } from '../src/gen_data.js';
import { context } from '../src/util.js';

context.silent = true;

/**
 * Build a CPU document (with a clock byte) plus a timer document.
 * @param {string[]} items flow-mapping keys of each item, e.g. 'enable: [EN, I0.0]'
 * @param {string} [platform='step7']
 */
function make_yaml(items, platform = 'step7') {
    const list = items.map((extra, i) => {
        const keys = [`DB: [tm_${i}, DB${11 + i}]`, `comment: T${i}`];
        if (extra) keys.push(extra);
        return `- {${keys.join(', ')}}`;
    });
    return `---
name: T-CPU
platform: ${platform}
symbols:
- [Clock_Byte, MB10]
---
name: T-timer
list:
${list.join('\n')}
`;
}

async function convert_items(items, platform) {
    return gen_data({ yaml: make_yaml(items, platform) });
}

async function render(items, platform) {
    const list = await convert_items(items, platform);
    const timer = list.find(item => item.feature === 'timer' && item.type === 'convert');
    ok(timer, 'timer convert item is missing');
    return gc(timer.tags, timer.template);
}

suite('timer output', () => {
    test('PPS defaults to Clock_1Hz', async () => {
        match(await render(['']), /\n"Timer_Proc"\."tm_0"\(\n {4}PPS := "Clock_1Hz"\);\n/);
    });

    test('enable and reset are passed only when configured', async () => {
        const scl = await render(['enable: [EN, I0.0], reset: [RS, I0.1], PPS: [P5, M1.0]']);
        match(scl, /\n"Timer_Proc"\."tm_0"\(\n {4}enable := "EN",\n {4}reset := "RS",\n {4}PPS := "P5"\);\n/);
    });

    test('instance DBs are generated only on portal', async () => {
        for (const platform of ['step7', 'pcs7']) {
            doesNotMatch(await render([''], platform), /DATA_BLOCK/, platform);
        }
        const scl = await render([''], 'portal');
        match(scl, /\nDATA_BLOCK "tm_0"\n\{ S7_Optimized_Access := 'FALSE' \}\nAUTHOR : Goosy\nFAMILY : GooLib\n"Timer_Proc"\nBEGIN\nEND_DATA_BLOCK\n/);
        match(scl, /\n"tm_0"\(\n {4}PPS := "Clock_1Hz"\);\n/);
        doesNotMatch(scl, /"Timer_Proc"\./);
    });

    test('the Timer_Proc library is copied', async () => {
        const sources = { step7: 'Timer_Proc.scl', pcs7: 'Timer_Proc.scl', portal: 'Timer_Proc(portal).scl' };
        for (const [platform, filename] of Object.entries(sources)) {
            const list = await convert_items([''], platform);
            const copy = list.find(item => item.feature === 'timer' && item.type === 'copy');
            ok(copy, platform);
            strictEqual(copy.source, `Timer_Proc/${filename}`);
            strictEqual(copy.distance, 'T/Timer_Proc.scl');
        }
    });

    test('built-in symbols are Timer_Proc FB520 and Timer_Loop FC520', async () => {
        const list = await convert_items(['']);
        const symbols = list.find(item => item.feature === 'symbol').tags.list;
        const find = name => symbols.find(symbol => symbol.name === name);
        match(find('Timer_Proc')?.address, /^FB\s+520\s*$/);
        match(find('Timer_Loop')?.address, /^FC\s+520\s*$/);
    });
});

suite('timer checks', () => {
    test('DB is required', async () => {
        const yaml = make_yaml(['']).replace(/DB: \[tm_0, DB11\], /, '');
        await rejects(gen_data({ yaml }), /timer转换必须有DB块/);
    });
});
