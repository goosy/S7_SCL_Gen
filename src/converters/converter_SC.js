/**
 * serial processing
 * Provide 3 functions according to 3 stages: get_symbols_CP build_CP gen_CP
 * @file SC
 */

import { posix } from 'node:path';
import { isSeq } from 'yaml';
import { BOOL, PINT, STRING } from '../s7data.js';
import { make_s7_expression } from '../symbols.js';
import { config_error, context, elog, ensure_config, parse_hex_item } from '../util.js';

export const platforms = ['step7', 'pcs7']; // platforms supported by this feature
export const CP340_NAME = 'CP340_Poll';
export const CP341_NAME = 'CP341_Poll';
export const LOOP_NAME = 'SC_Loop';
export const CRC = 'CRC16';
export const POLLS_NAME = 'SC_polls_DB';
const feature = 'SC';

export function is_feature(name) {
    const f_name = name.toUpperCase();
    return f_name === feature || f_name === 'MB' || f_name === 'MODBUSRTU';
}

/**
 * @typedef {object} S7Item
 * @property {Object} CPU
 * @property {Array} list
 * @property {Object} Options
 * @property {Array|string} includes
 */

/**
 * First scan to extract symbols
 * @date 2021-12-07
 * @param {S7Item} SC_area
 * @returns {void}
 */
export function initialize_list(area) {
    const document = area.document;
    const CPU = document.CPU;
    const options = area.options;
    area.list = area.list.map((node, index) => {
        const module = {
            node,
            name: ensure_config(document, node, ['name', 'polls_name'], STRING, undefined),
            comment: ensure_config(document, node, 'comment', STRING, ''),
            model: ensure_config(document, node, 'model', STRING, 'CP341'),
            try_times: ensure_config(document, node, 'try_times', PINT, undefined),
            retry_times: ensure_config(document, node, 'retry_times', PINT, undefined),
        };

        const comment = module.comment.value;

        const type = (model => {
            if (model === 'CP341') {
                options.has_CP341 = true;
                return CP341_NAME;
            }
            if (model === 'CP340') {
                options.has_CP340 = true;
                return CP340_NAME;
            }
            elog(new SyntaxError(`${CPU.name}:SC:module${comment} 的类型 "${module.model}" 不支持`));
        })(module.model.value);

        ensure_config(document, node, ['module', 'module_addr']);
        let module_symbol = node.get('module');
        const module_addr = ensure_config(document, node, 'module_addr', PINT, undefined);
        module_symbol ??= [`CP${index + 1}_addr`, `IW${module_addr.value}`];
        make_s7_expression(
            node.get('module') == null ? module_symbol : node.get('module', true),
            {
                document,
                disallow_s7express: true,
                force: { type: 'WORD' },
                default: { comment: 'HW module address' },
            },
        ).then(symbol => {
            module.module = symbol;
        });

        ensure_config(document, node, 'DB');
        make_s7_expression(
            node.get('DB', true),
            {
                document,
                disallow_s7express: true,
                force: { type },
                default: { comment },
            },
        ).then(symbol => {
            module.DB = symbol;
        });

        const polls = ensure_config(document, node, 'polls');
        if (!isSeq(polls)) elog(config_error(document, node.get('polls', true), '配置项"polls"必须为数组且个数大于0!'));
        module.polls = polls.items.map(item => {
            const poll = {
                enable: ensure_config(document, item, 'enable', BOOL, undefined),
                custom_trigger: ensure_config(document, item, 'custom_trigger', BOOL, undefined),
                comment: ensure_config(document, item, 'comment', STRING, ''),
                recv_start: ensure_config(document, item, 'recv_start', PINT),
                extra_code: ensure_config(document, item, 'extra_code', STRING, undefined),
                timeout: ensure_config(document, item, 'timeout', PINT, undefined),
            };
            const comment = poll.comment.value;
            ensure_config(document, item, 'recv_DB');
            make_s7_expression(
                item.get('recv_DB', true),
                {
                    document,
                    disallow_s7express: true,
                    default: { comment },
                },
            ).then(symbol => {
                poll.recv_DB = symbol;
            });

            const mode = ensure_config(document, item, 'mode', STRING, 'continuous').value;
            poll.periodicity = mode === 'periodicity';
            poll.custom = mode === 'custom';
            poll.continuous = !poll.periodicity && !poll.custom;

            const send_DB = item.get('send_DB');
            poll.extra_send_DB = send_DB != null;
            make_s7_expression(
                send_DB == null ? POLLS_NAME : item.get('send_DB', true),
                {
                    document,
                    disallow_s7express: true,
                    default: { comment },
                },
            ).then(symbol => {
                poll.send_DB = symbol;
            });

            const send_data = item.get('send_data');
            poll.is_modbus = ensure_config(document, item, 'is_modbus', BOOL, !send_data).value;
            const unit_ID = item.get('unit_ID');
            if (poll.extra_send_DB) {
                if (send_data != null || unit_ID != null) elog(config_error(
                    document, item,
                    'send_DB, send_data and unit_ID is conflict!\n' +
                    '配置项 unit_ID、send_data 和 send_DB 只能存在1个!'
                ));
                poll.send_start = ensure_config(document, item, 'send_start', PINT);
            } else if (send_data) {
                if (unit_ID != null) elog(config_error(
                    document, item,
                    'send_DB, send_data and unit_ID is conflict!\n' +
                    '配置项 unit_ID、send_data 和 send_DB 只能存在1个!'
                ));
                const send_data_desc = 'send_data must be a space-separated hexadecimal string!\n' +
                    '配置项 send_data 必须是一个由空格分隔的16进制字符串!';
                poll.send_data = parse_hex_item(document, item, 'send_data',
                    `"send_data:${send_data}"\n${send_data_desc}`
                );
            } else if (unit_ID) {
                if (poll.is_modbus !== true) elog(config_error(
                    document, item.get('is_modbus', true),
                    'if unit_ID were present, is_modbus must be true!\n' +
                    '如果提供了配置项 unit_ID, is_modbus 只能为真!'
                ));
                // When there is no external send block but send_data, unit_ID, func_code, started_addr and data must be present
                poll.unit_ID = ensure_config(document, item, 'unit_ID', PINT);
                poll.func_code = ensure_config(document, item, 'func_code', PINT);
                poll.address = ensure_config(document, item, ['started_addr', 'address'], PINT);
                poll.data = ensure_config(document, item, ['data', 'length'], PINT);
                const fc = poll.func_code.value;
                if (fc === 15 || fc === 16) {
                    const extra_data = ensure_config(document, item, 'extra_data', STRING);
                    poll.extra_data = parse_hex_item(document, item, 'extra_data',
                        `"extra_data:${extra_data}"\n配置项 extra_data 必须是一个由空格分隔的16进制字符串!`
                    );
                    poll.extra_data_length = new PINT(poll.extra_data.length);
                }
            } else elog( // poll configuration wrong!
                'Either send_DB, poll.unit_ID or poll.send_data must be present!\n' +
                'send_DB、poll.unit_ID 和 poll.send_data 必须提供且只提供一个!'
            );
            return poll;
        });
        return module;
    })
}

/**
 * Second scan to create data and check for errors
 * @param {S7Item} SC
 * @returns {void}
 */
export function build_list(SC) {
    const { document, list, options } = SC;
    const CPU = document.CPU;
    const DBs = new Set(); // Remove duplicates
    let poll_index = list.flatMap(module => module.polls).length * 16;
    for (const module of list) { // Process configuration to form complete data
        // The DB name is also a member name in the polls DB
        if (!/^[\p{L}_][\p{L}\p{N}_]*$/u.test(module.DB.name)) elog(config_error(
            document, module.node.get('DB', true), `DB name "${module.DB.name}" is a invalid identifier!`
        ));
        if (typeof module.module?.block_no !== 'number') elog(config_error(
            document, module.node.get('module', true) ?? module.node, `${CPU.name}:SC:module(${module.comment}) 模块地址有误!`
        ));
        module.name ??= `polls_${module.module.block_no}`;
        for (const poll of module.polls) {
            if (poll.extra_code?.value === 'FB') {
                const DB_list = poll.send_DB === poll.recv_DB ? [poll.send_DB] : [poll.send_DB, poll.recv_DB];
                const extra_code = DB_list.flatMap(DB => {
                    if (DB.type_name !== 'FB') return [];
                    if (DBs.has(DB)) {
                        elog(new SyntaxError(`DB "${DB.type}"."${DB.name}" is called repeatedly! 重复调用！`));
                    }
                    DBs.add(DB);
                    const comment = DB.comment ? ` // ${DB.comment}` : '';
                    return `"${DB.type}"."${DB.name}"();${comment}`;
                }).join('\n');
                poll.extra_code = extra_code === '' ? null : new STRING(extra_code);
            }
            // When there is an external send block then skip the following
            if (poll.extra_send_DB) continue;

            poll.send_start = new PINT(poll_index);
            if (poll.send_data?.length) { // poll has send_data
                poll.send_length = poll.send_data.length;
            } else { // poll has unit_ID, func_code, address and data
                poll.send_data = null;
                if (poll.extra_data_length) {
                    poll.send_length = 9 + poll.extra_data.length;
                } else {
                    poll.send_length = 8;
                }
            }
            poll_index += poll.send_length + 2 + poll.send_length % 2;
        }
    }
}

export function gen({ document, invoke_code, options = {} }) {
    const output_dir = context.work_path;
    const { output_file = `${LOOP_NAME}.scl` } = options;
    const distance = `${document.CPU.output_dir}/${output_file}`;
    const tags = { LOOP_NAME, invoke_code, CP340_NAME, CP341_NAME, POLLS_NAME };
    const template = 'SC.template';
    return [{ distance, output_dir, tags, template }];
}

export function gen_copy_list({ document, options }) {
    const platform = document.CPU.platform;
    const copy_list = [[`${CRC}.awl`, `${CRC}.awl`]]; // [source file, output file]
    if (options.has_CP340) copy_list.push([`${CP340_NAME}(${platform}).scl`, `${CP340_NAME}.scl`]);
    if (options.has_CP341) copy_list.push([`${CP341_NAME}(${platform}).scl`, `${CP341_NAME}.scl`]);
    const IE = 'utf8';
    return copy_list.map(([source_file, output_file]) => {
        const source = posix.join('CP_Poll', source_file);
        const input_dir = context.module_path;
        const distance = posix.join(document.CPU.output_dir, output_file);
        const output_dir = context.work_path;
        return { source, input_dir, distance, output_dir, IE };
    });
}
