import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Globe,
  ImagePlus,
  Loader2,
  X,
} from 'lucide-react';
import { AnswerSheet } from './components/AnswerSheet.tsx';
import { HistoryView } from './components/HistoryView.tsx';
import { StudyNotesView } from './components/StudyNotesView.tsx';
import { TelegramBotView } from './components/TelegramBotView.tsx';
import {
  detectTextDirection,
  SAMPLE_QUESTIONS,
  STARTER_NOTES,
} from './data/seedData.ts';
import type {
  AnswerOutputMode,
  ExamAnswerResponse,
  HistoryEntry,
  LanguagePreference,
  StudyNote,
} from './types.ts';

type ActiveTab = 'ask' | 'notes' | 'history' | 'telegram';

const NOTES_STORAGE_KEY = 'examdesk_study_notes_v1';
const HISTORY_STORAGE_KEY = 'examdesk_history_v1';

function loadNotes(): StudyNote[] {
  try {
    const raw = localStorage.getItem(NOTES_STORAGE_KEY);
    if (!raw) return STARTER_NOTES;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : STARTER_NOTES;
  } catch {
    return STARTER_NOTES;
  }
}

function loadHistory(): HistoryEntry[] {
  try {
    const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('ask');
  const [notes, setNotes] = useState<StudyNote[]>(() => loadNotes());
  const [history, setHistory] = useState<HistoryEntry[]>(() => loadHistory());

  // Composer state
  const [questionText, setQuestionText] = useState('');
  const [imageData, setImageData] = useState<{
    data: string;
    mimeType: string;
    previewUrl: string;
    name: string;
  } | null>(null);
  const [outputMode, setOutputMode] = useState<AnswerOutputMode>('with_explanation');
  const [concise, setConcise] = useState(false);
  const [language, setLanguage] = useState<LanguagePreference>('auto');

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [currentAnswer, setCurrentAnswer] = useState<ExamAnswerResponse | null>(null);

  const questionInputRef = useRef<HTMLTextAreaElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);

  // Persist notes locally and sync to backend (so Telegram webhook & Supabase stay current)
  useEffect(() => {
    try {
      localStorage.setItem(NOTES_STORAGE_KEY, JSON.stringify(notes));
    } catch {
      // Ignore storage quota errors
    }
    fetch('/api/notes/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ notes }),
    }).catch(() => {
      // Non-fatal sync
    });
  }, [notes]);

  useEffect(() => {
    try {
      localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(history));
    } catch {
      // Ignore storage quota errors
    }
  }, [history]);

  function handleImageFile(file: File | undefined) {
    if (!file) return;
    if (!/^image\/(png|jpeg|webp|gif)$/i.test(file.type)) {
      setErrorMsg('Please select a PNG, JPEG, WebP, or GIF image.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setErrorMsg('Image exceeds the 5 MB limit.');
      return;
    }
    setErrorMsg(null);
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result ?? '');
      const commaIdx = dataUrl.indexOf(',');
      setImageData({
        data: commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl,
        mimeType: file.type,
        previewUrl: dataUrl,
        name: file.name,
      });
    };
    reader.readAsDataURL(file);
  }

  function handlePaste(e: React.ClipboardEvent<HTMLTextAreaElement>) {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of items) {
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          handleImageFile(file);
          break;
        }
      }
    }
  }

  function handleNewQuestion() {
    setQuestionText('');
    setImageData(null);
    setCurrentAnswer(null);
    setErrorMsg(null);
    setActiveTab('ask');
    requestAnimationFrame(() => questionInputRef.current?.focus());
  }

  async function handleSubmitQuestion(e?: React.FormEvent) {
    if (e) e.preventDefault();
    setErrorMsg(null);

    if (!questionText.trim() && !imageData) {
      setErrorMsg('Type an exam question or attach an image to solve.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/exam/answer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          questionText: questionText.trim(),
          image: imageData
            ? { data: imageData.data, mimeType: imageData.mimeType }
            : undefined,
          outputMode,
          concise,
          language,
          notes,
        }),
      });
      const data = (await res.json()) as ExamAnswerResponse & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Could not answer the question.');
      }

      setCurrentAnswer(data);

      const entry: HistoryEntry = {
        id: data.id,
        questionPreview:
          questionText.trim() || data.extractedQuestion || 'Image question',
        imagePreview: imageData?.previewUrl,
        outputMode,
        concise,
        response: data,
      };
      setHistory((prev) => [entry, ...prev].slice(0, 40));
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to reach the server.'
      );
    } finally {
      setSubmitting(false);
    }
  }

  const inputDir =
    language === 'fa'
      ? 'rtl'
      : language === 'en'
      ? 'ltr'
      : detectTextDirection(questionText);

  return (
    <div className="min-h-screen flex flex-col bg-[#F6F7F9] text-slate-900">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-20">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => setActiveTab('ask')}
            className="font-display text-xl font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
          >
            ExamDesk
          </button>

          <nav
            aria-label="Primary navigation"
            className="flex items-center gap-6 overflow-x-auto"
          >
            {(
              [
                { id: 'ask', label: 'Ask' },
                { id: 'notes', label: 'Study Notes' },
                { id: 'history', label: 'History' },
                { id: 'telegram', label: 'Telegram Bot' },
              ] as const
            ).map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`py-1 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'text-slate-900 border-blue-700'
                      : 'text-slate-600 border-transparent hover:text-slate-900'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <button
            type="button"
            onClick={handleNewQuestion}
            className="px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            New question
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-6 py-8">
        {activeTab === 'ask' && (
          <div className="space-y-8">
            <div className="max-w-3xl space-y-2">
              <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-slate-900">
                Exam Question Answering Mode
              </h1>
              <p className="text-[15px] text-slate-600 leading-relaxed">
                Submit multiple-choice, written, mathematical, or photo questions in
                English or Persian. Study notes are searched first, with verified web
                search used whenever notes are insufficient.
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
              {/* Left / Main Stage: Question Composer + Answer Sheet */}
              <div className="lg:col-span-8 space-y-6">
                <form
                  onSubmit={handleSubmitQuestion}
                  className="bg-white border border-slate-200 rounded-xl p-6 space-y-5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <label
                      htmlFor="exam-question-input"
                      className="text-sm font-semibold text-slate-900"
                    >
                      Question
                    </label>
                    <div
                      role="group"
                      aria-label="Response language"
                      className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg"
                    >
                      {(
                        [
                          { id: 'auto', label: 'Auto' },
                          { id: 'en', label: 'English' },
                          { id: 'fa', label: 'فارسی' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setLanguage(opt.id)}
                          className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                            language === opt.id
                              ? 'bg-white text-slate-900 shadow-sm'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <textarea
                    ref={questionInputRef}
                    id="exam-question-input"
                    rows={5}
                    value={questionText}
                    onChange={(e) => setQuestionText(e.target.value)}
                    onPaste={handlePaste}
                    dir={inputDir}
                    placeholder={
                      inputDir === 'rtl'
                        ? 'سوال تستی، تشریحی یا ریاضی خود را بنویسید یا تصویر آن را پیوست کنید…'
                        : 'Paste a multiple-choice, written, or math question — or attach/paste an image…'
                    }
                    className={`w-full px-4 py-3 text-[15px] bg-slate-50/60 border border-slate-300 rounded-lg focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-600/25 focus:border-blue-600 leading-relaxed resize-y ${
                      inputDir === 'rtl' ? 'font-persian' : ''
                    }`}
                  />

                  {/* Image Attachment Preview */}
                  {imageData && (
                    <div className="flex items-center gap-4 p-3 bg-slate-50 border border-slate-200 rounded-lg">
                      <img
                        src={imageData.previewUrl}
                        alt="Uploaded exam question preview"
                        referrerPolicy="no-referrer"
                        className="w-16 h-16 object-cover rounded-md border border-slate-200 shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-medium text-slate-900 truncate">
                          {imageData.name}
                        </p>
                        <p className="text-xs text-slate-500">
                          Question image attached
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setImageData(null)}
                        aria-label="Remove attached image"
                        className="p-1.5 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded-md transition-colors cursor-pointer"
                      >
                        <X className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </div>
                  )}

                  {/* Output Preferences Row */}
                  <div className="flex flex-wrap items-center justify-between gap-4 pt-1 border-t border-slate-100">
                    <div className="flex flex-wrap items-center gap-3">
                      <input
                        ref={imageInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif"
                        onChange={(e) => {
                          handleImageFile(e.target.files?.[0]);
                          if (imageInputRef.current) imageInputRef.current.value = '';
                        }}
                        className="hidden"
                      />
                      <button
                        type="button"
                        onClick={() => imageInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <ImagePlus className="w-4 h-4" aria-hidden="true" />
                        <span>Attach image</span>
                      </button>

                      <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                        {(
                          [
                            { id: 'answer_only', label: 'Answer only' },
                            { id: 'with_explanation', label: 'With explanation' },
                            { id: 'image_card', label: 'As image' },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setOutputMode(opt.id)}
                            className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                              outputMode === opt.id
                                ? 'bg-white text-slate-900 shadow-sm'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>

                      <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer select-none whitespace-nowrap">
                        <input
                          type="checkbox"
                          checked={concise}
                          onChange={(e) => setConcise(e.target.checked)}
                          className="w-4 h-4 rounded border-slate-300 accent-blue-700 cursor-pointer"
                        />
                        <span>Concise</span>
                      </label>
                    </div>

                    <button
                      type="submit"
                      disabled={submitting}
                      className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {submitting ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                          <span>Solving…</span>
                        </>
                      ) : (
                        <>
                          <span>Answer question</span>
                          <ArrowRight className="w-4 h-4" aria-hidden="true" />
                        </>
                      )}
                    </button>
                  </div>

                  {errorMsg && (
                    <p
                      role="alert"
                      className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg px-3.5 py-2.5"
                    >
                      {errorMsg}
                    </p>
                  )}

                  {/* Quick sample prompts */}
                  <div className="pt-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-500">
                    <span className="font-medium text-slate-600">Try a sample:</span>
                    {SAMPLE_QUESTIONS.map((sample) => (
                      <button
                        key={sample.id}
                        type="button"
                        onClick={() => {
                          setQuestionText(sample.text);
                          setImageData(null);
                          setLanguage('auto');
                          setErrorMsg(null);
                        }}
                        className="text-blue-700 hover:underline underline-offset-2 whitespace-nowrap cursor-pointer"
                      >
                        {sample.label}
                      </button>
                    ))}
                  </div>
                </form>

                {submitting && !currentAnswer && (
                  <div className="bg-white border border-slate-200 rounded-xl p-8 flex items-center gap-3 text-sm text-slate-600">
                    <Loader2 className="w-5 h-5 text-blue-700 animate-spin shrink-0" aria-hidden="true" />
                    <span>
                      Identifying question type, searching your {notes.length} study notes
                      first, and verifying sources…
                    </span>
                  </div>
                )}

                {currentAnswer && (
                  <AnswerSheet
                    answer={currentAnswer}
                    outputMode={outputMode}
                    onModeChange={setOutputMode}
                    concise={concise}
                    onConciseChange={setConcise}
                  />
                )}
              </div>

              {/* Right Rail: Priority Lookup Inspector & Recent Solved */}
              <aside className="lg:col-span-4 space-y-6">
                <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h2 className="text-sm font-semibold text-slate-900">
                        Source lookup order
                      </h2>
                      <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                        {notes.length} study {notes.length === 1 ? 'note' : 'notes'} indexed
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveTab('notes')}
                      className="text-xs font-medium text-blue-700 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Manage notes
                    </button>
                  </div>

                  <ol className="space-y-3 text-xs text-slate-600">
                    <li className="flex items-start gap-2.5">
                      <BookOpen
                        className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5"
                        aria-hidden="true"
                      />
                      <div>
                        <p className="font-medium text-slate-900">
                          1. Uploaded study notes
                        </p>
                        <p className="mt-0.5 leading-relaxed">
                          Searches English and Persian notes first with character normalization.
                        </p>
                      </div>
                    </li>
                    <li className="flex items-start gap-2.5">
                      <Globe
                        className="w-4 h-4 text-blue-700 shrink-0 mt-0.5"
                        aria-hidden="true"
                      />
                      <div>
                        <p className="font-medium text-slate-900">
                          2. Verified internet search
                        </p>
                        <p className="mt-0.5 leading-relaxed">
                          Runs automatically only when your notes lack sufficient information.
                        </p>
                      </div>
                    </li>
                  </ol>

                  {currentAnswer && (
                    <div className="pt-4 border-t border-slate-200 space-y-2.5">
                      <p className="text-xs font-semibold text-slate-900">
                        Matched notes for this question
                      </p>
                      {currentAnswer.matchedNotes.length === 0 ? (
                        <p className="text-xs text-slate-500">
                          No relevant excerpts matched in your uploaded notes.
                        </p>
                      ) : (
                        <ul className="space-y-2">
                          {currentAnswer.matchedNotes.slice(0, 3).map((m) => (
                            <li
                              key={m.noteId}
                              className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg space-y-1"
                            >
                              <p
                                dir={detectTextDirection(m.noteTitle)}
                                className="text-xs font-medium text-slate-900 truncate"
                              >
                                {m.noteTitle}
                              </p>
                              <p className="text-[11px] text-slate-500 tabular-nums">
                                {m.subject} · Match {Math.round(m.score * 100)}%
                              </p>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                </section>

                <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-sm font-semibold text-slate-900">
                      Recent questions
                    </h2>
                    {history.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setActiveTab('history')}
                        className="text-xs font-medium text-blue-700 hover:underline whitespace-nowrap cursor-pointer"
                      >
                        View all
                      </button>
                    )}
                  </div>

                  {history.length === 0 ? (
                    <p className="text-xs text-slate-500 leading-relaxed">
                      Solved questions will appear here for quick switching and PNG export.
                    </p>
                  ) : (
                    <ul className="divide-y divide-slate-100">
                      {history.slice(0, 5).map((item) => {
                        const isFa = item.response.detectedLanguage === 'fa';
                        return (
                          <li key={item.id} className="py-2.5 first:pt-0 last:pb-0">
                            <button
                              type="button"
                              onClick={() => {
                                setCurrentAnswer(item.response);
                                setOutputMode(item.outputMode);
                                setConcise(item.concise);
                                setQuestionText(item.questionPreview);
                              }}
                              className={`w-full text-xs hover:text-blue-700 transition-colors cursor-pointer ${
                                isFa ? 'rtl-block' : 'ltr-block'
                              }`}
                            >
                              <span className="font-medium text-slate-900 line-clamp-2 block">
                                {item.questionPreview}
                              </span>
                              <span className="text-slate-500 mt-0.5 block capitalize">
                                {item.response.questionType.replace('_', ' ')} ·{' '}
                                {isFa ? 'فارسی' : 'English'}
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>
              </aside>
            </div>
          </div>
        )}

        {activeTab === 'notes' && (
          <StudyNotesView
            notes={notes}
            onAddNote={(note) => setNotes((prev) => [note, ...prev])}
            onUpdateNote={(updated) =>
              setNotes((prev) => prev.map((n) => (n.id === updated.id ? updated : n)))
            }
            onDeleteNote={(id) =>
              setNotes((prev) => prev.filter((n) => n.id !== id))
            }
          />
        )}

        {activeTab === 'history' && (
          <HistoryView
            entries={history}
            onSelectEntry={(entry) => {
              setCurrentAnswer(entry.response);
              setOutputMode(entry.outputMode);
              setConcise(entry.concise);
              setQuestionText(entry.questionPreview);
              setActiveTab('ask');
            }}
            onDeleteEntry={(id) =>
              setHistory((prev) => prev.filter((item) => item.id !== id))
            }
            onClearAll={() => setHistory([])}
          />
        )}

        {activeTab === 'telegram' && <TelegramBotView notes={notes} />}
      </main>
    </div>
  );
}
