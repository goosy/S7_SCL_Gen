import { deepStrictEqual, doesNotMatch, match, ok, rejects, strictEqual } from "node:assert/strict";
import { suite, test } from 'node:test';
import { existsSync } from 'node:fs';
import { posix } from 'node:path';
import { convert as gc } from 'gooplate';
import { gen_data } from '../src/gen_data.js';
import { context } from '../src/util.js';

context.silent = true;

const MODBUS = 'unit_ID: 1, func_code: 3, address: 16, length: 2';
const FC16 = "unit_ID: 2, func_code: 16, address: 0, length: 2, extra_data: '00 01 00 02'";

/**
 * Build a CPU document plus an SC document with one module per entry.
 * Each poll gets `recv_DB: R1` and a `recv_start`; the send DB `S1` is DB30.
 * @param {{keys?: string, polls: string[]}[]} modules extra module keys and the
 *   extra flow-mapping keys of each poll, e.g. 'mode: custom'
 */
function make_yaml(modules) {
    let recv_start = 0;
    const list = modules.map(({ keys = '', polls }, i) => {
        const poll_lines = polls.map(extra => {
            const poll = `  - {recv_DB: R1, recv_start: ${recv_start}, ${extra}}`;
            recv_start += 10;
            return poll;
        });
        return [
            `- DB: [sc_${i}, DB${11 + i}]`,
            `  module_addr: ${288 + i * 16}`,
            `  comment: M${i}`,
            ...(keys ? keys.split(', ').map(key => `  ${key}`) : []),
            '  polls:',
            ...poll_lines,
        ].join('\n');
    });
    return `---
name: T-CPU
---
name: T-SC
symbols:
- [R1, DB20]
- [S1, DB30]
list:
${list.join('\n')}
`;
}

async function convert_items(modules) {
    return gen_data({ yaml: make_yaml(modules) });
}

async function render(modules) {
    const list = await convert_items(modules);
    const sc = list.find(item => item.feature === 'SC' && item.type === 'convert');
    ok(sc, 'SC convert item is missing');
    return gc(sc.tags, sc.template);
}

suite('SC feature names', () => {
    test('SC, MB and modbusRTU are accepted case-insensitively', async () => {
        for (const feature of ['SC', 'sc', 'MB', 'modbusRTU', 'ModbusRTU']) {
            const yaml = make_yaml([{ polls: [MODBUS] }]).replace('name: T-SC', `CPU: T\nfeature: ${feature}`);
            const list = await gen_data({ yaml });
            ok(list.find(item => item.feature === 'SC' && item.type === 'convert'), feature);
        }
    });
});

suite('SC polls DB', () => {
    test('a Modbus poll builds its request telegram', async () => {
        const scl = await render([{ polls: [MODBUS] }]);
        match(scl, /\n {4}sc_0 : ARRAY \[0 \.\. 0\] OF STRUCT/);
        match(scl, /\n {4}p0_data : STRUCT\n {8}send_bytes {5}: INT := 8;[^\n]*\n {8}unit_ID {8}: BYTE ;/);
        match(
            scl,
            /\n {4}sc_0\[0\]\.continuous := TRUE;\n {4}sc_0\[0\]\.periodicity := FALSE;\n {4}sc_0\[0\]\.custom_trigger := FALSE;\n {4}sc_0\[0\]\.is_modbus := TRUE;\n {4}sc_0\[0\]\.send_DB := 880;\n {4}sc_0\[0\]\.send_start := 16;\n {4}sc_0\[0\]\.recv_DB := 20;\n {4}sc_0\[0\]\.recv_start := 0;\n {4}\/\/ send data\n {4}p0_data\.send_bytes := 8;\n {4}p0_data\.unit_ID := B#16#1;\n {4}p0_data\.func_code := B#16#3;\n {4}p0_data\.address := W#16#10;\n {4}p0_data\.data := W#16#2;\n/,
        );
    });

    test('send_data is sent as is and is not Modbus', async () => {
        const scl = await render([{ polls: ["send_data: '01 02 03'"] }]);
        match(scl, /\n {4}p0_data : STRUCT\n {8}send_bytes {5}: INT := 3;[^\n]*\n {8}send_data : ARRAY {2}\[0 \.\. 2\] OF BYTE;/);
        match(scl, /\n {4}sc_0\[0\]\.is_modbus := FALSE;\n/);
        match(scl, /\n {4}p0_data\.send_bytes := 3;\n {4}p0_data\.send_data\[0\] := B#16#01;[^\n]*\n {4}p0_data\.send_data\[1\] := B#16#02;/);
    });

    test('an external send block takes no telegram but keeps its number', async () => {
        const scl = await render([{ polls: ['send_DB: S1, send_start: 4', MODBUS] }]);
        match(scl, /\n {4}\/\/ sc_0 poll0 的发送数据在其它块上，不在这里定义\n {4}p1_data : STRUCT\n/);
        match(scl, /\n {4}sc_0\[0\]\.send_DB := 30;\n {4}sc_0\[0\]\.send_start := 4;\n/);
        doesNotMatch(scl, /p0_data/);
    });

    test('telegrams start after the poll arrays at even addresses', async () => {
        // 3 polls * 16 bytes = 48; a Modbus telegram takes 8 + 2 bytes, 3 raw bytes take 3 + 2 + 1
        const scl = await render([
            { polls: [MODBUS, "send_data: '01 02 03'"] },
            { polls: [MODBUS] },
        ]);
        const starts = [...scl.matchAll(/\.send_start := (\d+);/g)].map(m => Number(m[1]));
        deepStrictEqual(starts, [48, 58, 64]);
    });

    test('mode, enable and timeout set the poll flags', async () => {
        const scl = await render([{
            polls: [
                `${MODBUS}, mode: periodicity, timeout: 500, enable: false`,
                `${MODBUS}, mode: custom`,
            ],
        }]);
        match(scl, /\n {4}sc_0\[0\]\.enable := FALSE;\n {4}sc_0\[0\]\.continuous := FALSE;\n {4}sc_0\[0\]\.periodicity := TRUE;\n {4}sc_0\[0\]\.custom_trigger := FALSE;\n {4}sc_0\[0\]\.timeout := 500;\n/);
        match(scl, /\n {4}sc_0\[1\]\.continuous := FALSE;\n {4}sc_0\[1\]\.periodicity := FALSE;\n/);
    });

    test('custom_trigger sets the initial trigger', async () => {
        const scl = await render([{ polls: [`${MODBUS}, mode: custom, custom_trigger: true`] }]);
        match(scl, /\n {4}sc_0\[0\]\.custom_trigger := TRUE;\n/);
    });
});

suite('SC function codes 15/16', () => {
    test('extra_data is declared after the request', async () => {
        const scl = await render([{ polls: [FC16] }]);
        match(scl, /\n {8}extra_data_length : BYTE;[^\n]*\n {8}extra_data : ARRAY {2}\[0 \.\. 3\] OF BYTE;/);
        match(scl, /\n {4}p0_data\.extra_data_length := B#16#4;\n/);
    });

    test('send_bytes counts extra_data', async () => {
        const scl = await render([{ polls: [FC16] }]);
        match(scl, /\n {4}p0_data\.send_bytes := 13;\n/);
    });

    test('later telegrams follow an extra_data telegram', async () => {
        // 2 polls * 16 bytes = 32; 13 bytes + 2 + 1 padding
        const scl = await render([{ polls: [FC16, MODBUS] }]);
        const starts = [...scl.matchAll(/\.send_start := (\d+);/g)].map(m => Number(m[1]));
        deepStrictEqual(starts, [32, 48]);
    });

    test('extra_data bytes are written as byte literals', async () => {
        const scl = await render([{ polls: [FC16] }]);
        match(scl, /\n {4}p0_data\.extra_data\[0\] := B#16#00;\n {4}p0_data\.extra_data\[1\] := B#16#01;\n/);
    });
});

suite('SC loop', () => {
    test('each module calls its model FB with the module address', async () => {
        const scl = await render([
            { polls: [MODBUS] },
            { keys: 'model: CP340, try_times: 3, retry_times: 2', polls: [MODBUS] },
        ]);
        match(scl, /\n\/\/ 1\. CP341 M0\n"CP341_Poll"\."sc_0"\(\n {4}module_addr := 288,\n {4}DATA {8}:= "SC_polls_DB"\.sc_0\);\n/);
        match(scl, /\n\/\/ 2\. CP340 M1\n"CP340_Poll"\."sc_1"\(\n {4}try_times := 3,\n {4}retry_times := 2,\n {4}module_addr := 304,\n {4}DATA {8}:= "SC_polls_DB"\.sc_1\);\n/);
    });

    test('extra_code FB calls the FB instance of the receive DB', async () => {
        const yaml = make_yaml([{ polls: [`${MODBUS}, extra_code: FB`] }])
            .replace('- [R1, DB20]', '- [R1, DB20, Parse]\n- [Parse, FB5]');
        const list = await gen_data({ yaml });
        const sc = list.find(item => item.feature === 'SC' && item.type === 'convert');
        match(gc(sc.tags, sc.template), /\n {4}DATA {8}:= "SC_polls_DB"\.sc_0\);\n"Parse"\."R1"\(\);/);
    });
});

suite('SC library', () => {
    test('CRC16 is always copied, the poll FBs only for used models', async () => {
        const copies = async modules => (await convert_items(modules))
            .filter(item => item.feature === 'SC' && item.type === 'copy')
            .map(item => {
                ok(existsSync(posix.join(item.input_dir, item.source)), item.source);
                return item.source;
            });
        deepStrictEqual(await copies([{ polls: [MODBUS] }]), ['CP_Poll/CRC16.awl', 'CP_Poll/CP341_Poll(step7).scl']);
        deepStrictEqual(
            await copies([{ keys: 'model: CP340', polls: [MODBUS] }]),
            ['CP_Poll/CRC16.awl', 'CP_Poll/CP340_Poll(step7).scl'],
        );
    });

    test('pcs7 copies its own poll FBs', async () => {
        const yaml = make_yaml([{ polls: [MODBUS] }, { keys: 'model: CP340', polls: [MODBUS] }])
            .replace('name: T-CPU', 'name: T-CPU\nplatform: pcs7');
        const list = await gen_data({ yaml });
        ok(list.some(item => item.feature === 'SC' && item.type === 'convert'));
        const copies = list.filter(item => item.feature === 'SC' && item.type === 'copy');
        for (const item of copies) ok(existsSync(posix.join(item.input_dir, item.source)), item.source);
        deepStrictEqual(
            copies.map(item => [item.source, item.distance]),
            [
                ['CP_Poll/CRC16.awl', 'T/CRC16.awl'],
                ['CP_Poll/CP340_Poll(pcs7).scl', 'T/CP340_Poll.scl'],
                ['CP_Poll/CP341_Poll(pcs7).scl', 'T/CP341_Poll.scl'],
            ],
        );
    });

    test('pcs7 generates the same SC_Loop as step7', async () => {
        const modules = [{ polls: [MODBUS, FC16] }, { keys: 'model: CP340', polls: ["send_data: '01 02'"] }];
        const yaml = make_yaml(modules).replace('name: T-CPU', 'name: T-CPU\nplatform: pcs7');
        const sc = (await gen_data({ yaml })).find(item => item.feature === 'SC' && item.type === 'convert');
        ok(sc, 'SC convert item is missing');
        const without_MD5 = scl => scl.replace(/^\/\/ 摘要: .*$/m, '');
        strictEqual(without_MD5(gc(sc.tags, sc.template)), without_MD5(await render(modules)));
    });

    test('module_addr creates a module address symbol', async () => {
        const list = await convert_items([{ polls: [MODBUS] }]);
        const symbols = list.find(item => item.feature === 'symbol').tags.list;
        const find = name => symbols.find(symbol => symbol.name === name);
        match(find('CP1_addr')?.address, /^IW\s+288\s*$/);
        match(find('SC_polls_DB')?.address, /^DB\s+880\s*$/);
        match(find('CRC16')?.address, /^FC\s+464\s*$/);
        strictEqual(find('sc_0')?.type, 'CP341_Poll');
    });
});

suite('SC checks', () => {
    test('only CP340 and CP341 are supported', async () => {
        await rejects(render([{ keys: 'model: CP441', polls: [MODBUS] }]), /的类型 "CP441" 不支持/);
    });

    test('a poll needs exactly one of send_DB, send_data and unit_ID', async () => {
        await rejects(render([{ polls: ['func_code: 3'] }]), /必须提供且只提供一个/);
        await rejects(render([{ polls: [`send_DB: S1, send_start: 0, ${MODBUS}`] }]), /只能存在1个/);
        await rejects(render([{ polls: [`send_data: '01 02', ${MODBUS}`] }]), /只能存在1个/);
    });
});

suite('SC module keys', () => {
    test('module takes a module address symbol instead of module_addr', async () => {
        const yaml = make_yaml([{ polls: [MODBUS] }]).replace('  module_addr: 288', '  module: [CPM, IW320]');
        const list = await gen_data({ yaml });
        const sc = list.find(item => item.feature === 'SC' && item.type === 'convert');
        match(gc(sc.tags, sc.template), /\n {4}module_addr := 320,\n/);
    });

    test('module or module_addr is required', async () => {
        const yaml = make_yaml([{ polls: [MODBUS] }]).replace('  module_addr: 288\n', '');
        await rejects(gen_data({ yaml }), /缺少必填配置项 "module" 或 "module_addr"/);
    });

    test('DB is required', async () => {
        const yaml = make_yaml([{ polls: [MODBUS] }]).replace('- DB: [sc_0, DB11]\n  module_addr', '- module_addr');
        await rejects(gen_data({ yaml }), /缺少必填配置项 "DB"/);
    });

    test('module DB names must be unique', async () => {
        const yaml = make_yaml([{ polls: [MODBUS] }, { polls: [MODBUS] }]).replace('- DB: [sc_1, DB12]', '- DB: sc_0');
        await rejects(gen_data({ yaml }), /DB name "sc_0" is not unique/);
    });

    test('module DB names must be identifiers', async () => {
        const yaml = make_yaml([{ polls: [MODBUS] }]).replace('sc_0', 'sc-0');
        await rejects(gen_data({ yaml }), /DB name "sc-0" is a invalid identifier/);
    });

    test('polls must be a sequence', async () => {
        const yaml = make_yaml([{ polls: [MODBUS] }]).replace(/  polls:\n.*$/m, '  polls: {recv_DB: R1}');
        await rejects(gen_data({ yaml }), /配置项"polls"必须为数组/);
    });

    test('portal is not supported', async (t) => {
        // An unsupported platform is reported and skipped
        const error = t.mock.method(console, 'error', () => { });
        const yaml = make_yaml([{ polls: [MODBUS] }]).replace('name: T-CPU', 'name: T-CPU\nplatform: portal');
        const list = await gen_data({ yaml });
        ok(!list.some(item => item.feature === 'SC'));
        strictEqual(error.mock.callCount(), 1);
    });
});

suite('SC poll keys', () => {
    test('started_addr and data are aliases of address and length', async () => {
        const scl = await render([{ polls: ['unit_ID: 1, func_code: 6, started_addr: 32, data: 7'] }]);
        match(scl, /\n {4}p0_data\.address := W#16#20;\n {4}p0_data\.data := W#16#7;\n/);
    });

    test('is_modbus can mark send_data as a Modbus telegram', async () => {
        const scl = await render([{ polls: ["send_data: '01 03 00 00 00 01', is_modbus: true"] }]);
        match(scl, /\n {4}sc_0\[0\]\.is_modbus := TRUE;\n/);
    });

    test('required poll keys', async () => {
        const cases = [
            [`recv_DB: R1, ${MODBUS}`, /缺少必填配置项 "recv_start"/, true],
            ['send_DB: S1', /缺少必填配置项 "send_start"/],
            ['unit_ID: 1, address: 0, length: 2', /缺少必填配置项 "func_code"/],
            ['unit_ID: 1, func_code: 3, length: 2', /缺少必填配置项 "started_addr" 或 "address"/],
            ['unit_ID: 1, func_code: 3, address: 0', /缺少必填配置项 "data" 或 "length"/],
            ['unit_ID: 1, func_code: 15, address: 0, length: 2', /缺少必填配置项 "extra_data"/],
            [`${MODBUS}, is_modbus: false`, /is_modbus 只能为真/],
        ];
        for (const [poll, message, no_recv_start] of cases) {
            let yaml = make_yaml([{ polls: [poll] }]);
            if (no_recv_start) yaml = yaml.replace('{recv_DB: R1, recv_start: 0, ', '{');
            await rejects(gen_data({ yaml }), message, poll);
        }
    });

    test('recv_DB is required', async () => {
        const yaml = make_yaml([{ polls: [MODBUS] }]).replace('recv_DB: R1, ', '');
        await rejects(
            gen_data({ yaml }),
            { name: 'SyntaxError', message: /缺少必填配置项 "recv_DB".*位置:/s },
        );
    });

    test('extra_code is written after the module call', async () => {
        const scl = await render([{ polls: [`${MODBUS}, extra_code: '"x" := 1;'`] }]);
        match(scl, /\n {4}DATA {8}:= "SC_polls_DB"\.sc_0\);\n"x" := 1;\n/);
    });

    test('extra_code FB calls the FB instances of the send and receive DBs', async () => {
        const yaml = make_yaml([{ polls: ['send_DB: S1, send_start: 0, extra_code: FB'] }])
            .replace('- [R1, DB20]', '- [R1, DB20, Parse, recv parser]\n- [Parse, FB5]')
            .replace('- [S1, DB30]', '- [S1, DB30, Build]\n- [Build, FB6]');
        const list = await gen_data({ yaml });
        const sc = list.find(item => item.feature === 'SC' && item.type === 'convert');
        match(gc(sc.tags, sc.template), /\n {4}DATA {8}:= "SC_polls_DB"\.sc_0\);\n"Build"\."S1"\(\);\n"Parse"\."R1"\(\); \/\/ recv parser\n/);
    });

    test('an FB instance must not be called twice by extra_code', async () => {
        const yaml = make_yaml([{ polls: [`${MODBUS}, extra_code: FB`, `${MODBUS}, extra_code: FB`] }])
            .replace('- [R1, DB20]', '- [R1, DB20, Parse]\n- [Parse, FB5]');
        await rejects(gen_data({ yaml }), /"Parse"\."R1" is called repeatedly/);
    });
});
