import { strictEqual, deepStrictEqual, throws } from "node:assert/strict";
import { suite, test } from 'node:test';
import { GCL } from '../src/gcl.js';
import { INT, STRING } from '../src/s7data.js';
import { compare, ensure_config, get_object_prop, multi_sort, get_template, pad_left, pad_right } from '../src/util.js';

const test_template = `# 联校调试记录

工程名称： {{title[cpu_name]}}
测试内容： 通道联调

[{{title[cpu_name]}}表格]
| 回路 | 仪表位号 | 测量范围 | 实测值 0% | 实测值 50% | 实测值 100% | 报警值 | 调试结果 |
| --- | --- | :---: | --- | --- | --- | --- | --- |
{{for no, AI in list}}{{if AI.DB}}_
{{diff = (no % 20) / 1000.0 * (AI.$span - AI.$zero)}}_
{{ has_span = (AI.$zero !== undefined) && (AI.$span !== undefined)}}_
| | {{AI.DB.name}} | {{if has_span}}{{AI.$zero}} - {{AI.$span}}{{endif}}_
 | {{if has_span}}{{ (AI.$zero.value + diff).toFixed(3) }}{{endif}}_
 | {{if has_span}}{{ (AI.$zero.value / 2 + AI.$span.value / 2 + diff).toFixed(3) }}{{endif}}_
 | {{if has_span}}{{ (AI.$span.value - diff).toFixed(3) }}{{endif}}_
 | {{if AI.$HH_limit !== undefined}}HH: {{AI.$HH_limit}} {{endif}}_
{{if AI.$H_limit !== undefined}}H: {{AI.$H_limit}} {{endif}}_
{{if AI.$L_limit !== undefined}}L: {{AI.$L_limit}} {{endif}}_
{{if AI.$LL_limit !== undefined}}LL: {{AI.$LL_limit}} {{endif}}_
| 合格 |
{{endif // AI.DB}}{{endfor}}
调试单位: __________________________ 专业工程师: ________ 质量检查员: ________ 施工班组长: ________
日期: ________ 年 ____ 月 ____ 日
`;

suite('util test', () => {
    test('compare test', () => {
        // Basic type comparison
        strictEqual(compare(1, 2), -1);        // Ascending order
        strictEqual(compare(2, 1), 1);         // Ascending order
        strictEqual(compare(1, 1), 0);         // Equal

        // Descending order test
        strictEqual(compare(1, 2, true), 1);   // Descending order
        strictEqual(compare(2, 1, true), -1);  // Descending order
        strictEqual(compare(1, 1, true), 0);   // Equal

        // String comparison
        strictEqual(compare('a', 'b'), -1);    // Ascending order
        strictEqual(compare('b', 'a'), 1);     // Ascending order
        strictEqual(compare('a', 'a'), 0);     // Equal

        // Different types are grouped: number, string, boolean
        strictEqual(compare(10, '9'), -1);
        strictEqual(compare('9', true), -1);
        strictEqual(compare(10, '9', true), 1);

        // Missing values go last in both directions
        for (const missing of [null, undefined, NaN]) {
            strictEqual(compare(missing, 1), 1);
            strictEqual(compare(missing, 1, true), 1);
            strictEqual(compare(1, missing, true), -1);
        }
        strictEqual(compare(null, undefined), 0);

        // Objects are compared by their primitive value
        strictEqual(compare(new INT(2), 10), -1);
        strictEqual(compare(new STRING('b'), 'a'), 1);
    });
    test('multi_sort keeps the order with missing and mixed values', () => {
        const list = [{ v: 3 }, {}, { v: '9' }, { v: 10 }, { v: null }, { v: 1 }];
        multi_sort(list, ['v']);
        deepStrictEqual(list.map(item => item.v), [1, 3, 10, '9', undefined, null]);
        multi_sort(list, ['@v']);
        deepStrictEqual(list.map(item => item.v), ['9', 10, 3, 1, undefined, null]);
    });
    test('get_object_prop test', () => {
        const obj = {
            a: {
                b: {
                    c: 'value'
                },
                d: null
            },
            e: undefined
        };
        // Normal path
        strictEqual(get_object_prop(obj, 'a.b.c'), 'value');
        // Single-layer attribute
        strictEqual(get_object_prop(obj, 'e'), undefined);
        // Non-existent path
        strictEqual(get_object_prop(obj, 'a.b.x'), undefined);
        // Empty object
        strictEqual(get_object_prop({}, 'a.b'), undefined);
        // Null value path
        strictEqual(get_object_prop(obj, 'a.d.x'), undefined);
    });

    test('multi_sort test', () => {
        const list = [
            { name: 'Alice', age: 30, score: { math: 90, english: 85 } },
            { name: 'Bob', age: 25, score: { math: 85, english: 90 } },
            { name: 'Alice', age: 25, score: { math: 95, english: 80 } }
        ];

        // Single condition sorting - simple property
        let testList = [...list];
        multi_sort(testList, ['age']);
        deepStrictEqual(testList, [
            { name: 'Bob', age: 25, score: { math: 85, english: 90 } },
            { name: 'Alice', age: 25, score: { math: 95, english: 80 } },
            { name: 'Alice', age: 30, score: { math: 90, english: 85 } }
        ]);
        // Multiple condition sorting - including nested properties
        multi_sort(testList, ['name', '@score.math']);
        deepStrictEqual(testList, [
            { name: 'Alice', age: 25, score: { math: 95, english: 80 } },
            { name: 'Alice', age: 30, score: { math: 90, english: 85 } },
            { name: 'Bob', age: 25, score: { math: 85, english: 90 } }
        ]);
        // Complex sorting - multiple conditions with mixed order
        testList = [...list];
        multi_sort(testList, ['name', '@age', 'score.english']);
        deepStrictEqual(testList, [
            { name: 'Alice', age: 30, score: { math: 90, english: 85 } },
            { name: 'Alice', age: 25, score: { math: 95, english: 80 } },
            { name: 'Bob', age: 25, score: { math: 85, english: 90 } }
        ]);
        // Empty array test
        const emptyList = [];
        multi_sort(emptyList, ['name']);
        deepStrictEqual(emptyList, []);
        // Non-array input test
        const notArray = {};
        multi_sort(notArray, ['name']);
        deepStrictEqual(notArray, {});
    });

    test('pad_left test', () => {
        strictEqual(pad_left('abcdef', 20), '              abcdef');
        strictEqual(pad_left('abcdef', 4), 'cdef');
        strictEqual(pad_left('abcdef', 15, '*'), '*********abcdef');
    });
    test('pad_right test', () => {
        strictEqual(pad_right('abcdef', 20), 'abcdef              ');
        strictEqual(pad_right('abcdef', 4), 'abcd');
        strictEqual(pad_right('abcdef', 15, '*'), 'abcdef*********');
    });
    test('get_template test', async () => {
        strictEqual(await get_template('test/template.md'), test_template);
    });
});

suite('ensure_config', () => {
    const gcl = new GCL(`name: AS1-AI
list:
- {count: 5, empty: , text: abc, second: 2}
`);
    const document = gcl.documents[0];
    const node = document.get('list').items[0];

    test('an existing item is converted to the type', () => {
        const count = ensure_config(document, node, 'count', INT, 1);
        strictEqual(count instanceof INT, true);
        strictEqual(count.value, 5);
        strictEqual(ensure_config(document, node, 'count'), 5); // no type: raw value
    });

    test('a missing or null item takes the default value', () => {
        for (const key of ['missing', 'empty']) {
            strictEqual(ensure_config(document, node, key, STRING, '').value, '');
            strictEqual(ensure_config(document, node, key, INT, undefined), undefined);
            strictEqual(ensure_config(document, node, key, INT, null), null);
        }
    });

    test('without the default value argument the item is required', () => {
        for (const key of ['missing', 'empty']) {
            throws(
                () => ensure_config(document, node, key, INT),
                { name: 'SyntaxError', message: new RegExp(`缺少必填配置项 "${key}".*位置:.*:3:3`, 's') },
            );
        }
    });

    test('the first alternative key with a value is used', () => {
        strictEqual(ensure_config(document, node, ['empty', 'second', 'count'], INT).value, 2);
        throws(() => ensure_config(document, node, ['a', 'b'], INT), /缺少必填配置项 "a" 或 "b"/);
    });

    test('a value of the wrong type is a located error naming the key', () => {
        throws(
            () => ensure_config(document, node, 'text', INT, undefined),
            { name: 'SyntaxError', message: /配置项 "text" 有误.*位置:.*:3:29.*代码: `abc`/s },
        );
    });
});
