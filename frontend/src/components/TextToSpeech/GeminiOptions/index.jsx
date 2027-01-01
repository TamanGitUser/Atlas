import { useEffect, useState } from "react";
import System from "@/models/system";
import showToast from "@/utils/toast";
const BUILT_IN_VOICES = ["Achird", "Schedar", "Sadaltager", "Alnilam"];
export default function GeminiTTSOptions({ settings }) {
  const [voices, setVoices] = useState([]), [search, setSearch] = useState(""), [loading, setLoading] = useState(false), [nextPageToken, setNextPageToken] = useState(null);
  const [credentialsPath, setCredentialsPath] = useState("");
  const [canEditCredentialsPath, setCanEditCredentialsPath] = useState(false);
  const currentVoice = settings?.TTSGeminiVoiceModel || "Achird";
  const [selectedVoice, setSelectedVoice] = useState(currentVoice);
  useEffect(() => setSelectedVoice(currentVoice), [currentVoice]);
  useEffect(() => {
    let active = true;
    System.localGeminiTTSConfig().then((config) => {
      if (active && config) {
        setCredentialsPath(config.credentialsPath || "");
        setCanEditCredentialsPath(true);
      }
    });
    return () => { active = false; };
  }, []);
  async function searchVoices() {
    setLoading(true); const result = await System.geminiTTSVoices(search); setLoading(false);
    if (result?.error) { showToast(result.error, "error", { clear: true }); return; }
    setVoices(result.voices || []); setNextPageToken(result.nextPageToken || null);
    if (!result.voices?.length) showToast("No matching Gemini voices were returned.", "info");
  }
  return <div className="flex flex-col gap-y-5 max-w-3xl">
    <div><label className="text-sm text-white font-semibold mb-2 block">Google Cloud project ID (Gemini API and billing must be enabled)</label><input name="TTSGeminiProjectId" defaultValue={settings?.TTSGeminiProjectId || ""} placeholder="your-google-cloud-project" autoComplete="off" className="border-none bg-theme-settings-input-bg text-white text-sm rounded-lg outline-none w-full p-2.5" /></div>
    <div><label className="text-sm text-white font-semibold mb-2 block">Credentials JSON path (optional when ADC is configured)</label><input name="TTSGeminiCredentialsPath" value={credentialsPath} onChange={(event) => setCredentialsPath(event.target.value)} disabled={!canEditCredentialsPath} placeholder="C:\\Users\\you\\AppData\\Roaming\\gcloud\\application_default_credentials.json" autoComplete="off" spellCheck={false} className="border-none bg-theme-settings-input-bg text-white text-sm rounded-lg outline-none w-full p-2.5" /><p className="text-xs text-white/50 mt-1">The credentials file stays on this machine. Only the single-user instance or a multi-user administrator can change this path. Do not paste private keys into Atlas.</p></div>
    <div className="flex flex-col sm:flex-row gap-4">
      <div className="flex flex-col flex-1"><label className="text-sm text-white font-semibold mb-2">Region</label><select name="TTSGeminiLocation" defaultValue={settings?.TTSGeminiLocation || "eu"} className="border-none bg-theme-settings-input-bg text-white text-sm rounded-lg p-2.5"><option value="global">Global</option><option value="eu">European Union (recommended for lower latency)</option><option value="us">United States</option></select></div>
      <div className="flex flex-col flex-1"><label className="text-sm text-white font-semibold mb-2">TTS model</label><select name="TTSGeminiModel" defaultValue={settings?.TTSGeminiModel || "gemini-3.8-flash-lite-tts"} className="border-none bg-theme-settings-input-bg text-white text-sm rounded-lg p-2.5"><option value="gemini-3.8-flash-lite-tts">Gemini 3.8 Flash-Lite TTS (recommended · lower latency)</option><option value="gemini-3.8-flash-tts">Gemini 3.8 Flash TTS (higher fidelity)</option></select></div>
    </div>
    <div><label className="text-sm text-white font-semibold mb-2 block">Voice</label><select name="TTSGeminiVoiceModel" value={selectedVoice} onChange={(event) => setSelectedVoice(event.target.value)} className="border-none bg-theme-settings-input-bg text-white text-sm rounded-lg w-full p-2.5">{BUILT_IN_VOICES.map((voice) => <option key={voice} value={voice}>{voice}{voice === "Achird" ? " (default · friendly)" : ""}</option>)}{voices.filter((voice) => !BUILT_IN_VOICES.includes(voice.id)).map((voice) => <option key={voice.id} value={voice.id}>{voice.name}{voice.languageCode ? " — " + voice.languageCode : ""}</option>)}{!BUILT_IN_VOICES.includes(selectedVoice) && !voices.some((voice) => voice.id === selectedVoice) && <option value={selectedVoice}>{selectedVoice} (saved voice ID)</option>}</select><p className="text-xs text-white/50 mt-1">Achird is the default for a friendly conversational tone. Existing saved selections are preserved.</p></div>
    <div className="rounded-lg border border-white/10 p-4"><p className="text-sm text-white font-semibold mb-2">Extended Voice Library</p><p className="text-xs text-white/60 mb-3">Save the project ID and credentials first. Then search by voice name or description, including Zeno if it is available to your Google Cloud project.</p><div className="flex flex-col sm:flex-row gap-2"><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search voices" className="border-none bg-theme-settings-input-bg text-white text-sm rounded-lg outline-none flex-1 p-2.5" /><button type="button" onClick={searchVoices} disabled={loading} className="rounded-lg px-4 py-2 bg-theme-primary text-white text-sm disabled:opacity-50">{loading ? "Searching..." : "Search voices"}</button></div>{nextPageToken && <p className="text-xs text-white/50 mt-2">Additional results are available from Google pagination.</p>}{voices.length > 0 && <p className="text-xs text-white/60 mt-2">{voices.length} voices loaded. Select one above and save changes.</p>}</div>
  </div>;
}