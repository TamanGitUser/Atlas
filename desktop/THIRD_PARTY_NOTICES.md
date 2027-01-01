# Third-party notices

Atlas is a fork and derivative of AnythingLLM by Mintplex Labs Inc. The original MIT license and copyright notice are included with this application.

The Windows installer includes the forked application server and collector source, their installed Node.js dependencies, Electron, and a Node.js runtime. Individual dependencies retain their own license files in the packaged application.

The installer does not include FFmpeg, llama.cpp, whisper.cpp, GGUF model weights, or Whisper model weights. FFmpeg must be installed separately or provided by the user through the Atlas audio settings. Atlas invokes user-selected local executables and references user-selected model files in place. Users remain responsible for obtaining those binaries and model files from legitimate sources and complying with their respective licenses and terms.

Kokoro TTS is an optional local service installed separately by the user from the pinned [remsky/Kokoro-FastAPI](https://github.com/remsky/Kokoro-FastAPI) source revision. The Kokoro FastAPI source is licensed under Apache License 2.0; its license is retained in the installed source folder. The Kokoro-82M model and the selected AM Puck, AF Heart, BF Emma, and AM Onyx voice packs are downloaded from [hexgrad/Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M), which is marked Apache License 2.0. Atlas does not bundle these model assets; the setup script verifies the downloaded model, configuration, and voice-pack SHA-256 hashes before marking the local service ready.

The project-specific desktop wrapper and Atlas branding are additions to the upstream application. The original upstream license and attribution are retained.


TinyASR is included as an optional native speech-recognition runtime, built from [dkaraush/tinyasr](https://github.com/dkaraush/tinyasr). The TinyASR source library is licensed under the Apache License 2.0; its source license is available at https://github.com/dkaraush/tinyasr/blob/main/LICENSE. Model weights are separate assets hosted by TelegramMessenger on Hugging Face and are downloaded by the user, not bundled in the Atlas installer. Check the model repository for the applicable model-asset terms before redistribution.
