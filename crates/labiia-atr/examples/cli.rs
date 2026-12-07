//! The audit as a command line, with the script's arguments, for comparing
//! it with the skill's Python script (`scripts/ai/atr-parity.mjs`):
//!
//!   cargo run -p labiia-atr --example cli -- <subcomando> [--registro F] [--relatorio F]... \
//!       [--relatorios F F...] [--limiar X] ... [--output F]
//!
//! Paths are relative to the current folder, which plays the part of the
//! analysis folder. As the script does, the result goes to `--output` when
//! given and to the standard output otherwise (and always when the record
//! gave only problems). The exit code is the script's; where the script
//! stops with an exception, the reason goes to the standard error and the
//! exit code is 1, as Python's is.

use labiia_atr::auditar::{auditar, AuditArgs};
use std::process::ExitCode;

fn parse(argv: &[String]) -> Result<(String, AuditArgs), String> {
    let (sub, rest) = argv.split_first().ok_or("falta o subcomando")?;
    let mut args = AuditArgs::default();
    let mut i = 0;
    while i < rest.len() {
        let flag = rest[i].as_str();
        i += 1;
        let mut value = || -> Result<String, String> {
            let v = rest.get(i).cloned().ok_or_else(|| format!("{flag} sem valor"))?;
            i += 1;
            Ok(v)
        };
        match flag {
            "--registro" => args.registro = Some(value()?),
            "--verificacao" => args.verificacao = Some(value()?),
            "--relatorio" => args.relatorio.push(value()?),
            "--saida" => args.saida = Some(value()?),
            "--templates" => args.templates = Some(value()?),
            "--manifesto" => args.manifesto = Some(value()?),
            "--leitura" => args.leitura = Some(value()?),
            "--nomes" => args.nomes = Some(value()?),
            "--respostas" => args.respostas = Some(value()?),
            "--output" => args.output = Some(value()?),
            "--limiar" => args.limiar = Some(value()?.parse().map_err(|_| "limiar inválido")?),
            "--relatorios" => {
                while i < rest.len() && !rest[i].starts_with("--") {
                    args.relatorios.push(rest[i].clone());
                    i += 1;
                }
            }
            other => return Err(format!("argumento desconhecido: {other}")),
        }
    }
    Ok((sub.clone(), args))
}

fn main() -> ExitCode {
    let argv: Vec<String> = std::env::args().skip(1).collect();
    let (sub, args) = match parse(&argv) {
        Ok(parsed) => parsed,
        Err(e) => {
            eprintln!("{e}");
            return ExitCode::from(2);
        }
    };
    let raiz = std::env::current_dir().expect("current folder");
    match auditar(&sub, &args, &raiz) {
        Ok(outcome) => {
            match (&args.output, &outcome.output_text) {
                (Some(_), Some(_)) => {}
                (None, Some(text)) => print!("{text}"),
                (_, None) => print!("{}", outcome.text()),
            }
            ExitCode::from(outcome.exit_code as u8)
        }
        Err(e) => {
            eprintln!("{e}");
            ExitCode::from(1)
        }
    }
}
