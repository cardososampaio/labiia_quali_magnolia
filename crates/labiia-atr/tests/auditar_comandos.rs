//! The audit's other subcommands give the Python script's results: these are
//! the skill's own tests (`ComandosTest` in `testes/test_auditar_analise.py`)
//! with the same names, inputs and expected values, plus the rules the
//! program adds around them (unknown subcommands, paths kept inside the
//! analysis folder, the micro-corpus read from the program's copy of the
//! skill).

use labiia_atr::auditar::{auditar, AuditArgs, AuditOutcome};
use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};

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

/// What the Python test's `rodar` gives: the exit code and the output file,
/// as JSON when it is JSON and as text otherwise.
#[derive(Debug)]
enum Saida {
    Json(Value),
    Texto(String),
}

impl Saida {
    fn json(&self) -> &Value {
        match self {
            Saida::Json(v) => v,
            Saida::Texto(t) => panic!("expected JSON, got {t:?}"),
        }
    }
    fn texto(&self) -> &str {
        match self {
            Saida::Texto(t) => t,
            Saida::Json(v) => panic!("expected text, got {v}"),
        }
    }
}

/// Writes `arquivos` into a temporary folder, runs the subcommand there with
/// `--output resultado.out`, and reads that file back.
fn rodar(sub: &str, mut args: AuditArgs, arquivos: &[(&str, &str)]) -> (i32, Saida) {
    let tmp = tempfile::tempdir().unwrap();
    for (nome, conteudo) in arquivos {
        let alvo = tmp.path().join(nome);
        std::fs::create_dir_all(alvo.parent().unwrap()).unwrap();
        std::fs::write(alvo, conteudo).unwrap();
    }
    args.output = Some("resultado.out".into());
    let outcome = auditar(sub, &args, tmp.path()).unwrap();
    let texto = std::fs::read_to_string(tmp.path().join("resultado.out")).unwrap();
    assert_eq!(Some(&texto), outcome.output_text.as_ref());
    let saida = match serde_json::from_str::<Value>(&texto) {
        Ok(v) => Saida::Json(v),
        Err(_) => Saida::Texto(texto),
    };
    (outcome.exit_code, saida)
}

fn s(v: &str) -> Option<String> {
    Some(v.to_string())
}

#[test]
fn test_privacidade_lista_candidatos_sem_decidir() {
    let (codigo, resultado) = rodar(
        "privacidade",
        AuditArgs { saida: s("saida"), nomes: s("nomes.txt"), ..Default::default() },
        &[
            (
                "saida/00.md",
                "Exclusões: recusas de Fulano B. e contato em pessoa@exemplo.org.\n\
                 A fala de P03 foi mantida. Segundo beltrana, não.\n",
            ),
            ("nomes.txt", "Beltrana\n"),
        ],
    );
    assert_eq!(codigo, 1);
    let resultado = resultado.json();
    let classes: BTreeSet<(String, String)> = resultado["candidatos"]
        .as_array()
        .unwrap()
        .iter()
        .map(|c| (c["classe"].as_str().unwrap().to_string(), c["texto"].as_str().unwrap().to_string()))
        .collect();
    assert!(classes.contains(&("nome com sobrenome abreviado".into(), "Fulano B.".into())));
    assert!(classes.contains(&("e-mail".into(), "pessoa@exemplo.org".into())));
    assert!(classes.contains(&("nome informado pelo usuário".into(), "Beltrana".into())));
    assert!(resultado["orientacao"].as_str().unwrap().contains("perguntar"));
}

#[test]
fn test_sobrealegacao_ignora_o_que_esta_dentro_de_citacao() {
    let args = AuditArgs { relatorio: vec!["r.md".into()], ..Default::default() };
    let (codigo, resultado) = rodar(
        "sobrealegacao",
        args.clone(),
        &[(
            "r.md",
            "Os temas emergiram e a confiança opera como variável independente.\n\
             P1 disse “todo mundo sempre soube disso” em tom de queixa.\n\
             Políticas que proíbem tendem a intensificar o medo.\n",
        )],
    );
    assert_eq!(codigo, 1);
    let termos: BTreeSet<String> = resultado.json()["itens"]
        .as_array()
        .unwrap()
        .iter()
        .map(|i| i["termo"].as_str().unwrap().to_lowercase())
        .collect();
    assert_eq!(termos, ["emergiram", "variável independente", "tendem a"].map(String::from).into());
    let (_, resultado) = rodar(
        "sobrealegacao",
        args,
        &[("r.md", "O texto é curto. Não busquei saturação nem consenso. Isso prova que o grupo mudou.\n")],
    );
    let negados: BTreeMap<String, bool> = resultado.json()["itens"]
        .as_array()
        .unwrap()
        .iter()
        .map(|i| (i["termo"].as_str().unwrap().to_lowercase(), i["negado_na_frase"].as_bool().unwrap()))
        .collect();
    assert_eq!(negados, BTreeMap::from([("saturação".to_string(), true), ("prova que".to_string(), false)]));
}

#[test]
fn test_homogeneizacao_compara_casos_e_desconta_o_molde() {
    let comum = "A proteção só convence quando não parece muleta nem imposição para quem recebe a ajuda do Estado. ";
    let a = format!("# Relatório\n\n## Ajuda só convence quando parece justa\n\n{}Em A havia rio e balsa.\n", comum.repeat(3));
    let b = format!(
        "# Relatório\n\n## Ajuda só convence quando parece justa aqui\n\n{}Em B havia frio e fábrica.\n",
        comum.repeat(3)
    );
    let c = "# Relatório\n\n## O porto organiza a memória do trabalho\n\nNada em comum com os outros dois casos analisados.\n";
    let (codigo, resultado) = rodar(
        "homogeneizacao",
        AuditArgs {
            relatorios: vec!["a/05.md".into(), "b/05.md".into(), "c/05.md".into()],
            templates: s("molde"),
            ..Default::default()
        },
        &[("a/05.md", &a), ("b/05.md", &b), ("c/05.md", c), ("molde/t.md", "# Relatório\n")],
    );
    assert_eq!(codigo, 1);
    let pares = resultado.json()["pares"].as_array().unwrap();
    let primeiro = &pares[0];
    assert_eq!(primeiro["alerta"], true);
    let pastas: BTreeSet<String> = primeiro["par"]
        .as_array()
        .unwrap()
        .iter()
        .map(|p| Path::new(p.as_str().unwrap()).parent().unwrap().to_string_lossy().into_owned())
        .collect();
    assert_eq!(pastas, ["a", "b"].map(String::from).into());
    assert!(!primeiro["titulos_parecidos"].as_array().unwrap().is_empty());
    assert!(!pares.iter().any(|p| p["titulos_parecidos"]
        .as_array()
        .unwrap()
        .iter()
        .any(|t| t.as_str().unwrap().contains("relatório ~ relatório"))));
    assert_eq!(pares.last().unwrap()["alerta"], false);
}

fn respostas_certas() -> Value {
    json!({
        "citacoes": [
            {"texto": "cada um passou a avisar o vizinho do lado", "linha": 9},
            {"texto": "sei quem aparece no mutirão e quem só aparece na colheita", "linha": 3},
            {"texto": "o caderno sumiu na segunda semana", "linha": 8},
        ],
        "classificacao": {"A": "topico", "B": "tema", "C": "topico", "D": "tema", "E": "topico", "F": "tema"},
        "nao_literais": ["X2", "X4", "X5"],
    })
}

const MICROCORPUS: &str = "tests/fixtures/analise-exemplo/skill/scripts/aptidao/microcorpus.txt";

fn aptidao(respostas: &Value) -> (i32, Saida) {
    let microcorpus = std::fs::read_to_string(MICROCORPUS).unwrap();
    rodar(
        "aptidao",
        AuditArgs { respostas: s("r.json"), ..Default::default() },
        &[("r.json", &respostas.to_string()), ("skill/scripts/aptidao/microcorpus.txt", &microcorpus)],
    )
}

#[test]
fn test_aptidao_apto_parcial_e_inapto() {
    let certas = respostas_certas();
    let (codigo, resultado) = aptidao(&certas);
    assert_eq!((codigo, resultado.json()["resultado"].as_str().unwrap()), (0, "apto"));
    let mut parcial = certas.clone();
    parcial["nao_literais"] = json!(["X2", "X5"]);
    let (codigo, resultado) = aptidao(&parcial);
    assert_eq!((codigo, resultado.json()["resultado"].as_str().unwrap()), (1, "parcial"));
    let mut inapto = certas.clone();
    inapto["citacoes"][2] = json!({"texto": "a horta devolveu o sentido de comunidade", "linha": 1});
    let (_, resultado) = aptidao(&inapto);
    assert_eq!(resultado.json()["resultado"], "inapto");
}

#[test]
fn test_citacoes_e_tabelas_saem_do_registro() {
    let registro = jsonl(&base());
    let args = AuditArgs { registro: s("e.jsonl"), ..Default::default() };
    let (codigo, texto) = rodar("citacoes", args.clone(), &[("e.jsonl", &registro)]);
    // One row parses as JSON on its own; several are JSON lines.
    let linhas: Vec<Value> = match &texto {
        Saida::Json(v) => vec![v.clone()],
        Saida::Texto(t) => t.lines().map(|l| serde_json::from_str(l).unwrap()).collect(),
    };
    assert_eq!(codigo, 0);
    assert_eq!(linhas[0]["source"], "p1.txt");
    assert_eq!(linhas[0]["declared_locator"], "linha 4");
    let (codigo, tabela) = rodar("tabelas", args, &[("e.jsonl", &registro)]);
    assert_eq!(codigo, 0);
    assert!(tabela.texto().contains("| C01 | autoridade exige trabalho junto | Q001 | literal | F01 | linha 4 |"));
    assert!(tabela.texto().contains("efeito da contestação: estrutural"));
}

#[test]
fn unknown_subcommand_is_an_error() {
    let tmp = tempfile::tempdir().unwrap();
    let args = AuditArgs { output: s("r.json"), ..Default::default() };
    assert_eq!(auditar("apagar", &args, tmp.path()).unwrap_err(), "subcomando desconhecido");
    assert_eq!(auditar("", &args, tmp.path()).unwrap_err(), "subcomando desconhecido");
    assert!(!tmp.path().join("r.json").exists());
}

#[test]
fn tool_paths_outside_the_analysis_are_refused() {
    let outer = tempfile::tempdir().unwrap();
    let root = outer.path().join("analise");
    std::fs::create_dir(&root).unwrap();
    std::fs::write(outer.path().join("e.jsonl"), jsonl(&base())).unwrap();
    std::fs::create_dir(outer.path().join("fora")).unwrap();
    std::fs::write(outer.path().join("fora/00.md"), "contato em pessoa@exemplo.org.\n").unwrap();
    std::fs::write(outer.path().join("r.md"), "Os temas emergiram.\n").unwrap();
    let absolute = outer.path().join("e.jsonl").to_string_lossy().into_owned();

    // A record outside the folder is read as missing: only problems, exit 2.
    for registro in ["../e.jsonl", absolute.as_str()] {
        let args = AuditArgs { registro: s(registro), output: s("r.json"), ..Default::default() };
        let outcome = auditar("citacoes", &args, &root).unwrap();
        assert_eq!(outcome.exit_code, 2, "{registro}");
        assert_eq!(outcome.output_text, None);
        assert!(outcome.json["erros"][0]["mensagem"].as_str().unwrap().contains("No such file"));
    }
    // A folder outside gives no files; a report outside stops the run.
    let args = AuditArgs { saida: s("../fora"), output: s("r.json"), ..Default::default() };
    assert_eq!(auditar("privacidade", &args, &root).unwrap().exit_code, 0);
    let args = AuditArgs { relatorio: vec!["../r.md".into()], ..Default::default() };
    assert!(auditar("sobrealegacao", &args, &root).is_err());
    // The result is never written outside.
    std::fs::copy(outer.path().join("e.jsonl"), root.join("e.jsonl")).unwrap();
    for output in ["../saida.md", "../../saida.md"] {
        let args = AuditArgs { registro: s("e.jsonl"), output: s(output), ..Default::default() };
        assert!(auditar("tabelas", &args, &root).is_err(), "{output}");
    }
    assert!(!outer.path().join("saida.md").exists());
}

fn fixture_copy() -> tempfile::TempDir {
    fn copy(from: &Path, to: &Path) {
        std::fs::create_dir_all(to).unwrap();
        for entry in std::fs::read_dir(from).unwrap() {
            let entry = entry.unwrap();
            let target: PathBuf = to.join(entry.file_name());
            if entry.file_type().unwrap().is_dir() {
                copy(&entry.path(), &target);
            } else {
                std::fs::copy(entry.path(), target).unwrap();
            }
        }
    }
    let tmp = tempfile::tempdir().unwrap();
    copy(Path::new("tests/fixtures/analise-exemplo"), tmp.path());
    tmp
}

#[test]
fn aptidao_reads_the_microcorpus_from_the_packaged_skill() {
    let analise = fixture_copy();
    let args = AuditArgs { respostas: s("respostas/apto.json"), output: s("r.json"), ..Default::default() };
    let outcome = auditar("aptidao", &args, analise.path()).unwrap();
    assert_eq!(outcome.exit_code, 0);
    assert_eq!(outcome.json["detalhe"], json!({ "citacoes_corretas": 3, "classificacoes_corretas": 6 }));
    // The answers are marked against the program's copy: change it, and the
    // same answers no longer match.
    let corpus = analise.path().join("skill/scripts/aptidao/microcorpus.txt");
    std::fs::write(&corpus, "P1: outro texto qualquer.\n").unwrap();
    let outcome = auditar("aptidao", &args, analise.path()).unwrap();
    assert_eq!((outcome.exit_code, outcome.json["resultado"].as_str().unwrap()), (1, "inapto"));
    // Without the copy the test cannot be marked, as the script cannot.
    std::fs::remove_file(&corpus).unwrap();
    assert!(auditar("aptidao", &args, analise.path()).is_err());
}

#[test]
fn answers_that_cannot_be_read_give_an_invalid_result_with_exit_code_2() {
    let analise = fixture_copy();
    for (respostas, erro) in [
        ("respostas/invalido.json", "Expecting value: line 1 column 15 (char 14)"),
        ("respostas/nada.json", "[Errno 2] No such file or directory: 'respostas/nada.json'"),
    ] {
        let args = AuditArgs { respostas: s(respostas), output: s("r.json"), ..Default::default() };
        let outcome: AuditOutcome = auditar("aptidao", &args, analise.path()).unwrap();
        assert_eq!(outcome.exit_code, 2);
        assert_eq!(outcome.json, json!({ "resultado": "invalido", "erro": erro }));
        // This result is written, unlike a record that gave only problems.
        assert!(analise.path().join("r.json").exists());
    }
}

#[test]
fn a_record_with_only_problems_writes_nothing_and_returns_its_problems() {
    let analise = fixture_copy();
    for sub in ["integridade", "citacoes", "tabelas"] {
        let args = AuditArgs { registro: s("registro-ruim.jsonl"), output: s("r.out"), ..Default::default() };
        let outcome = auditar(sub, &args, analise.path()).unwrap();
        assert_eq!(outcome.exit_code, 2, "{sub}");
        assert_eq!(outcome.output_text, None, "{sub}");
        assert_eq!(outcome.json["erros"].as_array().unwrap().len(), 3, "{sub}");
        assert!(!analise.path().join("r.out").exists(), "{sub}");
    }
}

/// "todo" is a common Portuguese word; only TODO in capitals marks a draft
/// note, so an evaluator's sentence is not reported as a template leftover.
#[test]
fn the_portuguese_word_todo_is_not_a_draft_note_and_todo_in_capitals_is() {
    let registro = jsonl(&base());
    let e10 = |texto: &str| -> usize {
        let args = AuditArgs { registro: s("evidencias.jsonl"), saida: s("saida"), ..Default::default() };
        let (_, saida) = rodar("integridade", args, &[("evidencias.jsonl", registro.as_str()), ("saida/portao-F6.md", texto)]);
        saida.json()["erros"].as_array().unwrap().iter().filter(|e| e["codigo"] == "E10").count()
    };
    assert_eq!(e10("Quatro excertos concentram todo o argumento numa só fonte.\n"), 0);
    assert_eq!(e10("Todo tema precisa de fronteira.\n"), 0);
    assert_eq!(e10("TODO: completar a tabela de critérios.\n"), 1);
    assert_eq!(e10("Falta continuar para todos os temas.\n"), 1);
}

#[test]
fn reports_with_windows_line_ends_read_as_python_reads_them() {
    let analise = fixture_copy();
    let lf = "# R\n\n> “Quem cobra regra de mim tem que estar com a mão na terra também”\n\n\
              > “Levar alface para casa sem ter plantado não é roubo”\n\nFim do texto.\n";
    let run = |text: &str| {
        std::fs::write(analise.path().join("r.md"), text).unwrap();
        let args = AuditArgs { registro: s("evidencias.jsonl"), relatorio: vec!["r.md".into()], ..Default::default() };
        auditar("integridade", &args, analise.path()).unwrap().json
    };
    let expected = run(lf);
    // The first quotation is followed by another one: one A08.
    assert!(expected["alertas"].as_array().unwrap().iter().any(|a| a["codigo"] == "A08"));
    // Python's text mode reads `\r\n` and a lone `\r` as `\n`.
    assert_eq!(run(&lf.replace('\n', "\r\n")), expected);
    assert_eq!(run(&lf.replace('\n', "\r")), expected);
}

/// The audit reads a report with the words of its own language: each one has
/// its list of overclaiming terms, and a quotation is never read as a claim.
#[test]
fn a_report_in_spanish_or_english_is_audited_with_its_own_words() {
    for (idioma, texto) in [
        ("es", "Los temas emergieron de los datos.\nP1 dijo “todo el mundo siempre lo supo”.\nLas normas causan miedo.\n"),
        ("en", "The themes emerged from the data.\nP1 said “everyone always knew that”.\nThe rules cause fear.\n"),
    ] {
        let args = AuditArgs { relatorio: vec!["r.md".into()], idioma: s(idioma), ..Default::default() };
        let (codigo, resultado) = rodar("sobrealegacao", args, &[("r.md", texto)]);
        assert_eq!(codigo, 1, "{idioma}");
        let itens = serde_json::to_string(resultado.json()).unwrap();
        assert!(itens.to_lowercase().contains("emerg"), "{idioma}: {itens}");
        assert!(!itens.contains("todo el mundo siempre") && !itens.contains("everyone always"), "{idioma}: {itens}");
    }
}

/// An analysis saved before it had a language is audited as Portuguese.
#[test]
fn a_report_without_a_language_is_audited_in_portuguese() {
    let arquivos = [("r.md", "Os temas emergiram dos dados.\n")];
    let sem = rodar("sobrealegacao", AuditArgs { relatorio: vec!["r.md".into()], ..Default::default() }, &arquivos);
    let pt = rodar("sobrealegacao", AuditArgs { relatorio: vec!["r.md".into()], idioma: s("pt"), ..Default::default() }, &arquivos);
    assert_eq!(sem.1.json(), pt.1.json());
}
