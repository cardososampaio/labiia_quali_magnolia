//! The `integridade` subcommand: the record's structure, the final themes,
//! the shift from candidate to final themes, hypotheses, citation checks,
//! the report, template leftovers, reading coverage and where the evidence
//! comes from in the corpus.

use super::registro::{
    carregar, conferir_estrutura, conferir_hipoteses, conferir_temas_finais, conferir_verificacao, diff_temas, g,
    Registro, ESTATUTOS_MEDIADOS,
};
use super::relatorio::{conferir_contagens, conferir_marcadores, conferir_relatorio};
use super::idioma::idioma_de;
use super::{gravar, ler_jsonl, required, AuditArgs, AuditOutcome, REGEX_FAILED, RE_LINHA};
use crate::py::{digits_value, py_int, py_str, py_strip, str_or_empty, truthy, Crash, BAD_VALUE};
use serde_json::{json, Map, Value};
use std::collections::HashMap;
use std::path::Path;

/// `int(fonte.get("lines") or 0)`, which the script does not guard.
fn linhas_de(item: &Value) -> Result<i128, Crash> {
    let v = g(item, "lines");
    if !truthy(v) {
        return Ok(0);
    }
    py_int(v).ok_or(BAD_VALUE)
}

/// A count for the JSON result; counts past the i64 range are written at its
/// limit.
fn count(value: i128) -> i64 {
    i64::try_from(value).unwrap_or(if value < 0 { i64::MIN } else { i64::MAX })
}

/// How many of the lines 1 to `linhas` the intervals cover.
fn cobertas(linhas: i128, intervalos: &[(i128, i128)]) -> i128 {
    let mut clipped: Vec<(i128, i128)> =
        intervalos.iter().map(|&(i, f)| (i.max(1), f.min(linhas))).filter(|(i, f)| i <= f).collect();
    clipped.sort();
    let mut total = 0;
    let mut until = 0i128;
    for (i, f) in clipped {
        let start = i.max(until + 1);
        if f >= start {
            total += f - start + 1;
        }
        until = until.max(f);
    }
    total
}

fn conferir_leitura(reg: &mut Registro, root: &Path, manifesto: &str, leitura: &str) -> Result<Value, Crash> {
    let (fontes, problemas) = ler_jsonl(root, manifesto)?;
    let (lidos, problemas_leitura) = ler_jsonl(root, leitura)?;
    for problema in problemas.into_iter().chain(problemas_leitura) {
        reg.erro("E01", problema, "");
    }
    let mut intervalos: HashMap<String, Vec<(i128, i128)>> = HashMap::new();
    for item in &lidos {
        let item = Value::Object(item.clone());
        let par = item.get("inicio").and_then(py_int).zip(item.get("fim").and_then(py_int));
        let Some((inicio, fim)) = par else {
            reg.erro(
                "E01",
                "intervalo de leitura sem 'inicio' e 'fim' numéricos",
                format!("linha {}", py_str(g(&item, "_linha"))),
            );
            continue;
        };
        if py_strip(&str_or_empty(g(&item, "memo"))).is_empty() {
            reg.alerta("A14", "intervalo de leitura sem memo associado", py_str(g(&item, "fonte")));
        }
        intervalos.entry(py_str(g(&item, "fonte"))).or_default().push((inicio, fim));
    }
    let mut por_fonte = Vec::new();
    let mut nomes_incompletos = Vec::new();
    let (mut total, mut coberto) = (0i128, 0i128);
    for fonte in fontes {
        let fonte = Value::Object(fonte);
        let nome = py_str(g(&fonte, "source"));
        let linhas = linhas_de(&fonte)?;
        let lidas = cobertas(linhas, intervalos.get(&nome).map(Vec::as_slice).unwrap_or_default());
        total += linhas;
        coberto += lidas;
        if lidas < linhas {
            por_fonte.push(json!({ "fonte": nome, "linhas": count(linhas), "lidas": count(lidas) }));
            nomes_incompletos.push(nome);
        }
    }
    let estado = if total != 0 && coberto == total { "integral" } else { "parcial" };
    if estado == "parcial" {
        reg.alerta(
            "A15",
            format!(
                "leitura declarada cobre {coberto} de {total} linhas: a cobertura é parcial e deve constar no estatuto"
            ),
            nomes_incompletos.iter().take(8).cloned().collect::<Vec<_>>().join(", "),
        );
    }
    Ok(json!({ "estado": estado, "linhas": count(total), "lidas": count(coberto), "fontes_incompletas": por_fonte }))
}

fn distribuicao(reg: &mut Registro, root: &Path, manifesto: Option<&str>) -> Result<Value, Crash> {
    let finais = reg.temas("final");
    let mut matriz = Map::new();
    let mut posicoes: Vec<f64> = Vec::new();
    let mut inicio_de: HashMap<String, i128> = HashMap::new();
    let mut total: i128 = 0;
    if let Some(manifesto) = manifesto {
        let (linhas, _) = ler_jsonl(root, manifesto)?;
        for item in linhas {
            let item = Value::Object(item);
            inicio_de.insert(py_str(g(&item, "source")), total);
            total += linhas_de(&item)?;
        }
    }
    for (tema_id, tema) in &finais {
        let mut contagem: std::collections::BTreeMap<String, usize> = Default::default();
        for excerto_id in reg.excertos_do_tema(tema)?.keys() {
            let Some(excerto) = excerto_id.as_str().and_then(|q| reg.excertos().get(q)) else { continue };
            if !truthy(excerto) {
                continue;
            }
            let fonte = reg.fontes().get(&py_str(g(excerto, "fonte"))).cloned().unwrap_or(json!({}));
            *contagem.entry(py_str(g(excerto, "fonte"))).or_default() += 1;
            let localizador = str_or_empty(g(excerto, "localizador"));
            let achado = RE_LINHA.captures(&localizador).map_err(|_| REGEX_FAILED)?;
            let arquivo = py_str(g(&fonte, "arquivo"));
            if total != 0
                && let Some(achado) = achado
                && let Some(inicio) = inicio_de.get(&arquivo)
            {
                let linha = digits_value(&achado[1]).unwrap_or(0);
                posicoes.push((*inicio + linha) as f64 / total as f64);
            }
        }
        matriz.insert(tema_id.clone(), json!(contagem));
    }
    let mut tercos = [0usize; 3];
    for posicao in &posicoes {
        // `tercos[min(int(posicao * 3), 2)]`, with Python's negative indexes.
        let indice = ((posicao * 3.0).trunc() as i64).min(2);
        let indice = if indice < 0 { indice + 3 } else { indice };
        if indice < 0 {
            return Err(BAD_VALUE);
        }
        tercos[indice as usize] += 1;
    }
    let maior = *tercos.iter().max().unwrap_or(&0);
    if posicoes.len() >= 6 && maior as f64 >= 0.7 * posicoes.len() as f64 {
        let nomes = ["inicial", "intermediário", "final"];
        let onde = tercos.iter().position(|t| *t == maior).unwrap_or(0);
        reg.alerta(
            "A03",
            format!("{maior} de {} excertos vêm do terço {} do corpus", posicoes.len(), nomes[onde]),
            "",
        );
    }
    Ok(json!({ "tema_por_fonte": matriz, "excertos_por_terco_do_corpus": tercos }))
}

/// The `integridade` subcommand over the files of `args` (relative to
/// `root`). Writes the result to `args.output` when given, as the script
/// does, and returns it with the script's exit code: 0 without errors, 1
/// with errors, 2 when the record gave nothing but problems (that result is
/// not written, as the script prints it instead).
pub fn integridade(args: &AuditArgs, raiz: &Path) -> Result<AuditOutcome, String> {
    let registro = required(args.registro.as_deref(), "registro")?;
    let lingua = idioma_de(args);
    let mut reg = match carregar(raiz, registro)? {
        Ok(reg) => reg,
        Err(json) => return Ok(AuditOutcome::printed(json).em(lingua)),
    };
    let mut resultado = Map::new();
    conferir_estrutura(&mut reg)?;
    conferir_temas_finais(&mut reg)?;
    resultado.insert("diff_temas".into(), diff_temas(&mut reg)?);
    resultado.insert("hipoteses".into(), conferir_hipoteses(&mut reg));
    if let Some(verificacao) = args.verificacao.as_deref() {
        resultado.insert("verificacao".into(), conferir_verificacao(&mut reg, raiz, verificacao)?);
    }
    if !args.relatorio.is_empty() {
        resultado.insert("relatorio".into(), conferir_relatorio(&mut reg, raiz, &args.relatorio)?);
    }
    if let Some(saida) = args.saida.as_deref() {
        conferir_marcadores(&mut reg, raiz, saida, args.templates.as_deref())?;
        conferir_contagens(&mut reg, raiz, saida, lingua)?;
    }
    if let (Some(manifesto), Some(leitura)) = (args.manifesto.as_deref(), args.leitura.as_deref()) {
        resultado.insert("cobertura".into(), conferir_leitura(&mut reg, raiz, manifesto, leitura)?);
    }
    resultado.insert("distribuicao".into(), distribuicao(&mut reg, raiz, args.manifesto.as_deref())?);
    let excertos = reg.excertos();
    let forma = |f: &str| excertos.values().filter(|e| g(e, "forma").as_str() == Some(f)).count();
    resultado.insert(
        "contagens".into(),
        json!({
            "fontes": reg.fontes().len(),
            "excertos_literais": forma("literal"),
            "parafrases": forma("parafrase"),
            "codigos": reg.codigos().len(),
            "temas_candidatos": reg.temas("candidato").len(),
            "temas_finais": reg.temas("final").len(),
        }),
    );
    let mut mediados: Vec<String> = excertos
        .iter()
        .filter(|(_, e)| {
            let fonte = reg.fontes().get(&py_str(g(e, "fonte")));
            fonte.and_then(|f| g(f, "estatuto").as_str()).is_some_and(|s| ESTATUTOS_MEDIADOS.contains(&s))
        })
        .map(|(k, _)| k.clone())
        .collect();
    mediados.sort();
    resultado.insert("mediados".into(), json!(mediados));
    let exit_code = if reg.erros.is_empty() { 0 } else { 1 };
    resultado.insert("erros".into(), Value::Array(std::mem::take(&mut reg.erros)));
    resultado.insert("alertas".into(), Value::Array(std::mem::take(&mut reg.alertas)));
    let outcome = AuditOutcome::written(Value::Object(resultado), exit_code).em(lingua);
    gravar(raiz, args.output.as_deref(), &outcome)?;
    Ok(outcome)
}
