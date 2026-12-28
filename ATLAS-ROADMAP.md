# Atlas

Atlas is a customized, self-hosted AI workspace based on AnythingLLM.

## Project direction

- Dark, low-glare interface with restrained ice-blue accents.
- Atlas mountain identity in the application shell and browser/PWA icon.
- Local model workflows should reuse existing model files rather than duplicate multi-gigabyte GGUF files.
- Whisper.cpp should be integrated through a supported local desktop bridge/service, not by asking browser JavaScript to launch native executables.

## Current implementation status

- [x] Imported the upstream AnythingLLM source into this repository.
- [x] Added the Atlas palette as the default built-in palette.
- [x] Added the initial Atlas mountain wordmark and app icon.
- [x] Updated the web app title and PWA identity.
- [ ] Replace all remaining upstream brand assets and references, including login illustrations and documentation.
- [ ] Add a Windows desktop shell and hosted Windows build pipeline.
- [ ] Add a secure local GGUF directory/model discovery flow. Existing LM Studio, Ollama, and OpenAI-compatible provider paths should remain usable without copying model files.
- [ ] Add configurable Whisper.cpp executable/model paths and a desktop-local transcription bridge for microphone capture.
- [ ] Run frontend/backend checks and produce Windows installer artifacts.

## Architecture notes

The imported repository contains the AnythingLLM web frontend, server, and collector. It does not include the separate Electron desktop wrapper. A browser-only page cannot safely execute a local whisper.cpp binary or browse arbitrary local model directories; those features need a desktop main-process bridge or a separately installed localhost service with explicit user configuration and origin/access controls.

GGUF files are model weights and are not included in this repository. Atlas should reference user-selected existing files or connect to a local inference server; it must not copy or redistribute model weights by default.

## Licensing

The upstream application source retains its upstream license and notices. Atlas-specific assets and code are additions. Third-party dependencies and model weights retain their own licenses and terms; verify each before redistribution. No model weights are bundled here.
