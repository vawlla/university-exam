export type AnswerOutputMode = 'answer_only' | 'with_explanation' | 'image_card';
export type QuestionType = 'multiple_choice' | 'written' | 'math' | 'image_based' | 'unknown';
export type LanguagePreference = 'auto' | 'en' | 'fa';
export type DetectedLanguage = 'en' | 'fa';
export type SourceKind = 'study_notes' | 'internet_search' | 'hybrid' | 'unavailable';

export interface StudyNote {
  id: string;
  title: string;
  subject: string;
  content: string;
  language: 'en' | 'fa' | 'mixed';
  fileName?: string;
  updatedAt: string;
  isStarter?: boolean;
}

export interface NoteMatch {
  noteId: string;
  noteTitle: string;
  subject: string;
  excerpt: string;
  score: number;
}

export interface SourceReference {
  kind: 'note' | 'web';
  title: string;
  excerpt?: string;
  url?: string;
}

export interface OptionAnalysisItem {
  label: string;
  text: string;
  isCorrect: boolean;
  reason: string;
}

export interface SolutionStep {
  stepNumber: number;
  title: string;
  expression?: string;
  explanation: string;
}

export interface ExamAnswerRequest {
  questionText: string;
  image?: {
    data: string; // raw base64 without data: prefix
    mimeType: string;
  };
  outputMode: AnswerOutputMode;
  concise: boolean;
  language: LanguagePreference;
  notes: StudyNote[];
}

export interface ExamAnswerResponse {
  id: string;
  questionType: QuestionType;
  hasImageInput: boolean;
  detectedLanguage: DetectedLanguage;
  extractedQuestion: string;
  cannotAnswer: boolean;
  unavailableReason?: string;
  finalAnswer: string;
  correctOption?: string;
  explanation: string;
  conciseSummary: string;
  optionsAnalysis: OptionAnalysisItem[];
  solutionSteps: SolutionStep[];
  sourceKind: SourceKind;
  sources: SourceReference[];
  matchedNotes: NoteMatch[];
  usedWebSearch: boolean;
  notesSufficient: boolean;
  answeredAt: string;
}

export interface HistoryEntry {
  id: string;
  questionPreview: string;
  imagePreview?: string;
  outputMode: AnswerOutputMode;
  concise: boolean;
  response: ExamAnswerResponse;
}

export interface TelegramStatus {
  tokenConfigured: boolean;
  webhookSecretConfigured: boolean;
  supabaseConfigured: boolean;
  appUrlConfigured: boolean;
  webhookUrl: string | null;
  botUsername?: string;
}
