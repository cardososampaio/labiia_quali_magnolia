//! The citation checker gives the Python script's results: these are the
//! skill's own tests (`testes/test_verificar_citacoes.py` and
//! `testes/test_scripts.py`) with the same inputs and expected values, plus
//! the similarity measure against values recorded from Python.

use labiia_atr::citacoes::{self, Fontes};
use labiia_atr::difflib;
use serde_json::{json, Value};
use std::path::Path;

/// The script's `--input` mode: reads the citation file, writes the result
/// file and returns the exit code.
fn main_verify(input: &Path, base: &Path, output: &Path) -> i32 {
    let fontes = Fontes::confined(base).excluding(&[input, output]);
    let raw = std::fs::read(input).ok();
    let (rows, code) = citacoes::verify_jsonl(raw.as_deref(), &fontes);
    std::fs::create_dir_all(output.parent().unwrap()).unwrap();
    std::fs::write(output, citacoes::jsonl(&rows)).unwrap();
    code
}

/// The script's `--inventario` mode.
fn main_inventory(dir: &Path, output: &Path) -> i32 {
    let (rows, valid) = citacoes::inventory(dir, Some(output));
    std::fs::create_dir_all(output.parent().unwrap()).unwrap();
    std::fs::write(output, citacoes::jsonl(&rows)).unwrap();
    citacoes::inventory_exit_code(valid)
}

fn read_rows(path: &Path) -> Vec<Value> {
    let text = std::fs::read_to_string(path).unwrap();
    text.lines().map(|l| serde_json::from_str(l).unwrap()).collect()
}

fn jsonl_of(records: &[Value]) -> String {
    records.iter().map(|r| format!("{r}\n")).collect()
}

// --- testes/test_verificar_citacoes.py ---

fn run_script(records: &[Value], extra_sources: &[(&str, &[u8])]) -> (i32, Vec<Value>) {
    let tmp = tempfile::tempdir().unwrap();
    let base = tmp.path();
    std::fs::write(
        base.join("fonte.txt"),
        "Primeira fala literal.\nA fala repetida.\nA fala repetida.\n",
    )
    .unwrap();
    for (name, content) in extra_sources {
        let path = base.join(name);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, content).unwrap();
    }
    let input = base.join("citacoes.jsonl");
    let output = base.join("resultado.jsonl");
    std::fs::write(&input, jsonl_of(records)).unwrap();
    let code = main_verify(&input, base, &output);
    let rows = if output.exists() { read_rows(&output) } else { Vec::new() };
    (code, rows)
}

fn statuses(rows: &[Value]) -> Vec<&str> {
    rows.iter().map(|r| r["status"].as_str().unwrap()).collect()
}

#[test]
fn exact_quote_is_verified() {
    let (code, rows) = run_script(
        &[json!({
            "citation_id": "Q1",
            "text": "Primeira fala literal.",
            "source": "fonte.txt",
            "declared_locator": "linha 1",
        })],
        &[],
    );
    assert_eq!(code, 0);
    assert_eq!(rows[0]["status"], "verified_exact");
    assert_eq!(rows[0]["computed_locators"], json!(["linha 1"]));
    assert_eq!(rows[0]["source_sha256"].as_str().unwrap().len(), 64);
}

#[test]
fn non_exact_results_fail_closed() {
    let (code, rows) = run_script(
        &[
            json!({ "citation_id": "Q2", "text": "A fala repetida.", "source": "fonte.txt", "declared_locator": "" }),
            json!({ "citation_id": "Q3", "text": "Primeira   fala literal.", "source": "fonte.txt", "declared_locator": "linha 1" }),
            json!({ "citation_id": "Q4", "text": "Fala ausente.", "source": "fonte.txt", "declared_locator": "" }),
            json!({ "citation_id": "Q5", "text": "Qualquer fala.", "source": "ausente.txt", "declared_locator": "" }),
            json!({ "citation_id": "Q6", "text": "Primeira fala literal.", "source": "fonte.txt", "declared_locator": "linha 99" }),
        ],
        &[],
    );
    assert_eq!(code, 1);
    assert_eq!(
        statuses(&rows),
        [
            "exact_multiple_needs_locator",
            "relocalizado",
            "not_found",
            "source_missing",
            "exact_locator_mismatch",
        ]
    );
}

#[test]
fn invalid_record_returns_usage_error() {
    let (code, rows) = run_script(
        &[
            json!({ "citation_id": "Q7" }),
            json!({ "citation_id": "Q8", "text": "", "source": "fonte.txt", "declared_locator": "" }),
        ],
        &[],
    );
    assert_eq!(code, 2);
    assert_eq!(statuses(&rows), ["invalid_record", "invalid_record"]);
}

#[test]
fn empty_input_is_invalid() {
    let (code, rows) = run_script(&[], &[]);
    assert_eq!(code, 2);
    assert_eq!(rows[0]["status"], "invalid_record");
}

#[test]
fn existing_non_utf8_source_is_unreadable_not_missing() {
    let (code, rows) = run_script(
        &[json!({ "citation_id": "Q9", "text": "fala", "source": "binario.txt", "declared_locator": "" })],
        &[("binario.txt", b"\xff\xfe\x00\x01")],
    );
    assert_eq!(code, 1);
    assert_eq!(rows[0]["status"], "source_unreadable");
    assert_eq!(rows[0]["source_sha256"].as_str().unwrap().len(), 64);
}

#[test]
fn inventory_mode_emits_deterministic_manifest() {
    let tmp = tempfile::tempdir().unwrap();
    let corpus = tmp.path().join("corpus");
    std::fs::create_dir_all(corpus.join("sub")).unwrap();
    std::fs::write(corpus.join("a.txt"), "um\ndois\n").unwrap();
    std::fs::write(corpus.join("sub").join("b.bin"), b"\x00\x01").unwrap();
    let expected_bytes = std::fs::read(corpus.join("a.txt")).unwrap().len();
    let output = corpus.join("manifesto-corpus.jsonl");

    let code = main_inventory(&corpus, &output);
    let rows = read_rows(&output);

    assert_eq!(code, 0);
    let sources: Vec<&str> = rows.iter().map(|r| r["source"].as_str().unwrap()).collect();
    assert_eq!(sources, ["a.txt", "sub/b.bin"]);
    assert_eq!(rows[0]["bytes"], expected_bytes);
    assert_eq!(rows[0]["lines"], 2);
    assert_eq!(rows[0]["sha256"].as_str().unwrap().len(), 64);
}

// --- testes/test_scripts.py ---

struct Corpus {
    _tmp: tempfile::TempDir,
}

impl Corpus {
    fn new() -> Self {
        let tmp = tempfile::tempdir().unwrap();
        std::fs::write(
            tmp.path().join("entrevista-01.txt"),
            "Primeira linha.\nNa minha opinião o pior de todos. É uma falta.\n",
        )
        .unwrap();
        std::fs::write(
            tmp.path().join("entrevista-02.txt"),
            "Então, o sistema eleitoral brasileiro é o melhor que tem do mundo.\n",
        )
        .unwrap();
        Corpus { _tmp: tmp }
    }

    fn base(&self) -> &Path {
        self._tmp.path()
    }

    fn verify(&self, record: Value) -> Value {
        let (result, valid) = citacoes::verify_record(&record, &Fontes::confined(self.base()));
        assert!(valid);
        result
    }
}

#[test]
fn exact_extract_is_verified() {
    let result = Corpus::new().verify(json!({
        "citation_id": "Q001",
        "text": "o pior de todos",
        "source": "entrevista-01.txt",
        "declared_locator": "linha 2",
    }));
    assert_eq!(result["status"], "verified_exact");
    assert_eq!(result["computed_locators"], json!(["linha 2"]));
}

#[test]
fn surface_differences_are_relocalized() {
    let result = Corpus::new().verify(json!({
        "citation_id": "Q002",
        "text": "o PIOR  de   todos. É uma falta",
        "source": "entrevista-01.txt",
        "declared_locator": "linha 10",
    }));
    assert_eq!(result["status"], "relocalizado");
    assert_eq!(result["candidate_exact"], "o pior de todos. É uma falta");
    assert_eq!(result["relocated_locator"], "linha 2");
    assert_eq!(result["metodo"], "normalizado");
}

#[test]
fn truncated_extract_is_relocalized_in_another_source() {
    let result = Corpus::new().verify(json!({
        "citation_id": "Q003",
        "text": "o sistema eleitoral brasileiro é o melhor que tem do mundo",
        "source": "entrevista-01.txt",
        "declared_locator": "linha 1",
    }));
    assert_eq!(result["status"], "relocalizado");
    assert_eq!(result["relocated_source"], "entrevista-02.txt");
    assert_eq!(
        result["candidate_exact"],
        "o sistema eleitoral brasileiro é o melhor que tem do mundo"
    );
}

#[test]
fn word_drift_suggests_substitution() {
    let result = Corpus::new().verify(json!({
        "citation_id": "Q004",
        "text": "o nosso sistema eleitoral brasileiro é o melhor que tem do mundo",
        "source": "entrevista-01.txt",
        "declared_locator": "linha 1",
    }));
    assert_eq!(result["status"], "substituir");
    assert!(result["similaridade"].as_f64().unwrap() >= 0.80);
    assert_eq!(result["suggested_source"], "entrevista-02.txt");
    assert!(result["suggested_text"].as_str().unwrap().contains("sistema eleitoral brasileiro"));
}

#[test]
fn paraphrase_far_from_corpus_is_not_found() {
    let result = Corpus::new().verify(json!({
        "citation_id": "Q005",
        "text": "extrato parafraseado desconexo do corpus",
        "source": "entrevista-01.txt",
        "declared_locator": "linha 1",
    }));
    assert_eq!(result["status"], "not_found");
}

#[test]
fn locator_mismatch_on_exact_text() {
    let result = Corpus::new().verify(json!({
        "citation_id": "Q006",
        "text": "o pior de todos",
        "source": "entrevista-01.txt",
        "declared_locator": "linha 5",
    }));
    assert_eq!(result["status"], "exact_locator_mismatch");
}

#[test]
fn inventory_output_is_jsonl() {
    let tmp = tempfile::tempdir().unwrap();
    std::fs::write(tmp.path().join("a.txt"), "linha\n").unwrap();
    let out = tmp.path().join("manifesto.jsonl");
    let code = main_inventory(tmp.path(), &out);
    assert_eq!(code, 0);
    let rows = read_rows(&out);
    assert_eq!(rows[0]["source"], "a.txt");
    assert!(rows[0].get("sha256").is_some());
}

#[test]
fn full_citation_run_exit_codes() {
    let tmp = tempfile::tempdir().unwrap();
    std::fs::write(tmp.path().join("f.txt"), "fala literal do participante.\n").unwrap();
    let cit = tmp.path().join("citacoes.jsonl");
    std::fs::write(
        &cit,
        jsonl_of(&[json!({
            "citation_id": "Q1",
            "text": "fala literal do participante",
            "source": "f.txt",
            "declared_locator": "linha 1",
        })]),
    )
    .unwrap();
    let out = tmp.path().join("ver.jsonl");
    let code = main_verify(&cit, tmp.path(), &out);
    assert_eq!(code, 0);
    assert_eq!(read_rows(&out)[0]["status"], "verified_exact");
}

// --- additions ---

#[test]
fn ratio_matches_python_for_the_recorded_pairs() {
    let text = include_str!("fixtures/difflib.json");
    let pairs: Vec<Value> = serde_json::from_str(text).unwrap();
    assert_eq!(pairs.len(), 20);
    assert!(pairs.iter().any(|p| p["b"].as_str().unwrap().chars().count() > 200));
    assert!(pairs.iter().any(|p| p["autojunk_changes"] == true));
    for pair in &pairs {
        let a: Vec<char> = pair["a"].as_str().unwrap().chars().collect();
        let b: Vec<char> = pair["b"].as_str().unwrap().chars().collect();
        // Python's repr of the float, parsed exactly.
        let expected: f64 = pair["ratio"].as_str().unwrap().parse().unwrap();
        let got = difflib::ratio(&a, &b);
        assert!(
            (got - expected).abs() <= 1e-12,
            "ratio({:?}, {:?}) = {got}, Python gives {expected}",
            pair["a"],
            pair["b"]
        );
    }
}

#[test]
fn source_outside_the_corpus_is_source_missing() {
    let tmp = tempfile::tempdir().unwrap();
    let base = tmp.path().join("corpus");
    std::fs::create_dir_all(&base).unwrap();
    std::fs::write(base.join("dentro.txt"), "fala de dentro.\n").unwrap();
    std::fs::write(tmp.path().join("fora.txt"), "fala de fora.\n").unwrap();
    let fontes = Fontes::confined(&base);
    let absolute = tmp.path().join("fora.txt");
    for source in ["../fora.txt", "sub/../../fora.txt", absolute.to_str().unwrap()] {
        let (result, valid) = citacoes::verify_record(
            &json!({ "citation_id": "Q", "text": "fala de fora.", "source": source, "declared_locator": "" }),
            &fontes,
        );
        assert!(valid);
        assert_eq!(result["status"], "source_missing", "source {source:?}");
        assert_eq!(result["source_sha256"], "");
    }
    // A source inside the corpus is read as usual.
    let (inside, _) = citacoes::verify_record(
        &json!({ "citation_id": "Q", "text": "fala de dentro.", "source": "dentro.txt", "declared_locator": "" }),
        &fontes,
    );
    assert_eq!(inside["status"], "verified_exact");
}

fn hex(text: &str) -> Vec<u8> {
    (0..text.len()).step_by(2).map(|i| u8::from_str_radix(&text[i..i + 2], 16).unwrap()).collect()
}

/// Rows of a result file, with the error text of unreadable sources left
/// out: Python's message quotes its own exception, ours never names a file.
fn comparable(output: &str) -> Vec<Value> {
    output
        .lines()
        .map(|l| {
            let mut row: Value = serde_json::from_str(l).unwrap();
            if row["status"] == "source_unreadable" {
                row.as_object_mut().unwrap().remove("error");
            }
            row
        })
        .collect()
}

#[test]
fn output_files_are_the_python_script_output_for_the_recorded_corpus() {
    // Corpus, citation files, result files and exit codes recorded by running
    // the script: CRLF and BOM files, a non-UTF-8 file, an empty file, a
    // line over 200 characters, multi-line and emoji excerpts, invalid
    // records and a JSON line that Python's splitlines cuts at U+2028.
    let fixture: Value = serde_json::from_str(include_str!("fixtures/verificar_citacoes.json")).unwrap();
    let tmp = tempfile::tempdir().unwrap();
    let base = tmp.path().join("corpus");
    for (name, data) in fixture["files_hex"].as_object().unwrap() {
        let path = base.join(name);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, hex(data.as_str().unwrap())).unwrap();
    }
    for case in fixture["cases"].as_array().unwrap() {
        let input = tmp.path().join("citacoes.jsonl");
        let output = tmp.path().join("resultado.jsonl");
        std::fs::write(&input, case["input"].as_str().unwrap()).unwrap();
        let code = main_verify(&input, &base, &output);
        let label = case["label"].as_str().unwrap();
        assert_eq!(code as i64, case["exit_code"].as_i64().unwrap(), "{label}");
        let ours = std::fs::read_to_string(&output).unwrap();
        let python = case["output"].as_str().unwrap();
        assert_eq!(comparable(&ours), comparable(python), "{label}");
        // Line for line the same text, except the unreadable source's error.
        for (a, b) in ours.lines().zip(python.lines()) {
            if !a.contains("source_unreadable") {
                assert_eq!(a, b, "{label}");
            }
        }
        assert_eq!(ours.lines().count(), python.lines().count(), "{label}");
    }
    let manifest = base.join("manifesto-corpus.jsonl");
    let code = main_inventory(&base, &manifest);
    assert_eq!(code as i64, fixture["inventory"]["exit_code"].as_i64().unwrap());
    // Python writes the file in text mode, so its line ends are the system's
    // (CRLF on Windows); ours are always LF, so the same corpus gives the
    // same file on every system. The lines themselves are the same.
    let ours = std::fs::read_to_string(&manifest).unwrap();
    assert!(!ours.contains('\r'));
    let python = fixture["inventory"]["output"].as_str().unwrap();
    assert_eq!(ours.lines().collect::<Vec<_>>(), python.lines().collect::<Vec<_>>());
}

#[test]
fn result_rows_keep_the_script_field_order_and_values() {
    // The fields come in the order the script's dict gives them.
    let corpus = Corpus::new();
    let fontes = Fontes::confined(corpus.base());
    let (row, _) = citacoes::verify_record(
        &json!({
            "citation_id": "Q004",
            "text": "o nosso sistema eleitoral brasileiro é o melhor que tem do mundo",
            "source": "entrevista-01.txt",
            "declared_locator": "linha 1",
        }),
        &fontes,
    );
    let keys: Vec<&str> = row.as_object().unwrap().keys().map(String::as_str).collect();
    assert_eq!(
        keys,
        [
            "citation_id",
            "source",
            "declared_locator",
            "computed_locators",
            "source_sha256",
            "match_count",
            "status",
            "trecho_original",
            "similaridade",
            "suggested_source",
            "suggested_locator",
            "suggested_text",
            "reavaliar_adequacao",
        ]
    );
}

#[test]
fn inventory_and_verification_mirror_the_public_functions() {
    let corpus = Corpus::new();
    let rows = labiia_atr::inventario(corpus.base());
    let names: Vec<&str> = rows.iter().map(|r| r.source.as_str()).collect();
    assert_eq!(names, ["entrevista-01.txt", "entrevista-02.txt"]);
    assert_eq!(rows[0].lines, 2);
    let (results, code) = labiia_atr::verificar(
        &[labiia_atr::Citacao {
            citation_id: "Q1".into(),
            text: "o pior de todos".into(),
            source: "entrevista-01.txt".into(),
            declared_locator: "linha 2".into(),
        }],
        corpus.base(),
    );
    assert_eq!(code, 0);
    assert_eq!(results[0]["status"], "verified_exact");
    assert!(labiia_atr::inventario(&corpus.base().join("no-such")).is_empty());
}

#[test]
fn verificar_never_reads_a_source_outside_the_base() {
    let tmp = tempfile::tempdir().unwrap();
    let base = tmp.path().join("corpus");
    std::fs::create_dir_all(&base).unwrap();
    std::fs::write(base.join("dentro.txt"), "fala de dentro.\n").unwrap();
    std::fs::write(tmp.path().join("fora.txt"), "fala de fora.\n").unwrap();
    let absolute = tmp.path().join("fora.txt").to_str().unwrap().to_string();
    let citation = |source: &str| labiia_atr::Citacao {
        citation_id: "Q".into(),
        text: "fala de fora.".into(),
        source: source.into(),
        declared_locator: "".into(),
    };
    let (rows, code) = labiia_atr::verificar(&[citation("../fora.txt"), citation(&absolute)], &base);
    assert_eq!(code, 1);
    assert_eq!(statuses(&rows), ["source_missing", "source_missing"]);
    assert!(rows.iter().all(|r| r["source_sha256"] == ""));
}
