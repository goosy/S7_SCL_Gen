import assert from 'node:assert/strict';
import { posix } from 'node:path';
import { isSeq } from 'yaml';
import { make_s7_expression } from '../symbols.js';
import {
    BOOL, PINT, STRING, TIME,
    IntHashList,
} from '../s7data.js';
import { context, fixed_hex, parse_hex_array, elog, ensure_config } from '../util.js';

export const platforms = ['step7']; // platforms supported by this feature
export const NAME = 'MT_Poll';
export const LOOP_NAME = 'MT_Loop';
export const POLLS_NAME = 'MT_polls_DB';
export const TRY_TIMES = 10;
const feature = 'modbusTCP';

const DEFAULT_DEVICE_ID = "B#16#02"; // Default device number
const device_id = {
    // Just fill in the device model
    "IM151-8_PN/DP": "B#16#01",
    "CPU31x-2_PN/DP": "B#16#02",
    "CPU314C-2_PN/DP": "B#16#02",
    "IM154-8_PN/DP": "B#16#02",
    "CPU315T-3_PN/DP": "B#16#03",
    "CPU317T-3_PN/DP": "B#16#03",
    "CPU317TF-3_PN/DP": "B#16#03",
    "CPU412-2_PN": "B#16#05",
    "CPU414-3_PN/DP": "B#16#05",
    "CPU416-3_PN/DP": "B#16#05",

    // You may need to fill in the slot number
    //['', 'X2', 'X4']
    "CPU317-2_PN/DP": "B#16#02",
    "CPU317-2_PN/DP_X2": "B#16#02",
    "CPU317-2_PN/DP_X4": "B#16#04",
    //['', 'X3', 'X4']
    "CPU319-3_PN/DP": "B#16#03",
    "CPU319-3_PN/DP_X3": "B#16#03",
    "CPU319-3_PN/DP_X4": "B#16#04",

    // You may need to fill in the slot number and rack number
    // ['', 'R0', 'R1'] × ['', 'X5']
    // 412-5H
    "CPU412-5H_PN/DP": "B#16#05",
    "CPU412-5H_PN/DP_X5": "B#16#05",
    "CPU412-5H_PN/DP_R0": "B#16#05",
    "CPU412-5H_PN/DP_R0_X5": "B#16#05",
    "CPU412-5H_PN/DP_R1": "B#16#15",
    "CPU412-5H_PN/DP_R1_X5": "B#16#15",
    // 414-5H
    "CPU414-5H_PN/DP": "B#16#05",
    "CPU414-5H_PN/DP_X5": "B#16#05",
    "CPU414-5H_PN/DP_R0": "B#16#05",
    "CPU414-5H_PN/DP_R0_X5": "B#16#05",
    "CPU414-5H_PN/DP_R1": "B#16#15",
    "CPU414-5H_PN/DP_R1_X5": "B#16#15",
    // 416-5H
    "CPU416-5H_PN/DP": "B#16#05",
    "CPU416-5H_PN/DP_X5": "B#16#05",
    "CPU416-5H_PN/DP_R0": "B#16#05",
    "CPU416-5H_PN/DP_R0_X5": "B#16#05",
    "CPU416-5H_PN/DP_R1": "B#16#15",
    "CPU416-5H_PN/DP_R1_X5": "B#16#15",
    // 417-5H
    "CPU417-5H_PN/DP": "B#16#05",
    "CPU417-5H_PN/DP_X5": "B#16#05",
    "CPU417-5H_PN/DP_R0": "B#16#05",
    "CPU417-5H_PN/DP_R0_X5": "B#16#05",
    "CPU417-5H_PN/DP_R1": "B#16#15",
    "CPU417-5H_PN/DP_R1_X5": "B#16#15",
    // 410-5H  ['', 'R0', 'R1'] × ['', 'X5', 'X8']
    "CPU410-5H": "B#16#05",
    "CPU410-5H_X5": "B#16#05",
    "CPU410-5H_X8": "B#16#08",
    "CPU410-5H_R0": "B#16#05",
    "CPU410-5H_R0_X5": "B#16#05",
    "CPU410-5H_R0_X8": "B#16#08",
    "CPU410-5H_R1": "B#16#15",
    "CPU410-5H_R1_X5": "B#16#15",
    "CPU410-5H_R1_X8": "B#16#18",
}

export function is_feature(name) {
    const f_name = name.toLowerCase();
    return f_name === 'mt' || f_name === 'modbustcp';
}

function get_device_id(device, R, X) {
    // Exact match only: a rack or slot that the model does not take is an error
    const key = [device, R, X].filter(Boolean).join('_');
    return device_id[key] ?? null;
}

/**
 * First scan to extract symbols
 * @date 2021-12-07
 * @param {S7Item} VItem
 * @returns {void}
 */
export function initialize_list(area) {
    const document = area.document;
    const CPU = document.CPU;
    // CPU.device It must be scanned at second time to be effective.
    area.list = area.list.map(node => {
        const conn = {
            node,
            ID: ensure_config(document, node, 'ID', PINT, undefined),
            name: ensure_config(document, node, 'name', STRING, undefined),
            comment: ensure_config(document, node, 'comment', STRING, '')
        };
        const comment = conn.comment.value;
        const DB = node.get('DB');
        assert(DB, new SyntaxError(
            `${CPU.name}:MT:conn_${conn.name?.value ?? conn.ID}'s DB is not defined correctly! 没有正确定义DB!`
        ));
        make_s7_expression(
            node.get('DB', true),
            {
                document,
                disallow_s7express: true,
                force: { type: NAME },
                default: { comment },
            },
        ).then(symbol => {
            conn.DB = symbol;
        });

        // host IP
        const host_seq = node.get('host');
        const host = isSeq(host_seq) ? host_seq.items.join('.') : ensure_config(document, node, 'host', STRING).value;
        assert(
            /^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host),
            new SyntaxError(`配置项"host: ${host}"有误，必须提供IP地址，可以是数组形式!`)
        );
        conn.host = host;
        conn.port = ensure_config(document, node, 'port', PINT);
        conn.IP = host.split('.').map(part => {
            const ip = new PINT(part);
            assert(ip.value < 256, new SyntaxError(`配置项"host: ${host}"的IP地址越界!`));
            return ip;
        });
        // local_device_id takes precedence over device, rack and xslot
        const local_device_id = ensure_config(document, node, 'local_device_id', STRING, undefined)?.value;
        if (local_device_id != null) {
            assert(
                /^B#16#[0-9A-F]{1,2}$/i.test(local_device_id),
                new SyntaxError(`配置项"local_device_id: ${local_device_id}"有误，必须是 SCL 字节字面量，如 B#16#02!`)
            );
            conn.local_device_id = local_device_id;
        }
        conn.device = ensure_config(document, node, 'device', STRING, undefined)?.value;
        const R = ensure_config(document, node, 'rack', PINT, undefined);
        const X = ensure_config(document, node, ['xslot', 'XSlot'], PINT, undefined);
        conn.R = R ? `R${R}` : '';
        conn.X = X ? `X${X}` : '';
        conn.$interval_time = ensure_config(document, node, '$interval_time', TIME, undefined);
        make_s7_expression(
            node.get('interval_time', true),
            {
                document,
                force: { type: 'DINT' },
                default: { comment: `interval time of ${comment}` },
                s7_expr_desc: `MT ${comment} conn.interval_time`,
            },
        ).then(symbol => {
            conn.interval_time = symbol;
        });

        const polls = node.get('polls');
        assert(isSeq(polls), SyntaxError(`配置项"polls"必须为数组且个数大于0!`));
        conn.polls = polls.items.map(item => {
            const poll = {
                enable: ensure_config(document, item, 'enable', BOOL, undefined),
                custom_trigger: ensure_config(document, item, 'custom_trigger', BOOL, undefined),
                comment: ensure_config(document, item, 'comment', STRING, ''),
                recv_start: ensure_config(document, item, 'recv_start', PINT),
                extra_code: ensure_config(document, item, 'extra_code', STRING, undefined),
                try_times: ensure_config(document, item, 'try_times', PINT, TRY_TIMES),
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

            const send_DB = item.get('send_DB');
            poll.extra_send_DB = !!send_DB;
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

            if (poll.extra_send_DB) {
                // When there is an external send block, send_start must be present
                poll.send_start = ensure_config(document, item, 'send_start', PINT);
            } else {
                // When there is no external send block
                // the unit_ID, func_code, started_addr and data must be present
                poll.unit_ID = ensure_config(document, item, 'unit_ID', PINT);
                poll.func_code = ensure_config(document, item, 'func_code', PINT);
                poll.address = ensure_config(document, item, ['started_addr', 'address'], PINT);
                poll.data = ensure_config(document, item, ['data', 'length'], PINT);
                const func_code = poll.func_code.value;
                if (func_code === 15 || func_code === 16) {
                    const extra_data = ensure_config(document, item, 'extra_data', STRING);
                    poll.extra_data = parse_hex_array(extra_data.value,
                        `"extra_data:${extra_data}"\n\textra_data must be a space-separated hexadecimal string\n\t必须是一个由空格分隔的16进制字符串`
                    );
                    poll.extra_data_length = new PINT(poll.extra_data.length);
                }
            }
            return poll;
        })
        return conn;
    });
}

export function build_list(MT) {
    const { document, list, options } = MT;
    const CPU = document.CPU;
    const DBs = new Set(); // Remove duplicates
    let poll_index = list.flatMap(conn => conn.polls).length * 16;
    for (const conn of list) { // Process configuration to form complete data
        // The DB name is also a member name in the polls DB
        assert(/^[\p{L}_][\p{L}\p{N}_]*$/u.test(conn.DB.name), new SyntaxError('DB name must be a valid identifier!'));
        const {
            conn_ID_list,
            conn_host_list,
        } = CPU;

        conn.device ??= CPU.device;
        const {
            ID,
            local_device_id = get_device_id(conn.device, conn.R, conn.X), // Already an SCL literal
            host,
            // interval_time, // The SCL program is responsible for the default interval length
        } = conn;
        const port = conn.port.value;

        // The specified device does not have a corresponding communication device number.
        if (local_device_id === null && conn.device) elog(new SyntaxError(`指定的通信设备号"${[conn.device, conn.R, conn.X].filter(Boolean).join(' ')}"不存在！`));
        // If device is not specified, the default device number is used.
        conn.local_device_id = local_device_id ?? DEFAULT_DEVICE_ID;

        // port_list
        conn_host_list[host] ??= new IntHashList(502); // By default, a host starts from port 502
        const port_list = conn_host_list[host];
        port_list.push(port);

        conn.ID = fixed_hex(conn_ID_list.push(ID), 4);
        conn.IP1 = fixed_hex(conn.IP[0], 2);
        conn.IP2 = fixed_hex(conn.IP[1], 2);
        conn.IP3 = fixed_hex(conn.IP[2], 2);
        conn.IP4 = fixed_hex(conn.IP[3], 2);
        conn.port1 = fixed_hex((port >>> 8), 2);
        conn.port2 = fixed_hex((port & 0xff), 2);
        for (const poll of conn.polls) {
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
            poll.MBAP_protocol = 0;
            let length = 6;
            if (poll.extra_data_length) {
                length += 1 + poll.extra_data_length.value;
            }
            poll.MBAP_length = new PINT(length);
            // the packet struct starts at an even address.
            poll_index += 6 + length + length % 2;
        }
    }
}

export function gen({ document, options }) {
    const output_dir = context.work_path;
    const { output_file = `${LOOP_NAME}.scl` } = options;
    const distance = `${document.CPU.output_dir}/${output_file}`;
    const tags = { NAME, LOOP_NAME, POLLS_NAME };
    const template = 'MT.template';
    return [{ distance, output_dir, tags, template }];
}

export function gen_copy_list({ document }) {
    const source = posix.join(NAME, `${NAME}.scl`);
    const input_dir = context.module_path;
    const distance = posix.join(document.CPU.output_dir, `${NAME}.scl`);
    const output_dir = context.work_path;
    const IE = 'utf8';
    return [{ source, input_dir, distance, output_dir, IE }];
}
