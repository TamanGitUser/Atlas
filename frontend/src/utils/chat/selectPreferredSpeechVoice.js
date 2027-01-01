/**
 * Prefer installed natural/neural voices over the browser's arbitrary first
 * voice. Keep language matching ahead of the vendor preference.
 */
export default function selectPreferredSpeechVoice(language = "") {
  if (!("speechSynthesis" in window)) return null;

  const preferredLanguage = String(language || navigator.language || "en-US").toLowerCase();
  const preferredBase = preferredLanguage.split("-")[0];
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;

  const scoreVoice = (voice) => {
    const voiceLanguage = String(voice.lang || "").toLowerCase();
    const voiceBase = voiceLanguage.split("-")[0];
    const name = String(voice.name || "").toLowerCase();
    let score = 0;

    if (voiceLanguage === preferredLanguage) score += 600;
    else if (voiceBase === preferredBase) score += 350;

    if (/natural|neural|premium|enhanced/.test(name)) score += 500;
    if (/microsoft|google|apple/.test(name)) score += 40;
    if (/online/.test(name)) score += 15;
    if (voice.default) score += 10;

    return score;
  };

  return [...voices].sort((a, b) => scoreVoice(b) - scoreVoice(a))[0] || null;
}
