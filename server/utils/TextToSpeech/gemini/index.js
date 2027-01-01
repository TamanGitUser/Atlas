const { GoogleAuth } = require("google-auth-library");
const { pcmToWav } = require("../audioFormat");
const SAMPLE_RATE = 24000;
const DEFAULT_MODEL = "gemini-3.8-flash-lite-tts";
const DEFAULT_VOICE = "Achird";
const SCOPES = ["https://www.googleapis.com/auth/cloud-platform"];
let cachedAuth = null;
let cachedAuthKey = "";

class GeminiTTS {
  constructor() {
    this.projectId = process.env.TTS_GEMINI_PROJECT_ID || process.env.GOOGLE_CLOUD_PROJECT || process.env.GCLOUD_PROJECT;
    const requestedLocation = String(process.env.TTS_GEMINI_LOCATION || "eu").toLowerCase();
    this.location = ["global", "us", "eu"].includes(requestedLocation)
      ? requestedLocation
      : "eu";
    this.model = process.env.TTS_GEMINI_MODEL || DEFAULT_MODEL;
    this.voice = process.env.TTS_GEMINI_VOICE_MODEL || DEFAULT_VOICE;
    this.credentialsPath = process.env.TTS_GEMINI_CREDENTIALS_PATH || undefined;
    this.sampleRate = SAMPLE_RATE;
    if (!this.projectId) throw new Error("Gemini TTS requires a Google Cloud project ID. Configure it in Atlas > Settings > Audio.");
  }

  async accessToken() {
    const cacheKey = this.projectId + "|" + (this.credentialsPath || process.env.GOOGLE_APPLICATION_CREDENTIALS || "adc");
    if (!cachedAuth || cachedAuthKey !== cacheKey) {
      const options = { scopes: SCOPES, projectId: this.projectId };
      if (this.credentialsPath) options.keyFile = this.credentialsPath;
      cachedAuth = new GoogleAuth(options);
      cachedAuthKey = cacheKey;
    }
    const token = await cachedAuth.getAccessToken();
    if (!token) throw new Error("Google Cloud authentication did not return an access token.");
    return token;
  }
  apiHost(location = this.location) { if (location === "eu") return "https://aiplatform.eu.rep.googleapis.com"; if (location === "us") return "https://aiplatform.us.rep.googleapis.com"; return "https://aiplatform.googleapis.com"; }
  get cacheKey() { return "gemini:" + this.model + ":" + this.location + ":" + this.voice; }

  async ttsStream(textInput, { onChunk, signal } = {}) {
    if (!textInput || !textInput.trim()) throw new Error("There is no text to speak.");
    const token = await this.accessToken();
    const url = this.apiHost() + "/v1/projects/" + encodeURIComponent(this.projectId) + "/locations/" + this.location + "/publishers/google/models/" + encodeURIComponent(this.model) + ":streamGenerateContent?alt=sse";
    const response = await fetch(url, { method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" }, signal, body: JSON.stringify({
      contents: [{
        role: "user",
        parts: [{
          text: textInput,
          speechMetadata: {
            style: "Warm, friendly, natural conversational delivery. Speak clearly at a relaxed pace with subtle expression."
          }
        }]
      }],
      generationConfig: {
        responseModalities: ["AUDIO"],
        speechConfig: { voiceConfig: { voice: this.voice } }
      }
    }) });
    if (!response.ok) { const details = await response.text().catch(() => ""); throw new Error("Gemini TTS request failed (" + response.status + "): " + (details.slice(0, 1200) || response.statusText)); }
    if (!response.body) throw new Error("Gemini TTS returned an empty audio stream.");
    const reader = response.body.getReader(), decoder = new TextDecoder(); let pending = "", receivedAudio = false;
    const consume = (eventText) => { for (const line of eventText.split(/\r?\n/)) { if (!line.startsWith("data:")) continue; const data = line.slice(5).trim(); if (!data || data === "[DONE]") continue; let payload; try { payload = JSON.parse(data); } catch { continue; } if (payload.error?.message) throw new Error(payload.error.message); for (const part of payload.candidates?.[0]?.content?.parts || []) { const encoded = part.inlineData?.data || part.inline_data?.data; if (!encoded) continue; const pcm = Buffer.from(encoded, "base64"); if (!pcm.length) continue; receivedAudio = true; onChunk?.(pcm); } } };
    try { while (true) { if (signal?.aborted) throw new Error("Gemini TTS request was aborted."); const { value, done } = await reader.read(); if (done) break; pending += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n"); let boundary; while ((boundary = pending.indexOf("\n\n")) !== -1) { consume(pending.slice(0, boundary)); pending = pending.slice(boundary + 2); } } pending += decoder.decode(); if (pending.trim()) consume(pending); } finally { reader.releaseLock(); }
    if (!receivedAudio) throw new Error("Gemini TTS completed without returning audio.");
  }

  async ttsBuffer(textInput) { const chunks = []; await this.ttsStream(textInput, { onChunk: (pcm) => chunks.push(pcm) }); return chunks.length ? pcmToWav(Buffer.concat(chunks), SAMPLE_RATE) : null; }

  async listVoices(search = "") {
    const token = await this.accessToken();
    const url = new URL("https://aiplatform.googleapis.com/v1beta1/projects/" + encodeURIComponent(this.projectId) + "/locations/global/voices");
    url.searchParams.set("type", "prebuilt"); url.searchParams.set("pageSize", "50"); if (search.trim()) url.searchParams.set("search", search.trim());
    const response = await fetch(url, { headers: { Authorization: "Bearer " + token } });
    if (!response.ok) { const details = await response.text().catch(() => ""); throw new Error("Could not load Gemini voices (" + response.status + "): " + (details.slice(0, 1000) || response.statusText)); }
    const result = await response.json();
    return { voices: (result.voices || []).map((voice) => ({ id: voice.id || voice.name, name: voice.displayName || voice.display_name || voice.id || voice.name, description: voice.description || "", languageCode: voice.languageCode || voice.language_code || "" })).filter((voice) => voice.id), nextPageToken: result.nextPageToken || null };
  }
}
module.exports = { GeminiTTS };