//! The small transcription model, read by tinyasr, for the speech process
//! (src/helper/transcription/asr-worker.ts). scripts/build-speech-addon.mjs
//! builds it and puts it in helper/dist/asr/, beside the speech library that
//! reads the other models.

use napi::bindgen_prelude::{Error, Float32Array, Result};
use napi_derive::napi;
use tinyasr::{DEFAULT_BEAM, Models, Transcription};

#[napi(object)]
pub struct HeardWord {
    pub text: String,
    /// Seconds from the start of the samples.
    pub start: f64,
    pub end: f64,
}

#[napi]
pub struct SmallModel(Models);

#[napi]
impl SmallModel {
    #[napi(constructor)]
    pub fn new(path: String, threads: u32) -> Result<Self> {
        let mut models = Models::load_file_all_speech(&path).map_err(Error::from_reason)?;
        models.set_threads(threads as usize);
        Ok(Self(models))
    }

    /// The words in a stretch of speech, mono at 16 kHz.
    #[napi]
    pub fn read(&self, samples: Float32Array, language: String) -> Result<Vec<HeardWord>> {
        let mut reading = Transcription::new(&self.0, &language, DEFAULT_BEAM).map_err(Error::from_reason)?;
        reading.push(&samples);
        reading.finish();
        let mut words: Vec<HeardWord> = Vec::new();
        for word in reading.flatten() {
            match words.last_mut() {
                Some(last) if word.join => {
                    last.text.push_str(&word.text);
                    last.end = word.end.into();
                }
                _ => words.push(HeardWord { text: word.text, start: word.start.into(), end: word.end.into() }),
            }
        }
        Ok(words)
    }
}
