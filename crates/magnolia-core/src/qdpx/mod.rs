//! REFI-QDA project exchange (.qdpx) reading and writing.

pub mod archive;
pub mod archive_write;
pub mod checkout;
pub mod codebook;
pub mod codebook_outline;
pub mod deserializer;
pub mod format;
pub mod geo_variables;
pub mod graph_refi;
pub mod labiia_code_history; // labiia_quali
mod labiia_code_memos; // labiia_quali
mod labiia_links; // labiia_quali
mod labiia_decimal; // labiia_quali: decimal commas
pub(crate) mod labiia_guids; // labiia_quali: large files
pub mod labiia_state; // labiia_quali
pub mod labiia_ai; // labiia_quali
pub mod labiia_lexical;
pub mod reader;
pub mod serializer;
pub mod survey_refi;
pub mod tag_variables;
pub mod transcript_refi;
pub mod writer;
