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

fn stream_main(args: &[String]) {
    let model_path = arg(args, "--model");
    let vad_path = arg(args, "--vad");
    let language = arg(args, "--language");
    let lid_path = args.iter().position(|v| v == "--lid").and_then(|i| args.get(i + 1)).cloned();
    let vad_bytes = fs::read(&vad_path).unwrap_or_else(|e| fail(format!("Cannot read Silero VAD model: {e}")));
    let mut models = Models::load_file(&model_path, &vad_path).unwrap_or_else(|e| fail(format!("TinyASR model load failed: {e}")));
    models.set_threads(std::thread::available_parallelism().map(|n| n.get().min(4)).unwrap_or(2));
    let mut input = io::stdin();
    let mut initial_bytes = Vec::new();

    let selected_language = if language.eq_ignore_ascii_case("auto") {
        let lid_file = lid_path.unwrap_or_else(|| fail("Automatic language detection requires the TinyLID model file."));
        let mut detector = lid::Model::from_bytes(&fs::read(lid_file).unwrap_or_else(|e| fail(format!("Cannot read TinyLID model: {e}"))))
            .unwrap_or_else(|e| fail(format!("TinyLID model load failed: {e}")));
        detector.set_vad(&vad_bytes).unwrap_or_else(|e| fail(format!("TinyLID VAD setup failed: {e}")));
        let supported_languages = models.langs();
        let mut buf = [0u8; 8192];
        let mut bytes_since_check = 0usize;

        loop {
            let n = input.read(&mut buf).unwrap_or_else(|e| fail(format!("Could not read live audio: {e}")));
            if n == 0 {
                fail("Live audio ended before TinyLID could detect a supported language.");
            }
            initial_bytes.extend_from_slice(&buf[..n]);
            bytes_since_check += n;

            // Keep the most recent 10 seconds so a pause before speaking does not break auto-detection.
            if initial_bytes.len() > 320000 {
                let excess = initial_bytes.len() - 320000;
                let remove = (excess + 1) & !1;
                initial_bytes.drain(..remove.min(initial_bytes.len()));
            }

            // Check every 500 ms after at least one second of audio.
            if initial_bytes.len() >= 32000 && bytes_since_check >= 16000 {
                bytes_since_check = 0;
                let samples = bytes_to_samples(&initial_bytes);
                if let Some((detected_language, _)) = detector.detect(&samples, &supported_languages) {
                    break detected_language;
                }
            }
        }
    } else {
        language.clone()
    };

    let mut session = Session::new(&models, &selected_language, Options::default())
        .unwrap_or_else(|e| fail(format!("TinyASR does not support language {selected_language}: {e}")));
    let mut committed = String::new();
    let mut partial = String::new();

    if !initial_bytes.is_empty() {
        handle_stream_events(session.push(&bytes_to_samples(&initial_bytes)), &mut committed, &mut partial);
    }

    let mut buf = [0u8; 8192];
    let mut carry: Option<u8> = None;
    loop {
        let n = input.read(&mut buf).unwrap_or_else(|e| fail(format!("Could not read live audio: {e}")));
        if n == 0 { break; }
        let mut bytes = Vec::with_capacity(n + 1);
        if let Some(byte) = carry.take() { bytes.push(byte); }
        bytes.extend_from_slice(&buf[..n]);
        if bytes.len() % 2 == 1 { carry = bytes.pop(); }
        let samples = bytes_to_samples(&bytes);
        if !samples.is_empty() {
            handle_stream_events(session.push(&samples), &mut committed, &mut partial);
        }
    }

    handle_stream_events(session.finish(), &mut committed, &mut partial);
    emit_transcript(&committed, &partial, true);
}

fn main() {
    let stream_args: Vec<String> = env::args().collect();
    if stream_args.iter().any(|v| v == "--stream") { stream_main(&stream_args); return; }
    let args: Vec<String> = env::args().collect();
    let audio_path = arg(&args, "--audio");
    let model_path = arg(&args, "--model");
    let vad_path = arg(&args, "--vad");
    let language = arg(&args, "--language");
    let lid_path = args.iter().position(|v| v == "--lid").and_then(|i| args.get(i + 1)).cloned();

    let audio = read_wav(&audio_path);
    if audio.is_empty() { fail("WAV contains no audio samples."); }
    let vad = fs::read(&vad_path).unwrap_or_else(|e| fail(format!("Cannot read Silero VAD model: {e}")));
    let models = Models::load_file(&model_path, &vad_path).unwrap_or_else(|e| fail(format!("TinyASR model load failed: {e}")));

    let selected_language = if language.eq_ignore_ascii_case("auto") {
        let lid_file = lid_path.unwrap_or_else(|| fail("Automatic language detection requires the TinyLID model file."));
        let mut detector = lid::Model::from_bytes(&fs::read(lid_file).unwrap_or_else(|e| fail(format!("Cannot read TinyLID model: {e}"))))
            .unwrap_or_else(|e| fail(format!("TinyLID model load failed: {e}")));
        detector.set_vad(&vad).unwrap_or_else(|e| fail(format!("TinyLID VAD setup failed: {e}")));
        let supported = models.langs();
        detector.detect(&audio, &supported).map(|(lang, _)| lang)
            .unwrap_or_else(|| fail("TinyLID could not detect speech in a language supported by the selected TinyASR model. Select Sorani or Kurmanji manually and retry."))
    } else {
        language
    };

    let mut models = models;
    models.set_threads(std::thread::available_parallelism().map(|n| n.get().min(4)).unwrap_or(2));
    let mut transcription = Transcription::new(&models, &selected_language, 1)
        .unwrap_or_else(|e| fail(format!("TinyASR does not support language {selected_language}: {e}")));
    transcription.push(&audio);
    transcription.finish();

    let mut text = String::new();
    for piece in transcription {
        for word in piece {
            if !text.is_empty() && !word.join { text.push(' '); }
            text.push_str(&word.text);
        }
    }
    println!("{{\"language\":\"{}\",\"text\":\"{}\"}}", json_escape(&selected_language), json_escape(text.trim()));
}
