import { createRequire } from 'node:module';
import { arch, platform } from 'node:os';

/** Kind and byte span of a lexical or syntax leaf. */
export type TokenSpan = {
    kind: string;
    start: number;
    end: number;
};

/** Syntax tree node. */
export type SyntaxNode = {
    kind: string;
    start: number;
    end: number;
    children: SyntaxNode[];
};

/** Result of `luaParse`. */
export type ParseOutcome = {
    ok: boolean;
    error: string | null;
    diagnostics: string[];
    root: SyntaxNode | null;
    tokenCount: number;
};

/** Highlight span. */
export type HighlightSpan = {
    start: number;
    end: number;
    kind: 'keyword' | 'string' | 'number' | 'comment' | 'macro' | 'identifier' | 'operator' | string;
};

/** Explicit ABI fact for one Lua function. */
export type LuaAbiSignatureInput = {
    name: string;
    parameters: Array<'number' | 'boolean' | 'f64' | 'bool'>;
    returns: 'number' | 'boolean' | 'f64' | 'bool';
    exported: boolean;
};

/** Frozen C ABI signature of one compiled export. */
export type LuaNativeExportInfo = {
    name: string;
    parameters: string[];
    parameterNames: string[];
    returns: string;
};

/** Result of native AOT compilation. */
export type LuaNativeCompileOutcome = {
    bytes: Uint8Array;
    extension: string;
    exports: LuaNativeExportInfo[];
    target: string;
};

/** Structured capability surface exported by `lua-napi`. */
type LuaNativeAddon = {
    luaVersion(): string;
    luaParse(source: string): ParseOutcome;
    luaTokens(source: string): TokenSpan[];
    luaCheck(source: string): string[];
    luaHighlight(source: string): HighlightSpan[];
    luaCompileNative(source: string, signatures: LuaAbiSignatureInput[], target: string): LuaNativeCompileOutcome;
};

const require = createRequire(import.meta.url);

/** Host triple used for platform-named native binaries (`lua.<triple>.node`). */
export function platformTriple(): string {
    const os = platform();
    const cpu = arch();
    if (os === 'win32' && cpu === 'x64') return 'win32-x64-msvc';
    if (os === 'linux' && cpu === 'x64') return 'linux-x64-gnu';
    if (os === 'darwin' && cpu === 'arm64') return 'darwin-arm64';
    if (os === 'darwin' && cpu === 'x64') return 'darwin-x64';
    return `${os}-${cpu}`;
}

/** npm platform short id (`win32-x64`, …) from host OS. */
export function platformShort(triple: string = platformTriple()): string {
    if (triple.startsWith('win32-')) return 'win32-x64';
    if (triple.startsWith('linux-')) return 'linux-x64';
    if (triple === 'darwin-arm64') return 'darwin-arm64';
    if (triple === 'darwin-x64') return 'darwin-x64';
    return triple;
}

/** Host triple used for platform-named native binaries. */
export function nativeBinaryName(triple: string = platformTriple()): string {
    return `lua.${triple}.node`;
}

/** npm platform id for the current host OS/arch. */
export function hostPlatformKey(): string {
    return `${platform()}-${arch()}`;
}

/** Platform binding package for the host (`@nyar/lua-<short>`). */
function platformPackageName(): string {
    return `@nyar/lua-${platformShort()}`;
}

/** Shape of the platform package entry (`index.mjs`: default binding + `nativePath`). */
type PlatformModule = {
    default?: LuaNativeAddon;
    nativePath?: string;
};

/**
 * Load the platform package through Node module resolution only — the `.node`
 * is a module, so there is no fs candidate probing here.
 */
function loadPlatformModule(): PlatformModule {
    const packageName = platformPackageName();
    try {
        return require(packageName) as PlatformModule;
    } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        throw new Error(`lua native addon not installed for ${packageName} (host ${hostPlatformKey()}). Run: node scripts/build-napi.mjs napi\n${reason}`);
    }
}

/**
 * Native `.node` path for child-process handoff (`<NAME>_NATIVE`-style env).
 *
 * `LUA_NATIVE` overrides resolution: used to validate a freshly built addon.
 */
export function resolveNativePath(): string {
    const override = process.env.LUA_NATIVE;
    if (override && override.trim().length > 0) return override;
    const nativePath = loadPlatformModule().nativePath;
    if (!nativePath) throw new Error(`${platformPackageName()} does not export \`nativePath\``);
    return nativePath;
}

let nativeAddon: LuaNativeAddon | undefined;

/** Load the lua-napi binding for the current platform. */
export function loadNative(): LuaNativeAddon {
    if (nativeAddon) return nativeAddon;
    const override = process.env.LUA_NATIVE;
    if (override && override.trim().length > 0) {
        nativeAddon = require(override) as LuaNativeAddon;
        return nativeAddon;
    }
    const platform = loadPlatformModule();
    nativeAddon = (platform.default ?? platform) as LuaNativeAddon;
    return nativeAddon;
}

/** Binding version. */
export function version(): string {
    return loadNative().luaVersion();
}

/** Parse Lua source and return the syntax tree. */
export function parse(source: string): ParseOutcome {
    return loadNative().luaParse(source);
}

/** Lexical leaves. */
export function tokens(source: string): TokenSpan[] {
    return loadNative().luaTokens(source);
}

/** Diagnostics. */
export function check(source: string): string[] {
    return loadNative().luaCheck(source);
}

/** Keyword/string/number/comment/macro/identifier/operator spans. */
export function highlight(source: string): HighlightSpan[] {
    return loadNative().luaHighlight(source);
}

/** Compile Lua to a native C ABI library with explicit function signatures. */
export function compileNative(source: string, signatures: LuaAbiSignatureInput[], target: string): LuaNativeCompileOutcome {
    return loadNative().luaCompileNative(source, signatures, target);
}
