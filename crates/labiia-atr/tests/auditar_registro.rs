//! The audit's `integridade` subcommand gives the Python script's results:
//! these are the skill's own tests (`RegistroTest` and `RelatorioTest` in
//! `testes/test_auditar_analise.py`) with the same names, inputs and expected
//! values, plus the script's exact output for recorded analyses.

use labiia_atr::auditar::{integridade, AuditArgs};
use serde_json::{json, Value};
use std::collections::BTreeSet;
use std::path::Path;

const FALA_1: &str = "Quem cobra regra de mim tem que estar com a mão na terra também";
const FALA_2: &str = "Levar alface para casa sem ter plantado não é roubo";
const FALA_3: &str = "cada um passou a avisar o vizinho do lado";

/// A sound record: two sources, three excerpts, two final themes.
fn base() -> Vec<Value> {
    vec![
        json!({"tipo": "fonte", "id": "F01", "arquivo": "p1.txt", "estatuto": "fala_primaria"}),
        json!({"tipo": "fonte", "id": "F02", "arquivo": "p2.txt", "estatuto": "fala_primaria"}),
        json!({"tipo": "excerto", "id": "Q001", "fonte": "F01", "texto": FALA_1, "forma": "literal",
               "localizador": "linha 4", "contexto": "linhas 3-5", "falante": "P2"}),
        json!({"tipo": "excerto", "id": "Q002", "fonte": "F02", "texto": FALA_2, "forma": "literal",
               "localizador": "linha 7", "contexto": "linhas 6-8", "falante": "P4"}),
        json!({"tipo": "excerto", "id": "Q003", "fonte": "F01", "texto": FALA_3, "forma": "literal",
               "localizador": "linha 9", "contexto": "linhas 8-10", "falante": "P1"}),
        json!({"tipo": "codigo", "id": "C01", "rotulo": "autoridade exige trabalho junto", "excertos": ["Q001"]}),
        json!({"tipo": "codigo", "id": "C02", "rotulo": "colher sem plantar desloca o pertencimento", "excertos": ["Q002"]}),
        json!({"tipo": "codigo", "id": "C03", "rotulo": "avisar o vizinho substitui o controle", "excertos": ["Q003"]}),
        json!({"tipo": "tema", "id": "TC1", "fase": "candidato", "nome": "Regras da horta",
               "conceito": "regra", "codigos": ["C01", "C03"]}),
        json!({"tipo": "tema", "id": "TC2", "fase": "candidato", "nome": "Colheita",
               "conceito": "colheita", "codigos": ["C02"]}),
        json!({"tipo": "tema", "id": "TF1", "fase": "final", "nome": "A regra vale quando quem cobra trabalha junto",
               "conceito": "legitimidade pelo trabalho comum", "codigos": ["C01", "C02"], "origem": ["TC1", "TC2"],
               "ancoras": ["Q001", "Q002"], "evidencia_decisiva": ["Q001"]}),
        json!({"tipo": "tema", "id": "TF2", "fase": "final", "nome": "Avisar no lugar de vigiar",
               "conceito": "cuidado lateral", "codigos": ["C03"], "origem": ["TC1"], "ancoras": ["Q003"]}),
        json!({"tipo": "hipotese", "id": "H1", "texto": "a horta seria vivida como lazer",
               "destino": "derrubada", "evidencia": "Q001 e Q002 tratam de regra e pertencimento"}),
    ]
}

fn jsonl(records: &[Value]) -> String {
    records.iter().map(|r| format!("{r}\n")).collect()
}

/// Extra inputs of one run, as the Python test's keyword arguments.
#[derive(Default)]
struct Extras<'a> {
    relatorio: Option<&'a str>,
    saida: Option<&'a str>,
    verificacao: Option<Vec<Value>>,
    leitura: Option<(Vec<Value>, Vec<Value>)>,
    fonte: Option<&'a str>,
}

/// Runs `integridade` in a temporary folder and returns the result file with
/// the exit code in `_saida`, as the Python test's `auditar` does.
fn auditar_com(registros: &[Value], extras: Extras) -> Value {
    let tmp = tempfile::tempdir().unwrap();
    let pasta = tmp.path();
    std::fs::write(pasta.join("evidencias.jsonl"), jsonl(registros)).unwrap();
    let mut args = AuditArgs {
        registro: Some("evidencias.jsonl".into()),
        output: Some("r.json".into()),
        ..Default::default()
    };
    if let Some(conteudo) = extras.relatorio {
        std::fs::write(pasta.join("06-relatorio-final.md"), conteudo).unwrap();
        args.relatorio.push("06-relatorio-final.md".into());
    }
    if let Some(conteudo) = extras.saida {
        std::fs::create_dir(pasta.join("saida")).unwrap();
        std::fs::write(pasta.join("saida/03-temas.md"), conteudo).unwrap();
        args.saida = Some("saida".into());
    }
    if let Some(linhas) = extras.verificacao {
        std::fs::write(pasta.join("verificacao.jsonl"), jsonl(&linhas)).unwrap();
        args.verificacao = Some("verificacao.jsonl".into());
    }
    if let Some((manifesto, lidos)) = extras.leitura {
        std::fs::write(pasta.join("manifesto.jsonl"), jsonl(&manifesto)).unwrap();
        std::fs::write(pasta.join("leitura.jsonl"), jsonl(&lidos)).unwrap();
        args.manifesto = Some("manifesto.jsonl".into());
        args.leitura = Some("leitura.jsonl".into());
    }
    if let Some(conteudo) = extras.fonte {
        std::fs::create_dir(pasta.join("corpus")).unwrap();
        std::fs::write(pasta.join("corpus/D001.txt"), conteudo).unwrap();
    }
    let outcome = integridade(&args, pasta).unwrap();
    let mut resultado: Value = serde_json::from_str(&std::fs::read_to_string(pasta.join("r.json")).unwrap()).unwrap();
    assert_eq!(resultado, outcome.json);
    resultado["_saida"] = outcome.exit_code.into();
    resultado
}

fn auditar(registros: &[Value]) -> Value {
    auditar_com(registros, Extras::default())
}

fn codigos(resultado: &Value, chave: &str) -> BTreeSet<String> {
    resultado[chave].as_array().unwrap().iter().map(|i| i["codigo"].as_str().unwrap().to_string()).collect()
}

fn com_codigo<'a>(resultado: &'a Value, chave: &str, codigo: &str) -> Vec<&'a Value> {
    resultado[chave].as_array().unwrap().iter().filter(|i| i["codigo"] == codigo).collect()
}

// --- RegistroTest ---

#[test]
fn test_registro_integro_passa_sem_erros() {
    let resultado = auditar(&base());
    assert_eq!(resultado["erros"], json!([]));
    assert_eq!(resultado["_saida"], 0);
    assert_eq!(resultado["diff_temas"]["efeito"], "estrutural");
    assert_eq!(resultado["contagens"]["temas_finais"], 2);
}

#[test]
fn test_codigo_orfao_e_codigo_repetido_sem_justificativa() {
    let mut registros = base();
    registros.push(json!({"tipo": "excerto", "id": "Q004", "fonte": "F02", "texto": "outra fala qualquer do grupo",
                          "forma": "literal", "localizador": "linha 2", "contexto": "linhas 1-3"}));
    registros.push(json!({"tipo": "codigo", "id": "C04", "rotulo": "sem tema", "excertos": ["Q004"]}));
    registros[10]["codigos"] = json!(["C01", "C02", "C03"]);
    let resultado = auditar(&registros);
    assert!(codigos(&resultado, "erros").contains("E05"));
    assert!(codigos(&resultado, "erros").contains("E06"));
    assert_eq!(resultado["_saida"], 1);
}

#[test]
fn test_codigo_compartilhado_com_justificativa_e_residuo_justificado() {
    let mut registros = base();
    registros[10]["codigos"] = json!(["C01", "C02", "C03"]);
    registros[7]["compartilhado"] = json!("o aviso lateral sustenta os dois argumentos");
    registros.push(json!({"tipo": "codigo", "id": "C05", "rotulo": "caso isolado", "excertos": ["Q003"],
                          "estado": "residuo", "justificativa": "não altera nenhum argumento"}));
    assert_eq!(auditar(&registros)["erros"], json!([]));
}

#[test]
fn test_parafrase_nao_sustenta_ancora_nem_evidencia_decisiva() {
    let mut registros = base();
    registros[2]["forma"] = json!("parafrase");
    assert!(codigos(&auditar(&registros), "erros").contains("E07"));
}

#[test]
fn test_fonte_mediada_exige_voz_de_mediador() {
    let mut registros = base();
    registros[1]["estatuto"] = json!("nota_de_mediador");
    assert!(codigos(&auditar(&registros), "erros").contains("E13"));
    registros[3]["voz"] = json!("mediador");
    let resultado = auditar(&registros);
    assert!(!codigos(&resultado, "erros").contains("E13"));
    assert_eq!(resultado["mediados"], json!(["Q002"]));
}

#[test]
fn test_excerto_literal_exige_localizador_e_contexto() {
    let mut registros = base();
    registros[2].as_object_mut().unwrap().remove("contexto");
    assert!(codigos(&auditar(&registros), "erros").contains("E03"));
}

#[test]
fn test_contestacao_sem_efeito_estrutural_gera_alerta() {
    let mut registros = base();
    registros[10]["codigos"] = json!(["C01", "C03"]);
    registros[10]["origem"] = json!(["TC1"]);
    registros[10]["ancoras"] = json!(["Q001", "Q003"]);
    registros[11]["codigos"] = json!(["C02"]);
    registros[11]["origem"] = json!(["TC2"]);
    registros[11]["ancoras"] = json!(["Q002"]);
    let resultado = auditar(&registros);
    assert_eq!(resultado["diff_temas"]["efeito"], "sem efeito estrutural");
    assert!(codigos(&resultado, "alertas").contains("A09"));
    assert_eq!(resultado["diff_temas"]["renomeados"].as_array().unwrap().len(), 2);
}

#[test]
fn test_dado_nao_representado_nao_pode_ja_sustentar_tema() {
    let mut registros = base();
    registros.push(json!({"tipo": "nao_representado", "id": "N1", "excerto": "Q001", "tratamento": "tensão"}));
    assert!(codigos(&auditar(&registros), "erros").contains("E11"));
}

#[test]
fn test_tensao_pode_constar_como_nao_representada() {
    let mut registros = base();
    registros.push(json!({"tipo": "excerto", "id": "Q007", "fonte": "F02", "texto": "eu obedeço porque foi ela que começou tudo",
                          "forma": "literal", "localizador": "linha 12", "contexto": "linhas 11-13"}));
    registros[10]["tensoes"] = json!(["Q007"]);
    registros.push(json!({"tipo": "nao_representado", "id": "N1", "excerto": "Q007", "tratamento": "preservado como tensão em TF1"}));
    assert!(!codigos(&auditar(&registros), "erros").contains("E11"));
}

#[test]
fn test_predominio_de_fonte_mediada_gera_alerta() {
    let mut registros = base();
    for indice in [0, 1] {
        registros[indice]["estatuto"] = json!("resumo_de_segunda_mao");
    }
    for indice in [2, 3, 4] {
        registros[indice]["voz"] = json!("mediador");
    }
    let resultado = auditar(&registros);
    assert_eq!(resultado["erros"], json!([]));
    assert!(codigos(&resultado, "alertas").contains("A17"));
}

#[test]
fn test_hipoteses_intactas_geram_alerta_de_ancoragem() {
    let mut registros = base();
    registros[12]["destino"] = json!("mantida");
    assert!(codigos(&auditar(&registros), "alertas").contains("A10"));
    assert!(codigos(&auditar(&registros[..12]), "alertas").contains("A10"));
}

#[test]
fn test_tema_em_uma_so_fonte_e_ancora_curta() {
    let mut registros = base();
    registros[4]["texto"] = json!("Muita falta de juízo");
    let alertas = codigos(&auditar(&registros), "alertas");
    assert!(alertas.contains("A01"));
    assert!(alertas.contains("A13"));
}

#[test]
fn test_verificacao_exige_verified_exact() {
    let verificacao = vec![
        json!({"citation_id": "Q001", "status": "verified_exact"}),
        json!({"citation_id": "Q002", "status": "substituir"}),
    ];
    let resultado = auditar_com(&base(), Extras { verificacao: Some(verificacao), ..Default::default() });
    let refs: BTreeSet<&str> =
        com_codigo(&resultado, "erros", "E04").iter().map(|e| e["ref"].as_str().unwrap()).collect();
    assert_eq!(refs, BTreeSet::from(["Q002", "Q003"]));
}

// --- RelatorioTest ---

#[test]
fn test_citacao_registrada_passa_e_citacao_fora_do_registro_falha() {
    let texto = format!(
        "# Relatório\n\nA autoridade só convence quando partilha o trabalho.\n\n\
         > “{FALA_1}” (F01, linha 4)\n\n\
         O excerto condiciona a regra a quem a cobra, e não ao conteúdo da regra em si mesma.\n\n\
         Um participante disse “a horta nos devolveu o sentido de comunidade perdido” ao fim.\n"
    );
    let resultado = auditar_com(&base(), Extras { relatorio: Some(&texto), ..Default::default() });
    assert_eq!(com_codigo(&resultado, "erros", "E08").len(), 1);
    assert_eq!(resultado["relatorio"]["excertos_publicados"], json!(["Q001"]));
}

#[test]
fn test_citacao_com_elipse_e_citacao_externa_registrada() {
    let mut registros = base();
    registros.push(json!({"tipo": "citacao_externa", "id": "L1", "referencia": "fonte fornecida pelo usuário",
                          "texto": "a subjetividade do pesquisador funciona como recurso analítico"}));
    let texto = "Texto.\n\n“Quem cobra regra de mim [...] com a mão na terra também” mostra a condição.\n\n\
                 A literatura fala em “a subjetividade do pesquisador funciona como recurso analítico”.\n";
    assert_eq!(auditar_com(&registros, Extras { relatorio: Some(texto), ..Default::default() })["erros"], json!([]));
}

#[test]
fn test_parafrase_entre_aspas_e_citacoes_seguidas() {
    let mut registros = base();
    registros.push(json!({"tipo": "excerto", "id": "Q009", "fonte": "F02", "forma": "parafrase",
                          "texto": "ela diz que só volta quando pararem de fiscalizar"}));
    let texto = format!(
        "Abertura.\n\n> “{FALA_1}”\n\n> “{FALA_2}”\n\n\
         Disse que “ela diz que só volta quando pararem de fiscalizar” o canteiro.\n"
    );
    let resultado = auditar_com(&registros, Extras { relatorio: Some(&texto), ..Default::default() });
    assert!(codigos(&resultado, "erros").contains("E09"));
    assert!(codigos(&resultado, "alertas").contains("A08"));
}

#[test]
fn test_marcadores_de_template_e_contagens_divergentes() {
    let saida = "# F3\n\n[Explicar como os temas constroem a resposta analítica.]\n\n\
                 Estatuto: independente | informada | ausente\n\n\
                 | TF1 |  |  |\n\n*Continuar para todos os códigos.*\n\n\
                 A fase consolidou 30 códigos e 5 temas finais. Ver [o registro](evidencias.jsonl).\n";
    let resultado = auditar_com(&base(), Extras { saida: Some(saida), ..Default::default() });
    assert_eq!(com_codigo(&resultado, "erros", "E10").len(), 4);
    assert_eq!(com_codigo(&resultado, "alertas", "A07").len(), 2);
}

#[test]
fn brackets_that_come_from_the_sources_are_not_unfilled_template() {
    let fonte = "Eu saí [4:39 até 4:40] de casa. [Trecho retirado para proteger\nterceiros] Voltei.\n";
    let saida = "# F2\n\n“Eu saí [4:39 até 4:40] de casa” e [Trecho retirado para proteger terceiros].\n\n\
                 [Explicar como os temas constroem a resposta analítica.]\n";
    let resultado = auditar_com(&base(), Extras { saida: Some(saida), fonte: Some(fonte), ..Default::default() });
    // Só o marcador que a análise deixou sem preencher.
    assert_eq!(com_codigo(&resultado, "erros", "E10").len(), 1);
}

#[test]
fn test_leitura_parcial_e_concentracao_de_evidencia() {
    let manifesto = vec![json!({"source": "p1.txt", "lines": 10}), json!({"source": "p2.txt", "lines": 90})];
    let mut lidos = vec![
        json!({"fonte": "p1.txt", "inicio": 1, "fim": 10, "memo": "M1"}),
        json!({"fonte": "p2.txt", "inicio": 1, "fim": 30, "memo": ""}),
    ];
    let resultado =
        auditar_com(&base(), Extras { leitura: Some((manifesto.clone(), lidos.clone())), ..Default::default() });
    assert_eq!(resultado["cobertura"]["estado"], "parcial");
    assert_eq!(resultado["cobertura"]["lidas"], 40);
    let tercos: i64 =
        resultado["distribuicao"]["excertos_por_terco_do_corpus"].as_array().unwrap().iter().map(|v| v.as_i64().unwrap()).sum();
    assert_eq!(tercos, 3);
    let alertas = codigos(&resultado, "alertas");
    assert!(alertas.contains("A15"));
    assert!(alertas.contains("A14"));
    lidos[1]["fim"] = json!(90);
    lidos[1]["memo"] = json!("M2");
    let resultado = auditar_com(&base(), Extras { leitura: Some((manifesto, lidos)), ..Default::default() });
    assert_eq!(resultado["cobertura"]["estado"], "integral");
}

// --- Exact output and paths ---

/// One recorded run: the files written under the root, the arguments, and
/// the script's output text and exit code (recorded from Python).
fn run_fixture(case: &Value) {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path();
    for (rel, content) in case["files"].as_object().unwrap() {
        let path = root.join(rel);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, content.as_str().unwrap()).unwrap();
    }
    let args: AuditArgs = serde_json::from_value(case["args"].clone()).unwrap();
    let name = case["name"].as_str().unwrap();
    let outcome = integridade(&args, root).unwrap_or_else(|e| panic!("{name}: {e}"));
    assert_eq!(outcome.exit_code, case["exit_code"].as_i64().unwrap() as i32, "{name}: exit code");
    assert_eq!(outcome.text(), case["stdout"].as_str().unwrap(), "{name}: output");
    if let Some(output) = args.output.as_deref()
        && outcome.exit_code != 2
    {
        assert_eq!(std::fs::read_to_string(root.join(output)).unwrap(), outcome.text(), "{name}: file");
    }
}

#[test]
fn output_is_the_python_script_output_for_the_recorded_analyses() {
    let fixtures: Value =
        serde_json::from_str(include_str!("fixtures/auditar_integridade.json")).expect("fixture is JSON");
    let cases = fixtures.as_array().unwrap();
    assert!(!cases.is_empty());
    for case in cases {
        run_fixture(case);
    }
}

#[test]
fn files_outside_the_root_are_read_as_missing() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("raiz");
    std::fs::create_dir(&root).unwrap();
    std::fs::write(tmp.path().join("fora.jsonl"), jsonl(&base())).unwrap();
    for rel in ["../fora.jsonl", tmp.path().join("fora.jsonl").to_str().unwrap()] {
        let args = AuditArgs { registro: Some(rel.into()), ..Default::default() };
        let outcome = integridade(&args, &root).unwrap();
        assert_eq!(outcome.exit_code, 2, "{rel}");
        let mensagem = outcome.json["erros"][0]["mensagem"].as_str().unwrap();
        assert!(mensagem.contains("No such file or directory"), "{mensagem}");
    }
}

#[test]
fn output_outside_the_root_is_refused_and_nothing_is_written() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("raiz");
    std::fs::create_dir(&root).unwrap();
    std::fs::write(root.join("e.jsonl"), jsonl(&base())).unwrap();
    let absolute = tmp.path().join("r.json").to_string_lossy().into_owned();
    for output in ["../r.json", absolute.as_str()] {
        let args = AuditArgs { registro: Some("e.jsonl".into()), output: Some(output.into()), ..Default::default() };
        assert!(integridade(&args, &root).is_err(), "{output}");
    }
    assert!(!tmp.path().join("r.json").exists());
    let args = AuditArgs { registro: Some("e.jsonl".into()), output: Some("sub/pasta/r.json".into()), ..Default::default() };
    assert_eq!(integridade(&args, &root).unwrap().exit_code, 0);
    assert!(root.join("sub/pasta/r.json").is_file());
}

#[test]
fn values_the_script_cannot_handle_stop_the_audit_without_corpus_text() {
    let tmp = tempfile::tempdir().unwrap();
    let mut registros = base();
    registros[5]["excertos"] = json!([["Q001"]]);
    std::fs::write(tmp.path().join("e.jsonl"), jsonl(&registros)).unwrap();
    let args = AuditArgs { registro: Some("e.jsonl".into()), ..Default::default() };
    let erro = integridade(&args, tmp.path()).unwrap_err();
    assert!(!erro.contains("Q001"));
    std::fs::write(tmp.path().join("e.jsonl"), b"\xff\xfe{}\n").unwrap();
    assert!(integridade(&args, tmp.path()).is_err());
    // A negative line count puts an excerpt past the script's thirds list
    // (`IndexError`).
    std::fs::write(tmp.path().join("e.jsonl"), jsonl(&base())).unwrap();
    std::fs::write(tmp.path().join("m.jsonl"), jsonl(&[json!({"source": "p1.txt", "lines": -5})])).unwrap();
    let args = AuditArgs { manifesto: Some("m.jsonl".into()), ..args };
    assert!(integridade(&args, tmp.path()).is_err());
}

#[test]
fn record_path_is_required() {
    assert!(integridade(&AuditArgs::default(), Path::new(".")).is_err());
}
