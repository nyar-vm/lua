use compiler_target::abstractions::CanonicalTarget;
use language_lua::compiler::{LuaAbiSignature, LuaType};
use language_lua::native;
use napi::bindgen_prelude::{Buffer, Error, Result};
use napi_derive::napi;

/// One explicit Lua export signature.
#[napi(object)]
pub struct LuaAbiSignatureInput {
    /// Function name in source.
    pub name: String,
    /// Parameter carriers in declaration order: `number` or `boolean`.
    pub parameters: Vec<String>,
    /// Single return carrier: `number` or `boolean`.
    pub returns: String,
    /// Whether to export this symbol from the native library.
    pub exported: bool,
}

/// Frozen C ABI signature of one compiled export.
#[napi(object)]
pub struct LuaNativeExportInfo {
    /// Public C identifier.
    pub name: String,
    /// Parameter carrier tags (`f64` / `bool`).
    pub parameters: Vec<String>,
    /// Parameter declaration names.
    pub parameter_names: Vec<String>,
    /// Return carrier tag.
    pub returns: String,
}

/// Native Lua library compilation result.
#[napi(object)]
pub struct LuaNativeCompileOutcome {
    /// Encoded PE/ELF shared library.
    pub bytes: Buffer,
    /// `.dll` or `.so`.
    pub extension: String,
    /// Frozen export signatures.
    pub exports: Vec<LuaNativeExportInfo>,
    /// Canonical target identity.
    pub target: String,
}

fn parse_type(carrier: &str) -> Result<LuaType> {
    match carrier {
        "number" | "f64" => Ok(LuaType::Number),
        "boolean" | "bool" => Ok(LuaType::Boolean),
        other => Err(Error::from_reason(format!("unsupported Lua ABI carrier `{other}`; expected number or boolean"))),
    }
}

/// Compile Lua source to a native C ABI library using explicit ABI facts.
#[napi]
pub fn lua_compile_native(
    source: String,
    signatures: Vec<LuaAbiSignatureInput>,
    target: String,
) -> Result<LuaNativeCompileOutcome> {
    let signatures = signatures
        .into_iter()
        .map(|signature| {
            Ok(LuaAbiSignature {
                name: signature.name,
                parameters: signature.parameters.iter().map(|carrier| parse_type(carrier)).collect::<Result<Vec<_>>>()?,
                return_type: parse_type(&signature.returns)?,
                exported: signature.exported,
            })
        })
        .collect::<Result<Vec<_>>>()?;
    let canonical = CanonicalTarget::parse(&target)
        .map_err(|error| Error::from_reason(format!("invalid canonical target `{target}`: {error}")))?;
    let artifact = native::compile_to_native(&source, &signatures, canonical).map_err(Error::from_reason)?;
    Ok(LuaNativeCompileOutcome {
        bytes: artifact.bytes.into(),
        extension: artifact.extension,
        exports: artifact
            .exports
            .into_iter()
            .map(|export| LuaNativeExportInfo {
                name: export.public_name,
                parameters: export.parameters,
                parameter_names: export.parameter_names,
                returns: export.returns,
            })
            .collect(),
        target: canonical.to_string(),
    })
}
