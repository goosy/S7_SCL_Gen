import { ok, rejects } from 'node:assert/strict';
import { suite, test } from 'node:test';
import { gen_data } from '../src/gen_data.js';
import { context } from '../src/util.js';

context.silent = true;

/**
 * Build a CPU document that defines DB "shared", plus one document per entry.
 * @param {[string, string[]][]} features feature name and its list items
 */
function make_yaml(features, platform = 'step7') {
    const docs = features.map(([feature, items]) => `---
name: T-${feature}
list:
${items.map(item => `- {${item}}`).join('\n')}
`);
    return `---
name: T-CPU
platform: ${platform}
symbols:
- [shared, DB100]
${docs.join('')}`;
}

// The keys each feature requires besides DB; n keeps the symbols apart
const ITEMS = {
    AI: () => 'DB: shared',
    AO: n => `DB: shared, PV: '"tank".PV', output: [AO${n}, PQW${512 + 2 * n}]`,
    limit: () => `DB: shared, input: '"tank".PV'`,
    motor: () => 'DB: shared',
    valve: n => `DB: shared, AI: [VI${n}, PIW${512 + 2 * n}]`,
    timer: () => 'DB: shared',
    RP: n => `DB: shared, type: onDelay, input: [X${n}, I0.${n}]`,
    PI: n => `DB: shared, count_DB: [cnt_${n}, DB${21 + n}], module_addr: ${256 + 16 * n}`,
};

suite('DB uniqueness within a CPU', () => {
    for (const [feature, item] of Object.entries(ITEMS)) {
        test(`two ${feature} items cannot use the same DB`, async () => {
            ok(await gen_data({ yaml: make_yaml([[feature, [item(0)]]]) }));
            await rejects(
                gen_data({ yaml: make_yaml([[feature, [item(0), item(1)]]]) }),
                /DB name "shared" is not unique![^]*位置:[^]*文档: T-/,
            );
        });
    }

    test('two PI modules cannot use the same count_DB', async () => {
        const items = [0, 1].map(n => `DB: [pi_${n}, DB${11 + n}], count_DB: shared, module_addr: ${256 + 16 * n}`);
        await rejects(gen_data({ yaml: make_yaml([['PI', items]]) }), /DB name "shared" is not unique/);
    });

    test('items of different features cannot use the same DB', async () => {
        const yaml = make_yaml([['AI', [ITEMS.AI(0)]], ['limit', [ITEMS.limit(0)]]]);
        await rejects(gen_data({ yaml }), /DB name "shared" is not unique/);
    });

    test('an interlock DB cannot be the DB of another feature', async () => {
        const interlock = 'DB: shared, data: [{name: a}], input: [a], output: [a]';
        ok(await gen_data({ yaml: make_yaml([['interlock', [interlock]]]) }));
        const yaml = make_yaml([['AI', [ITEMS.AI(0)]], ['interlock', [interlock]]]);
        await rejects(gen_data({ yaml }), /DB name "shared" is not unique/);
    });

    test('different CPUs may use the same DB name', async () => {
        const yaml = make_yaml([['AI', [ITEMS.AI(0)]]]);
        ok(await gen_data({ yaml: yaml + yaml.replaceAll('name: T-', 'name: U-') }));
    });
});
