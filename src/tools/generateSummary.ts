import {
  generateSummaryInputSchema,
  type GenerateSummaryInput,
  MAX_REPORT_LENGTH,
} from "../schemas/tool.schema";

export const MAX_SUMMARY_LENGTH = 400;
export { generateSummaryInputSchema, MAX_REPORT_LENGTH };
export type { GenerateSummaryInput };

export interface GenerateSummaryResult {
  summary: string;
}

const STOP_WORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "been", "being", "but", "by",
  "can", "could", "did", "do", "does", "for", "from", "had", "has", "have",
  "he", "her", "here", "him", "his", "if", "in", "into", "is", "it", "its",
  "may", "might", "more", "most", "no", "not", "of", "on", "or", "our", "out",
  "over", "she", "should", "so", "some", "such", "than", "that", "the", "their",
  "them", "then", "there", "these", "they", "this", "those", "to", "too", "up",
  "very", "was", "we", "were", "what", "when", "where", "which", "while", "who",
  "will", "with", "would", "you", "your", "also", "just", "okay", "ok", "yes",
  "note", "notes", "please", "thank", "thanks",
]);

const LEADING_PRONOUN_PATTERN = /^(it|this|they|these|those|that)\b/i;

// Common abbreviations whose trailing period should not end a sentence
const ABBREVIATIONS = [
  "e.g.", "i.e.", "etc.", "vs.", "approx.", "no.", "fig.", "dr.", "mr.", "mrs.",
  "ms.", "st.", "jr.", "sr.", "hr.", "hrs.", "min.", "mins.", "sec.", "dept.",
];

const DOT_PLACEHOLDER = "__DOT__";

function normalizeWhitespace(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function splitSentences(text: string): string[] {
  let protectedText = normalizeWhitespace(text);

  // Protect decimal numbers (e.g., 2.5)
  protectedText = protectedText.replace(/(\d)\.(\d)/g, `$1${DOT_PLACEHOLDER}$2`);

  // Protect common abbreviations (case-insensitive)
  for (const abbr of ABBREVIATIONS) {
    const escaped = abbr.replace(/\./g, "\\.");
    const regex = new RegExp(`\\b${escaped}`, "gi");
    protectedText = protectedText.replace(regex, (match) =>
      match.replace(/\./g, DOT_PLACEHOLDER)
    );
  }

  return protectedText
    .split(/(?<=[.!?])\s+/)
    .map((sentence) =>
      sentence.replaceAll(DOT_PLACEHOLDER, ".").trim()
    )
    .filter((sentence) => sentence.length > 0);
}

function deduplicateSentences(sentences: string[]): string[] {
  const seen = new Set<string>();
  const unique: string[] = [];

  for (const sentence of sentences) {
    const key = normalizeWhitespace(sentence).toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(sentence);
    }
  }

  return unique;
}

function extractMeaningfulTokens(sentence: string): string[] {
  const rawTokens = sentence.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  return rawTokens.filter(
    (token) => token.length > 1 && !STOP_WORDS.has(token)
  );
}

function truncateToMaxLength(text: string, maxLength: number): string {
  const normalized = normalizeWhitespace(text);
  if (normalized.length <= maxLength) {
    return normalized;
  }

  const sliced = normalized.slice(0, maxLength - 3);
  const lastSpace = sliced.lastIndexOf(" ");
  const boundary = lastSpace > maxLength * 0.5 ? lastSpace : sliced.length;

  return `${sliced.slice(0, boundary).trimEnd()}...`;
}

function joinSelectedSentences(
  uniqueSentences: string[],
  selectedIndices: Set<number>,
  maxLength: number
): string {
  const ordered = Array.from(selectedIndices)
    .sort((a, b) => a - b)
    .map((idx) => uniqueSentences[idx]);

  return truncateToMaxLength(ordered.join(" "), maxLength);
}

export function generateSummary(
  input: GenerateSummaryInput
): GenerateSummaryResult {
  const { report_text } = generateSummaryInputSchema.parse(input);
  const normalized = normalizeWhitespace(report_text);

  const uniqueSentences = deduplicateSentences(splitSentences(normalized));

  // Very short reports (1–2 unique sentences): return directly within length cap
  if (uniqueSentences.length <= 2) {
    return {
      summary: truncateToMaxLength(uniqueSentences.join(" "), MAX_SUMMARY_LENGTH),
    };
  }

  // Extract meaningful tokens and build report-wide term frequencies
  const tokenLists = uniqueSentences.map(extractMeaningfulTokens);
  const termFrequency = new Map<string, number>();

  for (const tokens of tokenLists) {
    for (const token of tokens) {
      termFrequency.set(token, (termFrequency.get(token) ?? 0) + 1);
    }
  }

  // Score only sentences that contain at least one meaningful token
  const scoredCandidates = uniqueSentences
    .map((sentence, index) => {
      const tokens = tokenLists[index];
      if (tokens.length === 0) {
        return null;
      }

      const tfSum = tokens.reduce(
        (sum, token) => sum + (termFrequency.get(token) ?? 0),
        0
      );
      const baseScore = tfSum / tokens.length;

      // Minimal, transparent position bonus (first states issue, last states outcome)
      const positionBonus =
        index === 0 ? 0.15 : index === uniqueSentences.length - 1 ? 0.05 : 0;

      return {
        index,
        sentence,
        score: baseScore + positionBonus,
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);

  // Fallback if every sentence contained only filler/stop words
  if (scoredCandidates.length === 0) {
    return {
      summary: truncateToMaxLength(uniqueSentences[0], MAX_SUMMARY_LENGTH),
    };
  }

  // Deterministic sort: highest score first, then earliest original position
  scoredCandidates.sort((a, b) => {
    if (b.score !== a.score) {
      return b.score - a.score;
    }
    return a.index - b.index;
  });

  const targetCount = uniqueSentences.length >= 6 ? 3 : 2;
  const selectedIndices = new Set<number>();

  for (const candidate of scoredCandidates) {
    if (selectedIndices.size >= targetCount) {
      break;
    }

    const nextSet = new Set(selectedIndices);
    nextSet.add(candidate.index);

    // Preserve context if the chosen sentence starts with a pronoun (It, This, They, etc.)
    const startsWithPronoun = LEADING_PRONOUN_PATTERN.test(candidate.sentence);
    const prevIndex = candidate.index - 1;
    const prevHasInfo = prevIndex >= 0 && tokenLists[prevIndex].length > 0;

    if (startsWithPronoun && prevHasInfo && !nextSet.has(prevIndex)) {
      nextSet.add(prevIndex);
    }

    // Check max length before adding extra sentences (always keep at least 1)
    const candidateSummary = Array.from(nextSet)
      .sort((a, b) => a - b)
      .map((idx) => uniqueSentences[idx])
      .join(" ");

    if (selectedIndices.size === 0 || candidateSummary.length <= MAX_SUMMARY_LENGTH) {
      selectedIndices.clear();
      for (const idx of nextSet) {
        selectedIndices.add(idx);
      }
    }
  }

  return {
    summary: joinSelectedSentences(
      uniqueSentences,
      selectedIndices,
      MAX_SUMMARY_LENGTH
    ),
  };
}
