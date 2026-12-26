import assert from 'node:assert/strict';
import { access, cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, posix, resolve } from 'node:path';
import iconv from 'iconv-lite';
import pkg from '../package.json' with { type: 'json' };

export {
    context, CURRENT_DOC, CURRENT_NODE,
    is_plain_object, get_template,
    prepare_dir, copy_file, read_file, write_file,
    compare, multi_sort, get_object_prop,
    pad_left, pad_right, fixed_hex,
	parse_hex_array, parse_hex_item,
    config_error, elog, ensure_config,
};

const module_path = posix.join(import.meta.dirname.replaceAll('\\', '/'), "..");
const work_path = process.cwd().replaceAll('\\', '/');
const context = {
    module_path,
    work_path,
    version: pkg.version,
    output_zyml: false,
    no_convert: false,
    no_copy: false,
    silent: false,
};

// Output encoding names that mean "UTF-8 with BOM"
const UTF8_BOM_NAMES = ['utf8bom', 'utf8-bom'];

const templates_cache = new Map();
/**
 * Retrieves a template for a given feature.
 *
 * @param {string} feature - the feature for which the template is needed
 * @param {string} template_file - the file containing the template
 * @return {Promise<string>} the template content as a string
 */
async function get_template(template_file, feature) {
    const path = template_file ?? posix.join(module_path, 'src', 'converters', `${feature}.template`);
    const filename = resolve(path);
    if (templates_cache.has(filename)) return templates_cache.get(filename);
    const template = await read_file(filename);
    templates_cache.set(filename, template);
    return template;
}

let CURRENT_DOC;
let CURRENT_NODE;

function elog(msg) {
    if (msg instanceof Error) throw msg;
    throw new Error(msg);
}

/**
 * A SyntaxError that tells where the faulty configuration is.
 *
 * @param {import('yaml').Document} document the document of the node
 * @param {{range?: number[]}} [node] the YAML node at fault
 * @param {string} message
 * @returns {SyntaxError}
 */
function config_error(document, node, message) {
    const where = node?.range && document.gcl ? document.gcl.get_pos_info(...node.range) : '';
    return new SyntaxError(`${message}${where}`);
}

/**
 * parse_hex_array() for a configuration item, the error tells where the item is
 *
 * @param {import('yaml').Document} document the document of the node
 * @param {import('yaml').YAMLMap} node the mapping holding the item
 * @param {string} key
 * @param {string} error_msg
 * @returns {string[]}
 */
function parse_hex_item(document, node, key, error_msg) {
    try {
        return parse_hex_array(node.get(key), error_msg);
    } catch (e) {
        elog(config_error(document, node.get(key, true), e.message));
    }
}

/**
 * Read a configuration item from a YAML mapping, checked and converted.
 * A missing or null item is replaced by the default value.
 *
 * The item is required if the `default_value` argument is not written at all.
 * An explicit `undefined` makes it optional without default, so a trailing
 * `undefined` in a call must not be removed.
 *
 * @template T
 * @param {import('yaml').Document} document the document of the node, to locate errors
 * @param {import('yaml').YAMLMap|import('yaml').Document} node the mapping holding the item
 * @param {string|string[]} key the key, or alternative keys: the first one with a value is used
 * @param {new(value: any) => T} [type] S7 data type of the item, the raw value is returned if omitted
 * @param {*} [default_value] value of a missing item, converted to the type unless undefined or null
 * @returns {T|*}
 */
function ensure_config(document, node, key, type, default_value) {
    // biome-ignore lint/complexity/noArguments: tells an omitted default value from undefined
    const required = arguments.length < 5;
    const keys = [key].flat();

    const found = keys.find(name => node.get(name) != null);
    if (found === undefined) {
        if (required) {
            const names = keys.map(name => `"${name}"`).join(' 或 ');
            elog(config_error(document, node, `缺少必填配置项 ${names}`));
        }
        return type && default_value != null ? new type(default_value) : default_value;
    }

    const value = node.get(found);
    if (!type) return value;
    try {
        return new type(value);
    } catch (e) {
        elog(config_error(document, node.get(found, true), `配置项 "${found}" 有误: ${e.message}`));
    }
}

async function prepare_dir(dir) {
    const parents = dirname(dir);
    await access(parents).catch(async () => {
        await prepare_dir(parents);
    });
    await access(dir).catch(async () => {
        await mkdir(dir).catch(
            err => {
                if (err.code !== 'EEXIST') console.log(err);
            }
        );
    });
}

async function _copy(src, dst) {
    if (typeof src !== 'string' || typeof dst !== 'string') return;
    const d = dst.endsWith('/') ? dst + basename(src) : dst;
    await prepare_dir(dirname(d));
    await cp(src, d, { recursive: true });
}

/**
 * Copy files
 * When the target is a folder, it ends with '/'
 * @param {string} src
 * @param {string|string[]} dst
 */
async function copy_file(src, dst) {
    if (Array.isArray(dst)) {
        // Asynchronous sequential execution
        for (const item of dst) {
            await _copy(src, item);
        }
    } else {
        await _copy(src, dst);
    }
}

async function read_file(filename, options = {}) {
    const encoding = options.encoding ?? 'utf8';
    let exist = true;
    await access(filename).catch(() => {
        exist = false;
    });
    if (exist) {
        const buff = await readFile(filename);
        return iconv.decode(buff, encoding);
    }
    if (!context.silent) console.log(`warning: ${filename} file not found`);
    return '';
}

function LF2CRLF(str) {
    return str.replaceAll('\r', '').replaceAll('\n', '\r\n');
}

function CRLF2LF(str) {
    return str.split('\r\n').join('\n');
}

/**
 * Write content to a file with the given encoding and line ending
 * @param {string} filename
 * @param {string} content
 * @param {object} [options]
 * @param {string} [options.encoding='utf8'] - iconv-lite encoding name, or 'utf8bom'/'utf8-bom' for UTF-8 with BOM
 * @param {string} [options.line_ending='CRLF'] - 'CRLF' or 'LF'
 */
async function write_file(filename, content, { encoding, line_ending } = {}) {
    encoding ??= 'utf8';
    line_ending ??= 'CRLF';
    await prepare_dir(dirname(filename));
    const text = line_ending === "CRLF" ? LF2CRLF(content) : CRLF2LF(content);
    const add_BOM = UTF8_BOM_NAMES.includes(encoding.toLowerCase());
    const buff = add_BOM
        ? iconv.encode(text, 'utf8', { addBOM: true })
        : iconv.encode(text, encoding);
    await writeFile(filename, buff);
}

// Order of the type groups when the two values differ in type, others come last
const TYPE_ORDER = ['number', 'string', 'boolean'];

function to_sortable(value) {
    if (value === null || typeof value !== 'object') return value;
    // S7 values give their number or literal through toPrimitive
    return value[Symbol.toPrimitive]?.('number') ?? String(value);
}

function type_rank(value) {
    const rank = TYPE_ORDER.indexOf(typeof value);
    return rank < 0 ? TYPE_ORDER.length : rank;
}

/**
 * Compare two values in a total order, so that sorting stays consistent.
 * Missing values (null, undefined, NaN) go last in both directions, values of
 * different types are grouped by type.
 *
 * @param {*} a - value 1
 * @param {*} b - value 2
 * @param {boolean} [dec=false] - descending order
 * @returns {number} 1 if a goes after b, -1 if before, 0 if they are equal
 */
function compare(a, b, dec = false) {
    const x = to_sortable(a);
    const y = to_sortable(b);
    const x_missing = x == null || Number.isNaN(x);
    const y_missing = y == null || Number.isNaN(y);
    if (x_missing || y_missing) return x_missing - y_missing;
    const factor = dec ? -1 : 1;
    const rank_diff = type_rank(x) - type_rank(y);
    if (rank_diff) return Math.sign(rank_diff) * factor;
    if (x > y) return factor;
    if (x < y) return -factor;
    return 0;
}

/**
 * Get the nested property value of an object
 * @param {Object} obj - target object
 * @param {string} path - property path, e.g. 'cpu.name'
 * @returns {*} - property value
 */
function get_object_prop(obj, path) {
    return path.split('.').reduce((current, key) => {
        return current?.[key];
    }, obj);
}

/**
 * Custom sort
 * @param {Array} list - list
 * @param {Array} sort - sort rules, the first one is the primary key; left unchanged
 */
function multi_sort(list, sort) {
    if (!Array.isArray(list)) return;
    if (!Array.isArray(sort)) return;
    // pop from a copy, so the caller's sort rules can be reused
    const keys = [...sort];
    while (keys.length) {
        const key = keys.pop();
        const dec = key.startsWith('@');
        const path = dec ? key.slice(1) : key;
        list.sort((a, b) => compare(get_object_prop(a, path), get_object_prop(b, path), dec));
    }
}

/**
 * Fill the left side of the item with placeholders to the specified length
 * If the item itself exceeds this length, intercept the substring of this length on the right side of the item
 * @date 2021-11-17
 * @param {number|string} item
 * @param {number} length
 * @param {string} placeholder=''
 * @returns {string}
 */
function pad_left(item, length, placeholder = ' ') {
    return String(item).padStart(length, placeholder).slice(-length);
}

/**
 * Fill the right side of the item with placeholders to the specified length
 * If the item itself exceeds this length, intercept the substring of this length on the left side of the item
 * @date 2021-11-17
 * @param {number|string} item
 * @param {number} length
 * @param {string} placeholder=''
 * @returns {string}
 */
function pad_right(item, length, placeholder = ' ') {
    return String(item).padEnd(length, placeholder).slice(0, length);
}

function fixed_hex(num, length) {
    const HEX = num?.HEX ?? num?.toString(16) ?? 0;
    return pad_left(HEX, length, '0').toUpperCase();
}

function is_plain_object(obj) {
    if (obj === null || obj === undefined) return false;
    return Object.getPrototypeOf(obj) === Object.prototype;
}

/**
 * Parse a hexadecimal string into an array of bytes
 * @param {string|null} hex_string - string in hexadecimal format, each byte separated by a space
 * @param {string} [error_msg] - error message if the input string is illegal
 * @returns {string[]} - array of bytes, each byte is a 2-character hexadecimal string
 * @throws {SyntaxError} - if the input string is illegal
 */
function parse_hex_array(hex_string, error_msg) {
    if (hex_string == null) return [];
    const data_error = new SyntaxError(
        error_msg ??
        `wrong hex string 错误16进制字符串: "${hex_string}"
        must be a space-separated hexadecimal string
        必须是一个由空格分隔的16进制字符串`
    );
    assert.strictEqual(typeof hex_string, 'string', data_error);
    const str = hex_string.trim();
    assert(/^[0-9a-f]{2}( +[0-9a-f]{2})+$/i.test(str), data_error);
    return str.split(/ +/).map(byte => fixed_hex(byte, 2));
}
