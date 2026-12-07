//! The `citacoes` subcommand: the record's literal excerpts as the input of
//! the citation checker (`verificar_citacoes`), one JSON line each.

use super::registro::{carregar, g};
use super::{required, AuditArgs, AuditOutcome};
use crate::py::{dumps, py_str};
use serde_json::{json, Value};
use std::path::Path;

/// `mapping.get(key, "")`.
fn get_or_empty(item: &Value, key: &str) -> Value {
    item.get(key).cloned().unwrap_or_else(|| Value::String(String::new()))
}

/// Exit code 0 with rows, 2 without literal excerpts (the empty file is
/// still written) and 2 when the record gave only problems (nothing is
/// written; those problems are the result).
pub(super) fn citacoes(args: &AuditArgs, raiz: &Path) -> Result<AuditOutcome, String> {
    let registro = required(args.registro.as_deref(), "registro")?;
    let reg = match carregar(raiz, registro)? {
        Ok(reg) => reg,
        Err(json) => return Ok(AuditOutcome::printed(json)),
    };
    let mut linhas = Vec::new();
    for (ident, excerto) in reg.excertos() {
        if g(excerto, "forma").as_str() != Some("literal") {
            continue;
        }
        let vazio = json!({});
        let fonte = reg.fontes().get(&py_str(g(excerto, "fonte"))).unwrap_or(&vazio);
        linhas.push(json!({
            "citation_id": ident,
            "text": get_or_empty(excerto, "texto"),
            "source": get_or_empty(fonte, "arquivo"),
            "declared_locator": get_or_empty(excerto, "localizador"),
        }));
    }
    let text: String = linhas.iter().map(|l| dumps(l) + "\n").collect();
    let exit_code = if linhas.is_empty() { 2 } else { 0 };
    Ok(AuditOutcome { json: Value::Array(linhas), exit_code, output_text: Some(text) })
}
