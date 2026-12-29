# Atlas development roadmap

Atlas is a customized, self-hosted AI workspace forked from the open-source AnythingLLM project. Its focus is a polished Windows desktop experience, local-first model execution, and reuse of model files already stored on the computer.

## Principles

- Keep model binaries and GGUF files outside the application installation.
- Prefer local execution and explicit user-controlled paths.
- Preserve upstream MIT licensing and attribution.
- Keep the interface Atlas-branded, dark-first, and low-glare.

## Current implementation

- [x] Import the upstream application source and retain its original MIT license and attribution.
- [x] Apply Atlas branding, including the ice-blue mountain logo and dark-first palette.
- [x] Add direct llama.cpp GGUF loading using an existing model path.
- [x] Add Whisper.cpp microphone transcription using the user's existing executable and model file.
- [x] Convert browser recordings to 16 kHz mono WAV with the configured FFmpeg executable or PATH fallback.
- [x] Add an Electron Windows desktop shell with per-user data storage and restricted native file dialogs.
- [x] Add GitHub Actions frontend validation and Windows NSIS installer workflows.
- [x] Validate the packaged SQLite dependency and migration smoke test in the Windows installer workflow.

## Runtime notes

The Whisper.cpp provider runs the configured executable on the machine hosting the Atlas server, uses the selected model path directly, and removes temporary audio after transcription. It captures the transcript from whisper-cli stdout, automatically detects the spoken language, and uses CPU inference for compatibility with the supported desktop configuration.

The Electron shell exposes restricted native file dialogs for llama-server, GGUF, whisper-cli, Whisper model, and FFmpeg files. The Windows NSIS installer is built in GitHub Actions; the latest build and packaged SQLite migration smoke test passed.
