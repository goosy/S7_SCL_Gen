import { posix } from 'node:path';
import { make_s7_expression } from '../symbols.js';
import { INT, REAL, STRING, TIME } from '../s7data.js';
import { context, ensure_config } from '../util.js';

export const platforms = ['step7', 'pcs7', 'portal']; // platforms supported by this feature
export const NAME = 'Valve_Proc';
export const LOOP_NAME = 'Valve_Loop';
const feature = 'valve';

export function is_feature(name) {
    return name.toLowerCase() === feature;
}

/**
 * First scan to extract symbols
 * @param {S7Item} valve_area
 * @returns {void}
 */
export function initialize_list(area) {
    const document = area.document;
    area.list = area.list.map(node => {
        const valve = {
            node,
            comment: ensure_config(document, node, 'comment', STRING, '')
        };
        const comment = valve.comment.value;
        const DB = node.get('DB');
        if (!DB) return valve; // Empty valves are not processed
        make_s7_expression(
            node.get('DB', true),
            {
                document,
                disallow_s7express: true,
                force: { type: NAME },
                default: { comment },
            },
        ).then(symbol => {
            valve.DB = symbol;
        });
        const _comment = comment ? `${comment} AI` : '';
        make_s7_expression(
            node.get('AI', true),
            {
                document,
                force: { type: 'WORD' },
                default: { comment: _comment },
                s7_expr_desc: `valve ${_comment}`,
            },
        ).then(symbol => {
            valve.AI = symbol;
        });

        const props = ['CP', 'OP', 'error', 'remote', 'close_action', 'open_action', 'stop_action', 'control_action'];
        for (const prop of props) {
            const _comment = comment ? `${comment} ${prop}` : '';
            const value = node.get(prop);
            if (value !== undefined) make_s7_expression(
                node.get(prop, true),
                {
                    document,
                    force: { type: 'BOOL' },
                    default: { comment: _comment },
                    s7_expr_desc: `valve ${comment} ${prop}`,
                },
            ).then(symbol => {
                valve[prop] = symbol;
            });
        }

        valve.$zero_raw = ensure_config(document, node, '$zero_raw', INT, undefined);
        valve.$span_raw = ensure_config(document, node, '$span_raw', INT, undefined);
        valve.$overflow_SP = ensure_config(document, node, '$overflow_SP', INT, undefined);
        valve.$underflow_SP = ensure_config(document, node, '$underflow_SP', INT, undefined);
        valve.$FT_zone = ensure_config(document, node, '$FT_zone', REAL, undefined);
        valve.$action_time = ensure_config(document, node, '$action_time', TIME, undefined);
        valve.$signal_time = ensure_config(document, node, '$signal_time', TIME, undefined);

        return valve;
    });
}

export function gen({ document, options = {} }) {
    const output_dir = context.work_path;
    const { output_file = `${LOOP_NAME}.scl` } = options;
    const distance = `${document.CPU.output_dir}/${output_file}`;
    const tags = { NAME, LOOP_NAME };
    const template = 'valve.template'; 
    return [{ distance, output_dir, tags, template }];
}

export function gen_copy_list({ document }) {
    const source = posix.join(NAME, `${NAME}(${document.CPU.platform}).scl`);
    const input_dir = context.module_path;
    const distance = posix.join(document.CPU.output_dir, `${NAME}.scl`);
    const output_dir = context.work_path;
    const IE = 'utf8';
    return [{ source, input_dir, distance, output_dir, IE }];
}