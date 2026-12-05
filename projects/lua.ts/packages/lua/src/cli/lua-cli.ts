import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { Cli, ParsedOptions } from '@vmz/commander';
import { createCli } from '@vmz/commander';

import { check, compileNative, highlight, parse, tokens, version } from '../native.ts';
import type { LuaAbiSignatureInput } from '../native.ts';

const localesRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../locales');

function positional(options: ParsedOptions): string | undefined {
    const first = options._[0];
    return typeof first === 'string' && first.length > 0 ? first : undefined;
}

function sourcePath(options: ParsedOptions): string | undefined {
    const value = positional(options);
    return value ? path.resolve(value) : undefined;
}

function buildLuaCli(): Cli {
    const cli = createCli('lua').intro('cli.intro');
    try {
        cli.locales(localesRoot);
    } catch {
        /* locales optional in dev */
    }

    cli.command('version', 'cli.cmd.version').action(() => {
        console.log(version());
        return 0;
    });

    cli.command('parse', 'cli.cmd.parse')
        .option('-j, --json', 'cli.opt.json')
        .action((options: ParsedOptions) => {
            const file = sourcePath(options);
            if (!file) {
                console.error('missing <file>');
                return 2;
            }
            const outcome = parse(readFileSync(file, 'utf8'));
            if (options.json) {
                console.log(JSON.stringify(outcome, null, 2));
            } else if (outcome.ok) {
                console.log(`parsed ${file} (${outcome.tokenCount} token(s), ${outcome.diagnostics.length} diagnostic(s))`);
            } else {
                console.error(outcome.error ?? 'parse failed');
            }
            return outcome.ok ? 0 : 1;
        });

    cli.command('tokens', 'cli.cmd.tokens')
        .option('-j, --json', 'cli.opt.json')
        .action((options: ParsedOptions) => {
            const file = sourcePath(options);
            if (!file) {
                console.error('missing <file>');
                return 2;
            }
            const list = tokens(readFileSync(file, 'utf8'));
            if (options.json) {
                console.log(JSON.stringify(list, null, 2));
            } else {
                for (const token of list) console.log(`${token.kind}\t${token.start}\t${token.end}`);
            }
            return 0;
        });

    cli.command('check', 'cli.cmd.check').action((options: ParsedOptions) => {
        const files = options._.filter((value): value is string => typeof value === 'string');
        if (files.length === 0) {
            console.error('missing <file...>');
            return 2;
        }
        let failed = 0;
        for (const file of files) {
            const resolved = path.resolve(file);
            const diagnostics = check(readFileSync(resolved, 'utf8'));
            if (diagnostics.length === 0) {
                console.log(`${file}: ok`);
                continue;
            }
            failed++;
            console.error(`${file}: ${diagnostics.length} diagnostic(s)`);
            for (const diagnostic of diagnostics) console.error(`  ${diagnostic}`);
        }
        return failed === 0 ? 0 : 1;
    });

    cli.command('highlight', 'cli.cmd.highlight')
        .option('-j, --json', 'cli.opt.json')
        .action((options: ParsedOptions) => {
            const file = sourcePath(options);
            if (!file) {
                console.error('missing <file>');
                return 2;
            }
            const spans = highlight(readFileSync(file, 'utf8'));
            if (options.json) {
                console.log(JSON.stringify(spans, null, 2));
            } else {
                for (const span of spans) console.log(`${span.kind}\t${span.start}\t${span.end}`);
            }
            return 0;
        });

    cli.command('compile', 'cli.cmd.compile')
        .option('--signature <spec...>', 'cli.opt.signature')
        .option('--target <triple>', 'cli.opt.target')
        .option('--out-dir <dir>', 'cli.opt.outDir')
        .action((options: ParsedOptions) => {
            const file = sourcePath(options);
            if (!file) {
                console.error('missing <file>');
                return 2;
            }
            try {
                const signatures = parseSignatures(options.signature);
                const target = typeof options.target === 'string' ? options.target : hostCanonicalTarget();
                const outDirOption = options['out-dir'];
                const outDir = typeof outDirOption === 'string' ? path.resolve(outDirOption) : path.join(path.dirname(file), 'dist-native');
                const artifact = compileNative(readFileSync(file, 'utf8'), signatures, target);
                mkdirSync(outDir, { recursive: true });
                const output = path.join(outDir, `${path.basename(file, path.extname(file))}${artifact.extension}`);
                writeFileSync(output, artifact.bytes);
                writeFileSync(`${output}.json`, `${JSON.stringify({
                    schemaVersion: 1,
                    target: artifact.target,
                    artifact: path.basename(output),
                    exports: artifact.exports,
                }, null, 2)}\n`);
                console.log(output);
                return 0;
            } catch (error) {
                console.error(error instanceof Error ? error.message : String(error));
                return 1;
            }
        });

    return cli;
}

function parseSignatures(value: string | boolean | string[] | undefined): LuaAbiSignatureInput[] {
    if (value === undefined) throw new Error('missing --signature name=number,number->number for every function');
    const specs = Array.isArray(value) ? value : [String(value)];
    return specs.map((spec) => {
        const match = /^([A-Za-z_][A-Za-z0-9_]*)=([a-z0-9_,]*)->([a-z0-9_]+)(?::internal)?$/.exec(spec);
        if (!match) throw new Error(`invalid signature \`${spec}\`; expected name=number,boolean->number[:internal]`);
        const [, name, parameters, returns] = match;
        const exported = !spec.endsWith(':internal');
        return {
            name,
            parameters: parameters.length === 0 ? [] : parameters.split(',').map(parseCarrier),
            returns: parseCarrier(returns),
            exported,
        };
    });
}

function parseCarrier(value: string): 'number' | 'boolean' {
    if (value === 'number' || value === 'f64') return 'number';
    if (value === 'boolean' || value === 'bool') return 'boolean';
    throw new Error(`unsupported Lua ABI carrier \`${value}\``);
}

function hostCanonicalTarget(): string {
    switch (`${process.platform}-${process.arch}`) {
        case 'win32-x64': return 'x86_64-pc-windows-msvc';
        case 'linux-x64': return 'x86_64-unknown-linux-gnu';
        default:
            throw new Error(`native AOT is not implemented for ${process.platform}-${process.arch}; pass --target explicitly`);
    }
}

/** Parse argv and run the Lua CLI (@vmz/commander; capabilities via lua-napi). */
export async function runLuaCli(argv: string[] = process.argv.slice(2)): Promise<number> {
    return buildLuaCli().parse(argv);
}
