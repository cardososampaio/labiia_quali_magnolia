//! The `homogeneizacao` subcommand: how much text (runs of six words) and
//! which headings the reports of different cases share, once what comes
//! from the skill's templates is left out. High similarity asks for a new
//! reading: is the pattern in the data or in the mould of the analysis?

use super::{arquivos_md, normalizar, palavras, read_md, read_unguarded, sem_citacoes, AuditArgs, AuditOutcome};
use crate::difflib;
use crate::py::{py_splitlines, round_to, Crash};
use serde_json::{json, Number, Value};
use std::collections::{BTreeSet, HashMap, HashSet};
use std::path::{Component, Path};

/// `LIMIAR_HOMOGENEIZACAO`.
pub const LIMIAR_PADRAO: f64 = 0.05;

const ORIENTACAO: &str = "Semelhança alta entre casos pede releitura: o padrão é dos dados ou do molde da análise?";

type Trechos = HashSet<Vec<String>>;

/// The runs of six words of a text and its headings, both normalised.
fn perfil(texto: &str) -> Result<(Trechos, Vec<String>), Crash> {
    let titulos = py_splitlines(texto)
        .into_iter()
        .filter(|l| l.starts_with('#'))
        .map(|l| normalizar(l.trim_start_matches('#')))
        .collect();
    let normal = normalizar(&sem_citacoes(texto)?);
    let termos = palavras(&normal)?;
    let trechos = termos.windows(6).map(|w| w.iter().map(|t| t.to_string()).collect()).collect();
    Ok((trechos, titulos))
}

/// `f"{path.parent.name}/{path.name}"`.
fn rotulo(rel: &str) -> String {
    let parts: Vec<String> = Path::new(rel)
        .components()
        .filter_map(|c| match c {
            Component::Normal(n) => Some(n.to_string_lossy().into_owned()),
            _ => None,
        })
        .collect();
    let name = parts.last().cloned().unwrap_or_default();
    let parent = if parts.len() >= 2 { parts[parts.len() - 2].clone() } else { String::new() };
    format!("{parent}/{name}")
}

fn number(value: f64) -> Result<Value, String> {
    Number::from_f64(value).map(Value::Number).ok_or_else(|| "limiar inválido".to_string())
}

/// Exit code 1 when a pair is at or above `limiar` or shares a heading, 0
/// otherwise.
pub(super) fn homogeneizacao(args: &AuditArgs, raiz: &Path) -> Result<AuditOutcome, String> {
    if args.relatorios.is_empty() {
        return Err("falta o argumento relatorios".into());
    }
    let limiar = args.limiar.unwrap_or(LIMIAR_PADRAO);
    if !limiar.is_finite() {
        return Err("limiar inválido".into());
    }
    let mut molde = Trechos::new();
    let mut titulos_do_molde: HashSet<String> = HashSet::new();
    if let Some(templates) = args.templates.as_deref() {
        for (_, path) in arquivos_md(raiz, templates) {
            let (trechos, titulos) = perfil(&read_md(&path)?)?;
            molde.extend(trechos);
            titulos_do_molde.extend(titulos);
        }
    }
    let mut perfis: HashMap<String, (Trechos, Vec<String>)> = HashMap::new();
    for rel in &args.relatorios {
        let (trechos, titulos) = perfil(&read_unguarded(raiz, rel)?)?;
        let proprios: Trechos = trechos.difference(&molde).cloned().collect();
        let titulos = titulos.into_iter().filter(|t| !titulos_do_molde.contains(t)).collect();
        perfis.insert(rotulo(rel), (proprios, titulos));
    }
    let mut nomes: Vec<&String> = perfis.keys().collect();
    nomes.sort();
    let mut pares: Vec<(f64, Value)> = Vec::new();
    let mut acima = false;
    for (i, a) in nomes.iter().enumerate() {
        for b in &nomes[i + 1..] {
            let (ta, tb) = (&perfis[*a].0, &perfis[*b].0);
            let uniao = ta.union(tb).count();
            let indice =
                if uniao > 0 { round_to(ta.intersection(tb).count() as f64 / uniao as f64, 4) } else { 0.0 };
            let mut titulos: BTreeSet<String> = BTreeSet::new();
            for x in &perfis[*a].1 {
                if palavras(x)?.len() < 4 {
                    continue;
                }
                let xs: Vec<char> = x.chars().collect();
                for y in &perfis[*b].1 {
                    let ys: Vec<char> = y.chars().collect();
                    if difflib::ratio(&xs, &ys) >= 0.75 {
                        titulos.insert(format!("{x} ~ {y}"));
                    }
                }
            }
            let alerta = indice >= limiar || !titulos.is_empty();
            acima = acima || alerta;
            pares.push((
                indice,
                json!({
                    "par": [a, b],
                    "texto_em_comum": number(indice)?,
                    "titulos_parecidos": titulos.into_iter().collect::<Vec<_>>(),
                    "alerta": alerta,
                }),
            ));
        }
    }
    // `sorted(pares, key=lambda p: -p["texto_em_comum"])`, which is stable.
    pares.sort_by(|a, b| b.0.total_cmp(&a.0));
    let resultado = json!({
        "limiar": number(limiar)?,
        "orientacao": ORIENTACAO,
        "pares": pares.into_iter().map(|(_, p)| p).collect::<Vec<_>>(),
    });
    Ok(AuditOutcome::written(resultado, if acima { 1 } else { 0 }))
}
