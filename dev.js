import mri from 'mri';
import { context, convert } from './src/index.js';
import { get_rules } from './src/rules/index.js';

const argv = mri(process.argv.slice(2), {
    boolean: ['help', 'version', 'silent', 'output-zyml'],
    alias: {
        H: 'help',
        V: 'version',
    }
});
context.output_zyml = argv['output-zyml'];
// mri reads --no-xxx as xxx: false
context.no_convert = argv.convert === false;
context.no_copy = argv.copy === false;
context.silent = argv.silent;
process.chdir('./example');
// A relative path keeps the output identical to test/snapshots/example/
context.work_path = '.';
await convert();
context.no_convert || console.log("\nconverted all YAML to SCL!");

const tasks = await get_rules('./alarms.rml');
for (const { rules } of tasks) {
    await convert({ rules });
}
