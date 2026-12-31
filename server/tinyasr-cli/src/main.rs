use std::{env, fs, io::{self, Read, Write}, process};

use tinyasr::{lid, Event, Models, Options, Session, Transcription, Word};

fn fail(message: impl AsRef<str>) -> ! {
    eprintln!("{}", message.as_ref());
    process::exit(2);
}

fn arg(args: &[String], name: &str) -> String {
    let i = args.iter().position(|v| v == name).unwrap_or_else(|| fail(format!("Missing argument {name}")));
    args.get(i + 1).cloned().unwrap_or_else(|| fail(format!("Missing value for {name}")))
}

fn read_wav(path: &str) -> Vec<f32> {
    let data = fs::read(path).unwrap_or_else(|e| fail(format!("Cannot read WAV: {e}")));
    if data.len() < 44 || &data[0..4] != b"RIFF" || &data[8..12] != b"WAVE" {
        fail("Input is not a valid RIFF/WAVE file.");
    }
    let mut pos = 12usize;
    let mut format = 0u16;
    let mut channels = 0u16;
    let mut rate = 0u32;
    let mut bits = 0u16;
    let mut samples: Option<&[u8]> = None;
    while pos + 8 <= data.len() {
        let id = &data[pos..pos + 4];
        let size = u32::from_le_bytes(data[pos + 4..pos + 8].try_into().unwrap()) as usize;
        let start = pos + 8;
        let end = start.saturating_add(size).min(data.len());
        if id == b"fmt " && end >= start + 16 {
            format = u16::from_le_bytes(data[start..start + 2].try_into().unwrap());
            channels = u16::from_le_bytes(data[start + 2..start + 4].try_into().unwrap());
            rate = u32::from_le_bytes(data[start + 4..start + 8].try_into().unwrap());
            bits = u16::from_le_bytes(data[start + 14..start + 16].try_into().unwrap());
        } else if id == b"data" {
            samples = Some(&data[start..end]);
        }
        pos = start.saturating_add(size).saturating_add(size % 2);
    }
    if format != 1 || channels != 1 || rate != 16000 || bits != 16 {
        fail("TinyASR requires 16 kHz, mono, 16-bit PCM WAV. Atlas should convert the recording automatically.");
    }
    let bytes = samples.unwrap_or_else(|| fail("WAV contains no audio data."));
    bytes.chunks_exact(2).map(|b| i16::from_le_bytes([b[0], b[1]]) as f32 / 32768.0).collect()
}

fn json_escape(value: &str) -> String {
    let mut out = String::with_capacity(value.len() + 2);
    for c in value.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if c.is_control() => out.push_str(&format!("\\u{:04x}", c as u32)),
            c => out.push(c),
        }
    }
    out
}


fn words_to_text(words: &[Word]) -> String {
    let mut text = String::new();
    for word in words {
        if !text.is_empty() && !word.join { text.push(' '); }
        text.push_str(&word.text);
    }
    text
}

fn emit_transcript(committed: &str, partial: &str, final_event: bool) {
    let mut text = committed.to_string();
    text.push_str(partial);
    println!("{{\"type\":\"transcript\",\"text\":\"{}\",\"final\":{}}}", json_escape(text.trim()), final_event);
    let _ = io::stdout().flush();
}

fn handle_stream_events(events: Vec<Event>, committed: &mut String, partial: &mut String) {
    for event in events {
        match event {
            Event::Commit(words) => {
                let text = words_to_text(&words);
                if !text.is_empty() {
                    if !committed.is_empty() && !words.first().map(|word| word.join).unwrap_or(false) {
                        committed.push(' ');
                    }
                    committed.push_str(&text);
                }
                partial.clear();
                emit_transcript(committed, partial, false);
            }
            Event::Replace(words) => {
                *committed = words_to_text(&words);
                partial.clear();
                emit_transcript(committed, partial, false);
            }
            Event::Partial { open, tail } => {
                let mut text = words_to_text(&open);
                let tail_text = words_to_text(&tail);
                if !text.is_empty() && !tail_text.is_empty() && !tail.first().map(|word| word.join).unwrap_or(false) {
                    text.push(' ');
                }
                text.push_str(&tail_text);
                let first_joins = open.first().or_else(|| tail.first()).map(|word| word.join).unwrap_or(false);
                if !committed.is_empty() && !first_joins { text.insert(0, ' '); }
                *partial = text;
                emit_transcript(committed, partial, false);
            }
            Event::Eou { .. } => {}
        }
    }
}

fn bytes_to_samples(bytes: &[u8]) -> Vec<f32> {
    bytes.chunks_exact(2).map(|b| i16::from_le_bytes([b[0], b[1]]) as f32 / 32768.0).collect()
}


fn optional_arg(args: &[String], name: &str) -> Option<String> {
    args.iter().position(|v| v == name).and_then(|i| args.get(i + 1)).cloned()
}

fn model_catalog(model_dir: Option<&str>, model_file: Option<&str>, vad_path: &str) -> Vec<(std::path::PathBuf, Vec<String>)> {
    let mut paths = Vec::new();
    if let Some(dir) = model_dir {
        let entries = fs::read_dir(dir).unwrap_or_else(|e| fail(format!("Cannot read TinyASR model folder: {e}")));
        for entry in entries {
            let path = entry.unwrap_or_else(|e| fail(format!("Cannot read model folder entry: {e}"))).path();
            if path.is_file() && path.extension().and_then(|v| v.to_str()).map(|v| v.eq_ignore_ascii_case("tzf")).unwrap_or(false) {
                paths.push(path);
            }
        }
        paths.sort();
    } else if let Some(file) = model_file {
        paths.push(std::path::PathBuf::from(file));
    } else {
        fail("Missing --models-dir (folder containing all .tzf packs) or --model.");
    }
    if paths.is_empty() { fail("No TinyASR .tzf model packs were found in the selected folder."); }

    let cache_path = model_dir.map(|dir| std::path::Path::new(dir).join(".atlas-language-index"));
    if let Some(cache) = cache_path.as_ref() {
        if let Ok(contents) = fs::read_to_string(cache) {
            let mut grouped: std::collections::BTreeMap<std::path::PathBuf, Vec<String>> = std::collections::BTreeMap::new();
            for line in contents.lines() {
                if let Some((filename, language)) = line.split_once('\t') {
                    let path = std::path::Path::new(model_dir.unwrap()).join(filename);
                    if path.is_file() {
                        grouped.entry(path).or_default().push(language.to_string());
                    }
                }
            }
            if !grouped.is_empty() {
                return grouped.into_iter().collect();
            }
        }
    }

    let mut catalog = Vec::new();
    let mut cache_contents = String::new();
    for path in paths {
        let models = Models::load_file(&path, vad_path)
            .unwrap_or_else(|e| fail(format!("TinyASR model load failed for {}: {e}", path.display())));
        let langs = models.langs().iter().map(|lang| lang.to_string()).collect::<Vec<_>>();
        if model_dir.is_some() {
            for language in &langs {
                cache_contents.push_str(&format!("{}\t{}\n", path.file_name().unwrap().to_string_lossy(), language));
            }
        }
        catalog.push((path, langs));
    }
    if let Some(cache) = cache_path {
        let _ = fs::write(cache, cache_contents);
    }
    catalog
}

fn supported_languages(catalog: &[(std::path::PathBuf, Vec<String>)]) -> Vec<String> {
    let mut languages = Vec::new();
    for (_, pack_languages) in catalog {
        for language in pack_languages {
            if !languages.iter().any(|existing: &String| existing.eq_ignore_ascii_case(language)) {
                languages.push(language.clone());
            }
        }
    }
    languages
}

fn detect_language(audio: &[f32], vad: &[u8], lid_path: Option<String>, supported: &[String]) -> String {
    let lid_file = lid_path.unwrap_or_else(|| fail("Automatic language detection requires the TinyLID model file."));
    let mut detector = lid::Model::from_bytes(&fs::read(lid_file).unwrap_or_else(|e| fail(format!("Cannot read TinyLID model: {e}"))))
        .unwrap_or_else(|e| fail(format!("TinyLID model load failed: {e}")));
    detector.set_vad(vad).unwrap_or_else(|e| fail(format!("TinyLID VAD setup failed: {e}")));
    let supported_refs = supported.iter().map(|lang| lang.as_str()).collect::<Vec<_>>();
    detector.detect(audio, &supported_refs).map(|(lang, _)| lang)
        .unwrap_or_else(|| fail("TinyLID could not identify a language supported by the downloaded TinyASR model packs."))
}

fn model_for_language<'a>(catalog: &'a [(std::path::PathBuf, Vec<String>)], language: &str) -> &'a std::path::Path {
    catalog.iter()
        .find(|(_, langs)| langs.iter().any(|lang| lang.eq_ignore_ascii_case(language)))
        .map(|(path, _)| path.as_path())
        .unwrap_or_else(|| fail(format!("No downloaded TinyASR model pack supports detected language {language}.")))
}

fn transcribe_window(
    audio: &[f32],
    start_sample: usize,
    commit_from: usize,
    commit_to: usize,
    language: &str,
    catalog: &[(std::path::PathBuf, Vec<String>)],
    vad_path: &str,
    loaded_models: &mut Option<(std::path::PathBuf, Models)>,
    committed: &mut String,
    languages_used: &mut Vec<String>,
) {
    let model_path = model_for_language(catalog, language).to_path_buf();
    if loaded_models.as_ref().map(|(path, _)| path != &model_path).unwrap_or(true) {
        let mut models = Models::load_file(&model_path, vad_path)
            .unwrap_or_else(|e| fail(format!("Could not load model for {language}: {e}")));
        models.set_threads(std::thread::available_parallelism().map(|n| n.get().min(4)).unwrap_or(2));
        *loaded_models = Some((model_path.clone(), models));
    }
    let models = &loaded_models.as_ref().unwrap().1;
    let mut transcription = Transcription::new(models, language, 1)
        .unwrap_or_else(|e| fail(format!("TinyASR does not support detected language {language}: {e}")));
    transcription.push(audio);
    transcription.finish();

    for piece in transcription {
        for word in piece {
            let midpoint = start_sample
                + (((word.start.max(0.0) + word.end.max(0.0)) * 0.5 * 16_000.0) as usize);
            if midpoint < commit_from || midpoint >= commit_to { continue; }
            if !committed.is_empty() && !word.join { committed.push(' '); }
            committed.push_str(&word.text);
        }
    }
    if !languages_used.iter().any(|used| used == language) {
        languages_used.push(language.to_string());
    }
}

fn detect_window_language(
    detector: &lid::Model,
    audio: &[f32],
    supported_refs: &[&str],
    previous: Option<&str>,
) -> Option<String> {
    detector.detect(audio, supported_refs)
        .map(|(language, _)| language)
        .or_else(|| previous.map(str::to_string))
}

fn stream_main(args: &[String]) {
    // Re-detect language on overlapping windows instead of locking the whole
    // recording to the first language. A 3 s analysis window advances by 1.5 s.
    const WINDOW: usize = 3 * 16_000;
    const HOP: usize = WINDOW / 2;

    let model_dir = optional_arg(args, "--models-dir");
    let model_file = optional_arg(args, "--model");
    let vad_path = arg(args, "--vad");
    let lid_path = arg(args, "--lid")
        .unwrap_or_else(|| fail("Automatic language detection requires the TinyLID model file."));
    let vad_bytes = fs::read(&vad_path)
        .unwrap_or_else(|e| fail(format!("Cannot read Silero VAD model: {e}")));
    let catalog = model_catalog(model_dir.as_deref(), model_file.as_deref(), &vad_path);
    let supported = supported_languages(&catalog);
    let supported_refs = supported.iter().map(|lang| lang.as_str()).collect::<Vec<_>>();
    let mut detector = lid::Model::from_bytes(
        &fs::read(&lid_path).unwrap_or_else(|e| fail(format!("Cannot read TinyLID model: {e}")))
    ).unwrap_or_else(|e| fail(format!("TinyLID model load failed: {e}")));
    detector.set_vad(&vad_bytes)
        .unwrap_or_else(|e| fail(format!("TinyLID VAD setup failed: {e}")));

    let mut input = io::stdin();
    let mut buf = [0u8; 8192];
    let mut carry: Option<u8> = None;
    let mut audio = Vec::<f32>::new();
    let mut next_start = 0usize;
    let mut committed_until = 0usize;
    let mut committed = String::new();
    let mut languages_used = Vec::new();
    let mut loaded_models: Option<(std::path::PathBuf, Models)> = None;
    let mut last_language: Option<String> = None;

    loop {
        let n = input.read(&mut buf).unwrap_or_else(|e| fail(format!("Could not read live audio: {e}")));
        if n == 0 { break; }

        let mut bytes = Vec::with_capacity(n + 1);
        if let Some(byte) = carry.take() { bytes.push(byte); }
        bytes.extend_from_slice(&buf[..n]);
        if bytes.len() % 2 == 1 { carry = bytes.pop(); }
        audio.extend(bytes_to_samples(&bytes));

        while audio.len() >= next_start + WINDOW {
            let end = next_start + WINDOW;
            let detection_audio = if committed_until == 0 {
                &audio[..end.min(audio.len())]
            } else {
                &audio[next_start..end]
            };
            let language = detect_window_language(
                &detector,
                detection_audio,
                &supported_refs,
                last_language.as_deref(),
            );
            let Some(language) = language else {
                // Give TinyLID a little more speech context before making the
                // first language decision (e.g. a pause at the start).
                if committed_until == 0 { break; }
                next_start += HOP;
                continue;
            };

            let commit_to = (next_start + HOP).min(audio.len());
            transcribe_window(
                &audio[next_start..end],
                next_start,
                committed_until,
                commit_to,
                &language,
                &catalog,
                &vad_path,
                &mut loaded_models,
                &mut committed,
                &mut languages_used,
            );
            committed_until = commit_to;
            last_language = Some(language);
            emit_transcript(&committed, "", false);
            next_start += HOP;
        }
    }

    if !audio.is_empty() {
        let start = audio.len().saturating_sub(WINDOW);
        let tail = &audio[start..];
        let language = detect_window_language(
            &detector,
            tail,
            &supported_refs,
            last_language.as_deref(),
        ).or_else(|| {
            detector.detect(&audio, &supported_refs).map(|(language, _)| language)
        }).unwrap_or_else(|| fail("TinyLID could not identify a supported language in the recording."));
        transcribe_window(
            tail,
            start,
            committed_until,
            audio.len(),
            &language,
            &catalog,
            &vad_path,
            &mut loaded_models,
            &mut committed,
            &mut languages_used,
        );
    }

    emit_transcript(&committed, "", true);
}


fn main() {
    let args: Vec<String> = env::args().collect();
    if args.iter().any(|v| v == "--stream") { stream_main(&args); return; }
    let audio_path = arg(&args, "--audio");
    let model_dir = optional_arg(&args, "--models-dir");
    let model_file = optional_arg(&args, "--model");
    let vad_path = arg(&args, "--vad");
    let lid_path = optional_arg(&args, "--lid")
        .unwrap_or_else(|| fail("Automatic language detection requires the TinyLID model file."));
    let audio = read_wav(&audio_path);
    if audio.is_empty() { fail("WAV contains no audio samples."); }
    let vad = fs::read(&vad_path).unwrap_or_else(|e| fail(format!("Cannot read Silero VAD model: {e}")));
    let catalog = model_catalog(model_dir.as_deref(), model_file.as_deref(), &vad_path);
    let supported = supported_languages(&catalog);
    let supported_refs = supported.iter().map(|lang| lang.as_str()).collect::<Vec<_>>();
    let mut detector = lid::Model::from_bytes(
        &fs::read(&lid_path).unwrap_or_else(|e| fail(format!("Cannot read TinyLID model: {e}")))
    ).unwrap_or_else(|e| fail(format!("TinyLID model load failed: {e}")));
    detector.set_vad(&vad).unwrap_or_else(|e| fail(format!("TinyLID VAD setup failed: {e}")));

    const WINDOW: usize = 3 * 16_000;
    const HOP: usize = WINDOW / 2;
    let mut committed = String::new();
    let mut committed_until = 0usize;
    let mut next_start = 0usize;
    let mut languages_used = Vec::new();
    let mut loaded_models: Option<(std::path::PathBuf, Models)> = None;
    let mut last_language: Option<String> = None;

    while next_start + WINDOW <= audio.len() {
        let window = &audio[next_start..next_start + WINDOW];
        let language = detect_window_language(
            &detector,
            window,
            &supported_refs,
            last_language.as_deref(),
        );
        let Some(language) = language else {
            if last_language.is_none() {
                let probe_end = (next_start + WINDOW + HOP).min(audio.len());
                if let Some((detected, _)) = detector.detect(&audio[..probe_end], &supported_refs) {
                    last_language = Some(detected);
                }
            }
            if last_language.is_none() {
                next_start += HOP;
                continue;
            }
            last_language.clone().unwrap()
        };
        let commit_to = (next_start + HOP).min(audio.len());
        transcribe_window(
            window,
            next_start,
            committed_until,
            commit_to,
            &language,
            &catalog,
            &vad_path,
            &mut loaded_models,
            &mut committed,
            &mut languages_used,
        );
        committed_until = commit_to;
        last_language = Some(language);
        next_start += HOP;
    }

    let tail_start = audio.len().saturating_sub(WINDOW);
    let tail = &audio[tail_start..];
    let final_language = detect_window_language(
        &detector,
        tail,
        &supported_refs,
        last_language.as_deref(),
    ).or_else(|| detector.detect(&audio, &supported_refs).map(|(language, _)| language))
      .unwrap_or_else(|| fail("TinyLID could not identify a supported language in the recording."));
    transcribe_window(
        tail,
        tail_start,
        committed_until,
        audio.len(),
        &final_language,
        &catalog,
        &vad_path,
        &mut loaded_models,
        &mut committed,
        &mut languages_used,
    );

    let language_label = if languages_used.is_empty() {
        final_language
    } else {
        languages_used.join("+")
    };
    println!("{{\"language\":\"{}\",\"text\":\"{}\"}}", json_escape(&language_label), json_escape(committed.trim()));
}
