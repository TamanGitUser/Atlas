<p align="center">
  <img src="frontend/public/atlas-mountain.svg" alt="Atlas mountain logo" width="420" />
</p>

<h1 align="center">Atlas</h1>

<p align="center">A private, local-first AI workspace with an ice-blue mountain identity.</p>

Atlas is being built on top of the open-source [AnythingLLM](https://github.com/Mintplex-Labs/anything-llm) application. The goal is to provide a clean Windows desktop experience while keeping model execution local and reusing model files already stored on the computer.

## Project status

Atlas is under active development. The source now includes Atlas branding, direct local GGUF loading through llama.cpp, a Whisper.cpp microphone provider, and an Electron desktop shell. The Windows installer workflow is configured but has not yet been validated; no ready-to-install release is available yet.

### Current capabilities

- A dark, low-glare interface with muted lavender accents and an ice-blue mountain mark.
- A Windows desktop application and installer, built through GitHub Actions.
- Connections to existing local model runtimes such as Ollama and LM Studio.
- Direct llama.cpp GGUF loading that points to existing model files without copying them.
- Configurable Whisper.cpp executable/model paths and local Ctrl+M microphone transcription. FFmpeg is required for audio conversion; put it on PATH or select its executable in Audio Preferences.
- Preservation of upstream AnythingLLM workspace, document, chat, and agent functionality.

## Development

See [ATLAS-ROADMAP.md](ATLAS-ROADMAP.md) for implementation status and architecture notes.

The imported upstream project is a multi-service application with a React frontend, Node.js server, and document collector. An Electron desktop shell and GitHub Actions Windows installer workflow are now included. The desktop app runs the services locally, stores its database and settings in the user's application-data folder, binds the services to loopback, and exposes restricted native file dialogs for GGUF, Whisper, and FFmpeg files. The installer still needs a successful CI build and runtime smoke test before it is considered release-ready.

## Licensing and attribution

Atlas is derived from [AnythingLLM by Mintplex Labs](https://github.com/Mintplex-Labs/anything-llm), which is distributed under the MIT License. The upstream LICENSE and attribution notices are retained in this repository. Atlas-specific additions are separate. Third-party packages, native tools, and model weights remain subject to their own licenses and terms.

No model weights are bundled or redistributed by Atlas.
