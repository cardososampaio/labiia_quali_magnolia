# tinyasr, as labiia_quali uses it

Copy of [tinyasr](https://github.com/dkaraush/tinyasr) at commit
`c2e03f26442ab2e4b9e14c3919a85eede2f86d84`, under the Apache License 2.0 (see
`LICENSE`). It reads the small transcription model. Commits before 29 December
2026, and the copy on crates.io made from them, had another licence (GPL 3).

Only the Rust source is here. Changed files, each change marked with
`labiia_quali`:

- `src/lib.rs`: the voice detector is optional (`Models::load_file_all_speech`).
  labiia_quali finds the speech itself; the library's own detector, stricter,
  left out quiet speech in old recordings.
- `src/file.rs`, `src/session.rs`: without a detector, all of the audio is speech.
- `Cargo.toml`: not published, and only a Rust library is built.
