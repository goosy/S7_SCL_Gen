import { rejects } from 'node:assert/strict';
import { suite, test } from 'node:test';
import { gen_data } from '../src/gen_data.js';
import { context } from '../src/util.js';

context.silent = true;

function mt(conn, poll = 'unit_ID: 1, func_code: 3, address: 0, data: 1') {
    return `name: AS1-MT
list:
- {DB: [MT1, DB11], port: 502, ${conn}, polls: [{recv_DB: [R1, DB12], recv_start: 0, ${poll}}]}
`;
}

function sc(poll) {
    return `name: AS1-SC
list:
- {DB: [SC1, DB11], module_addr: 256, polls: [{recv_DB: [R1, DB12], recv_start: 0, ${poll}}]}
`;
}

const CASES = {
    'MT host format': ['必须提供IP地址', mt('host: abc')],
    'MT host range': ['IP地址越界', mt('host: 1.2.3.999')],
    'MT local_device_id': ['local_device_id', mt('host: 1.2.3.4, local_device_id: 2')],
    'MT polls': ['"polls"必须为数组', 'name: AS1-MT\nlist:\n- {DB: [MT1, DB11], port: 502, host: 1.2.3.4, polls: 1}\n'],
    'MT DB name': ['DB name must be', mt('host: 1.2.3.4').replace('MT1', 'MT-1')],
    'MT extra_data': ['extra_data:zz', mt('host: 1.2.3.4', 'unit_ID: 1, func_code: 15, address: 0, data: 1, extra_data: zz')],
    'SC send_data': ['send_data:zz', sc('send_data: zz')],
    'SC send_data with unit_ID': ['is conflict', sc('send_data: 01 02, unit_ID: 1')],
    'SC send_DB with unit_ID': ['is conflict', sc('send_DB: [S1, DB13], send_start: 0, unit_ID: 1')],
    'SC is_modbus': ['is_modbus must be true', sc('unit_ID: 1, is_modbus: false')],
    'SC DB name': ['invalid identifier', sc('send_data: 01 02').replace('SC1', 'SC-1')],
    'CPU Clock_Byte': ['Clock_Byte', 'name: AS1-CPU\nsymbols:\n- [Clock_Byte, IW2]\n'],
    'interlock $value': ['value 无效', "name: AS1-interlock\nlist:\n- DB: [IL1, DB10]\n  data: [{name: level, type: INT, $value: abc}]\n  input: ['\"X\".a']\n"],
    'symbol name': ['symbol define', 'name: AS1-CPU\nsymbols:\n- [1, DB1]\n'],
};

suite('a configuration error tells its position', () => {
    for (const [name, [text, yaml]] of Object.entries(CASES)) {
        test(name, async () => {
            await rejects(gen_data({ yaml }), { name: 'SyntaxError', message: new RegExp(`${text}.*位置:`, 's') });
        });
    }
});

// errors that are reported without a position
const UNLOCATED_CASES = {
    'interlock reset item': ['reset 项必须是', "name: AS1-interlock\nlist:\n- DB: [IL1, DB10]\n  input: ['\"X\".a']\n  reset: [{a: 1}]\n"],
    'interlock data item': ['data项输入错误', "name: AS1-interlock\nlist:\n- DB: [IL1, DB10]\n  data: [1]\n  input: ['\"X\".a']\n"],
    'document without CPU': ['CPU 没有正确提供', 'feature: timer\nlist: []\n'],
    'document without feature': ['feature 没有正确提供', 'CPU: AS1\nlist: []\n'],
    'attributes': ['attributes must be a Map', 'name: AS1-timer\nattributes: [1]\nlist: []\n'],
};

suite('a configuration error is reported', () => {
    for (const [name, [text, yaml]] of Object.entries(UNLOCATED_CASES)) {
        test(name, async () => {
            await rejects(gen_data({ yaml }), { message: new RegExp(text) });
        });
    }
});
