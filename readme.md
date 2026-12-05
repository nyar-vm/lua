# lua

Lua language services packaged for Node.js.

The parser, lexer and highlighter live in Boost `language.lua` / `data.text.lua`.
This repository ships the Node-API export layer and the npm packages around it.
It does not implement or embed a Lua virtual machine.

## Layout

| Path | Role |
|------|------|
| `projects/lua.rs/lua-npai` | `lua-napi` Node-API addon (Rust) |
| `projects/lua.ts/platforms/*` | Prebuilt `.node` addons per host |
| `projects/lua.ts/projects/lua` | Main package: CLI (`@vmz/commander`) + API |
| `projects/lua.ts/projects/lua-harness` | Diagnostics and parse-latency tuning |
| `projects/lua.ts/projects/lua-skills` | Agent guides |
| `projects/lua.ts/homepage` | VMZ homepage; user docs at `/d/*` (multilingual) |
| `documentation` | Maintainer handbook (English) |

## Build

```bash
cargo check --workspace
node scripts/build-napi.mjs napi          # build addon, copy into the host platform package
node scripts/build-npm-package-js.mjs
```

## CLI

```bash
lua version
lua parse file.lua --json
lua tokens file.lua
lua check src/*.lua
lua highlight file.lua
luac                           # placeholder entry, exits with a notice
lua-harness bench file.lua -n 200
```

## License

MIT
