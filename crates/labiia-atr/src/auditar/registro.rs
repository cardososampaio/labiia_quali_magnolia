//! The evidence record (`evidencias.jsonl`): reading it into sources,
//! excerpts, codes, themes, hypotheses, unrepresented data and external
//! quotations, and the checks that need only the record.

use super::{ler_jsonl, n_palavras, normalizar, Item};
use crate::py::{
    iter_or_empty, lookup, py_repr, py_sorted, py_str, py_strip, str_or_empty, truthy, Crash, Key, PySet,
};
use serde_json::{json, Map, Value};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::Path;

pub(super) const ESTATUTOS: [&str; 7] = [
    "fala_primaria",
    "texto_do_participante",
    "documento",
    "nota_de_mediador",
    "transcricao_automatica",
    "resumo_de_segunda_mao",
    "outro",
];
/// Sources written by someone other than the participant: the excerpt
/// records the voice of whoever mediated and cannot be presented as speech.
pub(super) const ESTATUTOS_MEDIADOS: [&str; 2] = ["nota_de_mediador", "resumo_de_segunda_mao"];
const ESTADOS_CODIGO: [&str; 4] = ["ativo", "fundido", "recusado", "residuo"];
const DESTINOS_HIPOTESE: [&str; 4] = ["pendente", "mantida", "revista", "derrubada"];
const TIPOS: [&str; 7] = ["fonte", "excerto", "codigo", "tema", "hipotese", "nao_representado", "citacao_externa"];
const TETO_TEMAS: usize = 8;
const MIN_PALAVRAS_ANCORA: usize = 6;

fn obrigatorios(tipo: &str) -> &'static [&'static str] {
    match tipo {
        "fonte" => &["id", "arquivo", "estatuto"],
        "excerto" => &["id", "fonte", "texto", "forma"],
        "codigo" => &["id", "rotulo", "excertos"],
        "tema" => &["id", "fase", "nome", "conceito", "codigos"],
        "hipotese" => &["id", "texto", "destino"],
        "nao_representado" => &["id", "excerto", "tratamento"],
        "citacao_externa" => &["id", "texto", "referencia"],
        _ => &[],
    }
}

static NULL: Value = Value::Null;

/// `item.get(key)`.
pub(super) fn g<'a>(item: &'a Value, key: &str) -> &'a Value {
    item.get(key).unwrap_or(&NULL)
}

/// `value in {...}` for a set of strings: a list or object is an error.
fn in_set(v: &Value, set: &[&str]) -> Result<bool, Crash> {
    Ok(Key::of(v)?.as_str().is_some_and(|s| set.contains(&s)))
}

fn is_str(v: &Value, s: &str) -> bool {
    v.as_str() == Some(s)
}

/// `codigo.get("estado", "ativo")`.
pub(super) fn estado(codigo: &Value) -> Value {
    codigo.get("estado").cloned().unwrap_or_else(|| Value::String("ativo".into()))
}

fn finding(codigo: &str, mensagem: String, ref_: String) -> Value {
    json!({ "codigo": codigo, "mensagem": mensagem, "ref": ref_ })
}

/// The evidence record, indexed by type and identifier, with the errors and
/// warnings found so far.
pub(super) struct Registro {
    pub erros: Vec<Value>,
    pub alertas: Vec<Value>,
    por_tipo: HashMap<&'static str, Map<String, Value>>,
    vazio: Map<String, Value>,
}

impl Registro {
    pub fn new(registros: Vec<Item>) -> Result<Self, Crash> {
        let mut reg = Registro { erros: Vec::new(), alertas: Vec::new(), por_tipo: HashMap::new(), vazio: Map::new() };
        for item in registros {
            let linha = py_str(item.get("_linha").unwrap_or(&NULL));
            let tipo_valor = item.get("tipo").unwrap_or(&NULL);
            let tipo = match Key::of(tipo_valor)?.as_str().and_then(|t| TIPOS.iter().find(|x| **x == t)) {
                Some(t) => *t,
                None => {
                    reg.erro("E01", format!("tipo desconhecido: {}", py_repr(tipo_valor)), format!("linha {linha}"));
                    continue;
                }
            };
            let ausente = |v: Option<&Value>| match v {
                None | Some(Value::Null) => true,
                Some(Value::String(s)) => s.is_empty(),
                Some(Value::Array(a)) => a.is_empty(),
                _ => false,
            };
            let mut faltando: Vec<&str> =
                obrigatorios(tipo).iter().copied().filter(|campo| ausente(item.get(*campo))).collect();
            // A code may be born without excerpts only if it is refused.
            if tipo == "codigo" && item.get("estado").is_some_and(|e| is_str(e, "recusado")) {
                faltando.retain(|campo| *campo != "excertos");
            }
            if !faltando.is_empty() {
                let id = item.get("id").unwrap_or(&NULL);
                let ref_ = if truthy(id) { py_str(id) } else { format!("linha {linha}") };
                reg.erro("E01", format!("{tipo} sem campos obrigatórios: {}", faltando.join(", ")), ref_);
                if faltando.contains(&"id") {
                    continue;
                }
            }
            let ident = py_str(item.get("id").unwrap_or(&NULL));
            let tabela = reg.por_tipo.entry(tipo).or_default();
            if tabela.contains_key(&ident) {
                reg.erro("E01", format!("identificador repetido em {tipo}"), ident);
                continue;
            }
            tabela.insert(ident, Value::Object(item));
        }
        Ok(reg)
    }

    pub fn erro(&mut self, codigo: &str, mensagem: impl Into<String>, ref_: impl Into<String>) {
        self.erros.push(finding(codigo, mensagem.into(), ref_.into()));
    }

    pub fn alerta(&mut self, codigo: &str, mensagem: impl Into<String>, ref_: impl Into<String>) {
        self.alertas.push(finding(codigo, mensagem.into(), ref_.into()));
    }

    pub fn tipo(&self, tipo: &str) -> &Map<String, Value> {
        self.por_tipo.get(tipo).unwrap_or(&self.vazio)
    }

    pub fn fontes(&self) -> &Map<String, Value> {
        self.tipo("fonte")
    }

    pub fn excertos(&self) -> &Map<String, Value> {
        self.tipo("excerto")
    }

    pub fn codigos(&self) -> &Map<String, Value> {
        self.tipo("codigo")
    }

    /// Themes of one phase (`candidato` or `final`), in record order.
    pub fn temas(&self, fase: &str) -> Map<String, Value> {
        self.tipo("tema").iter().filter(|(_, v)| is_str(g(v, "fase"), fase)).map(|(k, v)| (k.clone(), v.clone())).collect()
    }

    /// Excerpts a theme uses: anchors, decisive evidence, tensions and the
    /// excerpts of its codes.
    pub fn excertos_do_tema(&self, tema: &Value) -> Result<PySet, Crash> {
        let mut usados = PySet::from_values(iter_or_empty(g(tema, "ancoras"))?)?;
        usados.union_with(&PySet::from_values(iter_or_empty(g(tema, "evidencia_decisiva"))?)?);
        usados.union_with(&PySet::from_values(iter_or_empty(g(tema, "tensoes"))?)?);
        for codigo_id in iter_or_empty(g(tema, "codigos"))? {
            let codigo = lookup(self.codigos(), &codigo_id)?.unwrap_or(&NULL);
            usados.union_with(&PySet::from_values(iter_or_empty(g(codigo, "excertos"))?)?);
        }
        Ok(usados)
    }
}

/// The script's `carregar`: the record, or (when the file gave only
/// problems) the result the script prints instead, with exit code 2.
pub(super) fn carregar(root: &Path, rel: &str) -> Result<Result<Registro, Value>, Crash> {
    let (registros, problemas) = ler_jsonl(root, rel)?;
    if !problemas.is_empty() && registros.is_empty() {
        let erros: Vec<Value> = problemas.into_iter().map(|p| finding("E01", p, String::new())).collect();
        return Ok(Err(json!({ "erros": erros })));
    }
    let mut reg = Registro::new(registros)?;
    for problema in problemas {
        reg.erro("E01", problema, "");
    }
    Ok(Ok(reg))
}

pub(super) fn conferir_estrutura(reg: &mut Registro) -> Result<(), Crash> {
    let fontes = reg.fontes().clone();
    for (ident, fonte) in &fontes {
        let estatuto = g(fonte, "estatuto");
        if !in_set(estatuto, &ESTATUTOS)? {
            reg.erro("E01", format!("estatuto de fonte inválido: {}", py_repr(estatuto)), ident.clone());
        }
    }

    let excertos = reg.excertos().clone();
    for (ident, excerto) in &excertos {
        let fonte = reg.fontes().get(&py_str(g(excerto, "fonte"))).cloned();
        if fonte.is_none() {
            reg.erro("E02", "excerto aponta para fonte inexistente", ident.clone());
        }
        let forma = g(excerto, "forma");
        if !(is_str(forma, "literal") || is_str(forma, "parafrase")) {
            reg.erro("E01", format!("forma de excerto inválida: {}", py_repr(forma)), ident.clone());
        }
        if is_str(forma, "literal") {
            if py_strip(&str_or_empty(g(excerto, "localizador"))).is_empty() {
                reg.erro("E03", "excerto literal sem localizador estável", ident.clone());
            }
            if py_strip(&str_or_empty(g(excerto, "contexto"))).is_empty() {
                reg.erro("E03", "excerto literal sem janela de contexto registrada", ident.clone());
            }
        }
        if let Some(fonte) = fonte.filter(truthy)
            && in_set(g(&fonte, "estatuto"), &ESTATUTOS_MEDIADOS)?
            && !is_str(g(excerto, "voz"), "mediador")
        {
            reg.erro(
                "E13",
                "excerto de fonte mediada precisa de voz 'mediador': é registro de quem mediou, não fala",
                ident.clone(),
            );
        }
        if str_or_empty(g(excerto, "falante")) == "nao_atribuido" {
            reg.alerta("A06", "falante não atribuído: não individualizar no relatório", ident.clone());
        }
    }

    let codigos = reg.codigos().clone();
    for (ident, codigo) in &codigos {
        let estado = estado(codigo);
        if !in_set(&estado, &ESTADOS_CODIGO)? {
            reg.erro("E01", format!("estado de código inválido: {}", py_repr(&estado)), ident.clone());
        }
        for excerto_id in iter_or_empty(g(codigo, "excertos"))? {
            if lookup(reg.excertos(), &excerto_id)?.is_none() {
                reg.erro("E02", format!("código aponta para excerto inexistente: {}", py_str(&excerto_id)), ident.clone());
            }
        }
        if is_str(&estado, "fundido") && lookup(reg.codigos(), g(codigo, "destino"))?.is_none() {
            reg.erro("E02", "código fundido sem destino válido", ident.clone());
        }
    }

    let temas = reg.tipo("tema").clone();
    let candidatos = reg.temas("candidato");
    for (ident, tema) in &temas {
        let fase = g(tema, "fase");
        if !(is_str(fase, "candidato") || is_str(fase, "final")) {
            reg.erro("E01", format!("fase de tema inválida: {}", py_repr(fase)), ident.clone());
        }
        for codigo_id in iter_or_empty(g(tema, "codigos"))? {
            if lookup(reg.codigos(), &codigo_id)?.is_none() {
                reg.erro("E02", format!("tema aponta para código inexistente: {}", py_str(&codigo_id)), ident.clone());
            }
        }
        for campo in ["ancoras", "evidencia_decisiva", "tensoes"] {
            for excerto_id in iter_or_empty(g(tema, campo))? {
                match lookup(reg.excertos(), &excerto_id)?.cloned() {
                    None => reg.erro(
                        "E02",
                        format!("{campo} aponta para excerto inexistente: {}", py_str(&excerto_id)),
                        ident.clone(),
                    ),
                    Some(excerto) if !is_str(g(&excerto, "forma"), "literal") && campo != "tensoes" => {
                        reg.erro("E07", format!("paráfrase usada em {campo}: {}", py_str(&excerto_id)), ident.clone())
                    }
                    Some(_) => {}
                }
            }
        }
        for origem in iter_or_empty(g(tema, "origem"))? {
            if lookup(&candidatos, &origem)?.is_none() {
                reg.erro("E02", format!("tema final com origem inexistente: {}", py_str(&origem)), ident.clone());
            }
        }
    }

    let hipoteses = reg.tipo("hipotese").clone();
    for (ident, hipotese) in &hipoteses {
        let destino = g(hipotese, "destino");
        if !in_set(destino, &DESTINOS_HIPOTESE)? {
            reg.erro("E01", format!("destino de hipótese inválido: {}", py_repr(destino)), ident.clone());
        }
    }
    Ok(())
}

pub(super) fn conferir_temas_finais(reg: &mut Registro) -> Result<(), Crash> {
    let finais = reg.temas("final");
    if finais.is_empty() {
        return Ok(());
    }
    // Only codes with string identifiers are ever looked up here.
    let mut onde: HashMap<String, Vec<String>> = HashMap::new();
    for (tema_id, tema) in &finais {
        for codigo_id in iter_or_empty(g(tema, "codigos"))? {
            if let Key::Str(s) = Key::of(&codigo_id)? {
                onde.entry(s).or_default().push(tema_id.clone());
            }
        }
    }

    let codigos = reg.codigos().clone();
    for (codigo_id, codigo) in &codigos {
        let estado = estado(codigo);
        if is_str(&estado, "ativo") && !onde.contains_key(codigo_id) {
            reg.erro(
                "E05",
                "código ativo fora de todos os temas finais: alocar, fundir, recusar ou marcar como resíduo",
                codigo_id.clone(),
            );
        }
        if is_str(&estado, "residuo") && py_strip(&str_or_empty(g(codigo, "justificativa"))).is_empty() {
            reg.erro("E05", "código marcado como resíduo sem justificativa", codigo_id.clone());
        }
        let temas_do_codigo = onde.get(codigo_id).map(Vec::as_slice).unwrap_or_default();
        if temas_do_codigo.len() > 1 && py_strip(&str_or_empty(g(codigo, "compartilhado"))).is_empty() {
            reg.erro(
                "E06",
                format!("código em mais de um tema final sem justificativa: {}", temas_do_codigo.join(", ")),
                codigo_id.clone(),
            );
        }
    }

    if finais.len() > TETO_TEMAS {
        reg.alerta(
            "A12",
            format!(
                "{} temas finais: acima de {TETO_TEMAS}, conferir se há resumos de tópico ou fronteiras frágeis",
                finais.len()
            ),
            "",
        );
    }

    let mut falantes: BTreeMap<String, HashSet<String>> = BTreeMap::new();
    for (tema_id, tema) in &finais {
        let mut ancoras = Vec::new();
        for q in iter_or_empty(g(tema, "ancoras"))? {
            if let Some(a) = lookup(reg.excertos(), &q)? {
                ancoras.push(a.clone());
            }
        }
        if ancoras.is_empty() {
            reg.erro("E07", "tema final sem excerto-âncora literal", tema_id.clone());
            continue;
        }
        let mut fontes: Vec<String> = Vec::new();
        for a in &ancoras {
            let f = py_str(g(a, "fonte"));
            if !fontes.contains(&f) {
                fontes.push(f);
            }
        }
        if fontes.len() == 1 && reg.fontes().len() > 1 {
            reg.alerta("A01", format!("tema ancorado em uma só fonte ({})", fontes[0]), tema_id.clone());
        }
        for ancora in &ancoras {
            let texto = ancora.get("texto").map(py_str).unwrap_or_default();
            if n_palavras(&texto)? < MIN_PALAVRAS_ANCORA {
                reg.alerta(
                    "A13",
                    format!("âncora curta demais para sustentar interpretação: {}", py_str(g(ancora, "id"))),
                    tema_id.clone(),
                );
            }
            let falante = str_or_empty(g(ancora, "falante"));
            if !falante.is_empty() && falante != "nao_atribuido" {
                falantes
                    .entry(format!("{}/{}", py_str(g(ancora, "fonte")), falante))
                    .or_default()
                    .insert(tema_id.clone());
            }
        }
        if !(truthy(g(tema, "tensoes")) || !py_strip(&str_or_empty(g(tema, "busca_contraevidencia"))).is_empty()) {
            reg.alerta(
                "A16",
                "tema final sem excerto que o tensione nem registro de como a contraevidência foi buscada",
                tema_id.clone(),
            );
        }
    }
    if finais.len() >= 3 {
        for (falante, temas) in &falantes {
            if temas.len() * 2 > finais.len() {
                reg.alerta(
                    "A02",
                    format!("um mesmo falante ancora {} de {} temas finais", temas.len(), finais.len()),
                    falante.clone(),
                );
            }
        }
    }

    let mut usados = PySet::new();
    let mut sustentam = PySet::new();
    for tema in finais.values() {
        let do_tema = reg.excertos_do_tema(tema)?;
        usados.union_with(&do_tema);
        let tensoes = PySet::from_values(iter_or_empty(g(tema, "tensoes"))?)?;
        sustentam.union_with(&do_tema.difference(&tensoes));
    }
    let nao_representados = reg.tipo("nao_representado").clone();
    for (ident, item) in &nao_representados {
        let excerto = g(item, "excerto");
        if lookup(reg.excertos(), excerto)?.is_none() {
            reg.erro("E02", "dado não representado aponta para excerto inexistente", ident.clone());
        } else if Key::of(excerto).is_ok_and(|k| sustentam.contains_key(&k)) {
            reg.erro(
                "E11",
                format!("'{}' consta como não representado, mas já sustenta um tema final", py_str(excerto)),
                ident.clone(),
            );
        }
    }

    let fontes_dos_usados: Vec<String> = usados
        .keys()
        .filter_map(Key::as_str)
        .filter_map(|q| reg.excertos().get(q))
        .map(|e| py_str(g(e, "fonte")))
        .collect();
    let indiretos = fontes_dos_usados
        .iter()
        .filter(|f| {
            let estatuto = reg.fontes().get(f.as_str()).map(|fonte| g(fonte, "estatuto")).unwrap_or(&NULL);
            estatuto.as_str().is_some_and(|s| ESTATUTOS_MEDIADOS.contains(&s) || s == "transcricao_automatica")
        })
        .count();
    if !fontes_dos_usados.is_empty() && indiretos * 2 > fontes_dos_usados.len() {
        reg.alerta(
            "A17",
            format!(
                "{} de {} excertos dos temas finais vêm de fonte mediada, resumida ou transcrita por máquina: o \
                 relatório precisa dizer de quem é a voz analisada",
                indiretos,
                fontes_dos_usados.len()
            ),
            "",
        );
    }
    let citadas: HashSet<&str> = fontes_dos_usados.iter().map(String::as_str).collect();
    let ausentes: Vec<String> = reg.fontes().keys().filter(|f| !citadas.contains(f.as_str())).cloned().collect();
    let mut ausentes = ausentes;
    ausentes.sort();
    if !ausentes.is_empty() {
        reg.alerta(
            "A04",
            format!("{} fonte(s) sem nenhum excerto nos temas finais", ausentes.len()),
            ausentes.join(", "),
        );
    }
    let todos: std::collections::BTreeSet<String> = reg.fontes().values().map(|f| py_str(g(f, "estatuto"))).collect();
    let usados_estatutos: HashSet<String> = citadas
        .iter()
        .filter_map(|f| reg.fontes().get(*f))
        .map(|f| py_str(g(f, "estatuto")))
        .collect();
    let estatutos_ausentes: Vec<String> = todos.into_iter().filter(|e| !usados_estatutos.contains(e)).collect();
    if !estatutos_ausentes.is_empty() {
        reg.alerta("A04", "tipo de fonte nunca citado nos temas finais", estatutos_ausentes.join(", "));
    }
    Ok(())
}

fn str_list(values: Vec<String>) -> Value {
    Value::Array(values.into_iter().map(Value::String).collect())
}

pub(super) fn diff_temas(reg: &mut Registro) -> Result<Value, Crash> {
    let candidatos = reg.temas("candidato");
    let finais = reg.temas("final");
    if candidatos.is_empty() || finais.is_empty() {
        return Ok(json!({}));
    }
    let mut origem_de: Vec<(String, Vec<Value>)> = Vec::new();
    for (tid, t) in &finais {
        origem_de.push((tid.clone(), iter_or_empty(g(t, "origem"))?));
    }
    // Counter: first value seen for each key, and how many times.
    let mut usos: Vec<(Key, Value, usize)> = Vec::new();
    for (_, origens) in &origem_de {
        for c in origens {
            let key = Key::of(c)?;
            match usos.iter_mut().find(|(k, _, _)| *k == key) {
                Some(entry) => entry.2 += 1,
                None => usos.push((key, c.clone(), 1)),
            }
        }
    }
    let mut fusoes: Vec<String> = origem_de.iter().filter(|(_, o)| o.len() > 1).map(|(t, _)| t.clone()).collect();
    fusoes.sort();
    let divisoes = py_sorted(usos.iter().filter(|(_, _, n)| *n > 1).map(|(_, v, _)| v.clone()).collect())?;
    let usados: HashSet<&Key> = usos.iter().map(|(k, _, _)| k).collect();
    let mut abandonos: Vec<String> =
        candidatos.keys().filter(|c| !usados.contains(&Key::Str((*c).clone()))).cloned().collect();
    abandonos.sort();
    let mut novos: Vec<String> = origem_de.iter().filter(|(_, o)| o.is_empty()).map(|(t, _)| t.clone()).collect();
    novos.sort();
    let mut renomeados = Vec::new();
    let mut codigos_movidos = Vec::new();
    for (tid, origens) in &origem_de {
        if origens.len() != 1 {
            continue;
        }
        let Some(candidato) = lookup(&candidatos, &origens[0])? else { continue };
        let final_ = &finais[tid];
        if normalizar(&py_str(g(candidato, "nome"))) != normalizar(&py_str(g(final_, "nome"))) {
            renomeados.push(json!({ "de": g(candidato, "nome"), "para": g(final_, "nome") }));
        }
        let antes = PySet::from_values(iter_or_empty(g(candidato, "codigos"))?)?;
        let depois = PySet::from_values(iter_or_empty(g(final_, "codigos"))?)?;
        if !antes.same_elements(&depois) {
            let entraram = py_sorted(depois.difference(&antes).values().cloned().collect())?;
            let sairam = py_sorted(antes.difference(&depois).values().cloned().collect())?;
            codigos_movidos.push(json!({ "tema": tid, "entraram": entraram, "sairam": sairam }));
        }
    }
    let estrutural = !(fusoes.is_empty()
        && divisoes.is_empty()
        && abandonos.is_empty()
        && novos.is_empty()
        && codigos_movidos.is_empty());
    let resultado = json!({
        "candidatos": candidatos.len(),
        "finais": finais.len(),
        "fusoes": str_list(fusoes),
        "divisoes": divisoes,
        "abandonos": str_list(abandonos),
        "novos": str_list(novos),
        "codigos_movidos": codigos_movidos,
        "renomeados": renomeados,
        "efeito": if estrutural { "estrutural" } else { "sem efeito estrutural" },
    });
    if !estrutural {
        reg.alerta(
            "A09",
            "contestação sem efeito estrutural: de candidatos a finais só mudaram nomes ou nada mudou",
            "",
        );
    }
    Ok(resultado)
}

pub(super) fn conferir_hipoteses(reg: &mut Registro) -> Value {
    let hipoteses = reg.tipo("hipotese").clone();
    let mut destinos: Map<String, Value> = Map::new();
    for h in hipoteses.values() {
        let d = py_str(g(h, "destino"));
        let n = destinos.get(&d).and_then(Value::as_u64).unwrap_or(0);
        destinos.insert(d, (n + 1).into());
    }
    if reg.temas("final").is_empty() {
        return Value::Object(destinos);
    }
    let count = |k: &str| destinos.get(k).and_then(Value::as_u64).unwrap_or(0);
    if hipoteses.is_empty() {
        reg.alerta("A10", "nenhuma hipótese de familiarização registrada: não há como testar ancoragem", "");
    } else {
        if count("pendente") > 0 {
            reg.alerta("A10", format!("{} hipótese(s) ainda sem destino ao fim da análise", count("pendente")), "");
        }
        if count("revista") == 0 && count("derrubada") == 0 {
            reg.alerta(
                "A10",
                "nenhuma hipótese de familiarização foi revista ou derrubada: conferir ancoragem na primeira leitura",
                "",
            );
        }
        for (ident, hipotese) in &hipoteses {
            if !is_str(g(hipotese, "destino"), "pendente") && py_strip(&str_or_empty(g(hipotese, "evidencia"))).is_empty()
            {
                reg.erro("E01", "hipótese com destino declarado sem evidência", ident.clone());
            }
        }
    }
    Value::Object(destinos)
}

pub(super) fn conferir_verificacao(reg: &mut Registro, root: &Path, rel: &str) -> Result<Value, Crash> {
    let (linhas, problemas) = ler_jsonl(root, rel)?;
    for problema in problemas {
        reg.erro("E01", problema, "");
    }
    let mut estados: HashMap<String, String> = HashMap::new();
    for l in &linhas {
        estados.insert(py_str(l.get("citation_id").unwrap_or(&NULL)), py_str(l.get("status").unwrap_or(&NULL)));
    }
    let mut contagem: Map<String, Value> = Map::new();
    let excertos = reg.excertos().clone();
    for (ident, excerto) in &excertos {
        if !is_str(g(excerto, "forma"), "literal") {
            continue;
        }
        let estado = estados.get(ident).cloned().unwrap_or_else(|| "ausente_da_verificacao".into());
        let n = contagem.get(&estado).and_then(Value::as_u64).unwrap_or(0);
        contagem.insert(estado.clone(), (n + 1).into());
        if estado != "verified_exact" {
            reg.erro("E04", format!("excerto literal não verificado ({estado})"), ident.clone());
        }
    }
    Ok(Value::Object(contagem))
}
