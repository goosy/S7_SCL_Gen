import { posix } from 'node:path';
import { is_assignable, make_s7_expression } from '../symbols.js';
import { context, elog, require_config } from '../util.js';
import { STRING, ensure_value, TIME } from '../s7data.js';

export const platforms = ['step7', 'portal', 'pcs7']; // platforms supported by this feature
export const CP_NAME = 'CP';
export const DP_NAME = 'DP';
export const LOOP_NAME = 'RP_Loop';
const feature = 'RP';

export function is_feature(name) {
    const f_name = name.toUpperCase();
    return f_name === feature || f_name === 'RELAY' || f_name === 'PULSE';
}

const FB_dict = {
    onDelay: 'TON',
    offDelay: 'TOF',
    onPulse: 'TP',
    onDPulse: 'DP',
    changePulse: 'CP',
    changeDPulse: 'DP',
}

/**
 * First scan to extract symbols
 * @param {S7Item} VItem
 * @returns {void}
 */
export function initialize_list(area) {
    const document = area.document;
    area.list = area.list.map(node => {
        const RP = {
            node,
            comment: new STRING(node.get('comment') ?? '信号近期有变化')
        };
        RP.type = ensure_value(STRING, require_config(document, node, 'type'));
        const comment = RP.comment.value;
        if (!Object.keys(FB_dict).includes(RP.type?.value)) {
            elog(new SyntaxError(`${document.CPU.name}:RP (${comment}) 的类型 "${RP.type}" 不支持`));
        };
        RP.FB = FB_dict[RP.type.value];
        const DB = node.get('DB');
        if (!DB) elog(new SyntaxError("RP转换必须有DB块!"));
        make_s7_expression(
            node.get('DB', true),
            {
                document,
                disallow_s7express: true,
                force: { type: RP.FB },
                default: { comment },
            },
        ).then(symbol => {
            RP.DB = symbol;
        });
        require_config(document, node, 'input');
        make_s7_expression(
            node.get('input', true),
            {
                document,
                force: { type: 'BOOL' },
                default: { comment },
                s7_expr_desc: `RP ${comment} input`,
            },
        ).then(symbol => {
            RP.input = symbol;
        });
        make_s7_expression(
            node.get('output', true),
            {
                document,
                force: { type: 'BOOL' },
                default: { comment },
                s7_expr_desc: `RP ${comment} output`,
            },
        ).then(symbol => {
            RP.output = symbol;
        });
        if (RP.type.value === 'onDPulse' || RP.type.value === 'changeDPulse') {
            RP.IncludeFallingEdge = RP.type.value === 'changeDPulse';
        }
        RP.$PT = ensure_value(TIME, node.get('$time') ?? 0);
        // @TODO Add symbol input for PT at runtime
        // RP.PT = ensure_value(TIME, node.get('time') ?? 0);

        return RP;
    });
}

/**
 * Second scan: validate that each output is assignable
 * @param {Area} area
 * @returns {void}
 */
export function build_list({ document, list }) {
    for (const RP of list) {
        const output = RP.output;
        // biome-ignore lint/suspicious/noDoubleEquals: may be null
        if (output == undefined) continue; // no output
        if (!is_assignable(output)) {
            elog(new SyntaxError(`${document.CPU.name}:RP (${RP.comment.value}) 的 output "${output.value}" 必须是可赋值的 BOOL 变量，不能是常量或表达式`));
        }
    }
}

export function gen({ document, options = {} }) {
    const output_dir = context.work_path;
    const { output_file = `${LOOP_NAME}.scl` } = options;
    const distance = `${document.CPU.output_dir}/${output_file}`;
    const tags = { LOOP_NAME };
    const template = 'RP.template'; 
    return [{ distance, output_dir, tags, template }];
}

export function gen_copy_list({ document }) {
    const IE = 'utf8';
    return [`${CP_NAME}.scl`,`${DP_NAME}.scl`].map(filename => {
        const source = posix.join('RP_Trigger', filename);
        const input_dir = context.module_path;
        const distance = posix.join(document.CPU.output_dir, filename);
        const output_dir = context.work_path;
        return { source, input_dir, distance, output_dir, IE };
    });
}
