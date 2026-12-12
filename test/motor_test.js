import { doesNotMatch, match, ok, strictEqual } from "node:assert/strict";
import { suite, test } from 'node:test';
import { convert as gc } from 'gooplate';
import { gen_data } from '../src/gen_data.js';
import { context } from '../src/util.js';

context.silent = true;

const ALL_KEYS = [
    'remote: [RMT, I0.1]', 'enable: [EN, I0.2]', 'run: [RUN, I0.3]', 'error: [ERR, I0.4]',
    'run_action: [RC, Q0.0]', 'start_action: [SC, Q0.1]', 'stop_action: [STC, Q0.2]', 'estop_action: [EC, Q0.3]',
].join(', ');

/**
 * Build a CPU document plus a motor document with one item per entry.
 * @param {string[]} items flow-mapping keys of each item, e.g. 'run: [RUN, I0.0]'
 * @param {string} [platform='step7']
 */
function make_yaml(items, platform = 'step7') {
    const list = items.map((extra, i) => {
        const keys = [`DB: [mo_${i}, DB${11 + i}]`, `comment: M${i}`];
        if (extra) keys.push(extra);
        return `- {${keys.join(', ')}}`;
    });
    return `---
name: T-CPU
platform: ${platform}
---
name: T-motor
list:
${list.join('\n')}
`;
}

async function convert_items(items, platform) {
    return gen_data({ yaml: make_yaml(items, platform) });
}

async function render(items, platform) {
    const list = await convert_items(items, platform);
    const motor = list.find(item => item.feature === 'motor' && item.type === 'convert');
    ok(motor, 'motor convert item is missing');
    return gc(motor.tags, motor.template);
}

suite('motor output', () => {
    test('an unconfigured run and static parameters go to the instance DB', async () => {
        match(
            await render(['$over_time: T#5s']),
            /\nDATA_BLOCK "mo_0"\nAUTHOR : Goosy\nFAMILY : GooLib\n"Motor_Proc"\nBEGIN\n {4}run_wired := FALSE;\n {4}over_time := L#5000;\nEND_DATA_BLOCK\n/,
        );
    });

    test('a configured run leaves run_wired at its default', async () => {
        match(
            await render(['run: [RUN, I0.3]']),
            /\nDATA_BLOCK "mo_0"\nAUTHOR : Goosy\nFAMILY : GooLib\n"Motor_Proc"\nBEGIN\nEND_DATA_BLOCK\n/,
        );
    });

    test('step7 passes inputs and assigns outputs after the call', async () => {
        const scl = await render([ALL_KEYS]);
        match(
            scl,
            /\n"Motor_Proc"\."mo_0"\(\n {4}remote {7}:= "RMT",\n {4}enable_run {3}:= "EN",\n {4}run {10}:= "RUN",\n {4}error {8}:= "ERR"\);\n"RC" := "mo_0"\.run_coil;\n"SC" := "mo_0"\.start_coil;\n"STC" := "mo_0"\.stop_coil;\n"EC" := "mo_0"\.E_stop_coil;\n/,
        );
    });

    test('portal passes inputs and outputs in one call', async () => {
        const scl = await render([ALL_KEYS], 'portal');
        match(scl, /\nDATA_BLOCK "mo_0"\n\{ S7_Optimized_Access := 'FALSE' \}\n/);
        match(
            scl,
            /\n"mo_0"\(\n {4}remote {7}:= "RMT",\n {4}enable_run {3}:= "EN",\n {4}run {10}:= "RUN",\n {4}error {8}:= "ERR",\n {4}run_coil {5}=> "RC",\n {4}start_coil {3}=> "SC",\n {4}stop_coil {4}=> "STC",\n {4}E_stop_coil {2}=> "EC"\);\n/,
        );
        doesNotMatch(scl, /"Motor_Proc"\./);
        doesNotMatch(scl, /:= "mo_0"\./);
    });

    test('a single parameter stays on the call line', async () => {
        match(await render(['run: [RUN, I0.0]']), /\n"Motor_Proc"\."mo_0"\(run := "RUN"\);\n/);
        match(await render(['start_action: [SC, Q0.1]'], 'portal'), /\n"mo_0"\(start_coil => "SC"\);\n/);
        match(await render(['start_action: [SC, Q0.1]']), /\n"Motor_Proc"\."mo_0"\(\);\n"SC" := "mo_0"\.start_coil;\n/);
    });

    test('an item without DB emits only its comment', async () => {
        const yaml = make_yaml(['']).replace(/DB: \[mo_0, DB11\], /, '');
        const list = await gen_data({ yaml });
        const motor = list.find(item => item.feature === 'motor' && item.type === 'convert');
        const scl = gc(motor.tags, motor.template);
        match(scl, /\nBEGIN\n\/\/ M0\n\nEND_FUNCTION/);
        doesNotMatch(scl, /DATA_BLOCK/);
    });

    test('the Motor_Proc library is copied', async () => {
        for (const platform of ['step7', 'portal', 'pcs7']) {
            const list = await convert_items([''], platform);
            const copy = list.find(item => item.feature === 'motor' && item.type === 'copy');
            ok(copy, platform);
            strictEqual(copy.source, `Motor_Proc/Motor_Proc(${platform}).scl`);
            strictEqual(copy.distance, 'T/Motor_Proc.scl');
        }
    });

    test('pcs7 calls like step7', async () => {
        const call = scl => scl.slice(scl.indexOf('FUNCTION "Motor_Loop"'));
        const scl = call(await render([ALL_KEYS], 'pcs7'));
        match(scl, /\n"Motor_Proc"\."mo_0"\(/);
        strictEqual(scl, call(await render([ALL_KEYS])));
    });

    test('built-in symbols are Motor_Proc FB514 and Motor_Loop FC514', async () => {
        const list = await convert_items(['']);
        const symbols = list.find(item => item.feature === 'symbol').tags.list;
        const find = name => symbols.find(symbol => symbol.name === name);
        match(find('Motor_Proc')?.address, /^FB\s+514\s*$/);
        match(find('Motor_Loop')?.address, /^FC\s+514\s*$/);
    });
});
