//! The audit of an analysis written in Spanish or English.
//!
//! In Portuguese the audit gives exactly the script's text, so its results
//! can be compared with the script's. In the other two languages the checks
//! are the same and only two things change: the word lists that read the
//! report (each language has its own) and the messages, translated at the
//! end from the Portuguese ones. A message without a translation stays in
//! Portuguese, and quotations inside a message are never translated.

use super::AuditArgs;
use regex::Regex;
use serde_json::Value;
use std::sync::LazyLock;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum Idioma {
    Pt,
    Es,
    En,
}

pub(super) fn idioma_de(args: &AuditArgs) -> Idioma {
    match args.idioma.as_deref() {
        Some("es") => Idioma::Es,
        Some("en") => Idioma::En,
        _ => Idioma::Pt,
    }
}

/// Portuguese, Spanish, English. `{}` stands for a value of the message.
const FRASES: &[(&str, &str, &str)] = &[
    // Record
    ("{}, linha {}: JSON inválido ({})", "{}, línea {}: JSON no válido ({})", "{}, line {}: invalid JSON ({})"),
    ("{}, linha {}: registro não é objeto", "{}, línea {}: el registro no es un objeto", "{}, line {}: the record is not an object"),
    ("tipo desconhecido: {}", "tipo desconocido: {}", "unknown type: {}"),
    ("{} sem campos obrigatórios: {}", "{} sin campos obligatorios: {}", "{} without required fields: {}"),
    ("identificador repetido em {}", "identificador repetido en {}", "repeated identifier in {}"),
    ("estatuto de fonte inválido: {}", "estatuto de fuente no válido: {}", "invalid source status: {}"),
    ("excerto aponta para fonte inexistente", "el fragmento apunta a una fuente que no existe", "the extract points to a source that does not exist"),
    ("forma de excerto inválida: {}", "forma de fragmento no válida: {}", "invalid form of extract: {}"),
    ("excerto literal sem localizador estável", "fragmento literal sin localizador estable", "literal extract without a stable locator"),
    ("excerto literal sem janela de contexto registrada", "fragmento literal sin ventana de contexto registrada", "literal extract without a recorded context window"),
    ("excerto de fonte mediada precisa de voz 'mediador': é registro de quem mediou, não fala", "un fragmento de fuente mediada necesita la voz 'mediador': es el registro de quien medió, no habla", "an extract from a mediated source needs the voice 'mediador': it is the mediator's record, not speech"),
    ("falante não atribuído: não individualizar no relatório", "hablante no atribuido: no individualizar en el informe", "speaker not attributed: do not single them out in the report"),
    ("estado de código inválido: {}", "estado de código no válido: {}", "invalid state of code: {}"),
    ("código aponta para excerto inexistente: {}", "el código apunta a un fragmento que no existe: {}", "the code points to an extract that does not exist: {}"),
    ("código fundido sem destino válido", "código fusionado sin destino válido", "merged code without a valid destination"),
    ("fase de tema inválida: {}", "fase de tema no válida: {}", "invalid phase of theme: {}"),
    ("tema aponta para código inexistente: {}", "el tema apunta a un código que no existe: {}", "the theme points to a code that does not exist: {}"),
    ("{} aponta para excerto inexistente: {}", "{} apunta a un fragmento que no existe: {}", "{} points to an extract that does not exist: {}"),
    ("paráfrase usada em {}: {}", "paráfrasis usada en {}: {}", "paraphrase used in {}: {}"),
    ("tema final com origem inexistente: {}", "tema final con un origen que no existe: {}", "final theme with an origin that does not exist: {}"),
    ("destino de hipótese inválido: {}", "destino de hipótesis no válido: {}", "invalid outcome of hypothesis: {}"),
    ("código ativo fora de todos os temas finais: alocar, fundir, recusar ou marcar como resíduo", "código activo fuera de todos los temas finales: asignarlo, fusionarlo, rechazarlo o marcarlo como residuo", "active code outside every final theme: place it, merge it, reject it or mark it as residue"),
    ("código marcado como resíduo sem justificativa", "código marcado como residuo sin justificación", "code marked as residue without a justification"),
    ("código em mais de um tema final sem justificativa: {}", "código en más de un tema final sin justificación: {}", "code in more than one final theme without a justification: {}"),
    ("{} temas finais: acima de {}, conferir se há resumos de tópico ou fronteiras frágeis", "{} temas finales: por encima de {}, revisar si hay resúmenes de tópico o fronteras frágiles", "{} final themes: above {}, check for topic summaries or weak boundaries"),
    ("tema final sem excerto-âncora literal", "tema final sin fragmento ancla literal", "final theme without a literal anchor extract"),
    ("tema ancorado em uma só fonte ({})", "tema anclado en una sola fuente ({})", "theme anchored in a single source ({})"),
    ("âncora curta demais para sustentar interpretação: {}", "ancla demasiado corta para sostener una interpretación: {}", "anchor too short to support an interpretation: {}"),
    ("tema final sem excerto que o tensione nem registro de como a contraevidência foi buscada", "tema final sin un fragmento que lo tensione ni registro de cómo se buscó la contraevidencia", "final theme without an extract in tension with it and without a record of how counter-evidence was sought"),
    ("um mesmo falante ancora {} de {} temas finais", "un mismo hablante ancla {} de {} temas finales", "a single speaker anchors {} of {} final themes"),
    ("dado não representado aponta para excerto inexistente", "un dato no representado apunta a un fragmento que no existe", "unrepresented material points to an extract that does not exist"),
    ("'{}' consta como não representado, mas já sustenta um tema final", "'{}' consta como no representado, pero ya sostiene un tema final", "'{}' is listed as unrepresented but already supports a final theme"),
    ("{} de {} excertos dos temas finais vêm de fonte mediada, resumida ou transcrita por máquina: o relatório precisa dizer de quem é a voz analisada", "{} de {} fragmentos de los temas finales vienen de una fuente mediada, resumida o transcrita por una máquina: el informe debe decir de quién es la voz analizada", "{} of {} extracts in the final themes come from a mediated, summarized or machine-transcribed source: the report must say whose voice is being analyzed"),
    ("{} fonte(s) sem nenhum excerto nos temas finais", "{} fuente(s) sin ningún fragmento en los temas finales", "{} source(s) without any extract in the final themes"),
    ("tipo de fonte nunca citado nos temas finais", "tipo de fuente que nunca se cita en los temas finales", "type of source never quoted in the final themes"),
    ("contestação sem efeito estrutural: de candidatos a finais só mudaram nomes ou nada mudou", "cuestionamiento sin efecto estructural: de candidatos a finales solo cambiaron nombres o no cambió nada", "challenge without structural effect: from candidate to final themes only names changed, or nothing did"),
    ("nenhuma hipótese de familiarização registrada: não há como testar ancoragem", "no hay hipótesis de familiarización registradas: no se puede poner a prueba el anclaje", "no familiarization hypothesis recorded: anchoring cannot be tested"),
    ("{} hipótese(s) ainda sem destino ao fim da análise", "{} hipótesis aún sin destino al final del análisis", "{} hypothesis(es) still without an outcome at the end of the analysis"),
    ("nenhuma hipótese de familiarização foi revista ou derrubada: conferir ancoragem na primeira leitura", "ninguna hipótesis de familiarización fue revisada o descartada: revisar si hubo anclaje en la primera lectura", "no familiarization hypothesis was revised or overturned: check for anchoring in the first reading"),
    ("hipótese com destino declarado sem evidência", "hipótesis con destino declarado sin evidencia", "hypothesis with a declared outcome and no evidence"),
    ("excerto literal não verificado ({})", "fragmento literal no verificado ({})", "literal extract not verified ({})"),
    // Reading and distribution
    ("intervalo de leitura sem 'inicio' e 'fim' numéricos", "intervalo de lectura sin 'inicio' y 'fim' numéricos", "reading range without numeric 'inicio' and 'fim'"),
    ("intervalo de leitura sem memo associado", "intervalo de lectura sin memo asociado", "reading range without a memo"),
    ("leitura declarada cobre {} de {} linhas: a cobertura é parcial e deve constar no estatuto", "la lectura declarada cubre {} de {} líneas: la cobertura es parcial y debe constar en el estatuto", "the declared reading covers {} of {} lines: coverage is partial and must be stated in the status"),
    ("{} de {} excertos vêm do terço {} do corpus", "{} de {} fragmentos vienen del tercio {} del corpus", "{} of {} extracts come from the {} third of the corpus"),
    ("inicial", "inicial", "first"),
    ("intermediário", "intermedio", "middle"),
    ("final", "final", "last"),
    ("linha {}", "línea {}", "line {}"),
    ("linhas {}", "líneas {}", "lines {}"),
    // Report
    ("paráfrase apresentada entre aspas: “{}”", "paráfrasis presentada entre comillas: “{}”", "paraphrase presented in quotation marks: “{}”"),
    ("citação fora do registro de evidências: “{}”", "cita fuera del registro de evidencias: “{}”", "quotation outside the evidence record: “{}”"),
    ("citação sem comentário interpretativo em seguida: “{}”", "cita sin comentario interpretativo a continuación: “{}”", "quotation without an interpretive comment after it: “{}”"),
    ("marcador de template não preenchido: [{}]", "marcador de plantilla sin completar: [{}]", "template placeholder not filled in: [{}]"),
    ("resto de template ou anotação de rascunho", "resto de plantilla o anotación de borrador", "template leftover or draft note"),
    ("alternativas do template não escolhidas: {}", "alternativas de la plantilla sin elegir: {}", "template options not chosen: {}"),
    ("linha de tabela vazia: {}", "fila de tabla vacía: {}", "empty table row: {}"),
    ("frase copiada do template: {}", "frase copiada de la plantilla: {}", "sentence copied from the template: {}"),
    ("texto declara {} códigos; o registro tem {}", "el texto declara {} códigos; el registro tiene {}", "the text states {} codes; the record has {}"),
    ("texto declara {} temas {}; o registro tem {}", "el texto declara {} temas {}; el registro tiene {}", "the text states {} {} themes; the record has {}"),
    // Overclaiming
    ("generalização", "generalización", "generalization"),
    ("causalidade", "causalidad", "causality"),
    ("quantificação", "cuantificación", "quantification"),
    ("vocabulário incompatível com ATR", "vocabulario incompatible con el ATR", "vocabulary incompatible with RTA"),
    ("Cada item pede uma de três respostas: manter com a evidência que sustenta, restringir ou cortar. Termos negados ou citados para recusar não são falha.", "Cada ítem pide una de tres respuestas: mantener con la evidencia que lo sostiene, restringir o recortar. Los términos negados o citados para rechazarlos no son una falla.", "Each item asks for one of three answers: keep with the supporting evidence, narrow or cut. Terms negated or mentioned in order to reject them are not a flaw."),
    // Privacy
    ("e-mail", "correo electrónico", "email"),
    ("telefone", "teléfono", "phone"),
    ("documento de identidade", "documento de identidad", "identity document"),
    ("perfil em rede", "perfil en redes", "social media profile"),
    ("nome informado pelo usuário", "nombre informado por la persona usuaria", "name given by the user"),
    ("nome com sobrenome abreviado", "nombre con apellido abreviado", "name with an abbreviated surname"),
    ("possível nome próprio", "posible nombre propio", "possible proper name"),
    ("Lista de candidatos, não decisão. Mostrar ao usuário e perguntar o que fazer com cada classe.", "Lista de candidatos, no una decisión. Mostrarla a la persona usuaria y preguntar qué hacer con cada clase.", "A list of candidates, not a decision. Show it to the user and ask what to do with each class."),
    // Genealogy
    ("# Genealogia gerada do registro de evidências", "# Genealogía generada a partir del registro de evidencias", "# Genealogy generated from the evidence record"),
    ("Gerado por `auditar_analise.py tabelas`. Não editar à mão: corrigir o registro e gerar de novo.", "Generada por el programa. No editar a mano: corregir el registro y generarla de nuevo.", "Generated by the program. Do not edit by hand: correct the record and generate it again."),
    ("## Temas finais", "## Temas finales", "## Final themes"),
    ("## Temas candidatos", "## Temas candidatos", "## Candidate themes"),
    ("- conceito organizador: {}", "- concepto organizador: {}", "- organizing concept: {}"),
    ("- origem: {}", "- origen: {}", "- origin: {}"),
    ("| Código | Rótulo | Excerto | Forma | Fonte | Localizador |", "| Código | Rótulo | Fragmento | Forma | Fuente | Localizador |", "| Code | Label | Extract | Form | Source | Locator |"),
    ("## Códigos fundidos, recusados ou tratados como resíduo", "## Códigos fusionados, rechazados o tratados como residuo", "## Codes merged, rejected or treated as residue"),
    ("| Código | Rótulo | Estado | Destino ou justificativa |", "| Código | Rótulo | Estado | Destino o justificación |", "| Code | Label | State | Destination or justification |"),
    ("## De candidatos a finais", "## De candidatos a finales", "## From candidate to final themes"),
    ("- efeito da contestação: {}", "- efecto del cuestionamiento: {}", "- effect of the challenge: {}"),
    ("estrutural", "estructural", "structural"),
    ("sem efeito estrutural", "sin efecto estructural", "no structural effect"),
    ("- fusoes: {}", "- fusiones: {}", "- mergers: {}"),
    ("- divisoes: {}", "- divisiones: {}", "- splits: {}"),
    ("- abandonos: {}", "- abandonos: {}", "- withdrawn: {}"),
    ("- novos: {}", "- nuevos: {}", "- new: {}"),
    ("nenhum", "ninguno", "none"),
    ("ativo", "activo", "active"),
    ("fundido", "fusionado", "merged"),
    ("recusado", "rechazado", "rejected"),
    ("residuo", "residuo", "residue"),
    ("parafrase", "paráfrasis", "paraphrase"),
];

/// Each message as a pattern whose groups are its values.
static MOLDES: LazyLock<Vec<(Regex, usize)>> = LazyLock::new(|| {
    FRASES
        .iter()
        .enumerate()
        .map(|(i, (pt, _, _))| {
            let partes: Vec<String> = pt.split("{}").map(regex::escape).collect();
            (Regex::new(&format!(r"(?s)\A{}\z", partes.join("(.*?)"))).expect("valid message"), i)
        })
        .collect()
});

/// A message of the audit in the analysis's language.
pub(super) fn frase(idioma: Idioma, texto: &str) -> String {
    if idioma == Idioma::Pt {
        return texto.to_string();
    }
    for (molde, i) in MOLDES.iter() {
        let Some(m) = molde.captures(texto) else { continue };
        let modelo = if idioma == Idioma::Es { FRASES[*i].1 } else { FRASES[*i].2 };
        let mut valores = m.iter().skip(1).map(|v| {
            let v = v.map_or("", |v| v.as_str());
            // A value that is itself a term of the audit; anything else is the
            // record's or the corpus's own text.
            FRASES.iter().any(|(pt, _, _)| *pt == v).then(|| frase(idioma, v)).unwrap_or_else(|| v.to_string())
        });
        let mut out = String::new();
        for (k, parte) in modelo.split("{}").enumerate() {
            if k > 0 {
                out.push_str(&valores.next().unwrap_or_default());
            }
            out.push_str(parte);
        }
        return out;
    }
    texto.to_string()
}

/// Translates the messages of a result, in place. Codes, identifiers,
/// counts and quoted text stay as they are.
pub(super) fn traduzir(idioma: Idioma, v: &mut Value) {
    if idioma == Idioma::Pt {
        return;
    }
    match v {
        Value::Array(itens) => itens.iter_mut().for_each(|x| traduzir(idioma, x)),
        Value::Object(o) => {
            for (k, x) in o.iter_mut() {
                match x {
                    Value::String(s) if matches!(k.as_str(), "mensagem" | "orientacao" | "classe") => *s = frase(idioma, s),
                    _ => traduzir(idioma, x),
                }
            }
        }
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn messages_are_translated_and_their_values_kept() {
        let m = "3 de 9 excertos vêm do terço intermediário do corpus";
        assert_eq!(frase(Idioma::Es, m), "3 de 9 fragmentos vienen del tercio intermedio del corpus");
        assert_eq!(frase(Idioma::En, m), "3 of 9 extracts come from the middle third of the corpus");
        assert_eq!(frase(Idioma::Pt, m), m);
        let c = "citação fora do registro de evidências: “não é por isso”";
        assert_eq!(frase(Idioma::Es, c), "cita fuera del registro de evidencias: “não é por isso”");
    }

    #[test]
    fn a_translation_has_the_same_values_as_the_portuguese() {
        for (pt, es, en) in FRASES {
            let n = |s: &str| s.matches("{}").count();
            assert_eq!((n(pt), n(pt)), (n(es), n(en)), "{pt}");
        }
    }

    #[test]
    fn only_messages_change_in_a_result() {
        let mut v = json!({ "erros": [{ "codigo": "E03", "mensagem": "excerto literal sem localizador estável", "ref": "ativo" }], "estado": "parcial" });
        traduzir(Idioma::En, &mut v);
        assert_eq!(v, json!({ "erros": [{ "codigo": "E03", "mensagem": "literal extract without a stable locator", "ref": "ativo" }], "estado": "parcial" }));
    }
}
