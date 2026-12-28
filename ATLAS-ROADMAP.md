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
- [x] Add a local llama.cpp provider that launches llama-server against an existing GGUF path without copying model weights.
- [x] Add configurable Whisper.cpp executable/model paths and local microphone transcription through the Atlas server.
- [ ] Run frontend/backend checks and produce Windows installer artifacts.

## Architecture notes

The imported repository contains the AnythingLLM web frontend, server, and collector. The microphone Whisper.cpp provider now runs the configured executable on the machine hosting the Atlas server, using an existing model path directly and deleting temporary audio after transcription. A browser-only page cannot safely execute local binaries or provide a native file picker. Atlas currently accepts absolute host paths in settings; the separate Electron desktop wrapper is still not included and is needed for a self-contained Windows installer and native file selection.

GGUF files are model weights and are not included in this repository. The llama.cpp provider starts the configured llama-server bound to 127.0.0.1 and passes the original GGUF path directly to it; it does not copy or redistribute model weights.

## Licensing

The upstream application source retains its upstream license and notices. Atlas-specific assets and code are additions. Third-party dependencies and model weights retain their own licenses and terms; verify each before redistribution. No model weights are bundled here.
