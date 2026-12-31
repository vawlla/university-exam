import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Globe,
  Image as ImageIcon,
  XCircle,
} from 'lucide-react';
import { renderAnswerCardPng, type CardTheme } from '../lib/answerImage.ts';
import type {
  AnswerOutputMode,
  ExamAnswerResponse,
  QuestionType,
  SourceKind,
} from '../types.ts';

interface AnswerSheetProps {
  answer: ExamAnswerResponse;
  outputMode: AnswerOutputMode;
  onModeChange: (mode: AnswerOutputMode) => void;
  concise: boolean;
  onConciseChange: (val: boolean) => void;
}

const QUESTION_TYPE_LABELS: Record<QuestionType, { en: string; fa: string }> = {
  multiple_choice: { en: 'Multiple Choice', fa: 'تستی (چهارگزینه‌ای)' },
  written: { en: 'Written', fa: 'تشریحی' },
  math: { en: 'Mathematics', fa: 'ریاضی و محاسباتی' },
  image_based: { en: 'Image Question', fa: 'سوال تصویری' },
  unknown: { en: 'Exam Question', fa: 'سوال امتحانی' },
};

const SOURCE_LABELS: Record<SourceKind, { en: string; fa: string }> = {
  study_notes: { en: 'Uploaded Study Notes', fa: 'جزوه‌های بارگذاری‌شده' },
  internet_search: { en: 'Internet Search', fa: 'جستجوی اینترنتی' },
  hybrid: { en: 'Study Notes & Web Search', fa: 'جزوه و جستجوی اینترنتی' },
  unavailable: { en: 'Unavailable', fa: 'نامشخص' },
};

function safeHref(url?: string): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:'
      ? parsed.toString()
      : null;
  } catch {
    return null;
  }
}

export function AnswerSheet({
  answer,
  outputMode,
  onModeChange,
  concise,
  onConciseChange,
}: AnswerSheetProps) {
  const isFa = answer.detectedLanguage === 'fa';
  const dirClass = isFa ? 'rtl-block' : 'ltr-block';

  const [copiedText, setCopiedText] = useState(false);
  const [copiedImage, setCopiedImage] = useState(false);
  const [cardTheme, setCardTheme] = useState<CardTheme>('paper');
  const [cardDataUrl, setCardDataUrl] = useState<string | null>(null);
  const [renderingCard, setRenderingCard] = useState(false);

  useEffect(() => {
    let active = true;
    if (outputMode === 'image_card') {
      setRenderingCard(true);
      renderAnswerCardPng(answer, cardTheme, concise)
        .then((url) => {
          if (active) setCardDataUrl(url);
        })
        .finally(() => {
          if (active) setRenderingCard(false);
        });
    }
    return () => {
      active = false;
    };
  }, [answer, outputMode, cardTheme, concise]);

  async function handleCopyText() {
    const text = answer.cannotAnswer
      ? answer.unavailableReason || 'Reliable information unavailable.'
      : [
          answer.correctOption
            ? isFa
              ? `گزینه ${answer.correctOption} — ${answer.finalAnswer}`
              : `Option ${answer.correctOption} — ${answer.finalAnswer}`
            : answer.finalAnswer,
          outputMode !== 'answer_only'
            ? concise
              ? answer.conciseSummary
              : answer.explanation
            : '',
        ]
          .filter(Boolean)
          .join('\n\n');

    try {
      await navigator.clipboard.writeText(text);
      setCopiedText(true);
      setTimeout(() => setCopiedText(false), 1800);
    } catch {
      // Clipboard may be blocked inside restricted iframe
    }
  }

  function handleDownloadPng() {
    if (!cardDataUrl) return;
    const link = document.createElement('a');
    link.href = cardDataUrl;
    link.download = `examdesk-answer-${answer.id.slice(0, 8)}.png`;
    link.click();
  }

  async function handleCopyPng() {
    if (!cardDataUrl || !navigator.clipboard?.write || typeof ClipboardItem === 'undefined') {
      return;
    }
    try {
      const res = await fetch(cardDataUrl);
      const blob = await res.blob();
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      setCopiedImage(true);
      setTimeout(() => setCopiedImage(false), 1800);
    } catch {
      // Ignore if browser forbids image clipboard write
    }
  }

  return (
    <section
      aria-label="Exam answer sheet"
      className="bg-white border border-slate-200 rounded-xl overflow-hidden"
    >
      {/* Clean metadata bar — zero pill boxes */}
      <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
        <div
          className={`flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium text-slate-600 ${
            isFa ? 'font-persian' : ''
          }`}
        >
          <span className="text-slate-900">
            {QUESTION_TYPE_LABELS[answer.questionType][isFa ? 'fa' : 'en']}
          </span>
          {answer.hasImageInput && (
            <>
              <span aria-hidden="true" className="text-slate-300">
                ·
              </span>
              <span>{isFa ? 'تصویر پیوست‌شده' : 'Image input'}</span>
            </>
          )}
          <span aria-hidden="true" className="text-slate-300">
            ·
          </span>
          <span>{isFa ? 'فارسی' : 'English'}</span>
          <span aria-hidden="true" className="text-slate-300">
            ·
          </span>
          <span className="inline-flex items-center gap-1.5 text-slate-700">
            {answer.sourceKind === 'study_notes' ? (
              <BookOpen className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
            ) : answer.sourceKind === 'internet_search' || answer.sourceKind === 'hybrid' ? (
              <Globe className="w-3.5 h-3.5 text-blue-700" aria-hidden="true" />
            ) : (
              <AlertTriangle className="w-3.5 h-3.5 text-amber-700" aria-hidden="true" />
            )}
            <span>{SOURCE_LABELS[answer.sourceKind][isFa ? 'fa' : 'en']}</span>
          </span>
        </div>

        <button
          type="button"
          onClick={handleCopyText}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-md hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {copiedText ? (
            <>
              <Check className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
              <span>Copied</span>
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Copy answer</span>
            </>
          )}
        </button>
      </div>

      {/* Mode switcher on the answer sheet itself so users can switch freely without re-asking */}
      <div className="px-6 py-3 bg-slate-50/70 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Answer format"
          className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg"
        >
          {(
            [
              { id: 'answer_only', label: '1. Answer only' },
              { id: 'with_explanation', label: '2. Explanation' },
              { id: 'image_card', label: '3. Answer image' },
            ] as const
          ).map((tab) => {
            const active = outputMode === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => onModeChange(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer select-none whitespace-nowrap">
          <input
            type="checkbox"
            checked={concise}
            onChange={(e) => onConciseChange(e.target.checked)}
            className="w-4 h-4 rounded border-slate-300 accent-blue-700 cursor-pointer"
          />
          <span>Concise answer</span>
        </label>
      </div>

      <div className="p-6 space-y-6">
        {/* Transcribed question preview if image-based */}
        {answer.hasImageInput && answer.extractedQuestion && (
          <div className={`pb-5 border-b border-slate-200 ${dirClass}`}>
            <p className="text-xs font-medium text-slate-500 mb-1.5">
              {isFa ? 'متن استخراج‌شده از تصویر' : 'Extracted from image'}
            </p>
            <p className="text-sm text-slate-800 whitespace-pre-wrap leading-relaxed">
              {answer.extractedQuestion}
            </p>
          </div>
        )}

        {/* Unverifiable state */}
        {answer.cannotAnswer ? (
          <div
            className={`p-5 rounded-lg bg-amber-50 border border-amber-200 ${dirClass}`}
          >
            <div className="flex items-start gap-3">
              <AlertTriangle
                className="w-5 h-5 text-amber-700 shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <div className="space-y-1.5">
                <h3 className="text-sm font-semibold text-amber-950">
                  {isFa
                    ? 'اطلاعات معتبر و کافی در دسترس نیست'
                    : 'Reliable information unavailable'}
                </h3>
                <p className="text-sm text-amber-900 leading-relaxed">
                  {answer.unavailableReason ||
                    (isFa
                      ? 'برای جلوگیری از ارائه پاسخ نادرست، پاسخی ساخته نشد.'
                      : 'To avoid fabricating an answer, no guess was generated. Upload relevant study notes or refine the question.')}
                </p>
              </div>
            </div>
          </div>
        ) : outputMode === 'image_card' ? (
          /* Mode 3: Downloadable PNG Answer Card */
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => setCardTheme('paper')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    cardTheme === 'paper'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Light paper
                </button>
                <button
                  type="button"
                  onClick={() => setCardTheme('slate')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    cardTheme === 'slate'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Dark slate
                </button>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopyPng}
                  disabled={!cardDataUrl || renderingCard}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {copiedImage ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                      <span>Copied image</span>
                    </>
                  ) : (
                    <>
                      <ImageIcon className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Copy image</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleDownloadPng}
                  disabled={!cardDataUrl || renderingCard}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Download PNG</span>
                </button>
              </div>
            </div>

            <div className="border border-slate-200 rounded-lg overflow-hidden bg-slate-100 flex items-center justify-center min-h-[260px]">
              {renderingCard || !cardDataUrl ? (
                <p className="text-sm text-slate-500 py-16">Rendering answer image…</p>
              ) : (
                <img
                  src={cardDataUrl}
                  alt={`Rendered exam answer card for ${answer.questionType}`}
                  referrerPolicy="no-referrer"
                  className="w-full h-auto block"
                />
              )}
            </div>
          </div>
        ) : (
          /* Modes 1 & 2: Final Answer + Optional Explanation/Steps */
          <>
            <div className={`p-5 rounded-lg bg-emerald-50/80 border border-emerald-200 ${dirClass}`}>
              <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-800 mb-2">
                <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                <span>{isFa ? 'پاسخ نهایی' : 'Correct Answer'}</span>
              </p>
              <p className="text-lg font-semibold text-slate-900 leading-snug">
                {answer.correctOption ? (
                  <>
                    <span className="text-emerald-800">
                      {isFa ? `گزینه ${answer.correctOption}` : `Option ${answer.correctOption}`}
                    </span>
                    <span className="mx-2 text-slate-400" aria-hidden="true">
                      —
                    </span>
                  </>
                ) : null}
                <span>{answer.finalAnswer}</span>
              </p>
            </div>

            {outputMode === 'with_explanation' && (
              <div className="space-y-6">
                {/* Mathematical Solution Steps */}
                {answer.solutionSteps.length > 0 && (
                  <div className="space-y-3">
                    <h3
                      className={`text-sm font-semibold text-slate-900 ${dirClass}`}
                    >
                      {isFa ? 'مراحل حل و محاسبات' : 'Calculation & Solution Steps'}
                    </h3>
                    <ol className="divide-y divide-slate-200 border border-slate-200 rounded-lg overflow-hidden">
                      {answer.solutionSteps.map((step) => (
                        <li
                          key={step.stepNumber}
                          className={`p-4 bg-white space-y-1.5 ${dirClass}`}
                        >
                          <p className="text-sm font-semibold text-slate-900">
                            <span className="font-mono tabular-nums text-blue-700 me-2">
                              {step.stepNumber}.
                            </span>
                            {step.title}
                          </p>
                          {step.expression && (
                            <div
                              dir="ltr"
                              className="font-mono text-sm text-slate-900 bg-slate-50 border border-slate-200 rounded-md px-3 py-2 overflow-x-auto tabular-nums"
                            >
                              {step.expression}
                            </div>
                          )}
                          <p className="text-sm text-slate-600 leading-relaxed">
                            {step.explanation}
                          </p>
                        </li>
                      ))}
                    </ol>
                  </div>
                )}

                {/* Complete / Concise Explanation */}
                {(concise ? answer.conciseSummary : answer.explanation) && (
                  <div className={`space-y-2 ${dirClass}`}>
                    <h3 className="text-sm font-semibold text-slate-900">
                      {concise
                        ? isFa
                          ? 'خلاصه پاسخ'
                          : 'Concise Explanation'
                        : isFa
                        ? 'توضیح کامل'
                        : 'Explanation'}
                    </h3>
                    <p className="text-[15px] text-slate-700 leading-relaxed whitespace-pre-wrap max-w-[70ch]">
                      {concise
                        ? answer.conciseSummary || answer.explanation
                        : answer.explanation}
                    </p>
                  </div>
                )}

                {/* Multiple Choice Options Breakdown */}
                {answer.optionsAnalysis.length > 0 && !concise && (
                  <div className="space-y-3">
                    <h3
                      className={`text-sm font-semibold text-slate-900 ${dirClass}`}
                    >
                      {isFa ? 'بررسی گزینه‌ها' : 'Option-by-Option Analysis'}
                    </h3>
                    <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg overflow-hidden">
                      {answer.optionsAnalysis.map((opt) => (
                        <div
                          key={`${opt.label}-${opt.text}`}
                          className={`p-4 flex items-start gap-3 ${
                            opt.isCorrect ? 'bg-emerald-50/40' : 'bg-white'
                          } ${dirClass}`}
                        >
                          {opt.isCorrect ? (
                            <CheckCircle2
                              className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5"
                              aria-hidden="true"
                            />
                          ) : (
                            <XCircle
                              className="w-4 h-4 text-slate-400 shrink-0 mt-0.5"
                              aria-hidden="true"
                            />
                          )}
                          <div className="space-y-0.5 min-w-0">
                            <p className="text-sm font-medium text-slate-900">
                              <span className="font-semibold">{opt.label})</span>{' '}
                              {opt.text}
                              {opt.isCorrect && (
                                <span className="text-xs font-semibold text-emerald-800 ms-2">
                                  {isFa ? '(صحیح)' : '(Correct)'}
                                </span>
                              )}
                            </p>
                            <p className="text-sm text-slate-600 leading-relaxed">
                              {opt.reason}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {/* Source References */}
        {answer.sources.length > 0 && (
          <div className="pt-5 border-t border-slate-200 space-y-3">
            <h3 className={`text-xs font-semibold text-slate-500 ${dirClass}`}>
              {isFa ? 'منابع و مراجع' : 'Source References'}
            </h3>
            <ul className="space-y-2.5">
              {answer.sources.map((src, idx) => {
                const href = safeHref(src.url);
                return (
                  <li
                    key={`${src.title}-${idx}`}
                    className="text-sm text-slate-700 flex items-start gap-2.5"
                  >
                    {src.kind === 'note' ? (
                      <BookOpen
                        className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5"
                        aria-hidden="true"
                      />
                    ) : (
                      <Globe
                        className="w-4 h-4 text-blue-700 shrink-0 mt-0.5"
                        aria-hidden="true"
                      />
                    )}
                    <div className="min-w-0 space-y-1">
                      {href ? (
                        <a
                          href={href}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-medium text-blue-700 hover:underline inline-flex items-center gap-1 break-words"
                        >
                          <span>{src.title}</span>
                          <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        </a>
                      ) : (
                        <span className="font-medium text-slate-900">{src.title}</span>
                      )}
                      {src.excerpt && (
                        <p className="text-xs text-slate-500 leading-relaxed line-clamp-3 whitespace-pre-wrap">
                          {src.excerpt}
                        </p>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}
