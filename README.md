<p align="center">
  <img src="frontend/public/atlas-mountain.svg" alt="Atlas mountain logo" width="420" />
</p>

<h1 align="center">Atlas</h1>

<p align="center">A private, local-first AI workspace with an ice-blue mountain identity.</p>

Atlas is being built on top of the open-source [AnythingLLM](https://github.com/Mintplex-Labs/anything-llm) application. The goal is to provide a clean Windows desktop experience while keeping model execution local and reusing model files already stored on the computer.

## Project status

Atlas is under active development. The upstream application source has been imported, and the first branding foundation is being added on a separate development branch. There is no ready-to-install Atlas Windows build yet.

### Planned capabilities

- A dark, low-glare interface with restrained ice-blue accents.
- A Windows desktop application and installer, built through GitHub Actions.
- Connections to existing local model runtimes such as Ollama and LM Studio.
- Direct llama.cpp GGUF loading that points to existing model files without copying them.
- Configurable Whisper.cpp executable and model paths for local Ctrl+M microphone transcription.
- Preservation of upstream AnythingLLM workspace, document, chat, and agent functionality.

## Development

See [ATLAS-ROADMAP.md](ATLAS-ROADMAP.md) for implementation status and architecture notes.

The imported upstream project is a multi-service application with a React frontend, Node.js server, and document collector. The desktop wrapper is a separate component and is still required for a self-contained Windows installer. The local GGUF provider starts llama-server on the Atlas host and points it at the original model file. The Whisper.cpp microphone provider also runs on the Atlas host; neither feature launches executables from browser JavaScript. Absolute paths are currently entered in settings; native file pickers await the desktop wrapper.

## Licensing and attribution

Atlas is derived from [AnythingLLM by Mintplex Labs](https://github.com/Mintplex-Labs/anything-llm), which is distributed under the MIT License. The upstream LICENSE and attribution notices are retained in this repository. Atlas-specific additions are separate. Third-party packages, native tools, and model weights remain subject to their own licenses and terms.

No model weights are bundled or redistributed by Atlas.
