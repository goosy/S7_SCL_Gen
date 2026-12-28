import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { posix } from 'node:path';
import { mock, suite, test } from 'node:test';
import { convert } from '../src/index.js';
import { apply_action, apply_rules, get_rules, match, match_all, parse_rules } from '../src/rules/index.js';
import { context, read_file } from '../src/util.js';

// set up the main conversion environment
process.chdir(import.meta.dirname);
context.work_path = process.cwd().replaceAll('\\', '/');
context.silent = true;
context.no_convert = true;
context.no_copy = true;

const replace_content = `# 联校调试记录

工程名称： 替换测试
测试内容： 通道联调

[替换测试表格]
| 回路 | 仪表位号 | 测量范围 | 实测值 0% | 实测值 50% | 实测值 100% | 报警值 | 调试结果 |
| --- | --- | :---: | --- | --- | --- | --- | --- |
| | TIT101 | 0.0 - 100.0 | 0.000 | 50.000 | 100.000 | HH: 2.5 H: 2.0 LL: -0.1 | 合格 |

调试单位: __________________________ 专业工程师: ________ 质量检查员: ________ 施工班组长: ________
日期: ________ 年 ____ 月 ____ 日
`;

const merge_content = `# 联校调试记录

工程名称： 合并与新建测试
测试内容： 通道联调

[合并与新建测试表格]
| 回路 | 仪表位号 | 测量范围 | 实测值 0% | 实测值 50% | 实测值 100% | 报警值 | 调试结果 |
| --- | --- | :---: | --- | --- | --- | --- | --- |
| | TIT101 | 0.0 - 100.0 | 0.000 | 50.000 | 100.000 | HH: 2.5 H: 2.0 LL: -0.1 | 合格 |
| | LIT001 | 0.0 - 100.0 | 0.100 | 50.100 | 99.900 | HH: 2.5 L: -0.05 LL: -0.1 | 合格 |

调试单位: __________________________ 专业工程师: ________ 质量检查员: ________ 施工班组长: ________
日期: ________ 年 ____ 月 ____ 日
`;

const yaml = `---
config_path: .
rules:
- pattern: "*"
  actions:
  - ~ # 无效动作
  - action_type: ~ # 无效动作
  - action_type: replace # 由于存在delete，此动作将被忽略
    host: '*'
  - action_type: merge # 有效动作
    cpu_name: as1
  - delete # 有效动作
  - action_type: join # 由于存在delete，此动作将被忽略
    files: [sample.scl]
- pattern:
    type: copy
  actions: delete

---
# 空任务

---
config_path: .
# 空规则

---
config_path: .
rules: # 无效规则
- actions: invaild

...`;

// loading rules
const base_path = context.work_path;
const tasks = await get_rules('./rules.rml');

// generating for rulers
const list = [];
const template = await read_file('template.md');
for (const { path, rules, attributes } of tasks) {
    process.chdir(posix.join(base_path, path));
    context.work_path = process.cwd().replaceAll('\\', '/');
    list.push(await convert({ rules, attributes }));
}

suite('rule test', () => {
    test('match', () => {
        // null
        ok(!match(null, '*'));
        ok(match(null, '%u'));
        ok(match({}, '*'));
        ok(match([], '*'));
        ok(!match({}, []));
        ok(!match([], []));
        ok(!match({}));
        ok(!match([], null));
        // boolean
        ok(match(true, '%b'));
        ok(match(false, '%b'));
        ok(!match(0, '%b'));
        ok(!match({}, '%b'));
        ok(!match([], '%b'));
        ok(!match('', '%b'));
        // string
        ok(match('', '%s'));
        ok(!match({}, '%s'));
        ok(!match([], '%s'));
        ok(!match(0, '%s'));
        ok(!match(true, '%s'));
        ok(match('abcdef', 'abcdef'));
        ok(match('abcdef', ['4', 'ab*']));
        ok(!match(['abcdef', 'foo'], 'b*'));
        ok(match(['abcdef', 'foo'], ['f*', 'b*']));
        // number
        ok(match(0, '%n'));
        ok(match(123, '%n'));
        ok(match(123.456, '%n'));
        ok(match(123.456, 123.456));
        ok(!match(123.456, 123));
        ok(!match(true, '%n'));
        ok(!match('', '%n'));
        ok(!match({}, '%n'));
        ok(!match([], '%n'));
        // array
        ok(match([], '%a'));
        ok(!match(0, '%a'));
        ok(!match('', '%a'));
        ok(!match(true, '%a'));
        ok(!match({}, '%a'));
        // plain object
        ok(match({}, '%o'));
        ok(match(
            { str: 'abcdef', foo: 'foo' },
            { str: '*', foo: 'foo' }
        ));
        ok(!match('', '%o'));
        ok(!match([], '%o'));
        ok(!match(0, '%o'));
        ok(!match(true, '%o'));
        // other object
        ok(match(new Set(), '%O'));
        ok(match(
            { foo: /foo/ },
            { foo: '%O' }
        ));
        ok(!match({}, '%O'));
    });
    test('match_all', () => {
        deepStrictEqual(
            match_all(['fee', 'foo', 'doo', 'fum', 'zoo'], 'f*'),
            ['fee', 'foo', 'fum'],
        );
        deepStrictEqual(
            match_all(['fee', 'foo', 'doo', 'fum', 'zoo'], ['f*', 'd*']),
            ['fee', 'foo', 'doo', 'fum'],
        );
        const O = new Set(['foo', 'fee', 'bar']);
        deepStrictEqual(
            match_all(O, ['f*', 'd*']),
            ['foo', 'fee'],
        );
    });
    test('parse', () => {
        const tasks = parse_rules(yaml, 'test');
        strictEqual(tasks.length, 1);
        const task = tasks[0];
        strictEqual(task.path, 'test');
        strictEqual(task.rules.length, 2);
        // To test the path of rules in each task, the current directory must first enter task.path
        let rule = task.rules[0];
        strictEqual(rule.actions.length, 2);
        strictEqual(rule.pattern, '*');
        rule = task.rules[1];
        strictEqual(rule.actions.length, 1);
    });
    test('apply', async () => {
        const orgin = {
            tags: {
                list: ['fee', 'foo', 'doo', 'fum', 'zoo']
            },
            type: 'convert',
        };
        const action_target = {};
        await apply_action(orgin, { action_type: 'merge', action_target });
        deepStrictEqual(action_target.tags, { files: [], list: ['fee', 'foo', 'doo', 'fum', 'zoo'] });
    });
    test('load', async () => {
        strictEqual(tasks.length, 4);
        const task = tasks[0];
        strictEqual(task.path, '.');
        // To test the path of rules in each task, the current directory must first enter task.path
        let rules = task.rules;
        strictEqual(rules.length, 3);
        strictEqual(rules[2].pattern.type, 'copy');
        strictEqual(rules[0].actions[0].template, 'template.md');
        strictEqual(rules[0].actions[0].distance, '{{title[$.cpu_name]}}.md');
        strictEqual(rules[1].actions[0].output_dir, 'target');
        rules = tasks[1].rules;
        strictEqual(rules.length, 3);
        strictEqual(rules[0].actions[0].template, 'template.md');
        strictEqual(rules[0].actions[0].distance, 'AI_alarm.md');
        strictEqual(rules[0].actions[0].output_dir, '{{$.cpu_name}}');
        strictEqual(rules[1].actions[0].action_type, 'add');
        strictEqual(rules[2].actions[0].action_type, 'delete');
    });
    test('generate', async () => {
        let output = match_all(list[0], {
            feature: 'AI',
            cpu_name: 'dist',
        });
        ok(output.length);
        for (const item of output) {
            strictEqual(item.distance, '替换测试.md');
            strictEqual(item.output_dir, 'D:/codes/AS/S7_SCL_Gen/test/target');
            strictEqual(item.content, replace_content);
        }
        output = match_all(list[1], {
            type: 'convert',
            feature: 'OS_alarms',
            template,
            distance: 'AI_alarm.md',
            output_dir: 'D:/codes/AS/S7_SCL_Gen/test/dist',
            content: merge_content,
        });
        ok(output.length);
        output = match_all(list[1], {
            type: 'copy',
            cpu_name: 'dist',
            feature: 'OS_alarms',
            platform: 'step7',
            input_dir: 'D:/codes/AS/S7_SCL_Gen/test',
            output_dir: 'D:/codes/AS/S7_SCL_Gen/test/dist',
            source: 'template.md',
            distance: 'template',
        });
        ok(output.length);
        output = match_all(list[2], {
            type: 'copy',
            replace_a: ['new'],
            replace_o: { type: 'replace' },
            join_a: ['old', 'new'],
            join_o: { desc: 'join object', type: 'join' }
        });
        const copy_list = [...list[2]].filter(item => item.type === 'copy');
        strictEqual(output.length, copy_list.length);
        output = [...list[3]].filter(item => item.type === 'convert');
        strictEqual(output.length, 1);
        output = output[0];
        strictEqual(
            output.template,
            'NO,eventtag,location,event,PV1\n' +
            '{{no = stepper()}}_\n' +
            '{{for item in list}}_\n' +
            '{{no.next()}}{{no.value}},{{item.tagname}},{{item.location}},{{item.event}},{{item.PV1}}\n' +
            '{{endfor // list}}_\n'
        );
        strictEqual(
            output.content,
            'NO,eventtag,location,event,PV1\n' +
            '1,distProgram/TIT101.HH_flag,,高高报警,distProgram/TIT101.HH_PV\n' +
            '2,distProgram/TIT101.H_flag,,高警告,distProgram/TIT101.H_PV\n' +
            '3,distProgram/TIT101.LL_flag,,低低报警,distProgram/TIT101.LL_PV\n'
        );
        deepStrictEqual(output.tags.list, [
            {
                tagname: 'distProgram/TIT101.HH_flag',
                location: '',
                event: '高高报警',
                PV1: 'distProgram/TIT101.HH_PV',
                oo: '000000',
            },
            {
                tagname: 'distProgram/TIT101.H_flag',
                location: '',
                event: '高警告',
                PV1: 'distProgram/TIT101.H_PV',
                oo: '000000',
            },
            {
                tagname: 'distProgram/TIT101.LL_flag',
                location: '',
                event: '低低报警',
                PV1: 'distProgram/TIT101.LL_PV',
                oo: '000000',
            },
        ]);
    });
    test('delete', () => {
        let output = match_all(list[0], {
            type: 'copy',
        });
        strictEqual(output.length, 0);
        output = match_all(list[1], {
            feature: '!OS_alarms',
        });
        strictEqual(output.length, 0);
    });
});

suite('rules attributes', () => {
    const make_item = (cpu_name) => ({
        type: 'convert', cpu_name, feature: 'AI', platform: 'step7',
        distance: 'a.scl', output_dir: 'o',
        tags: { cpu_name, feature: 'AI', platform: 'step7', k: 'tag', list: [{ id: 1 }], files: [] },
    });
    const run = async (yaml, items) => {
        const [{ rules, attributes }] = parse_rules(yaml, '.');
        return [...await apply_rules(items, rules, attributes)];
    };

    test('inner rules read attributes', async () => {
        const [item] = await run(`
attributes: { names: { GD1: CCProgram } }
rules:
- pattern: { type: convert }
  actions:
  - rules:
    - pattern: '*'
      actions: [{ v: '{{names[cpu_name]}}' }]
`, [make_item('GD1')]);
        strictEqual(item.tags.list[0].v, 'CCProgram');
    });

    test('attributes and $ are not written into items', async () => {
        const [item] = await run(`
attributes: { names: { GD1: CCProgram } }
rules:
- pattern: { type: convert }
  actions: [{ v: '{{names[cpu_name]}}' }]
`, [make_item('GD1')]);
        strictEqual(item.v, 'CCProgram');
        ok(!Object.hasOwn(item.tags, 'names'));
        ok(!Object.hasOwn(item.tags, '$'));
    });

    test('item tags shadow attributes with one warning per key and item', async () => {
        const warnings = [];
        mock.method(console, 'error', (msg) => warnings.push(msg));
        const [item] = await run(`
attributes: { k: attr }
rules:
- pattern: { type: convert }
  actions: [{ v: '{{k}}' }, { w: '{{k}}' }]
`, [make_item('GD1')]);
        mock.restoreAll();
        deepStrictEqual([item.v, item.w], ['tag', 'tag']);
        strictEqual(warnings.filter(msg => /shadowed/.test(msg)).length, 1);
    });

    test('attributes that are not an object are ignored with a warning', t => {
        const warn = t.mock.method(console, 'warn', () => { });
        for (const attributes of [[1], 'text']) {
            // JSON is valid YAML
            const [task] = parse_rules(JSON.stringify({ attributes, rules: [{ pattern: {}, actions: [{}] }] }), '.', 'bad.rml');
            deepStrictEqual(task.attributes, {});
        }
        strictEqual(warn.mock.callCount(), 2);
    });

    test('reserved keys in attributes are rejected', () => {
        for (const key of ['cpu_name', 'feature', 'platform']) {
            const yaml = `attributes: { ${key}: x }\nrules:\n- pattern: '*'\n  actions: delete\n`;
            try {
                parse_rules(yaml, '.', 'bad.rml');
                ok(false, 'no error thrown');
            } catch (err) {
                ok(err instanceof SyntaxError);
                ok(err.message.includes(key) && err.message.includes('bad.rml'), err.message);
            }
        }
    });
});

suite('rules sort_by', () => {
    test('one inner sort_by sorts the list of every outer item', async () => {
        const make_item = (cpu_name) => ({
            type: 'convert', cpu_name,
            tags: { cpu_name, list: [{ n: 3 }, { n: 1 }, { n: 2 }], files: [] },
        });
        const [{ rules, attributes }] = parse_rules(`
rules:
- pattern: { type: convert }
  actions:
  - rules:
    - sort_by: [ n ]
`, '.');
        const items = [...await apply_rules([make_item('A'), make_item('B')], rules, attributes)];
        for (const item of items) {
            deepStrictEqual(item.tags.list.map(element => element.n), [1, 2, 3], item.cpu_name);
        }
    });
});

suite('rules inner rules', () => {
    const FORMS = {
        'an explicit inner_rules action': { action_type: 'inner_rules', rules: [] },
        'the array shorthand': [],
        'rules without action_type': { rules: [] },
        'a merge action': { action_type: 'merge' },
    };
    for (const [name, nested] of Object.entries(FORMS)) {
        test(`${name} is ignored with a warning`, t => {
            const warn = t.mock.method(console, 'warn', () => { });
            const inner = [{ pattern: {}, actions: [nested] }];
            const rules = [{ pattern: {}, actions: [inner] }];
            // JSON is valid YAML
            const [task] = parse_rules(JSON.stringify({ rules }), '.', 'inner.rml');
            // the inner rule is left without any action, so it is dropped
            deepStrictEqual(task.rules[0].actions[0].rules, []);
            strictEqual(warn.mock.callCount(), 1);
        });
    }
});

suite('rules action scope', () => {
    for (const action_type of ['delete', 'merge']) {
        test(`${action_type} on other than the matched items is ignored with a warning`, t => {
            const warn = t.mock.method(console, 'warn', () => { });
            const actions = [{ action_type, action_scope: 'all' }];
            const rules = [{ pattern: {}, actions }];
            // JSON is valid YAML
            // the rule is left without any action, so it is dropped along with the task
            deepStrictEqual(parse_rules(JSON.stringify({ rules }), '.', 'scope.rml'), []);
            strictEqual(warn.mock.callCount(), 1);
        });
    }
});
