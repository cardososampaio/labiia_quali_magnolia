//! The speech models the program can download. Each file has a fixed address,
//! its size and its SHA-256. Which model suits which language, and how
//! accurate and quick each one is, is in
//! src/renderer/labiia/transcription/models.ts.

pub struct Source {
    pub url: &'static str,
    pub size: u64,
    pub sha256: &'static str,
    /// A `.tar.bz2` with the files inside it, or a `.gz` of a single file, instead of the file itself.
    pub archive: bool,
    /// Name in the source, name it is saved under.
    pub files: &'static [(&'static str, &'static str)],
}

pub struct Model {
    /// Also its folder's name.
    pub id: &'static str,
    /// How the helper opens it (src/helper/transcription/models.ts).
    pub kind: &'static str,
    pub sources: &'static [Source],
}

/// What every transcription needs: where there is speech, and the voice prints.
pub const COMMON: Model = Model {
    id: "common",
    kind: "",
    sources: &[
        Source {
            url: "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/silero_vad.onnx",
            size: 643_854,
            sha256: "9e2449e1087496d8d4caba907f23e0bd3f78d91fa552479bb9c23ac09cbb1fd6",
            archive: false,
            files: &[("silero_vad.onnx", "vad.onnx")],
        },
        Source {
            url: "https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-recongition-models/3dspeaker_speech_campplus_sv_zh_en_16k-common_advanced.onnx",
            size: 28_281_165,
            sha256: "53cab20ba8f2eb2f6e2d89ecc18e88ef3222169b61b4419cbc13666744a4574b",
            archive: false,
            files: &[("3dspeaker_speech_campplus_sv_zh_en_16k-common_advanced.onnx", "voice.onnx")],
        },
    ],
};

/// Models earlier versions offered and this one can't read. Their folders go
/// when the small model takes their place.
pub const RETIRED: &[&str] = &["pt-small", "es-small", "en-small"];

pub const MODELS: &[Model] = &[
    Model {
        id: "multi-small",
        kind: "tinyasr",
        sources: &[
            Source {
                url: "https://huggingface.co/TelegramMessenger/TinyASR/resolve/0b8ad96c026b90e3d47e20fa2b3d7b0c87a68239/models/en-es-it-pt.tzf.gz",
                size: 32_201_841,
                sha256: "7f2dcfcf16abd076769291aff538afa48ae08697c1ec69b90c7b9896f28b2e20",
                archive: true,
                files: &[("en-es-it-pt.tzf", "model.tzf")],
            },
        ],
    },
    Model {
        id: "pt-large",
        kind: "nemo-transducer",
        sources: &[
            Source {
                url: "https://huggingface.co/joaorura/parakeet-tdt-0.6b-v3-ptBR-sherpa-onnx-int8/resolve/bf31b612b9ea9602c21b9faf0dec038ff2c9a3fc/tokens.txt",
                size: 93_939,
                sha256: "d58544679ea4bc6ac563d1f545eb7d474bd6cfa467f0a6e2c1dc1c7d37e3c35d",
                archive: false,
                files: &[("tokens.txt", "tokens.txt")],
            },
            Source {
                url: "https://huggingface.co/joaorura/parakeet-tdt-0.6b-v3-ptBR-sherpa-onnx-int8/resolve/bf31b612b9ea9602c21b9faf0dec038ff2c9a3fc/encoder.int8.onnx",
                size: 652_282_302,
                sha256: "260aff7bf778b016b42385e186d88a57224bd6958001993dbb6070a9a75b6690",
                archive: false,
                files: &[("encoder.int8.onnx", "encoder.onnx")],
            },
            Source {
                url: "https://huggingface.co/joaorura/parakeet-tdt-0.6b-v3-ptBR-sherpa-onnx-int8/resolve/bf31b612b9ea9602c21b9faf0dec038ff2c9a3fc/decoder.int8.onnx",
                size: 11_845_274,
                sha256: "6b77e877b1dc29ebead07c0f461a7385d1ac5f8eff5be6422fdddb390d4a9967",
                archive: false,
                files: &[("decoder.int8.onnx", "decoder.onnx")],
            },
            Source {
                url: "https://huggingface.co/joaorura/parakeet-tdt-0.6b-v3-ptBR-sherpa-onnx-int8/resolve/bf31b612b9ea9602c21b9faf0dec038ff2c9a3fc/joiner.int8.onnx",
                size: 6_355_277,
                sha256: "eb365a33945103cb787aa849b344cbf2abc093b43211e3b969ff97be3fdfc0e4",
                archive: false,
                files: &[("joiner.int8.onnx", "joiner.onnx")],
            },
        ],
    },
    Model {
        id: "es-medium",
        kind: "nemo-transducer",
        sources: &[
            Source {
                url: "https://huggingface.co/rzrmayur/sherpa-onnx-transcribepsy-250m-eu-sub-int8/resolve/9b611490371e2a729d9499c663a2de8c64138748/tokens.txt",
                size: 93_939,
                sha256: "d58544679ea4bc6ac563d1f545eb7d474bd6cfa467f0a6e2c1dc1c7d37e3c35d",
                archive: false,
                files: &[("tokens.txt", "tokens.txt")],
            },
            Source {
                url: "https://huggingface.co/rzrmayur/sherpa-onnx-transcribepsy-250m-eu-sub-int8/resolve/9b611490371e2a729d9499c663a2de8c64138748/encoder.int8.onnx",
                size: 267_934_842,
                sha256: "7f1a4a5ee98fdb7e66b528017d8b91a7c0d97485b9aa32cd5be2ca589eec5734",
                archive: false,
                files: &[("encoder.int8.onnx", "encoder.onnx")],
            },
            Source {
                url: "https://huggingface.co/rzrmayur/sherpa-onnx-transcribepsy-250m-eu-sub-int8/resolve/9b611490371e2a729d9499c663a2de8c64138748/decoder.int8.onnx",
                size: 8_543_385,
                sha256: "06b4458cad0cba20326ad8f1ce3514e359a736f210d7a3d8c048e1416f323098",
                archive: false,
                files: &[("decoder.int8.onnx", "decoder.onnx")],
            },
            Source {
                url: "https://huggingface.co/rzrmayur/sherpa-onnx-transcribepsy-250m-eu-sub-int8/resolve/9b611490371e2a729d9499c663a2de8c64138748/joiner.int8.onnx",
                size: 6_109_520,
                sha256: "ecb0148b20a1f10c68c208e6d44262143707abf788ed14920dc510867c3ce071",
                archive: false,
                files: &[("joiner.int8.onnx", "joiner.onnx")],
            },
        ],
    },
    Model {
        id: "en-medium",
        kind: "nemo-transducer",
        sources: &[
            Source {
                url: "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-nemo-parakeet_tdt_transducer_110m-en-36000-int8.tar.bz2",
                size: 108_035_095,
                sha256: "f628312e9fdf8686374cb01a69425c41732529d540860311f16f37cbc32cfe9b",
                archive: true,
                files: &[("tokens.txt", "tokens.txt"), ("encoder.int8.onnx", "encoder.onnx"), ("decoder.int8.onnx", "decoder.onnx"), ("joiner.int8.onnx", "joiner.onnx")],
            },
        ],
    },
    Model {
        id: "multi-large",
        kind: "nemo-transducer",
        sources: &[
            Source {
                url: "https://huggingface.co/csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-ultra-int8/resolve/4b0343cafa24552cee726dedd0c36d7aaf97d87d/tokens.txt",
                size: 93_939,
                sha256: "d58544679ea4bc6ac563d1f545eb7d474bd6cfa467f0a6e2c1dc1c7d37e3c35d",
                archive: false,
                files: &[("tokens.txt", "tokens.txt")],
            },
            Source {
                url: "https://huggingface.co/csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-ultra-int8/resolve/4b0343cafa24552cee726dedd0c36d7aaf97d87d/encoder.int8.onnx",
                size: 653_312_951,
                sha256: "11c856ea0e80397aeff33bdb14ff80e7adf67d331da1797626a9c57b16aa1250",
                archive: false,
                files: &[("encoder.int8.onnx", "encoder.onnx")],
            },
            Source {
                url: "https://huggingface.co/csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-ultra-int8/resolve/4b0343cafa24552cee726dedd0c36d7aaf97d87d/decoder.int8.onnx",
                size: 11_845_274,
                sha256: "1fab98fe6c12aded87d2da66272cc9e148d0a0044ce3850a12fe56302ec4a922",
                archive: false,
                files: &[("decoder.int8.onnx", "decoder.onnx")],
            },
            Source {
                url: "https://huggingface.co/csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-ultra-int8/resolve/4b0343cafa24552cee726dedd0c36d7aaf97d87d/joiner.int8.onnx",
                size: 6_355_277,
                sha256: "8a71aaccfdba3d451775507a889afd2257d2e754463fd81095a8c8f290f924c2",
                archive: false,
                files: &[("joiner.int8.onnx", "joiner.onnx")],
            },
        ],
    },
];
