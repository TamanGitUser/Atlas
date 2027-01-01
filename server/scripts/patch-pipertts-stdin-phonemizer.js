"use strict";

const fs = require("node:fs");
const path = require("node:path");

function main() {
  const packageEntry = require.resolve("pipertts");
  const distDirectory = path.dirname(packageEntry);
  const phonemizerPath = path.join(distDirectory, "native", "phonemizer.js");

  if (!fs.existsSync(phonemizerPath)) {
    throw new Error(
      "Atlas could not locate pipertts/dist/native/phonemizer.js. " +
      "The installed pipertts package layout changed; refusing to skip the Persian TTS fix."
    );
  }

  let source = fs.readFileSync(phonemizerPath, "utf8");
  if (source.includes("ATLAS_ESPEAK_STDIN_PATCH")) {
    console.log("[Atlas] Piper eSpeak UTF-8 stdin patch is already installed.");
    return;
  }

  const importPattern = /import\s*\{\s*execFile\s*\}\s*from\s*["']node:child_process["'];?/;
  if (!importPattern.test(source)) {
    throw new Error(
      "Atlas could not find the expected pipertts eSpeak CLI import. " +
      "The installed pipertts package changed; refusing to skip the Persian TTS fix."
    );
  }

  const functionStart = source.indexOf("function runEspeakIpa(");
  if (functionStart < 0) {
    throw new Error(
      "Atlas could not find pipertts runEspeakIpa(). " +
      "The installed pipertts package changed; refusing to skip the Persian TTS fix."
    );
  }

  const functionEnd = source.indexOf("\n}\n", functionStart);
  if (functionEnd < 0) {
    throw new Error("Atlas could not safely identify the end of pipertts runEspeakIpa().");
  }

  const replacement = [
    "// ATLAS_ESPEAK_STDIN_PATCH",
    "// Windows argv conversion can corrupt Persian Unicode before eSpeak NG receives it.",
    "// Pass UTF-8 bytes through stdin and tell eSpeak NG to decode UTF-8 explicitly.",
    "function runEspeakIpa(voice, text, espeakBinary = \"espeak-ng\", timeoutMs = 15000) {",
    "  return new Promise((resolve, reject) => {",
    "    const child = spawn(espeakBinary, [\"-v\", voice, \"--ipa\", \"-q\", \"-b\", \"1\", \"--stdin\"], {",
    "      windowsHide: true,",
    "      stdio: [\"pipe\", \"pipe\", \"pipe\"],",
    "    });",
    "    const stdoutChunks = [];",
    "    const stderrChunks = [];",
    "    let outputBytes = 0;",
    "    let settled = false;",
    "    let timer;",
    "    const finish = (error, output) => {",
    "      if (settled) return;",
    "      settled = true;",
    "      if (timer) clearTimeout(timer);",
    "      if (error) reject(error);",
    "      else resolve(output);",
    "    };",
    "    timer = setTimeout(() => {",
    "      try { child.kill(); } catch {}",
    "      const stderr = Buffer.concat(stderrChunks).toString(\"utf8\").trim();",
    "      finish(new Error(",
    "        \"PiperNative: eSpeak NG timed out for voice \\\"\" + voice + \"\\\" after \" + timeoutMs + \"ms.\" +",
    "        (stderr ? \" Stderr: \" + stderr : \"\")",
    "      ));",
    "    }, timeoutMs);",
    "    timer.unref?.();",
    "    child.stdout.on(\"data\", (chunk) => {",
    "      outputBytes += chunk.length;",
    "      if (outputBytes > 4 * 1024 * 1024) {",
    "        try { child.kill(); } catch {}",
    "        finish(new Error(\"PiperNative: eSpeak NG IPA output exceeded the 4 MB safety limit.\"));",
    "        return;",
    "      }",
    "      stdoutChunks.push(chunk);",
    "    });",
    "    child.stderr.on(\"data\", (chunk) => stderrChunks.push(chunk));",
    "    child.on(\"error\", (error) => {",
    "      finish(new Error(",
    "        \"PiperNative: failed to start eSpeak NG for voice \\\"\" + voice + \"\\\": \" + error.message",
    "      ));",
    "    });",
    "    child.on(\"close\", (code) => {",
    "      const stderr = Buffer.concat(stderrChunks).toString(\"utf8\").trim();",
    "      if (code !== 0) {",
    "        finish(new Error(",
    "          \"PiperNative: eSpeak NG failed for voice \\\"\" + voice + \"\\\" (exit code \" + code + \"). \" + stderr",
    "        ));",
    "        return;",
    "      }",
    "      const output = Buffer.concat(stdoutChunks).toString(\"utf8\").trim();",
    "      if (!output) {",
    "        finish(new Error(",
    "          \"PiperNative: eSpeak NG returned empty IPA for voice \\\"\" + voice + \"\\\". Check that Persian language data is installed.\"",
    "        ));",
    "        return;",
    "      }",
    "      finish(null, output);",
    "    });",
    "    child.stdin.on(\"error\", (error) => {",
    "      finish(new Error(\"PiperNative: could not send UTF-8 text to eSpeak NG: \" + error.message));",
    "    });",
    "    child.stdin.end(Buffer.from(String(text), \"utf8\"));",
    "  });",
    "}",
  ].join("\n");

  source =
    source.slice(0, functionStart) +
    replacement +
    source.slice(functionEnd + 3);
  source = source.replace(importPattern, 'import { spawn } from "node:child_process";');

  fs.writeFileSync(phonemizerPath, source, "utf8");
  console.log("[Atlas] Patched Piper eSpeak phonemizer to pass Persian text as UTF-8 stdin.");
}

main();
