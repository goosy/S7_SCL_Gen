import { doesNotMatch, match, ok, strictEqual } from "node:assert/strict";
import { suite, test } from 'node:test';
import { convert as gc } from 'gooplate';
import { gen_data } from '../src/gen_data.js';
import { context } from '../src/util.js';

context.silent = true;

const IO_KEYS = [
    'AI: [POS, IW100]', 'CP: [CP1, I0.0]', 'OP: [OP1, I0.1]', 'error: [ER1, I0.2]', 'remote: [RM1, I0.3]',
    'close_action: [CA, Q0.0]', 'open_action: [OA, Q0.1]', 'stop_action: [SA, Q0.2]', 'control_action: [KA, Q0.3]',
].join(', ');

/**
 * Build a CPU document plus a valve document with one item per entry.
 * @param {string[]} items flow-mapping keys of each item, e.g. 'AI: [POS, IW100]'
 * @param {string} [platform='step7']
 */
function make_yaml(items, platform = 'step7') {
    const list = items.map((extra, i) => {
        const keys = [`DB: [va_${i}, DB${11 + i}]`, `comment: V${i}`];
        if (extra) keys.push(extra);
        return `- {${keys.join(', ')}}`;
    });
    return `---
name: T-CPU
platform: ${platform}
---
name: T-valve
list:
${list.join('\n')}
`;
}

async function convert_items(items, platform) {
    return gen_data({ yaml: make_yaml(items, platform) });
}

async function render(items, platform) {
    const list = await convert_items(items, platform);
    const valve = list.find(item => item.feature === 'valve' && item.type === 'convert');
    ok(valve, 'valve convert item is missing');
    return gc(valve.tags, valve.template);
}

suite('valve instance DB', () => {
    test('without configuration AI, remote and the unwired limit switches are initialized', async () => {
        match(
            await render(['']),
            /\nDATA_BLOCK "va_0"\nAUTHOR : Goosy\nFAMILY : GooLib\n"Valve_Proc"\nBEGIN\n {4}AI := W#16#8000;\n {4}remote := TRUE;\n {4}CP_wired := FALSE;\n {4}OP_wired := FALSE;\nEND_DATA_BLOCK\n/,
        );
    });

    test('a configured limit switch keeps the wired default', async () => {
        match(await render(['CP: [CP1, I0.0]']), /\n {4}remote := TRUE;\n {4}OP_wired := FALSE;\nEND_DATA_BLOCK\n/);
        match(await render(['OP: [OP1, I0.1]']), /\n {4}remote := TRUE;\n {4}CP_wired := FALSE;\nEND_DATA_BLOCK\n/);
    });

    test('static parameters are written when defined', async () => {
        const params = '$zero_raw: 100, $span_raw: 27000, $overflow_SP: 28000, $underflow_SP: -500, '
            + '$FT_zone: 2.5, $action_time: T#30s, $signal_time: T#1s, remote: [RM1, I0.3], '
            + 'CP: [CP1, I0.0], OP: [OP1, I0.1]';
        match(
            await render([params]),
            /\nBEGIN\n {4}zero_raw := 100;\n {4}span_raw := 27000;\n {4}overflow_SP := 28000;\n {4}underflow_SP := -500;\n {4}AI := W#16#8000;\n {4}FT_zone := 2\.5;\n {4}action_time := L#30000;\n {4}signal_time := L#1000;\nEND_DATA_BLOCK\n/,
        );
    });

    test('portal DBs disable optimized access', async () => {
        match(await render([''], 'portal'), /\nDATA_BLOCK "va_0"\n\{ S7_Optimized_Access := 'FALSE' \}\n/);
    });
});

suite('valve loop', () => {
    test('step7 passes inputs and assigns outputs after the call', async () => {
        const scl = await render([IO_KEYS]);
        match(scl, /\nCONST\n {4}S7_ZERO := 0;\n/);
        match(scl, /\n {4}S7_AI_MAX_WORD := W#16#7FFF;\nEND_CONST\n/);
        match(
            scl,
            /\n"Valve_Proc"\."va_0"\(\n {4}AI := "POS",\n {4}CP := "CP1",\n {4}OP := "OP1",\n {4}error := "ER1",\n {4}remote := "RM1"\);\n"CA" := "va_0"\.close_action;\n"OA" := "va_0"\.open_action;\n"SA" := "va_0"\.stop_action;\n"KA" := "va_0"\.control_action;\n/,
        );
    });

    test('portal passes inputs and outputs in one call', async () => {
        const scl = await render([IO_KEYS], 'portal');
        match(scl, /\nVAR CONSTANT\n {4}S7_ZERO : Int := 0;\n/);
        match(scl, /\n {4}S7_AI_MAX_WORD : Word := WORD#16#7FFF;\nEND_VAR\n/);
        match(
            scl,
            /\n"va_0"\(\n {4}AI := "POS",\n {4}CP := "CP1",\n {4}OP := "OP1",\n {4}error := "ER1",\n {4}remote := "RM1",\n {4}close_action => "CA",\n {4}open_action => "OA",\n {4}stop_action => "SA",\n {4}control_action => "KA"\);\n/,
        );
        doesNotMatch(scl, /"Valve_Proc"\./);
    });

    test('a missing AI passes the AI minimum word', async () => {
        match(await render(['']), /\n"Valve_Proc"\."va_0"\(\n {4}AI := S7_AI_MIN_WORD\);\n/);
        match(await render([''], 'portal'), /\n"va_0"\(\n {4}AI := #S7_AI_MIN_WORD\);\n/);
    });
});

suite('valve library', () => {
    test('the Valve_Proc library is copied', async () => {
        for (const platform of ['step7', 'portal', 'pcs7']) {
            const list = await convert_items([''], platform);
            const copy = list.find(item => item.feature === 'valve' && item.type === 'copy');
            ok(copy, platform);
            strictEqual(copy.source, `Valve_Proc/Valve_Proc(${platform}).scl`);
            strictEqual(copy.distance, 'T/Valve_Proc.scl');
        }
    });

    test('built-in symbols are Valve_Proc FB513 and Valve_Loop FC513', async () => {
        const list = await convert_items(['']);
        const symbols = list.find(item => item.feature === 'symbol').tags.list;
        const find = name => symbols.find(symbol => symbol.name === name);
        match(find('Valve_Proc')?.address, /^FB\s+513\s*$/);
        match(find('Valve_Loop')?.address, /^FC\s+513\s*$/);
    });
});

suite('valve items', () => {
    test('pcs7 calls like step7', async () => {
        match(
            await render([IO_KEYS], 'pcs7'),
            /\n"Valve_Proc"\."va_0"\(\n {4}AI := "POS",\n {4}CP := "CP1",\n {4}OP := "OP1",\n {4}error := "ER1",\n {4}remote := "RM1"\);\n"CA" := "va_0"\.close_action;\n/,
        );
    });

    test('an item without DB emits only its comment', async () => {
        const yaml = make_yaml(['', '']).replace(/DB: \[va_0, DB11\], /, '');
        const list = await gen_data({ yaml });
        const valve = list.find(item => item.feature === 'valve' && item.type === 'convert');
        const scl = gc(valve.tags, valve.template);
        match(scl, /\n\/\/ V0\n\n\/\/ V1\n"Valve_Proc"\."va_1"\(/);
        doesNotMatch(scl, /va_0/);
    });
});
