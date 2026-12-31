# Atlas TinyASR setup (Windows)

TinyASR is an optional local speech-to-text engine. Atlas includes the native runtime only; language model files are downloaded separately and remain outside the installer.

## 1. Download the complete model collection

1. Create a folder such as `D:\\dev\\tools\\tinyasr\\models`.
2. Open the official latest model collection:
   [Download All Language Models for Tiny ASR](https://huggingface.co/TelegramMessenger/TinyASR/tree/main/models)
3. Download every `.tzf.gz` language pack, plus `silero_vad.onnx.gz` and `tinylid.bin.gz`, into that same folder.

The complete collection is currently about 1.36 GB. Keep the files compressed; Atlas expands the required files into its temporary cache. Do not extract them manually.

## 2. Configure Atlas

1. Install and open Atlas.
2. Open **Settings → Audio → Speech-to-text Preference**.
3. Select **TinyASR (Local)**.
4. Set **Folder containing all TinyASR language packs** to the folder containing all downloaded `.tzf.gz` files.
5. Set the Silero VAD and TinyLID fields to the matching `silero_vad.onnx.gz` and `tinylid.bin.gz` files in that folder.
6. Save changes.

Atlas identifies the spoken language automatically, then loads the matching language pack from the folder. There is no spoken-language selector. Recognition is limited to languages for which the corresponding pack has been downloaded.

## 3. Storage and performance

Atlas does not bundle model weights in the Windows installer. It reads the downloaded files from the folder you selected and keeps its unpacked cache under the Windows temporary directory. The installer therefore remains much smaller than the full model collection.

All packs are scanned to build the language-to-model map. Only the pack selected by TinyLID is kept loaded for transcription. The first TinyASR session can take longer while Atlas scans the collection and prepares its cache.

## Troubleshooting

- If Atlas reports that no language packs were found, make sure the selected folder directly contains the `.tzf.gz` files (not just another nested folder).
- Automatic language detection requires both `tinylid.bin.gz` and `silero_vad.onnx.gz`.
- If a language is not recognized, confirm its corresponding pack is present in the selected folder.
- TinyASR runs locally. Microphone audio is not sent to a cloud transcription service.
