//! The `tabelas` subcommand: the genealogy of the themes (theme, codes,
//! excerpts and their sources), in Markdown, made from the record alone.

use super::idioma::{frase, idioma_de, Idioma};
use super::registro::{carregar, conferir_estrutura, diff_temas, estado, g};
use super::{required, AuditArgs, AuditOutcome};
use crate::py::{iter_or_empty, lookup, py_str, truthy, Crash, BAD_VALUE};
use serde_json::{json, Value};
use std::path::Path;

/// `f"{mapping.get(key, '')}"`.
fn get_or_empty(item: &Value, key: &str) -> String {
    item.get(key).map(py_str).unwrap_or_default()
}

/// `", ".join(values)`: every element must be a string.
fn join(values: &[Value]) -> Result<String, Crash> {
    let parts: Option<Vec<&str>> = values.iter().map(Value::as_str).collect();
    Ok(parts.ok_or(BAD_VALUE)?.join(", "))
}

fn linhas(reg: &mut super::registro::Registro, idioma: Idioma) -> Result<Vec<String>, Crash> {
    conferir_estrutura(reg)?;
    let mut saida: Vec<String> = vec!["# Genealogia gerada do registro de evidências".into(), String::new()];
    saida.push(
        "Gerado por `auditar_analise.py tabelas`. Não editar à mão: corrigir o registro e gerar de novo.".into(),
    );
    let vazio = json!({});
    for (fase, titulo) in [("final", "Temas finais"), ("candidato", "Temas candidatos")] {
        let temas = reg.temas(fase);
        if temas.is_empty() {
            continue;
        }
        saida.extend([String::new(), format!("## {titulo}"), String::new()]);
        for (tema_id, tema) in &temas {
            let origem = join(&iter_or_empty(g(tema, "origem"))?)?;
            let origem = if origem.is_empty() { "—".to_string() } else { origem };
            saida.extend([
                format!("### {tema_id} — {}", py_str(g(tema, "nome"))),
                String::new(),
                format!("- conceito organizador: {}", py_str(g(tema, "conceito"))),
            ]);
            if fase == "final" {
                saida.push(format!("- origem: {origem}"));
            }
            saida.extend([
                String::new(),
                "| Código | Rótulo | Excerto | Forma | Fonte | Localizador |".into(),
                "|---|---|---|---|---|---|".into(),
            ]);
            for codigo_id in iter_or_empty(g(tema, "codigos"))? {
                let codigo = lookup(reg.codigos(), &codigo_id)?.unwrap_or(&vazio);
                let excertos = g(codigo, "excertos");
                let excertos =
                    if truthy(excertos) { iter_or_empty(excertos)? } else { vec![Value::String(String::new())] };
                for excerto_id in excertos {
                    let excerto = lookup(reg.excertos(), &excerto_id)?.unwrap_or(&vazio);
                    saida.push(format!(
                        "| {} | {} | {} | {} | {} | {} |",
                        py_str(&codigo_id),
                        get_or_empty(codigo, "rotulo"),
                        py_str(&excerto_id),
                        frase(idioma, &get_or_empty(excerto, "forma")),
                        get_or_empty(excerto, "fonte"),
                        frase(idioma, &get_or_empty(excerto, "localizador")),
                    ));
                }
            }
            saida.push(String::new());
        }
    }
    let fora: Vec<(String, Value)> = reg
        .codigos()
        .iter()
        .filter(|(_, c)| estado(c).as_str() != Some("ativo"))
        .map(|(k, c)| (k.clone(), c.clone()))
        .collect();
    if !fora.is_empty() {
        saida.extend([
            "## Códigos fundidos, recusados ou tratados como resíduo".into(),
            String::new(),
            "| Código | Rótulo | Estado | Destino ou justificativa |".into(),
            "|---|---|---|---|".into(),
        ]);
        for (codigo_id, codigo) in &fora {
            // `codigo.get('destino') or codigo.get('justificativa') or ''`.
            let destino = [g(codigo, "destino"), g(codigo, "justificativa")]
                .into_iter()
                .find(|v| truthy(v))
                .map(py_str)
                .unwrap_or_default();
            saida.push(format!(
                "| {codigo_id} | {} | {} | {destino} |",
                get_or_empty(codigo, "rotulo"),
                frase(idioma, &py_str(g(codigo, "estado"))),
            ));
        }
        saida.push(String::new());
    }
    let diferenca = diff_temas(reg)?;
    if truthy(&diferenca) {
        saida.extend([
            "## De candidatos a finais".into(),
            String::new(),
            format!("- efeito da contestação: {}", py_str(&diferenca["efeito"])),
        ]);
        for chave in ["fusoes", "divisoes", "abandonos", "novos"] {
            let itens = join(diferenca[chave].as_array().map(Vec::as_slice).unwrap_or_default())?;
            let itens = if itens.is_empty() { "nenhum".to_string() } else { itens };
            saida.push(format!("- {chave}: {itens}"));
        }
        saida.push(String::new());
    }
    Ok(saida.iter().map(|l| frase(idioma, l)).collect())
}

/// Exit code 0 when the tables are written; 2 when the record gave only
/// problems (nothing is written; those problems are the result).
pub(super) fn tabelas(args: &AuditArgs, raiz: &Path) -> Result<AuditOutcome, String> {
    let registro = required(args.registro.as_deref(), "registro")?;
    let mut reg = match carregar(raiz, registro)? {
        Ok(reg) => reg,
        Err(json) => return Ok(AuditOutcome::printed(json)),
    };
    let text = linhas(&mut reg, idioma_de(args))?.join("\n") + "\n";
    Ok(AuditOutcome { json: Value::String(text.clone()), exit_code: 0, output_text: Some(text) })
}
