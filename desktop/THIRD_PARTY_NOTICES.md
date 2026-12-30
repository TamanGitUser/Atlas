# Third-party notices

Atlas is a fork and derivative of AnythingLLM by Mintplex Labs Inc. The original MIT license and copyright notice are included with this application.

The Windows installer includes the forked application server and collector source, their installed Node.js dependencies, Electron, and a Node.js runtime. Individual dependencies retain their own license files in the packaged application.

The installer does not include FFmpeg, llama.cpp, whisper.cpp, GGUF model weights, or Whisper model weights. FFmpeg must be installed separately or provided by the user through the Atlas audio settings. Atlas invokes user-selected local executables and references user-selected model files in place. Users remain responsible for obtaining those binaries and model files from legitimate sources and complying with their respective licenses and terms.

The project-specific desktop wrapper and Atlas branding are additions to the upstream application. The original upstream license and attribution are retained.


TinyASR is included as an optional native speech-recognition runtime, built from [dkaraush/tinyasr](https://github.com/dkaraush/tinyasr). TinyASR and its model files are licensed under the Apache License 2.0. The TinyASR source license is available at https://github.com/dkaraush/tinyasr/blob/main/LICENSE. TinyASR language models, TinyLID, and Silero VAD are downloaded separately by the user and are not bundled in the Atlas installer.
