//! The speech models the program can download. Each file has a fixed address,
//! its size and its SHA-256. Which model suits which language, and how
//! accurate and quick each one is, is in
//! src/renderer/labiia/transcription/models.ts.

pub struct Source {
    pub url: &'static str,
    pub size: u64,
    pub sha256: &'static str,
    /// A `.tar.bz2` with the files inside it, instead of the file itself.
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

pub const MODELS: &[Model] = &[
    Model {
        id: "pt-small",
        kind: "nemo-transducer",
        sources: &[
            Source {
                url: "https://huggingface.co/csukuangfj/sherpa-onnx-nemo-transducer-stt_pt_fastconformer_hybrid_large_pc-int8/resolve/8f00b3b3689a0899c9a0fb84aaf28a534e104432/tokens.txt",
                size: 795,
                sha256: "c79cd022b6b04e090901e1acce380ad9476bb6a3694112199b835256bb079b9b",
                archive: false,
                files: &[("tokens.txt", "tokens.txt")],
            },
            Source {
                url: "https://huggingface.co/csukuangfj/sherpa-onnx-nemo-transducer-stt_pt_fastconformer_hybrid_large_pc-int8/resolve/8f00b3b3689a0899c9a0fb84aaf28a534e104432/encoder.int8.onnx",
                size: 131_201_478,
                sha256: "6765b0fbe07f9912b8cc6d330c6cf6a7f98473b08df4d6054c43295da9b48d69",
                archive: false,
                files: &[("encoder.int8.onnx", "encoder.onnx")],
            },
            Source {
                url: "https://huggingface.co/csukuangfj/sherpa-onnx-nemo-transducer-stt_pt_fastconformer_hybrid_large_pc-int8/resolve/8f00b3b3689a0899c9a0fb84aaf28a534e104432/decoder.int8.onnx",
                size: 3_382_423,
                sha256: "cbb4384f315043caec22a44e76739cd727a24ff61e0045f9cacf42e4f5e937f6",
                archive: false,
                files: &[("decoder.int8.onnx", "decoder.onnx")],
            },
            Source {
                url: "https://huggingface.co/csukuangfj/sherpa-onnx-nemo-transducer-stt_pt_fastconformer_hybrid_large_pc-int8/resolve/8f00b3b3689a0899c9a0fb84aaf28a534e104432/joiner.int8.onnx",
                size: 831_155,
                sha256: "51cc441a2289bf281850106ebdc2d5226caa459fde1510f6f936cc94198369b5",
                archive: false,
                files: &[("joiner.int8.onnx", "joiner.onnx")],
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
        id: "es-small",
        kind: "nemo-transducer",
        sources: &[
            Source {
                url: "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-nemo-fast-conformer-transducer-es-1424-int8.tar.bz2",
                size: 107_246_685,
                sha256: "d6d29ffd560c366da1b177b71e79d8733a9a9910dd1ace282d9bfae94e056210",
                archive: true,
                files: &[("tokens.txt", "tokens.txt"), ("encoder.int8.onnx", "encoder.onnx"), ("decoder.int8.onnx", "decoder.onnx"), ("joiner.int8.onnx", "joiner.onnx")],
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
        id: "en-small",
        kind: "nemo-ctc",
        sources: &[
            Source {
                url: "https://huggingface.co/csukuangfj/sherpa-onnx-nemo-ctc-en-conformer-small/resolve/808a1d9d688b060b008b4fb50817e0b1cb51e572/tokens.txt",
                size: 11_611,
                sha256: "1adce7866285e6a4aac6208b120d5b8e4302b7cae5f2ae541c343097773fd988",
                archive: false,
                files: &[("tokens.txt", "tokens.txt")],
            },
            Source {
                url: "https://huggingface.co/csukuangfj/sherpa-onnx-nemo-ctc-en-conformer-small/resolve/808a1d9d688b060b008b4fb50817e0b1cb51e572/model.int8.onnx",
                size: 46_419_854,
                sha256: "66cfde4ce0b6da9e1a4352e58f0c968f87da23070cf229c81ae0d520cddad2a2",
                archive: false,
                files: &[("model.int8.onnx", "model.onnx")],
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
