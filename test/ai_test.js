import { match, ok, rejects, strictEqual } from "node:assert/strict";
import { suite, test } from 'node:test';
import { convert as gc } from 'gooplate';
import { gen_data } from '../src/gen_data.js';
import { context } from '../src/util.js';

context.silent = true;

/**
 * Build a CPU document plus an AI document with one item per entry.
 * @param {string[]} items flow-mapping keys of each item, e.g. '$overflow_SP: 105%'
 */
function make_yaml(items) {
    const list = items.map((extra, i) => {
        const keys = [`DB: [ai_${i}, DB${11 + i}]`, `input: [TIT${i}, PIW${512 + 2 * i}]`, `comment: TIT${i}`];
        if (extra) keys.push(extra);
        return `- {${keys.join(', ')}}`;
    });
    return `---
name: T-CPU
platform: step7
---
name: T-AI
list:
${list.join('\n')}
`;
}

async function render(items) {
    const list = await gen_data({ yaml: make_yaml(items) });
    const ai = list.find(item => item.feature === 'AI' && item.type === 'convert');
    ok(ai, 'AI convert item is missing');
    return gc(ai.tags, ai.template);
}

suite('AI overflow and underflow setpoints', () => {
    test('raw values are written as is', async () => {
        match(
            await render(['$overflow_SP: 28500, $underflow_SP: -800']),
            /\n {4}overflow_SP := 28500;\n {4}underflow_SP := -800;\n/,
        );
    });

    test('percentages are converted against the default raw range', async () => {
        match(
            await render(['$overflow_SP: 105%, $underflow_SP: \'-5 %\'']),
            /\n {4}overflow_SP := 29030;\n {4}underflow_SP := -1382;\n/,
        );
        match(
            await render(['$overflow_SP: 90%, $underflow_SP: 10.5%']),
            /\n {4}overflow_SP := 24883;\n {4}underflow_SP := 2903;\n/,
        );
    });

    test('percentages follow $zero_raw and $span_raw', async () => {
        match(
            await render(['$zero_raw: 5530, $overflow_SP: 105%, $underflow_SP: -5%']),
            /\n {4}zero_raw := 5530;\n {4}span_raw := 27648;\n {4}overflow_SP := 28754;\n {4}underflow_SP := 4424;\n/,
        );
        match(
            await render(['$zero_raw: 0, $span_raw: 10000, $overflow_SP: 110%, $underflow_SP: 0%']),
            /\n {4}overflow_SP := 11000;\n {4}underflow_SP := 0;\n/,
        );
        // Reverse raw range: 0% is zero_raw
        match(
            await render(['$zero_raw: 27648, $span_raw: 0, $overflow_SP: -5%, $underflow_SP: 105%']),
            /\n {4}overflow_SP := 29030;\n {4}underflow_SP := -1382;\n/,
        );
    });

    test('defaults are written when the keys are omitted', async () => {
        match(
            await render(['']),
            /\n {4}zero_raw := 0;\n {4}span_raw := 27648;\n {4}overflow_SP := 28000;\n {4}underflow_SP := -500;\n {4}zero := 0\.0;\n {4}span := 100\.0;\n/,
        );
    });
});

suite('AI checks', () => {
    test('setpoints must be integers or percentage strings', async () => {
        const items = ['$overflow_SP: 28000.5', '$overflow_SP: abc', '$underflow_SP: \'-5\'', '$overflow_SP: 5%%'];
        for (const item of items) {
            await rejects(
                render([item]),
                { name: 'SyntaxError', message: /AI \(TIT\d\) 的 \$(over|under)flow_SP .* 必须是整数原始值或百分比字符串/ },
                item,
            );
        }
    });

    test('a percentage beyond INT is an error', async () => {
        await rejects(render(['$overflow_SP: 200%']), /超出 INT 范围/);
    });

    test('setpoints must not reach the non-measurement markers', async () => {
        for (const item of [
            '$overflow_SP: 32767',
            '$underflow_SP: -32768',
            '$span_raw: 32767, $overflow_SP: 100%',
            '$span_raw: -32768, $overflow_SP: -1%, $underflow_SP: 100%',
        ]) {
            await rejects(
                render([item]),
                { name: 'SyntaxError', message: /原始值 .* 超出范围 -32767 ~ 32766/ },
                item,
            );
        }
        await render(['$overflow_SP: 32766, $underflow_SP: -32767']); // bounds are allowed
    });

    test('overflow must be above underflow, defaults included', async () => {
        for (const item of [
            '$overflow_SP: 10000, $underflow_SP: 20000',
            '$overflow_SP: 50%, $underflow_SP: 50%',
            '$underflow_SP: 28000', // equal to the default overflow
            '$overflow_SP: -500', // equal to the default underflow
        ]) {
            await rejects(
                render([item]),
                { name: 'SyntaxError', message: /上溢出值 .* 必须大于下溢出值/ },
                item,
            );
        }
    });

    test('zero_raw and span_raw must differ, defaults included', async () => {
        for (const item of ['$zero_raw: 5000, $span_raw: 5000', '$span_raw: 0', '$zero_raw: 27648']) {
            await rejects(
                render([item]),
                { name: 'SyntaxError', message: /zero_raw 与 span_raw 不能相等/ },
                item,
            );
        }
    });

    test('an item without DB and input is not parsed', async () => {
        const yaml = `---
name: T-CPU
---
name: T-AI
list:
- {comment: placeholder, $overflow_SP: 10, $underflow_SP: abc}
- DB: [ai_1, DB12]
`;
        const list = await gen_data({ yaml });
        ok(list.find(item => item.feature === 'AI' && item.type === 'convert'));
    });
});

async function convert_on(items, platform) {
    return gen_data({ yaml: make_yaml(items).replace('platform: step7', `platform: ${platform}`) });
}

async function render_on(items, platform) {
    const list = await convert_on(items, platform);
    const ai = list.find(item => item.feature === 'AI' && item.type === 'convert');
    ok(ai, 'AI convert item is missing');
    return gc(ai.tags, ai.template);
}

suite('AI instance DB', () => {
    test('limits, dead zone and FT time are written when defined', async () => {
        const scl = await render(['$zero: -10, $span: 90, $HH_limit: 80, $L_limit: 10, $dead_zone: 0.5, $FT_time: T#3s']);
        match(scl, /\nBEGIN\n {4}enable_HH := TRUE;\n {4}enable_H := FALSE;\n {4}enable_L := TRUE;\n {4}enable_LL := FALSE;\n/);
        match(
            scl,
            /\n {4}zero := -10\.0;\n {4}span := 90\.0;\n {4}HH_limit := 80\.0;\n {4}L_limit := 10\.0;\n {4}dead_zone := 0\.5;\n {4}FT_time := L#3000;\nEND_DATA_BLOCK\n/,
        );
    });

    test('an explicit $enable overrides the default from the limit', async () => {
        match(
            await render(['$H_limit: 50, $enable_H: false, $enable_LL: true']),
            /\n {4}enable_HH := FALSE;\n {4}enable_H := FALSE;\n {4}enable_L := FALSE;\n {4}enable_LL := TRUE;\n/,
        );
    });

    test('limits must be ordered', async () => {
        for (const item of ['$HH_limit: 1, $H_limit: 2', '$L_limit: 5, $H_limit: 4', '$LL_limit: 3, $L_limit: 2']) {
            await rejects(render([item]), /定义的限制值有错误/, item);
        }
    });

    test('portal DBs disable optimized access', async () => {
        match(await render_on([''], 'portal'), /\nDATA_BLOCK "ai_0"\n\{ S7_Optimized_Access := 'FALSE' \}\nAUTHOR : Goosy\n/);
    });
});

suite('AI loop', () => {
    test('step7 and pcs7 call through the FB name with input and enable parameters', async () => {
        const item = 'enable_HH: [EH, M0.0], enable_LL: \'"cfg".ll\'';
        for (const platform of ['step7', 'pcs7']) {
            match(
                await render_on([item], platform),
                /\n"AI_Proc"\."ai_0"\(AI := "TIT0", enable_HH := "EH", enable_LL := "cfg"\.ll\); \/\/ TIT0\n/,
                platform,
            );
        }
    });

    test('portal calls the instance DB without the FB name', async () => {
        const scl = await render_on([''], 'portal');
        match(scl, /\nFUNCTION "AI_Loop" : VOID\n\{ S7_Optimized_Access := 'TRUE' \}\n/);
        match(scl, /\n"ai_0"\(AI := "TIT0"\); \/\/ TIT0\n/);
    });

    test('items without DB or without input are not called', async () => {
        const yaml = `---
name: T-CPU
---
name: T-AI
list:
- {DB: [ai_0, DB11], comment: NOIN}
- {input: [TIT1, PIW514], comment: NODB}
- {comment: EMPTY}
`;
        const list = await gen_data({ yaml });
        const ai = list.find(item => item.feature === 'AI' && item.type === 'convert');
        const scl = gc(ai.tags, ai.template);
        match(scl, /\nDATA_BLOCK "ai_0"\n/);
        match(scl, /\nBEGIN\n\/\/ NOIN\n\/\/ NODB\n\/\/ EMPTY\nEND_FUNCTION/);
    });
});

suite('AI library', () => {
    test('the AI_Proc library is copied', async () => {
        for (const platform of ['step7', 'portal', 'pcs7']) {
            const list = await convert_on([''], platform);
            const copy = list.find(item => item.feature === 'AI' && item.type === 'copy');
            ok(copy, platform);
            strictEqual(copy.source, `AI_Proc/AI_Proc(${platform}).scl`);
            strictEqual(copy.distance, 'T/AI_Proc.scl');
        }
    });

    test('built-in symbols are AI_Proc FB512 and AI_Loop FC512', async () => {
        const list = await convert_on([''], 'step7');
        const symbols = list.find(item => item.feature === 'symbol').tags.list;
        const find = name => symbols.find(symbol => symbol.name === name);
        match(find('AI_Proc')?.address, /^FB\s+512\s*$/);
        match(find('AI_Loop')?.address, /^FC\s+512\s*$/);
    });
});
