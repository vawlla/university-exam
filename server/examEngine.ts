import crypto from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import type {
  ExamAnswerRequest,
  ExamAnswerResponse,
  NoteMatch,
  QuestionType,
  SourceKind,
  SourceReference,
  StudyNote,
} from '../src/types.ts';
import { detectLanguageFromText, searchStudyNotes } from './noteSearch.ts';

const GEMINI_MODEL = 'gemini-helium';

let cachedAi: GoogleGenAI | null = null;
function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Please add it in Settings > Secrets.'
    );
  }
  if (!cachedAi) {
    cachedAi = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedAi;
}

function isSafeHttpUrl(raw?: string): string | null {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function parseJsonSafely<T>(raw: string | undefined, fallback: T): T {
  if (!raw) return fallback;
  const trimmed = raw.trim();
  try {
    return JSON.parse(trimmed) as T;
  } catch {
    const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced?.[1]) {
      try {
        return JSON.parse(fenced[1].trim()) as T;
      } catch {
        return fallback;
      }
    }
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(trimmed.slice(start, end + 1)) as T;
      } catch {
        return fallback;
      }
    }
    return fallback;
  }
}

interface NotesAnalysisResult {
  extractedQuestion: string;
  questionType: QuestionType;
  detectedLanguage: 'en' | 'fa';
  notesSufficient: boolean;
  needsWebSearch: boolean;
  cannotAnswerFromNotesOnly: boolean;
  finalAnswer: string;
  correctOption?: string;
  explanation: string;
  conciseSummary: string;
  optionsAnalysis: Array<{
    label: string;
    text: string;
    isCorrect: boolean;
    reason: string;
  }>;
  solutionSteps: Array<{
    stepNumber: number;
    title: string;
    expression?: string;
    explanation: string;
  }>;
  usedNoteTitles: string[];
}

const ANSWER_SCHEMA = {
  type: 'object',
  properties: {
    extractedQuestion: {
      type: 'string',
      description: 'The exact transcribed question text (from image and/or text input).',
    },
    questionType: {
      type: 'string',
      enum: ['multiple_choice', 'written', 'math', 'image_based', 'unknown'],
      description: 'Detected question type.',
    },
    detectedLanguage: {
      type: 'string',
      enum: ['en', 'fa'],
      description: 'Language of the question: fa for Persian/Farsi, en for English.',
    },
    notesSufficient: {
      type: 'boolean',
      description:
        'True ONLY if the uploaded study notes (or pure self-contained math calculation with formulas clearly known) contain sufficient reliable information to answer the question accurately without internet search.',
    },
    needsWebSearch: {
      type: 'boolean',
      description:
        'True if uploaded study notes lack sufficient information to reliably verify or answer the question.',
    },
    cannotAnswerFromNotesOnly: {
      type: 'boolean',
      description: 'True if the question cannot be reliably answered from the provided context alone.',
    },
    finalAnswer: {
      type: 'string',
      description: 'Clear, direct final answer in the target language.',
    },
    correctOption: {
      type: 'string',
      description: 'For multiple-choice questions, the correct option letter/label (e.g., A, B, C, D or الف, ب, ج, د). Empty string otherwise.',
    },
    explanation: {
      type: 'string',
      description:
        'Complete accurate explanation. For multiple-choice, explain why the correct option is right. For math, summarize the method. Keep concise if requested.',
    },
    conciseSummary: {
      type: 'string',
      description: 'Short 1–2 sentence takeaway suitable for a compact answer card or image.',
    },
    optionsAnalysis: {
      type: 'array',
      description: 'Option-by-option breakdown for multiple-choice questions. Empty array for non-MCQ.',
      items: {
        type: 'object',
        properties: {
          label: { type: 'string' },
          text: { type: 'string' },
          isCorrect: { type: 'boolean' },
          reason: { type: 'string' },
        },
        required: ['label', 'text', 'isCorrect', 'reason'],
      },
    },
    solutionSteps: {
      type: 'array',
      description: 'Numbered calculation and derivation steps for mathematical or formula questions. Empty array otherwise.',
      items: {
        type: 'object',
        properties: {
          stepNumber: { type: 'number' },
          title: { type: 'string' },
          expression: { type: 'string' },
          explanation: { type: 'string' },
        },
        required: ['stepNumber', 'title', 'explanation'],
      },
    },
    usedNoteTitles: {
      type: 'array',
      items: { type: 'string' },
      description: 'Exact titles of the uploaded study notes that directly supported the answer.',
    },
  },
  required: [
    'extractedQuestion',
    'questionType',
    'detectedLanguage',
    'notesSufficient',
    'needsWebSearch',
    'finalAnswer',
    'explanation',
    'conciseSummary',
    'optionsAnalysis',
    'solutionSteps',
    'usedNoteTitles',
  ],
};

function formatNotesContext(matches: NoteMatch[]): string {
  if (matches.length === 0) {
    return 'No matching uploaded study notes were found.';
  }
  return matches
    .map(
      (m, idx) =>
        `[NOTE ${idx + 1}] Title: "${m.noteTitle}" | Subject: ${m.subject}\nExcerpt:\n${m.excerpt}`
    )
    .join('\n\n---\n\n');
}

function buildContentBlocks(
  promptText: string,
  image?: { data: string; mimeType: string }
) {
  if (!image) return promptText;
  return [
    {
      type: 'image' as const,
      mime_type: image.mimeType,
      data: image.data,
    },
    {
      type: 'text' as const,
      text: promptText,
    },
  ];
}

export async function extractTextFromDocument(
  base64Data: string,
  mimeType: string
): Promise<string> {
  const ai = getGeminiClient();
  const interaction = await ai.interactions.create({
    model: GEMINI_MODEL,
    input: [
      {
        type: 'document' as const,
        mime_type: mimeType,
        data: base64Data,
      },
      {
        type: 'text' as const,
        text: 'Extract all readable study note text accurately from this document, preserving headings, formulas, lists, and original language (Persian and/or English). Return plain text only without commentary.',
      },
    ],
    store: false,
  });

  return (interaction.output_text ?? '').trim();
}

export async function answerExamQuestion(
  req: ExamAnswerRequest
): Promise<ExamAnswerResponse> {
  const ai = getGeminiClient();
  const questionText = (req.questionText ?? '').trim();
  const hasImage = Boolean(req.image?.data && req.image?.mimeType);
  const notes: StudyNote[] = Array.isArray(req.notes) ? req.notes : [];

  if (!questionText && !hasImage) {
    throw new Error('Please enter a question or upload an image.');
  }

  // Step 1: Search uploaded study notes first
  let matchedNotes = searchStudyNotes(questionText, notes, 5);

  const targetLangHint =
    req.language === 'fa'
      ? 'Respond entirely in Persian (فارسی). Preserve standard math notation and English technical terms in parentheses only when helpful.'
      : req.language === 'en'
      ? 'Respond entirely in English.'
      : 'Detect the language of the question automatically (Persian/Farsi or English) and respond in that exact same language.';

  const concisenessRule = req.concise
    ? 'CONCISE MODE IS ON: Keep the explanation very brief (1–3 crisp sentences) while preserving accuracy, the exact correct option, and essential calculation steps for math.'
    : req.outputMode === 'answer_only'
    ? 'ANSWER ONLY MODE: Still populate all structured fields accurately for user switching, but keep explanation direct and tight.'
    : 'Provide a clear, thorough, well-structured academic explanation suitable for exam revision.';

  const firstPassPrompt = `You are a careful academic Exam Question Answering assistant.

TASK:
1. If an image is provided, transcribe the complete question (including all multiple-choice options and mathematical symbols) into "extractedQuestion". Otherwise copy the user question cleanly.
2. Identify the question type automatically:
   - "multiple_choice" if options (A/B/C/D, 1/2/3/4, الف/ب/ج/د) are given
   - "math" if it requires mathematical calculation, algebra, calculus, physics formulas, or numeric derivation
   - "written" if it is an open-ended, short-answer, essay, or definition question
   - "image_based" only if an image contains a visual diagram/graph question that doesn't cleanly fit MCQ/math/written
3. Check the UPLOADED STUDY NOTES below FIRST.
   - If the notes directly and reliably contain the information needed to answer this question accurately, set "notesSufficient": true and "needsWebSearch": false, list the exact note titles used in "usedNoteTitles", and answer faithfully from the notes.
   - If the question is a pure, self-contained mathematical calculation (e.g., solving an equation, derivative, integral, arithmetic, algebra) that does not require looking up external facts, you may solve it step-by-step directly and set "notesSufficient": false only if external factual lookup is needed; otherwise set "notesSufficient": true if the relevant formula is in the notes or it is purely self-contained math.
   - If the question asks for factual, conceptual, scientific, historical, or curriculum knowledge that is NOT sufficiently covered in the uploaded study notes, set "notesSufficient": false and "needsWebSearch": true. DO NOT GUESS or fabricate information!
4. Never invent citations or claim a note supports the answer if it does not.

LANGUAGE RULE:
${targetLangHint}

LENGTH RULE:
${concisenessRule}

USER QUESTION TEXT:
${questionText || '(Question is inside the attached image.)'}

UPLOADED STUDY NOTES MATCHES:
${formatNotesContext(matchedNotes)}`;

  const firstPass = await ai.interactions.create({
    model: GEMINI_MODEL,
    input: buildContentBlocks(firstPassPrompt, req.image),
    system_instruction:
      'You are an accurate bilingual (Persian & English) exam tutor. Prioritize uploaded study notes first, show step-by-step math calculations, explain MCQ options clearly, and never fabricate facts or citations.',
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: ANSWER_SCHEMA,
    },
    store: false,
  });

  const fallbackLang =
    req.language === 'fa' || req.language === 'en'
      ? req.language
      : detectLanguageFromText(questionText);

  const initialParsed = parseJsonSafely<NotesAnalysisResult>(firstPass.output_text, {
    extractedQuestion: questionText || 'Image question',
    questionType: hasImage ? 'image_based' : 'unknown',
    detectedLanguage: fallbackLang,
    notesSufficient: false,
    needsWebSearch: true,
    cannotAnswerFromNotesOnly: true,
    finalAnswer: '',
    correctOption: '',
    explanation: '',
    conciseSummary: '',
    optionsAnalysis: [],
    solutionSteps: [],
    usedNoteTitles: [],
  });

  // If pure image question yielded a transcription, re-search study notes using the transcribed question!
  if (hasImage && matchedNotes.length === 0 && initialParsed.extractedQuestion && notes.length > 0) {
    const imageMatches = searchStudyNotes(initialParsed.extractedQuestion, notes, 5);
    if (imageMatches.length > 0) {
      matchedNotes = imageMatches;
      // Re-run note check with newly found notes from the transcribed image question
      const recheck = await ai.interactions.create({
        model: GEMINI_MODEL,
        input: `Re-evaluate this transcribed exam question using the newly matched uploaded study notes below.

QUESTION:
${initialParsed.extractedQuestion}

UPLOADED STUDY NOTES:
${formatNotesContext(matchedNotes)}

${targetLangHint}
${concisenessRule}

If the uploaded study notes now contain sufficient reliable info, set notesSufficient=true and needsWebSearch=false and cite the note titles in usedNoteTitles. Otherwise set notesSufficient=false and needsWebSearch=true.`,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: ANSWER_SCHEMA,
        },
        store: false,
      });

      const recheckParsed = parseJsonSafely<NotesAnalysisResult | null>(recheck.output_text, null);
      if (recheckParsed) {
        Object.assign(initialParsed, recheckParsed);
      }
    }
  }

  let finalResult: NotesAnalysisResult = initialParsed;
  let usedWebSearch = false;
  let webSources: SourceReference[] = [];
  let cannotAnswer = false;
  let unavailableReason: string | undefined;

  const shouldSearchWeb =
    initialParsed.needsWebSearch ||
    !initialParsed.notesSufficient ||
    !initialParsed.finalAnswer?.trim();

  // Step 2: If study notes were insufficient, perform Google Search grounded verification
  if (shouldSearchWeb) {
    usedWebSearch = true;
    const searchQueryPrompt = `You are verifying an exam question using Google Search because the user's uploaded study notes did not contain sufficient information.

QUESTION:
${initialParsed.extractedQuestion || questionText}

PARTIAL STUDY NOTE CONTEXT (may be empty or incomplete):
${matchedNotes.length > 0 ? formatNotesContext(matchedNotes.slice(0, 3)) : 'None.'}

INSTRUCTIONS:
- Use Google Search to verify accurate, authoritative educational facts.
- If the question is multiple-choice, identify the single correct option and explain why each option is correct or incorrect.
- If the question is mathematical, verify the formula and show every calculation step clearly.
- If reliable information genuinely cannot be found or the question is too ambiguous/unverifiable to answer accurately, state clearly: "RELIABLE_INFO_UNAVAILABLE" followed by a short reason. Do NOT invent an answer.
- ${targetLangHint}
- ${concisenessRule}`;

    const searchInteraction = await ai.interactions.create({
      model: GEMINI_MODEL,
      input: searchQueryPrompt,
      tools: [{ type: 'google_search' }],
      store: false,
    });

    const groundedText = (searchInteraction.output_text ?? '').trim();

    // Extract real web citations
    const seenUrls = new Set<string>();
    for (const step of searchInteraction.steps ?? []) {
      if (step.type === 'model_output') {
        for (const block of step.content ?? []) {
          if (block.type === 'text') {
            for (const ann of block.annotations ?? []) {
              if (ann.type === 'url_citation' && ann.url) {
                const safeUrl = isSafeHttpUrl(ann.url);
                if (safeUrl && !seenUrls.has(safeUrl)) {
                  seenUrls.add(safeUrl);
                  webSources.push({
                    kind: 'web',
                    title: ann.title?.trim() || new URL(safeUrl).hostname,
                    url: safeUrl,
                  });
                }
              }
            }
          }
        }
      }
    }

    if (
      !groundedText ||
      groundedText.includes('RELIABLE_INFO_UNAVAILABLE')
    ) {
      cannotAnswer = true;
      unavailableReason =
        groundedText.replace('RELIABLE_INFO_UNAVAILABLE', '').trim() ||
        (initialParsed.detectedLanguage === 'fa'
          ? 'اطلاعات معتبر و کافی در جزوه‌های بارگذاری‌شده و منابع وب برای پاسخ قطعی به این سوال یافت نشد.'
          : 'Sufficient reliable information could not be found in your uploaded study notes or verified web sources to answer this question confidently.');
    } else {
      // Structure the grounded answer cleanly without inventing anything outside the grounded text + notes
      const structurePrompt = `Format the following verified exam answer into the required JSON schema.
CRITICAL: Do NOT add or invent any new facts not present in the VERIFIED ANSWER below or the UPLOADED STUDY NOTES. Preserve all numbers, formulas, options, and language faithfully.

QUESTION:
${initialParsed.extractedQuestion || questionText}

DETECTED TYPE HINT: ${initialParsed.questionType}
${targetLangHint}
${concisenessRule}

VERIFIED GROUNDED ANSWER:
${groundedText}

UPLOADED STUDY NOTES (only list titles in usedNoteTitles if they actually helped):
${matchedNotes.length > 0 ? formatNotesContext(matchedNotes.slice(0, 3)) : 'None.'}`;

      const structured = await ai.interactions.create({
        model: GEMINI_MODEL,
        input: structurePrompt,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: ANSWER_SCHEMA,
        },
        generation_config: { thinking_level: 'low' },
        store: false,
      });

      const structuredParsed = parseJsonSafely<NotesAnalysisResult | null>(
        structured.output_text,
        null
      );
      if (structuredParsed && structuredParsed.finalAnswer?.trim()) {
        finalResult = {
          ...structuredParsed,
          extractedQuestion:
            structuredParsed.extractedQuestion || initialParsed.extractedQuestion || questionText,
        };
      } else {
        finalResult = {
          ...initialParsed,
          finalAnswer: groundedText.slice(0, 260),
          explanation: groundedText,
          conciseSummary: groundedText.slice(0, 200),
        };
      }
    }
  }

  // Assemble clean source references
  const usedNoteTitleSet = new Set(
    (finalResult.usedNoteTitles ?? []).map((t) => t.trim().toLowerCase())
  );

  const noteSources: SourceReference[] = matchedNotes
    .filter((m) =>
      usedNoteTitleSet.size > 0
        ? usedNoteTitleSet.has(m.noteTitle.trim().toLowerCase()) ||
          finalResult.notesSufficient
        : finalResult.notesSufficient
    )
    .map((m) => ({
      kind: 'note' as const,
      title: `${m.noteTitle} (${m.subject})`,
      excerpt: m.excerpt,
    }));

  // Guarantee we show matched note references if notesSufficient is true
  const finalNoteSources =
    noteSources.length > 0
      ? noteSources
      : finalResult.notesSufficient && matchedNotes.length > 0
      ? matchedNotes.slice(0, 2).map((m) => ({
          kind: 'note' as const,
          title: `${m.noteTitle} (${m.subject})`,
          excerpt: m.excerpt,
        }))
      : [];

  const allSources: SourceReference[] = cannotAnswer
    ? []
    : [...finalNoteSources, ...webSources];

  let sourceKind: SourceKind = 'unavailable';
  if (cannotAnswer || !finalResult.finalAnswer?.trim()) {
    sourceKind = 'unavailable';
  } else if (finalNoteSources.length > 0 && webSources.length > 0) {
    sourceKind = 'hybrid';
  } else if (finalNoteSources.length > 0 && !usedWebSearch) {
    sourceKind = 'study_notes';
  } else if (webSources.length > 0 || usedWebSearch) {
    sourceKind = finalNoteSources.length > 0 ? 'hybrid' : 'internet_search';
  } else {
    sourceKind = 'study_notes';
  }

  const resolvedLang =
    req.language === 'fa' || req.language === 'en'
      ? req.language
      : finalResult.detectedLanguage || fallbackLang;

  return {
    id: crypto.randomUUID(),
    questionType:
      finalResult.questionType || (hasImage ? 'image_based' : 'written'),
    hasImageInput: hasImage,
    detectedLanguage: resolvedLang,
    extractedQuestion:
      finalResult.extractedQuestion || questionText || 'Image question',
    cannotAnswer,
    unavailableReason,
    finalAnswer: cannotAnswer ? '' : finalResult.finalAnswer.trim(),
    correctOption: finalResult.correctOption?.trim() || undefined,
    explanation: cannotAnswer
      ? unavailableReason || ''
      : finalResult.explanation.trim(),
    conciseSummary: cannotAnswer
      ? ''
      : (finalResult.conciseSummary || finalResult.finalAnswer).trim(),
    optionsAnalysis: Array.isArray(finalResult.optionsAnalysis)
      ? finalResult.optionsAnalysis
      : [],
    solutionSteps: Array.isArray(finalResult.solutionSteps)
      ? finalResult.solutionSteps
      : [],
    sourceKind,
    sources: allSources,
    matchedNotes,
    usedWebSearch,
    notesSufficient: finalResult.notesSufficient,
    answeredAt: new Date().toISOString(),
  };
}

export function formatTelegramReplyText(
  res: ExamAnswerResponse,
  mode: 'answer_only' | 'with_explanation' | 'image_card'
): string {
  if (res.cannotAnswer) {
    return res.detectedLanguage === 'fa'
      ? `⚠️ اطلاعات معتبر یافت نشد\n\n${res.unavailableReason || 'در جزوه‌ها و منابع وب اطلاعات کافی برای پاسخ مطمئن وجود نداشت.'}`
      : `⚠️ Reliable Information Unavailable\n\n${res.unavailableReason || 'Neither study notes nor web sources provided enough reliable information.'}`;
  }

  const typeLabels: Record<QuestionType, { en: string; fa: string }> = {
    multiple_choice: { en: 'Multiple Choice', fa: 'تستی (چهارگزینه‌ای)' },
    written: { en: 'Written', fa: 'تشریحی' },
    math: { en: 'Mathematics', fa: 'ریاضی و محاسباتی' },
    image_based: { en: 'Image Question', fa: 'سوال تصویری' },
    unknown: { en: 'Exam Question', fa: 'سوال امتحانی' },
  };

  const sourceLabels: Record<SourceKind, { en: string; fa: string }> = {
    study_notes: { en: 'Uploaded Study Notes', fa: 'جزوه‌های بارگذاری‌شده' },
    internet_search: { en: 'Internet Search', fa: 'جستجوی اینترنتی' },
    hybrid: { en: 'Study Notes + Internet Search', fa: 'جزوه + جستجوی اینترنتی' },
    unavailable: { en: 'Unavailable', fa: 'نامشخص' },
  };

  const isFa = res.detectedLanguage === 'fa';
  const lines: string[] = [];

  lines.push(
    isFa
      ? `📌 نوع سوال: ${typeLabels[res.questionType].fa}`
      : `📌 Type: ${typeLabels[res.questionType].en}`
  );
  lines.push(
    isFa
      ? `✅ پاسخ نهایی: ${res.correctOption ? `گزینه ${res.correctOption} — ` : ''}${res.finalAnswer}`
      : `✅ Answer: ${res.correctOption ? `Option ${res.correctOption} — ` : ''}${res.finalAnswer}`
  );

  if (mode !== 'answer_only') {
    if (res.solutionSteps.length > 0) {
      lines.push('');
      lines.push(isFa ? '🧮 مراحل حل:' : '🧮 Solution Steps:');
      for (const step of res.solutionSteps) {
        lines.push(
          `${step.stepNumber}. ${step.title}${step.expression ? `: ${step.expression}` : ''} — ${step.explanation}`
        );
      }
    }

    if (res.explanation) {
      lines.push('');
      lines.push(isFa ? '📖 توضیح:' : '📖 Explanation:');
      lines.push(res.explanation);
    }

    if (res.optionsAnalysis.length > 0) {
      lines.push('');
      lines.push(isFa ? 'تحلیل گزینه‌ها:' : 'Options Breakdown:');
      for (const opt of res.optionsAnalysis) {
        lines.push(`${opt.isCorrect ? '✓' : '·'} ${opt.label}) ${opt.reason}`);
      }
    }
  }

  lines.push('');
  lines.push(
    isFa
      ? `🔎 منبع: ${sourceLabels[res.sourceKind].fa}`
      : `🔎 Source: ${sourceLabels[res.sourceKind].en}`
  );

  for (const src of res.sources.slice(0, 3)) {
    lines.push(src.url ? `• ${src.title}: ${src.url}` : `• ${src.title}`);
  }

  return lines.join('\n');
}
