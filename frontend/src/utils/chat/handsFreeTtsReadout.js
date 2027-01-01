import Appearance from "@/models/appearance";
import messageToSpeech from "@/utils/chat/messageToSpeech";

const VALID_READOUT_MODES = new Set(["brief", "first_sentence", "full"]);
const BRIEF_MAX_CHARS = 360;

export function getHandsFreeTtsReadoutMode() {
  const mode = Appearance.get("handsFreeTtsReadoutMode");
  return VALID_READOUT_MODES.has(mode) ? mode : "full";
}

function firstSentence(text) {
  const sentences = String(text || "").match(/[^.!?؟。]+[.!?؟。]?/g) || [];
  return sentences.find((sentence) => sentence.trim())?.trim() || String(text || "").trim();
}

function briefPreview(text) {
  const sentences = String(text || "").match(/[^.!?؟。]+[.!?؟。]?/g) || [text];
  let spoken = "";
  for (const rawSentence of sentences) {
    const sentence = rawSentence.trim();
    if (!sentence) continue;
    const candidate = spoken ? spoken + " " + sentence : sentence;
    if (candidate.length <= BRIEF_MAX_CHARS) {
      spoken = candidate;
      continue;
    }
    if (!spoken) {
      const clipped = sentence.slice(0, BRIEF_MAX_CHARS);
      const lastSpace = clipped.lastIndexOf(" ");
      spoken =
        clipped
          .slice(0, lastSpace > 180 ? lastSpace : BRIEF_MAX_CHARS)
          .replace(/[,:;–—-]+$/, "") + "…";
    }
    break;
  }
  return spoken || String(text || "").slice(0, BRIEF_MAX_CHARS);
}

export function getHandsFreeSpokenText(message, mode = "full") {
  const plainText = messageToSpeech(message);
  if (!plainText) return "";
  switch (mode) {
    case "brief":
      return briefPreview(plainText);
    case "first_sentence":
      return firstSentence(plainText);
    case "full":
    default:
      return plainText;
  }
}
