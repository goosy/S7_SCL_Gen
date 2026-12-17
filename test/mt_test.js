import { deepStrictEqual, match, ok, rejects, strictEqual } from "node:assert/strict";
import { suite, test } from 'node:test';
import { existsSync } from 'node:fs';
import { posix } from 'node:path';
import { convert as gc } from 'gooplate';
import { gen_data } from '../src/gen_data.js';
import { context } from '../src/util.js';

context.silent = true;

const POLLS = '[{recv_DB: R1, recv_start: 0, unit_ID: 1, func_code: 3, address: 0, length: 2}]';

/**
 * Build a CPU document plus an MT document with one connection per entry.
 * @param {string|null} cpu_device device of the CPU document, null to omit it
 * @param {string[]} conns extra flow-mapping keys of each connection, e.g. 'xslot: 4'
 * @param {string} [polls] flow sequence of the polls of each connection
 */
function make_yaml(cpu_device, conns, polls = POLLS) {
    const device_line = cpu_device ? `device: ${cpu_device}` : '';
    const list = conns.map((extra, i) => {
        const keys = [`DB: [conn_${i}, DB${11 + i}]`, `host: 10.0.0.${i + 1}`, 'port: 502'];
        if (extra) keys.push(extra);
        keys.push(`polls: ${polls}`);
        return `- {${keys.join(', ')}}`;
    });
    return `---
name: T-CPU
${device_line}
---
name: T-MT
symbols:
- [R1, DB20]
- [S1, DB30]
list:
${list.join('\n')}
`;
}

async function device_ids(cpu_device, conns) {
    const items = await gen_data({ yaml: make_yaml(cpu_device, conns) });
    const mt = items.find(item => item.feature === 'MT' && item.type === 'convert');
    ok(mt, 'MT convert item is missing');
    return mt.tags.list.map(conn => conn.local_device_id);
}

suite('MT local_device_id', () => {
    test('models without rack or slot', async () => {
        deepStrictEqual(await device_ids('IM151-8_PN/DP', ['']), ['B#16#01']);
        deepStrictEqual(await device_ids('CPU315T-3_PN/DP', ['']), ['B#16#03']);
        deepStrictEqual(await device_ids('CPU416-3_PN/DP', ['']), ['B#16#05']);
    });

    test('CPU document without device falls back to CPU31x-2_PN/DP', async () => {
        deepStrictEqual(await device_ids(null, ['']), ['B#16#02']);
    });

    test('multi-IF models accept an omitted xslot', async () => {
        deepStrictEqual(
            await device_ids('CPU317-2_PN/DP', ['', 'xslot: 2', 'xslot: 4']),
            ['B#16#02', 'B#16#02', 'B#16#04'],
        );
        deepStrictEqual(
            await device_ids('CPU319-3_PN/DP', ['', 'xslot: 3', 'xslot: 4']),
            ['B#16#03', 'B#16#03', 'B#16#04'],
        );
    });

    test('redundant models combine rack and xslot', async () => {
        deepStrictEqual(
            await device_ids('CPU410-5H', [
                '', 'rack: 0', 'rack: 1', 'xslot: 8',
                'rack: 0, xslot: 8', 'rack: 1, xslot: 5', 'rack: 1, xslot: 8',
            ]),
            ['B#16#05', 'B#16#05', 'B#16#15', 'B#16#08', 'B#16#08', 'B#16#15', 'B#16#18'],
        );
        deepStrictEqual(
            await device_ids('CPU414-5H_PN/DP', ['rack: 1', 'rack: 1, xslot: 5']),
            ['B#16#15', 'B#16#15'],
        );
    });

    test('legacy key XSlot is an alias of xslot', async () => {
        deepStrictEqual(await device_ids('CPU317-2_PN/DP', ['XSlot: 4']), ['B#16#04']);
    });

    test('connection device overrides CPU device', async () => {
        deepStrictEqual(
            await device_ids('CPU317-2_PN/DP', ['device: CPU410-5H, rack: 1, xslot: 8', '']),
            ['B#16#18', 'B#16#02'],
        );
    });

    test('local_device_id overrides device, rack and xslot', async () => {
        deepStrictEqual(
            await device_ids('CPU317-2_PN/DP', ['local_device_id: B#16#0F, device: unknown, rack: 9']),
            ['B#16#0F'],
        );
    });

    test('rack or xslot the model does not take is an error', async () => {
        await rejects(
            device_ids('CPU317-2_PN/DP', ['rack: 0']),
            { name: 'SyntaxError', message: /"CPU317-2_PN\/DP R0"/ },
        );
        await rejects(
            device_ids('IM151-8_PN/DP', ['xslot: 2']),
            { name: 'SyntaxError', message: /"IM151-8_PN\/DP X2"/ },
        );
        await rejects(
            device_ids('CPU410-5H', ['rack: 2']),
            { name: 'SyntaxError', message: /"CPU410-5H R2"/ },
        );
    });

    test('unknown device is an error', async () => {
        await rejects(
            device_ids('CPU317-2_PN/DP', ['device: CPU999']),
            { name: 'SyntaxError', message: /"CPU999"/ },
        );
    });

    test('local_device_id must be an SCL byte literal', async () => {
        await rejects(
            gen_data({ yaml: make_yaml('CPU317-2_PN/DP', ['local_device_id: 0x0F']) }),
            { name: 'SyntaxError', message: /"local_device_id: 15"/ },
        );
    });
});

async function render(conns, polls) {
    const items = await gen_data({ yaml: make_yaml(null, conns, polls) });
    const mt = items.find(item => item.feature === 'MT' && item.type === 'convert');
    ok(mt, 'MT convert item is missing');
    return gc(mt.tags, mt.template);
}

const MODBUS = 'recv_DB: R1, recv_start: 0, unit_ID: 1, func_code: 3, address: 16, length: 2';
const FC16 = "recv_DB: R1, recv_start: 20, unit_ID: 2, func_code: 16, address: 0, length: 2, extra_data: '00 01 00 02'";
const EXTERNAL = 'recv_DB: R1, recv_start: 10, send_DB: S1, send_start: 4';

suite('MT connection DB', () => {
    test('TCON parameters hold the ID, IP address and port', async () => {
        const scl = await render(['ID: 5, $interval_time: T#2s']);
        match(scl, /\nDATA_BLOCK "conn_0" "MT_Poll"/);
        match(scl, /\n {4}TCON_Parameters\.id := W#16#0005;/);
        match(scl, /\n {4}TCON_Parameters\.rem_staddr\[1\] := B#16#0A;[^\n]*\n {4}TCON_Parameters\.rem_staddr\[2\] := B#16#00;/);
        match(scl, /\n {4}TCON_Parameters\.rem_staddr\[4\] := B#16#01;/);
        match(scl, /\n {4}TCON_Parameters\.rem_tsap_id\[1\] := B#16#01;[^\n]*\n {4}TCON_Parameters\.rem_tsap_id\[2\] := B#16#F6;/);
        match(scl, /\n {4}interval_time := L#2000;\nEND_DATA_BLOCK\n/);
    });

    test('connection IDs are assigned from 16 when not given', async () => {
        const scl = await render(['', '']);
        const ids = [...scl.matchAll(/TCON_Parameters\.id := W#16#(\w+);/g)].map(m => m[1]);
        deepStrictEqual(ids, ['0010', '0011']);
    });

    test('connection IDs and host ports must be unique', async () => {
        await rejects(render(['ID: 5', 'ID: 5']), /存在重复的地址: 5/);
        const same_host = make_yaml(null, ['', '']).replace('host: 10.0.0.2', 'host: 10.0.0.1');
        await rejects(gen_data({ yaml: same_host }), /存在重复的地址: 502/);
    });

    test('host must be an IP address', async () => {
        const yaml = make_yaml(null, ['']).replace('host: 10.0.0.1', 'host: 10.0.0.256');
        await rejects(gen_data({ yaml }), /IP地址越界/);
    });
});

suite('MT polls DB', () => {
    test('a Modbus poll builds its MBAP request', async () => {
        const scl = await render([''], `[{${MODBUS}}]`);
        match(
            scl,
            /\n {4}conn_0\[0\]\.periodicity := TRUE;\n {4}conn_0\[0\]\.try_times := 10;\n {4}conn_0\[0\]\.send_DB := 881;\n {4}conn_0\[0\]\.send_start := 16;\n {4}conn_0\[0\]\.recv_DB := 20;\n {4}conn_0\[0\]\.recv_start := 0;\n {4}\/\/ send data\n {4}p0_data\.MBAP_protocol := W#16#0;\n {4}p0_data\.MBAP_length := W#16#6;\n {4}p0_data\.unit_ID := B#16#1;\n {4}p0_data\.func_code := B#16#3;\n {4}p0_data\.address := W#16#10;\n {4}p0_data\.data := W#16#2;\n/,
        );
    });

    test('function codes 15/16 append extra_data', async () => {
        const scl = await render([''], `[{${FC16}}]`);
        match(scl, /\n {8}extra_data : ARRAY {2}\[0 \.\. 3\] OF BYTE;/);
        match(scl, /\n {4}p0_data\.MBAP_length := W#16#B;\n/);
        match(scl, /\n {4}p0_data\.extra_data\[0\] := B#16#00;\n {4}p0_data\.extra_data\[1\] := B#16#01;\n/);
    });

    test('custom_trigger, enable and try_times set the poll flags', async () => {
        const scl = await render([''], `[{${MODBUS}, custom_trigger: true, enable: false, try_times: 3}]`);
        match(scl, /\n {4}conn_0\[0\]\.enable := FALSE;\n {4}conn_0\[0\]\.periodicity := FALSE;\n {4}conn_0\[0\]\.custom_trigger := TRUE;\n {4}conn_0\[0\]\.try_times := 3;\n/);
    });

    test('telegrams start after the poll arrays at even addresses', async () => {
        // 4 polls * 16 bytes = 64; MBAP header 6 + 6, then 6 + 11 + 1 padding
        const scl = await render([''], `[{${MODBUS}}, {${EXTERNAL}}, {${FC16}}, {${MODBUS}}]`);
        const starts = [...scl.matchAll(/\.send_start := (\d+);/g)].map(m => Number(m[1]));
        deepStrictEqual(starts, [64, 4, 76, 94]);
        match(scl, /\n {4}conn_0\[1\]\.send_DB := 30;\n/);
        match(scl, /\n {4}p2_data : STRUCT\n/);
    });
});

suite('MT loop', () => {
    test('each connection is called with its poll array', async () => {
        const scl = await render([`interval_time: '"cfg".interval'`]);
        match(scl, /\n"MT_Poll"\."conn_0" \(\n {4}interval_time := "cfg"\.interval,\n {4}data := "MT_polls_DB"\.conn_0\);\n/);
    });

    test('the MT_Poll library is copied', async () => {
        const items = await gen_data({ yaml: make_yaml(null, ['']) });
        const copy = items.find(item => item.feature === 'MT' && item.type === 'copy');
        ok(copy);
        deepStrictEqual([copy.source, copy.distance], ['MT_Poll/MT_Poll(step7).scl', 'T/MT_Poll.scl']);
        ok(existsSync(posix.join(copy.input_dir, copy.source)), copy.source);
    });

    test('pcs7 copies its own MT_Poll library', async () => {
        const yaml = make_yaml(null, ['']).replace('name: T-CPU', 'name: T-CPU\nplatform: pcs7');
        const items = await gen_data({ yaml });
        ok(items.some(item => item.feature === 'MT' && item.type === 'convert'));
        const copy = items.find(item => item.feature === 'MT' && item.type === 'copy');
        deepStrictEqual([copy.source, copy.distance], ['MT_Poll/MT_Poll(pcs7).scl', 'T/MT_Poll.scl']);
        ok(existsSync(posix.join(copy.input_dir, copy.source)), copy.source);
    });

    test('pcs7 generates the same MT_Loop as step7', async () => {
        const conns = ['', `interval_time: '"cfg".interval'`];
        const polls = `[{${MODBUS}}, {${FC16}}]`;
        const yaml = make_yaml(null, conns, polls).replace('name: T-CPU', 'name: T-CPU\nplatform: pcs7');
        const mt = (await gen_data({ yaml })).find(item => item.feature === 'MT' && item.type === 'convert');
        ok(mt, 'MT convert item is missing');
        const without_MD5 = scl => scl.replace(/^\/\/ 摘要: .*$/m, '');
        strictEqual(without_MD5(gc(mt.tags, mt.template)), without_MD5(await render(conns, polls)));
    });
});

suite('MT feature names', () => {
    test('MT and modbusTCP are accepted case-insensitively', async () => {
        for (const feature of ['MT', 'mt', 'modbusTCP', 'ModbusTCP']) {
            const yaml = make_yaml(null, ['']).replace('name: T-MT', `CPU: T\nfeature: ${feature}`);
            const items = await gen_data({ yaml });
            ok(items.find(item => item.feature === 'MT' && item.type === 'convert'), feature);
        }
    });

    test('portal is not supported', async (t) => {
        // An unsupported platform is reported and skipped
        const error = t.mock.method(console, 'error', () => { });
        const yaml = make_yaml(null, ['']).replace('name: T-CPU', 'name: T-CPU\nplatform: portal');
        const items = await gen_data({ yaml });
        ok(!items.some(item => item.feature === 'MT'));
        strictEqual(error.mock.callCount(), 1);
    });

    test('built-in symbols are MT_Poll FB344, MT_Loop FC344 and MT_polls_DB DB881', async () => {
        const items = await gen_data({ yaml: make_yaml(null, ['']) });
        const symbols = items.find(item => item.feature === 'symbol').tags.list;
        const find = name => symbols.find(symbol => symbol.name === name);
        match(find('MT_Poll')?.address, /^FB\s+344\s*$/);
        match(find('MT_Loop')?.address, /^FC\s+344\s*$/);
        match(find('MT_polls_DB')?.address, /^DB\s+881\s*$/);
    });
});

suite('MT connection keys', () => {
    test('host accepts a 4-element sequence', async () => {
        const yaml = make_yaml(null, ['']).replace('host: 10.0.0.1', 'host: [192, 168, 0, 10]');
        const items = await gen_data({ yaml });
        const mt = items.find(item => item.feature === 'MT' && item.type === 'convert');
        const text = gc(mt.tags, mt.template);
        match(text, /\n {4}TCON_Parameters\.rem_staddr\[1\] := B#16#C0;[^\n]*\n {4}TCON_Parameters\.rem_staddr\[2\] := B#16#A8;/);
        match(text, /\n {4}TCON_Parameters\.rem_staddr\[4\] := B#16#0A;/);
    });

    test('host must be four dot-separated numbers', async () => {
        for (const host of ['10.0.0', 'plc.local', '10.0.0.1.5']) {
            const yaml = make_yaml(null, ['']).replace('host: 10.0.0.1', `host: ${host}`);
            await rejects(gen_data({ yaml }), /必须提供IP地址/, host);
        }
    });

    test('a missing port is a located configuration error', async () => {
        const yaml = make_yaml(null, ['']).replace(', port: 502', '');
        await rejects(gen_data({ yaml }), { name: 'SyntaxError', message: /缺少必填配置项 "port".*位置:/s });
    });

    test('a missing host is a located configuration error', async () => {
        const yaml = make_yaml(null, ['']).replace(', host: 10.0.0.1', '');
        await rejects(gen_data({ yaml }), { name: 'SyntaxError', message: /缺少必填配置项 "host".*位置:/s });
    });

    test('DB is required', async () => {
        const yaml = make_yaml(null, ['']).replace('DB: [conn_0, DB11], ', '');
        await rejects(gen_data({ yaml }), /缺少必填配置项 "DB"/);
    });

    test('connection DB names must be unique', async () => {
        const yaml = make_yaml(null, ['', '']).replace('DB: [conn_1, DB12]', 'DB: conn_0');
        await rejects(gen_data({ yaml }), /DB name "conn_0" is not unique/);
    });

    test('connection DB names must be identifiers', async () => {
        const yaml = make_yaml(null, ['']).replace('conn_0', 'conn-0');
        await rejects(gen_data({ yaml }), /DB name must be a valid identifier/);
    });

    test('polls must be a sequence', async () => {
        await rejects(render([''], '{recv_DB: R1}'), /配置项"polls"必须为数组/);
    });
});

suite('MT poll keys', () => {
    test('started_addr and data are aliases of address and length', async () => {
        const scl = await render([''], '[{recv_DB: R1, recv_start: 0, unit_ID: 1, func_code: 6, started_addr: 32, data: 7}]');
        match(scl, /\n {4}p0_data\.address := W#16#20;\n {4}p0_data\.data := W#16#7;\n/);
    });

    test('required poll keys', async () => {
        const cases = [
            ['recv_DB: R1, unit_ID: 1, func_code: 3, address: 0, length: 2', /缺少必填配置项 "recv_start"/],
            ['recv_DB: R1, recv_start: 0, send_DB: S1', /缺少必填配置项 "send_start"/],
            ['recv_DB: R1, recv_start: 0, func_code: 3, address: 0, length: 2', /缺少必填配置项 "unit_ID"/],
            ['recv_DB: R1, recv_start: 0, unit_ID: 1, address: 0, length: 2', /缺少必填配置项 "func_code"/],
            ['recv_DB: R1, recv_start: 0, unit_ID: 1, func_code: 3, length: 2', /缺少必填配置项 "started_addr" 或 "address"/],
            ['recv_DB: R1, recv_start: 0, unit_ID: 1, func_code: 3, address: 0', /缺少必填配置项 "data" 或 "length"/],
            ['recv_DB: R1, recv_start: 0, unit_ID: 1, func_code: 15, address: 0, length: 2', /缺少必填配置项 "extra_data"/],
        ];
        for (const [poll, message] of cases) {
            await rejects(render([''], `[{${poll}}]`), message, poll);
        }
    });

    test('recv_DB is required', async () => {
        await rejects(
            render([''], '[{recv_start: 0, unit_ID: 1, func_code: 3, address: 0, length: 2}]'),
            { name: 'SyntaxError', message: /缺少必填配置项 "recv_DB".*位置:/s },
        );
    });

    test('extra_code is written after the connection call', async () => {
        const scl = await render([''], `[{${MODBUS}, extra_code: '"x" := 1;'}]`);
        match(scl, /\n {4}data := "MT_polls_DB"\.conn_0\);\n"x" := 1;\n/);
    });

    test('extra_code FB calls the FB instances of the send and receive DBs', async () => {
        const yaml = make_yaml(null, [''], `[{${EXTERNAL}, extra_code: FB}]`)
            .replace('- [R1, DB20]', '- [R1, DB20, Parse, recv parser]\n- [Parse, FB5]')
            .replace('- [S1, DB30]', '- [S1, DB30, Build]\n- [Build, FB6]');
        const items = await gen_data({ yaml });
        const mt = items.find(item => item.feature === 'MT' && item.type === 'convert');
        match(gc(mt.tags, mt.template), /\n {4}data := "MT_polls_DB"\.conn_0\);\n"Build"\."S1"\(\);\n"Parse"\."R1"\(\); \/\/ recv parser\n/);
    });

    test('extra_code FB skips non-FB DBs', async () => {
        const scl = await render([''], `[{${MODBUS}, extra_code: FB}]`);
        match(scl, /\n {4}data := "MT_polls_DB"\.conn_0\);\n\n/);
    });

    test('an FB instance must not be called twice by extra_code', async () => {
        const yaml = make_yaml(null, [''], `[{${MODBUS}, extra_code: FB}, {${MODBUS}, extra_code: FB}]`)
            .replace('- [R1, DB20]', '- [R1, DB20, Parse]\n- [Parse, FB5]');
        await rejects(gen_data({ yaml }), /"Parse"\."R1" is called repeatedly/);
    });
});
