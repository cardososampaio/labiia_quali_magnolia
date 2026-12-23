//! The ATR skill's scripts as tools the model calls, over the working folder
//! of one analysis. The checks themselves live in the `labiia-atr` crate;
//! this file only maps the tool's paths onto the folder.
//!
//! Every path comes through the workspace gate: what is read is resolved for
//! reading, and the result file is written by the program through the same
//! gate as the model's own files, so it may be any name the model could
//! write (such as `manifesto-corpus.jsonl` or `verificacao-citacoes.jsonl`
//! at the root) and never one of the program's files or read-only folders.

use super::workspace::{dir_in, resolve_in, write_file_in, Access};
use labiia_atr::citacoes::{self, Fontes};
use labiia_atr::AuditArgs;
use serde_json::{json, Map, Value};
use std::path::{Component, Path};

fn text<'a>(params: &'a Value, key: &str) -> Result<&'a str, String> {
    params
        .get(key)
        .and_then(Value::as_str)
        .ok_or_else(|| "invalid-params".to_string())
}

/// Count of rows per status, in order of first appearance; inventory rows
/// (which have no status) are counted as files. A lone invalid row also
/// carries its short reason, which never names a file.
fn summary(rows: &[Value]) -> Value {
    let mut counts = Map::new();
    for row in rows {
        let key = row.get("status").and_then(Value::as_str).unwrap_or("arquivos");
        let n = counts.get(key).and_then(Value::as_u64).unwrap_or(0) + 1;
        counts.insert(key.to_string(), n.into());
    }
    if let [row] = rows
        && row["status"] == "invalid_record"
        && let Some(error) = row.get("error")
    {
        counts.insert("erro".into(), error.clone());
    }
    Value::Object(counts)
}

/// Most failed citations listed in one answer: enough to fix a round of
/// citations, short enough not to fill the model's context.
const MAX_FAILURES: usize = 50;
/// A citation id is the model's own label; a longer one is cut.
const MAX_ID_CHARS: usize = 100;
/// Failures that carry the candidate text from the corpus, per answer.
const MAX_WITH_TEXT: usize = 20;
/// Longest candidate text copied into the answer, in characters. A longer
/// one is left out, never cut: a cut excerpt copied as literal would fail
/// the check again.
const MAX_CANDIDATE_CHARS: usize = 600;

/// The candidate the check found for a citation: for `relocalizado`, the
/// exact text and where it is; for `substituir`, the similar text, where it
/// is and its similarity.
fn candidate(row: &Value) -> Option<Value> {
    let get = |key: &str| row.get(key).and_then(Value::as_str);
    let (text, source, locator) = match get("status")? {
        "relocalizado" => (get("candidate_exact")?, get("relocated_source"), get("relocated_locator")),
        "substituir" => (get("suggested_text")?, get("suggested_source"), get("suggested_locator")),
        _ => return None,
    };
    let mut out = serde_json::Map::new();
    if text.chars().count() <= MAX_CANDIDATE_CHARS {
        out.insert("candidato".into(), text.into());
    } else {
        out.insert("candidato_longo".into(), true.into());
    }
    if let Some(source) = source {
        out.insert("fonte".into(), source.into());
    }
    if let Some(locator) = locator.filter(|l| !l.is_empty()) {
        out.insert("localizador".into(), locator.into());
    }
    if let Some(similarity) = row.get("similaridade").filter(|v| v.is_number()) {
        out.insert("similaridade".into(), similarity.clone());
    }
    Some(Value::Object(out))
}

/// The citations of a check that are not `verified_exact`, in file order:
/// their id, status and, for an invalid record, its line in the input. The
/// first 20 that the check could relocate or replace also carry the
/// candidate text from the corpus, its source and locator, so the model
/// fixes each one with a single edit, without reading the whole result
/// file. The model may read that text anyway; it never goes to events,
/// error records or the Diagnostics report, which only see the counts.
fn failures(rows: &[Value]) -> Vec<Value> {
    let mut with_text = 0;
    rows.iter()
        .filter(|row| row.get("status").and_then(Value::as_str) != Some("verified_exact"))
        .take(MAX_FAILURES)
        .map(|row| {
            let id: String = row
                .get("citation_id")
                .and_then(Value::as_str)
                .unwrap_or("")
                .chars()
                .take(MAX_ID_CHARS)
                .collect();
            let mut out = json!({ "citation_id": id, "status": row.get("status").cloned().unwrap_or(Value::Null) });
            if let Some(line) = row.get("input_line").filter(|v| v.is_u64()) {
                out["linha"] = line.clone();
            }
            if with_text < MAX_WITH_TEXT
                && let Some(Value::Object(found)) = candidate(row)
            {
                with_text += 1;
                for (key, value) in found {
                    out[key] = value;
                }
            }
            out
        })
        .collect()
}

/// `verificar_citacoes` in one of its two modes:
/// - `{ modo: "inventario", dir, output }`;
/// - `{ modo: "verificar", input, base, output }`.
///
/// Answers `{ exit_code, linhas, resumo }`, and in `verificar` also `falhas`
/// (at most 50, see [`failures`]); the rows themselves are in `output`.
pub fn verificar_citacoes_in(data_dir: &Path, params: &Value) -> Result<Value, String> {
    let id = text(params, "id")?;
    let output_rel = text(params, "output")?;
    // The result's name is checked before any work is done.
    let output = resolve_in(data_dir, id, output_rel, Access::Write).map_err(|e| in_argument(e, "output"))?;
    let modo = text(params, "modo")?;
    let (rows, exit_code) = match modo {
        "inventario" => {
            let dir = resolve_in(data_dir, id, text(params, "dir")?, Access::ModelRead).map_err(|e| in_argument(e, "dir"))?;
            let (rows, valid) = citacoes::inventory(&dir, Some(&output));
            (rows, citacoes::inventory_exit_code(valid))
        }
        "verificar" => {
            let input = resolve_in(data_dir, id, text(params, "input")?, Access::ModelRead).map_err(|e| in_argument(e, "input"))?;
            let base_rel = text(params, "base")?;
            let base = resolve_in(data_dir, id, base_rel, Access::ModelRead).map_err(|e| in_argument(e, "base"))?;
            // A citation's source goes through the same gate, under `base`;
            // a source the gate refuses is reported as missing.
            let fontes = Fontes::confined(&base)
                .excluding(&[&input, &output])
                .resolving_with(|source| {
                    resolve_in(data_dir, id, &format!("{base_rel}/{source}"), Access::ModelRead).ok()
                });
            let raw = std::fs::read(&input).ok();
            citacoes::verify_jsonl(raw.as_deref(), &fontes)
        }
        _ => return Err("invalid-params".into()),
    };
    write_file_in(data_dir, id, output_rel, &citacoes::jsonl(&rows))?;
    let mut reply = json!({ "exit_code": exit_code, "linhas": rows.len(), "resumo": summary(&rows) });
    if modo == "verificar" {
        reply["falhas"] = failures(&rows).into();
    }
    Ok(reply)
}

/// The gate's short code with the argument it refers to, e.g.
/// `invalid-path em registro`: the model learns which path to fix.
fn in_argument(code: String, key: &str) -> String {
    format!("{code} em {key}")
}

/// A path the audit reads, checked by the workspace gate and given back
/// relative to the analysis folder (in the gate's NFC form).
fn read_path(data_dir: &Path, id: &str, dir: &Path, rel: &str) -> Result<String, String> {
    let target = resolve_in(data_dir, id, rel, Access::ModelRead)?;
    let inside = target.strip_prefix(dir).map_err(|_| "outside".to_string())?;
    let parts: Vec<String> = inside
        .components()
        .filter_map(|c| match c {
            Component::Normal(n) => Some(n.to_string_lossy().into_owned()),
            _ => None,
        })
        .collect();
    Ok(parts.join("/"))
}

fn optional_text<'a>(params: &'a Value, key: &str) -> Result<Option<&'a str>, String> {
    match params.get(key) {
        None | Some(Value::Null) => Ok(None),
        Some(Value::String(s)) => Ok(Some(s)),
        Some(_) => Err("invalid-params".into()),
    }
}

fn text_list<'a>(params: &'a Value, key: &str) -> Result<Vec<&'a str>, String> {
    match params.get(key) {
        None | Some(Value::Null) => Ok(Vec::new()),
        Some(Value::Array(items)) => items
            .iter()
            .map(|v| v.as_str().ok_or_else(|| "invalid-params".to_string()))
            .collect(),
        Some(_) => Err("invalid-params".into()),
    }
}

/// Counts by a field's value, in order of first appearance.
fn counts_by<'a>(items: impl IntoIterator<Item = &'a Value>, key: &str) -> Map<String, Value> {
    let mut counts = Map::new();
    for item in items {
        let value = item.get(key).and_then(Value::as_str).unwrap_or("").to_string();
        let n = counts.get(&value).and_then(Value::as_u64).unwrap_or(0) + 1;
        counts.insert(value, n.into());
    }
    counts
}

fn array<'a>(json: &'a Value, key: &str) -> &'a [Value] {
    json.get(key).and_then(Value::as_array).map(Vec::as_slice).unwrap_or_default()
}

/// Findings listed by code and place in an audit's answer, errors first.
const MAX_PROBLEMS: usize = 20;
/// A finding's place is an id, a line, a file or a source name; a longer
/// one is cut.
const MAX_REF_CHARS: usize = 100;

/// What the model is told of an audit without opening `output`: counts,
/// codes and statuses, and the code and place (`ref`: an id, a line, a
/// file) of the first findings, never the message, which may quote the text.
fn audit_summary(subcomando: &str, json: &Value) -> Value {
    if json.get("erros").is_some() {
        let erros = array(json, "erros");
        let alertas = array(json, "alertas");
        let codigos = counts_by(erros.iter().chain(alertas), "codigo");
        let problemas: Vec<Value> = erros
            .iter()
            .chain(alertas)
            .take(MAX_PROBLEMS)
            .map(|item| {
                let mut out = json!({ "codigo": item.get("codigo").cloned().unwrap_or(Value::Null) });
                let place: String = item.get("ref").and_then(Value::as_str).unwrap_or("").chars().take(MAX_REF_CHARS).collect();
                if !place.is_empty() {
                    out["ref"] = place.into();
                }
                out
            })
            .collect();
        return json!({ "erros": erros.len(), "alertas": alertas.len(), "codigos": codigos, "problemas": problemas });
    }
    match subcomando {
        "citacoes" => json!({ "excertos_literais": json.as_array().map_or(0, Vec::len) }),
        "tabelas" => json!({ "linhas": json.as_str().map_or(0, |t| t.lines().count()) }),
        "privacidade" => {
            let candidatos = array(json, "candidatos");
            json!({ "candidatos": candidatos.len(), "classes": counts_by(candidatos, "classe") })
        }
        "sobrealegacao" => {
            let itens = array(json, "itens");
            let negados = itens.iter().filter(|i| i["negado_na_frase"] == true).count();
            json!({ "itens": itens.len(), "classes": counts_by(itens, "classe"), "negados": negados })
        }
        "homogeneizacao" => {
            let pares = array(json, "pares");
            let em_alerta = pares.iter().filter(|p| p["alerta"] == true).count();
            json!({ "pares": pares.len(), "pares_em_alerta": em_alerta, "limiar": json["limiar"] })
        }
        "aptidao" => {
            let mut resumo = json!({ "resultado": json["resultado"] });
            if let Some(partes) = json.get("partes") {
                resumo["partes"] = partes.clone();
            }
            resumo
        }
        _ => json!({}),
    }
}

/// `auditar_analise`: `{ id, subcomando, output, registro?, verificacao?,
/// relatorio?: [..], saida?, templates?, manifesto?, leitura?, nomes?,
/// relatorios?: [..], limiar?, respostas? }` (the tool's arguments are
/// described by `labiia_atr::DESCRICAO_FERRAMENTA`).
///
/// Every path is read through the workspace gate (so `templates` may be
/// `skill/templates`, and `aptidao` reads the program's copy of the skill's
/// micro-corpus), and the result is written by the program to `output`
/// through the same gate as the model's files. Answers `{ exit_code, resumo }`;
/// when the script writes nothing (a record that gave only problems, exit
/// code 2), the answer also carries that result in `resultado`.
pub fn auditar_in(data_dir: &Path, params: &Value) -> Result<Value, String> {
    let id = text(params, "id")?;
    let subcomando = text(params, "subcomando")?;
    let output_rel = text(params, "output")?;
    // The result's name is checked before any work is done.
    resolve_in(data_dir, id, output_rel, Access::Write).map_err(|e| in_argument(e, "output"))?;
    let dir = dir_in(data_dir, id)?;
    // A path the gate refuses says which argument it came from, so the
    // model corrects it without reading the script.
    let read = |key: &str| -> Result<Option<String>, String> {
        optional_text(params, key)?
            .map(|rel| read_path(data_dir, id, &dir, rel).map_err(|e| in_argument(e, key)))
            .transpose()
    };
    let read_all = |key: &str| -> Result<Vec<String>, String> {
        text_list(params, key)?
            .into_iter()
            .map(|rel| read_path(data_dir, id, &dir, rel).map_err(|e| in_argument(e, key)))
            .collect()
    };
    let limiar = match params.get("limiar") {
        None | Some(Value::Null) => None,
        Some(v) => Some(v.as_f64().ok_or("invalid-params")?),
    };
    let args = AuditArgs {
        registro: read("registro")?,
        verificacao: read("verificacao")?,
        relatorio: read_all("relatorio")?,
        saida: read("saida")?,
        templates: read("templates")?,
        manifesto: read("manifesto")?,
        leitura: read("leitura")?,
        nomes: read("nomes")?,
        relatorios: read_all("relatorios")?,
        limiar,
        respostas: read("respostas")?,
        // The program writes the result itself, below.
        output: None,
        idioma: params.get("idioma").and_then(Value::as_str).map(str::to_string),
    };
    let outcome = labiia_atr::auditar(subcomando, &args, &dir)?;
    let mut reply = json!({ "exit_code": outcome.exit_code, "resumo": audit_summary(subcomando, &outcome.json) });
    match &outcome.output_text {
        Some(text) => write_file_in(data_dir, id, output_rel, text)?,
        None => reply["resultado"] = outcome.json,
    }
    Ok(reply)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::labiia::ai::workspace::{create_in, AnalysisKind};

    fn analysis() -> tempfile::TempDir {
        let root = tempfile::tempdir().unwrap();
        create_in(root.path(), "a1", AnalysisKind::Atr, &json!({ "projectId": "p" })).unwrap();
        let corpus = root.path().join("ia-analises/a1/corpus");
        std::fs::write(corpus.join("d1.txt"), "Primeira fala literal.\nOutra fala.\n").unwrap();
        std::fs::write(root.path().join("ia-analises/a1/segredo.txt"), "fala secreta.\n").unwrap();
        root
    }

    fn folder(root: &tempfile::TempDir) -> std::path::PathBuf {
        root.path().join("ia-analises/a1")
    }

    #[test]
    fn inventory_writes_the_manifest_at_the_root_and_summarises_it() {
        let root = analysis();
        let out = verificar_citacoes_in(
            root.path(),
            &json!({ "id": "a1", "modo": "inventario", "dir": "corpus", "output": "manifesto-corpus.jsonl" }),
        )
        .unwrap();
        assert_eq!(out, json!({ "exit_code": 0, "linhas": 1, "resumo": { "arquivos": 1 } }));
        let manifest = std::fs::read_to_string(folder(&root).join("manifesto-corpus.jsonl")).unwrap();
        assert!(manifest.starts_with("{\"source\": \"d1.txt\", \"bytes\": 35, \"lines\": 2, "));
    }

    #[test]
    fn verification_reads_sources_only_under_the_base_and_writes_the_result() {
        let root = analysis();
        let records = [
            json!({ "citation_id": "Q1", "text": "Primeira fala literal.", "source": "d1.txt", "declared_locator": "linha 1" }),
            json!({ "citation_id": "Q2", "text": "fala secreta.", "source": "../segredo.txt", "declared_locator": "" }),
            json!({ "citation_id": "Q3", "text": "fala secreta.", "source": "C:/x/segredo.txt", "declared_locator": "" }),
        ];
        let input: String = records.iter().map(|r| format!("{r}\n")).collect();
        std::fs::write(folder(&root).join("citacoes.jsonl"), input).unwrap();
        let out = verificar_citacoes_in(
            root.path(),
            &json!({ "id": "a1", "modo": "verificar", "input": "citacoes.jsonl", "base": "corpus", "output": "verificacao-citacoes.jsonl" }),
        )
        .unwrap();
        assert_eq!(
            out,
            json!({
                "exit_code": 1,
                "linhas": 3,
                "resumo": { "verified_exact": 1, "source_missing": 2 },
                "falhas": [
                    { "citation_id": "Q2", "status": "source_missing" },
                    { "citation_id": "Q3", "status": "source_missing" }
                ]
            })
        );
        let written = std::fs::read_to_string(folder(&root).join("verificacao-citacoes.jsonl")).unwrap();
        assert_eq!(written.lines().count(), 3);
        // The text of a file outside the corpus never reaches the result.
        assert!(!written.contains("relocalizado") && !written.contains("substituir"));
    }

    #[test]
    fn the_failed_citations_come_back_by_id_and_status_and_at_most_fifty() {
        let root = analysis();
        let mut input = String::from("isto não é json\n");
        for n in 0..60 {
            let record = json!({ "citation_id": format!("Q{n}"), "text": "Fala que não existe no corpus.", "source": "d1.txt", "declared_locator": "" });
            input.push_str(&format!("{record}\n"));
        }
        let ok = json!({ "citation_id": "OK", "text": "Primeira fala literal.", "source": "d1.txt", "declared_locator": "" });
        input.push_str(&format!("{ok}\n"));
        std::fs::write(folder(&root).join("citacoes.jsonl"), input).unwrap();
        let out = verificar_citacoes_in(
            root.path(),
            &json!({ "id": "a1", "modo": "verificar", "input": "citacoes.jsonl", "base": "corpus", "output": "v.jsonl" }),
        )
        .unwrap();
        let falhas = out["falhas"].as_array().unwrap();
        assert_eq!(falhas.len(), 50);
        // The invalid record says its line, so the model can find it.
        assert_eq!(falhas[0]["status"], "invalid_record");
        assert_eq!(falhas[0]["linha"], 1);
        assert_eq!(falhas[1]["citation_id"], "Q0");
        assert!(falhas.iter().all(|f| f["citation_id"] != "OK"));
        // A citation the check could not place carries no text of its own.
        let text = serde_json::to_string(&out).unwrap();
        assert!(!text.contains("Fala que não existe") && !text.contains("Primeira fala"));
        // The inventory has no citations and answers no failures.
        let inventory = verificar_citacoes_in(
            root.path(),
            &json!({ "id": "a1", "modo": "inventario", "dir": "corpus", "output": "m.jsonl" }),
        )
        .unwrap();
        assert!(inventory.get("falhas").is_none());
    }

    #[test]
    fn a_relocated_or_replaceable_citation_comes_back_with_its_candidate_source_and_locator() {
        let root = analysis();
        std::fs::write(folder(&root).join("corpus/d2.txt"), format!("{}\nFala longa.\n", "palavra ".repeat(100))).unwrap();
        let records = [
            // Only case and spacing differ: relocated in the declared source.
            json!({ "citation_id": "R1", "text": "primeira  FALA literal.", "source": "d1.txt", "declared_locator": "" }),
            // Close enough to be offered as a replacement.
            json!({ "citation_id": "S1", "text": "Primeira fala literais.", "source": "d1.txt", "declared_locator": "" }),
            // A candidate over 600 characters is left out, never cut.
            json!({ "citation_id": "L1", "text": "PALAVRA ".repeat(100), "source": "d2.txt", "declared_locator": "" }),
        ];
        let input: String = records.iter().map(|r| format!("{r}\n")).collect();
        std::fs::write(folder(&root).join("citacoes.jsonl"), input).unwrap();
        let out = verificar_citacoes_in(
            root.path(),
            &json!({ "id": "a1", "modo": "verificar", "input": "citacoes.jsonl", "base": "corpus", "output": "v.jsonl" }),
        )
        .unwrap();
        let falhas = out["falhas"].as_array().unwrap();
        assert_eq!(falhas[0]["status"], "relocalizado");
        assert_eq!(falhas[0]["candidato"], "Primeira fala literal.");
        assert_eq!(falhas[0]["fonte"], "d1.txt");
        assert!(falhas[0]["localizador"].as_str().is_some_and(|l| !l.is_empty()));
        assert_eq!(falhas[1]["status"], "substituir");
        assert_eq!(falhas[1]["candidato"], "Primeira fala literal.");
        assert!(falhas[1]["similaridade"].as_f64().is_some_and(|s| s >= 0.8));
        assert_eq!(falhas[2]["status"], "relocalizado");
        assert!(falhas[2].get("candidato").is_none());
        assert_eq!(falhas[2]["candidato_longo"], true);
    }

    #[test]
    fn at_most_twenty_failures_carry_candidate_text() {
        let root = analysis();
        let record = json!({ "citation_id": "R", "text": "primeira  FALA literal.", "source": "d1.txt", "declared_locator": "" });
        let input: String = (0..25).map(|_| format!("{record}\n")).collect();
        std::fs::write(folder(&root).join("citacoes.jsonl"), input).unwrap();
        let out = verificar_citacoes_in(
            root.path(),
            &json!({ "id": "a1", "modo": "verificar", "input": "citacoes.jsonl", "base": "corpus", "output": "v.jsonl" }),
        )
        .unwrap();
        let falhas = out["falhas"].as_array().unwrap();
        assert_eq!(falhas.len(), 25);
        assert_eq!(falhas.iter().filter(|f| f.get("candidato").is_some()).count(), 20);
        assert!(falhas[24].get("candidato").is_none() && falhas[24].get("fonte").is_none());
    }

    #[test]
    fn the_result_never_lands_on_program_files_or_read_only_folders() {
        let root = analysis();
        for output in [
            "estado.json",
            "labiia-manifesto.json",
            "subagentes.jsonl",
            "anonimizacao.json",
            "corpus/manifesto.jsonl",
            "corpus-anonimizado/m.jsonl",
            "skill/m.jsonl",
            "SKILL/m.jsonl",
            "../m.jsonl",
            "C:/m.jsonl",
        ] {
            let params = json!({ "id": "a1", "modo": "inventario", "dir": "corpus", "output": output });
            assert!(verificar_citacoes_in(root.path(), &params).is_err(), "should refuse {output:?}");
        }
        let manifest = std::fs::read_to_string(folder(&root).join("labiia-manifesto.json")).unwrap();
        assert!(manifest.contains("\"projectId\""));
        assert_eq!(std::fs::read(folder(&root).join("subagentes.jsonl")).unwrap(), b"");
        assert!(!folder(&root).join("corpus/manifesto.jsonl").exists());
    }

    const RECORD: &str = concat!(
        r#"{"tipo": "fonte", "id": "F01", "arquivo": "d1.txt", "estatuto": "fala_primaria"}"#,
        "\n",
        r#"{"tipo": "excerto", "id": "Q001", "fonte": "F01", "texto": "Primeira fala literal.", "forma": "literal", "localizador": "linha 1"}"#,
        "\n",
    );

    fn audit(root: &tempfile::TempDir, params: Value) -> Result<Value, String> {
        let mut params = params;
        params["id"] = json!("a1");
        auditar_in(root.path(), &params)
    }

    #[test]
    fn audit_writes_the_result_and_answers_with_codes_and_counts_only() {
        let root = analysis();
        std::fs::write(folder(&root).join("evidencias.jsonl"), RECORD).unwrap();
        std::fs::create_dir_all(folder(&root).join("skill/templates")).unwrap();
        std::fs::write(folder(&root).join("skill/templates/t.md"), "# Modelo\n").unwrap();
        std::fs::create_dir_all(folder(&root).join("saida")).unwrap();
        std::fs::write(folder(&root).join("saida/r.md"), "Um participante disse “uma frase que ninguém registrou no corpus” ontem.\n").unwrap();
        let out = audit(
            &root,
            json!({
                "subcomando": "integridade",
                "registro": "evidencias.jsonl",
                "relatorio": ["saida/r.md"],
                "saida": "saida",
                "templates": "skill/templates",
                "output": "auditoria/integridade.json",
            }),
        )
        .unwrap();
        assert_eq!(out["exit_code"], 1);
        assert_eq!(out["resumo"]["codigos"], json!({ "E03": 1, "E08": 1 }));
        // Each finding comes with its code and its place, so the model fixes
        // it without opening the result file.
        let problemas = out["resumo"]["problemas"].as_array().unwrap();
        assert_eq!(problemas.len(), 2);
        assert!(problemas.iter().any(|p| p["codigo"] == "E08" && p["ref"] == "r.md"));
        assert!(out.get("resultado").is_none());
        // The quoted text stays in the file, never in the answer.
        assert!(!out.to_string().contains("ninguém registrou"));
        let written = std::fs::read_to_string(folder(&root).join("auditoria/integridade.json")).unwrap();
        assert!(written.contains("ninguém registrou") && written.ends_with("}\n"));

        let out = audit(&root, json!({ "subcomando": "citacoes", "registro": "evidencias.jsonl", "output": "citacoes.jsonl" })).unwrap();
        assert_eq!(out, json!({ "exit_code": 0, "resumo": { "excertos_literais": 1 } }));
        let rows = std::fs::read_to_string(folder(&root).join("citacoes.jsonl")).unwrap();
        assert_eq!(rows, "{\"citation_id\": \"Q001\", \"text\": \"Primeira fala literal.\", \"source\": \"d1.txt\", \"declared_locator\": \"linha 1\"}\n");
    }

    #[test]
    fn audit_without_a_written_result_answers_with_the_result_itself() {
        let root = analysis();
        std::fs::write(folder(&root).join("ruim.jsonl"), "não é JSON\n").unwrap();
        let out = audit(&root, json!({ "subcomando": "tabelas", "registro": "ruim.jsonl", "output": "genealogia.md" })).unwrap();
        assert_eq!(out["exit_code"], 2);
        assert_eq!(out["resumo"]["erros"], 1);
        assert_eq!(out["resumo"]["codigos"], json!({ "E01": 1 }));
        assert_eq!(out["resumo"]["problemas"][0]["codigo"], "E01");
        assert_eq!(out["resultado"]["erros"][0]["mensagem"], "ruim.jsonl, linha 1: JSON inválido (Expecting value)");
        assert!(!folder(&root).join("genealogia.md").exists());
    }

    #[test]
    fn audit_paths_outside_the_analysis_are_refused() {
        let root = analysis();
        std::fs::write(folder(&root).join("evidencias.jsonl"), RECORD).unwrap();
        for (key, value) in [
            ("registro", json!("../evidencias.jsonl")),
            ("registro", json!("C:/evidencias.jsonl")),
            ("registro", json!("/evidencias.jsonl")),
            ("relatorio", json!(["saida/r.md", "../segredo.txt"])),
            ("templates", json!("skill\\templates")),
        ] {
            let mut params = json!({ "subcomando": "integridade", "registro": "evidencias.jsonl", "output": "r.json" });
            params[key] = value.clone();
            // The error names the argument whose path is wrong.
            assert_eq!(audit(&root, params).unwrap_err(), format!("invalid-path em {key}"), "{key} = {value}");
        }
        for output in ["estado.json", "labiia-manifesto.json", "skill/r.json", "corpus/r.json", "../r.json"] {
            let params = json!({ "subcomando": "tabelas", "registro": "evidencias.jsonl", "output": output });
            assert!(audit(&root, params).is_err(), "{output}");
        }
        assert!(!root.path().join("ia-analises/r.json").exists());
        let params = json!({ "subcomando": "apagar", "output": "r.json" });
        assert_eq!(audit(&root, params).unwrap_err(), "subcomando desconhecido");
        let params = json!({ "subcomando": "homogeneizacao", "relatorios": "saida/r.md", "output": "r.json" });
        assert_eq!(audit(&root, params).unwrap_err(), "invalid-params");
    }

    #[test]
    fn aptitude_test_reads_the_micro_corpus_of_the_skill_copied_into_the_analysis() {
        let root = analysis();
        let respostas = json!({
            "citacoes": [{ "texto": "uma fala do micro-corpus com seis palavras", "linha": 1 }],
            "classificacao": {},
            "nao_literais": [],
        });
        std::fs::write(folder(&root).join("respostas.json"), respostas.to_string()).unwrap();
        let params = json!({ "subcomando": "aptidao", "respostas": "respostas.json", "output": "aptidao.json" });
        // Without the skill's copy the test cannot be marked.
        assert!(audit(&root, params.clone()).is_err());
        std::fs::create_dir_all(folder(&root).join("skill/scripts/aptidao")).unwrap();
        std::fs::write(
            folder(&root).join("skill/scripts/aptidao/microcorpus.txt"),
            "P1: aqui vai uma fala do micro-corpus com seis palavras.\n",
        )
        .unwrap();
        let out = audit(&root, params).unwrap();
        assert_eq!(out["exit_code"], 1);
        assert_eq!(out["resumo"]["resultado"], "inapto");
        let written: Value =
            serde_json::from_str(&std::fs::read_to_string(folder(&root).join("aptidao.json")).unwrap()).unwrap();
        assert_eq!(written["detalhe"]["citacoes_corretas"], 1);
    }

    #[test]
    fn bad_paths_and_modes_are_short_errors() {
        let root = analysis();
        let call = |p: Value| verificar_citacoes_in(root.path(), &p).unwrap_err();
        assert_eq!(call(json!({ "id": "a1", "modo": "inventario", "dir": "../x", "output": "m.jsonl" })), "invalid-path em dir");
        assert_eq!(
            call(json!({ "id": "a1", "modo": "verificar", "input": "c.jsonl", "base": "C:/x", "output": "m.jsonl" })),
            "invalid-path em base"
        );
        assert_eq!(call(json!({ "id": "a1", "modo": "outro", "output": "m.jsonl" })), "invalid-params");
        assert_eq!(call(json!({ "id": "a1", "modo": "verificar", "input": "c.jsonl", "output": "m.jsonl" })), "invalid-params");
        assert_eq!(call(json!({ "modo": "inventario", "dir": "corpus", "output": "m.jsonl" })), "invalid-params");
        // An empty corpus is the script's invalid inventory: exit 2, with its reason.
        std::fs::remove_file(folder(&root).join("corpus/d1.txt")).unwrap();
        let out = verificar_citacoes_in(
            root.path(),
            &json!({ "id": "a1", "modo": "inventario", "dir": "corpus", "output": "m.jsonl" }),
        )
        .unwrap();
        assert_eq!(
            out,
            json!({ "exit_code": 2, "linhas": 1, "resumo": { "invalid_record": 1, "erro": "corpus sem arquivos" } })
        );
    }
}
