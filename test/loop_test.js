import { match, ok } from 'node:assert/strict';
import { suite, test } from 'node:test';
import { convert as gc } from 'gooplate';
import { gen_data } from '../src/gen_data.js';
import { context } from '../src/util.js';

context.silent = true;

const POLLS = 'polls: [{recv_DB: [R1, DB30], recv_start: 0, unit_ID: 1, func_code: 3, address: 0, length: 2}]';

// The keys each feature requires besides DB
const ITEMS = {
    AI: 'input: [A, PIW512]',
    AO: 'comment: AO',
    interlock: 'data: [{name: a}], input: [a], output: [a]',
    limit: `input: '"tank".PV'`,
    motor: 'comment: motor',
    MT: `host: 10.0.0.1, port: 502, ${POLLS}`,
    PI: 'count_DB: [cnt, DB21], module_addr: 256',
    RP: 'type: onDelay, input: [X, I0.0]',
    SC: `module_addr: 256, ${POLLS}`,
    timer: 'comment: timer',
    valve: 'comment: valve',
};

suite('loop_begin and loop_end', () => {
    for (const [feature, keys] of Object.entries(ITEMS)) {
        test(`${feature}: they enclose the items in the loop function`, async () => {
            const list = await gen_data({
                yaml: `---
name: T-CPU
---
name: T-${feature}
loop_begin: |-
  first := 1;
  first := 2;
loop_end: |-
  last := 1;
  last := 2;
list:
- {DB: [item_DB, DB100], ${keys}}
`,
            });
            const item = list.find(item => item.feature === feature && item.type === 'convert');
            ok(item, `${feature} convert item is missing`);
            const scl = gc(item.tags, item.template);
            match(
                scl.slice(scl.lastIndexOf('\nFUNCTION "')),
                /(VOID|BEGIN)\nfirst := 1;\nfirst := 2;\n[^]*"item_DB"[^]*\nlast := 1;\nlast := 2;\nEND_FUNCTION\n$/,
            );
        });
    }
});
