# Atlas TinyASR setup (Windows)

TinyASR is an optional local speech-to-text engine. The Atlas installer contains the small native runtime only; **the language models are downloaded separately** and remain outside the installer.

## 1. Download the Kurdish files

Create a folder such as `D:\dev\tools\tinyasr`, then download these three files into it:

| File | Purpose | Approximate download |
| --- | --- | ---: |
| [ku.tzf.gz](https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/ku.tzf.gz) | Kurdish Sorani + Kurmanji recognition model | 36.8 MB |
| [silero_vad.onnx.gz](https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/silero_vad.onnx.gz) | Voice activity detection | 1.94 MB |
| [tinylid.bin.gz](https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/tinylid.bin.gz) | Automatic spoken-language detection | 3.88 MB |

The three downloads total about 42.6 MB. Keep the `.gz` files compressed; Atlas expands them into its temporary model cache when first used. You do not need to extract them manually.

Official model repository: https://huggingface.co/TelegramMessenger/TinyASR
Official source and Apache-2.0 license: https://github.com/dkaraush/tinyasr

## 2. Configure Atlas

1. Install and open Atlas.
2. Open **Settings → Audio → Speech-to-text Preference**.
3. Select **TinyASR (Local, Kurdish)**.
4. Set the three paths to the downloaded files, for example:
   - `D:\dev\tools\tinyasr\ku.tzf.gz`
   - `D:\dev\tools\tinyasr\silero_vad.onnx.gz`
   - `D:\dev\tools\tinyasr\tinylid.bin.gz`
5. Choose **Automatic detection** or explicitly select **Kurdish — Sorani** / **Kurdish — Kurmanji**.
6. Save changes and test the microphone.

The Kurdish model pack contains both Sorani and Kurmanji. TinyLID chooses between the languages supported by the selected model pack. For a reliable test, speak a full sentence rather than a one-word clip. You can choose a dialect manually if automatic detection picks the wrong one.

## 3. Installer size and model storage

Atlas does **not** bundle the 42.6 MB model downloads. The Windows build compiles and packages only the TinyASR runtime executable, so the installer should grow by only a small amount (the runtime binary), not by the language models. The existing roughly 650 MB installer is largely the desktop runtime and packaged services; it is not a reason to add model weights to the setup file.

Model files are read from the paths you select. They are not copied into the Atlas installation folder or into the installer. Atlas creates an uncompressed cache under the Windows temporary directory for inference.

## 4. Other languages

The Kurdish pack is the one to use for Sorani and Kurmanji. TinyASR publishes separate packs for other languages; select a matching pack before choosing that language. For example, Persian uses [fa.tzf.gz](https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/fa.tzf.gz), and English is included in [en-ru-uk.tzf.gz](https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/en-ru-uk.tzf.gz).

## Troubleshooting

- If Atlas says a model file cannot be found, check the full path and confirm the downloaded file is still named `.gz`.
- Automatic detection needs all three files. Manual Sorani/Kurmanji selection needs the Kurdish model and Silero VAD; TinyLID is optional in manual mode.
- If the transcript is empty, check the microphone input level and try selecting the dialect manually.
- TinyASR runs locally. The selected audio is not sent to Telegram or a cloud transcription service.
