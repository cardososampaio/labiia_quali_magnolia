//! Tools of the reflexive thematic analysis (ATR) skill, rewritten in Rust
//! from its Python scripts so the program runs them without Python. Each one
//! gives the script's results for the same input. The skill and these
//! rewrites are under CC BY 4.0; see LICENSE-ATR.md.

pub mod anonimizar;
pub mod auditar;
pub mod citacoes;
pub mod difflib;
mod paths;
mod py;
mod pyre;

pub use anonimizar::{anonimizar, desfazer, NomeIndicado, Tabela, Troca, DESCRICAO_FERRAMENTA as DESCRICAO_ANONIMIZAR};
pub use auditar::{auditar, integridade, AuditArgs, AuditOutcome, DESCRICAO_FERRAMENTA};
pub use citacoes::{inventario, verificar, Citacao, InventarioRow};
