<p align="center">
  <img src="frontend/public/atlas-logo.webp" alt="Atlas mountain logo" width="420" />
</p>

<h1 align="center">Atlas</h1>

<p align="center">A private, local-first AI workspace with an ice-blue mountain identity.</p>

Atlas is a fork of the open-source [AnythingLLM](https://github.com/Mintplex-Labs/anything-llm) application by Mintplex Labs Inc. Atlas keeps the upstream MIT license and required attribution notices while adding its own branding, local runtime integrations, and Windows desktop experience.

## Project status

Atlas is under active development. The source includes Atlas branding, direct local GGUF loading through llama.cpp, a Whisper.cpp microphone provider, and an Electron desktop shell. The latest Windows installer workflow completed successfully, including a smoke test of the packaged SQLite migration dependency. The installer is currently available as a GitHub Actions artifact rather than a tagged public release.

### Current capabilities

- A dark, low-glare interface with muted lavender accents and an ice-blue mountain mark.
- A Windows desktop application and installer, built through GitHub Actions.
- Built-in phone/tablet browser access over trusted local Wi-Fi, including automatic LAN address discovery and a Private-profile Windows Firewall rule.
- Connections to existing local model runtimes such as Ollama and LM Studio.
- Direct llama.cpp GGUF loading that points to existing model files without copying them.
- Configurable Whisper.cpp executable/model paths and local microphone transcription. FFmpeg is required for audio conversion; put it on PATH or select its executable in Audio Preferences.
- Workspace, document, chat, and agent functionality inherited from the upstream project.

## Phone browser access

The Windows desktop app starts its web server on the local network by default and keeps the document collector restricted to loopback. On first launch, Windows may ask once for permission to add a firewall rule scoped to the Private network and local subnet. Atlas then displays the phone URL and offers to copy it. Open that address in Chrome on a phone connected to the same Wi-Fi. Set `LAN_ACCESS_ENABLED=false` in the Atlas user `.env` file to turn off LAN access. Do not expose port 3001 to the public internet. Mobile browser microphone access requires HTTPS with a certificate trusted by the phone; text chat and audio playback work over local HTTP.

## Development

See [ATLAS-ROADMAP.md](ATLAS-ROADMAP.md) for implementation status and architecture notes.

The inherited codebase provides a multi-service application with a React frontend, Node.js server, and document collector. An Electron desktop shell and GitHub Actions Windows installer workflow are included. The desktop app runs the services locally, stores its database and settings in the user's application-data folder, binds the services to loopback, and exposes restricted native file dialogs for GGUF, Whisper, and FFmpeg files.

## Licensing and attribution

Atlas is a fork and derivative of [AnythingLLM by Mintplex Labs](https://github.com/Mintplex-Labs/anything-llm), distributed under the MIT License. The upstream LICENSE and copyright notices are retained in this repository and desktop installer. Atlas-specific additions are separate. Third-party packages, native tools, and model weights remain subject to their own licenses and terms.

No model weights are bundled or redistributed by Atlas.
