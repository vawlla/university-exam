import { useRef, useState } from 'react';
import { FileUp, Plus, Search, Trash2, BookOpen } from 'lucide-react';
import { detectTextDirection } from '../data/seedData.ts';
import type { StudyNote } from '../types.ts';

interface StudyNotesViewProps {
  notes: StudyNote[];
  onAddNote: (note: StudyNote) => void;
  onUpdateNote: (note: StudyNote) => void;
  onDeleteNote: (id: string) => void;
}

export function StudyNotesView({
  notes,
  onAddNote,
  onUpdateNote,
  onDeleteNote,
}: StudyNotesViewProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState('');
  const [content, setContent] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const filteredNotes = notes.filter((n) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      n.title.toLowerCase().includes(q) ||
      n.subject.toLowerCase().includes(q) ||
      n.content.toLowerCase().includes(q)
    );
  });

  function detectNoteLang(text: string): 'en' | 'fa' | 'mixed' {
    const hasFa = /[\u0600-\u06FF]/.test(text);
    const hasEn = /[A-Za-z]/.test(text);
    if (hasFa && hasEn) return 'mixed';
    return hasFa ? 'fa' : 'en';
  }

  function handleSaveForm(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);

    if (!title.trim() || !content.trim()) {
      setErrorMsg('Please enter both a note title and study content.');
      return;
    }

    const now = new Date().toISOString();
    if (editingId) {
      const existing = notes.find((n) => n.id === editingId);
      if (existing) {
        onUpdateNote({
          ...existing,
          title: title.trim(),
          subject: subject.trim() || 'General',
          content: content.trim(),
          language: detectNoteLang(`${title} ${content}`),
          isStarter: false,
          updatedAt: now,
        });
      }
      setStatusMsg('Study note updated.');
    } else {
      onAddNote({
        id: `note-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        title: title.trim(),
        subject: subject.trim() || 'General',
        content: content.trim(),
        language: detectNoteLang(`${title} ${content}`),
        updatedAt: now,
      });
      setStatusMsg('Study note saved and indexed for exam search.');
    }

    setTitle('');
    setSubject('');
    setContent('');
    setEditingId(null);
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    setStatusMsg(null);

    const isPdf =
      file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    const isText =
      file.type.startsWith('text/') ||
      /\.(txt|md|csv|json)$/i.test(file.name);

    if (!isPdf && !isText) {
      setErrorMsg('Supported file types: .txt, .md, .csv, .json, or .pdf.');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    setUploading(true);
    try {
      let extractedText = '';
      if (isPdf) {
        if (file.size > 6 * 1024 * 1024) {
          throw new Error('PDF file exceeds 6 MB limit.');
        }
        const base64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => {
            const result = String(reader.result ?? '');
            const idx = result.indexOf(',');
            resolve(idx >= 0 ? result.slice(idx + 1) : result);
          };
          reader.onerror = () => reject(new Error('Could not read file.'));
          reader.readAsDataURL(file);
        });

        const res = await fetch('/api/notes/extract-pdf', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ data: base64, mimeType: 'application/pdf' }),
        });
        const json = (await res.json()) as { text?: string; error?: string };
        if (!res.ok || !json.text) {
          throw new Error(json.error || 'Failed to extract text from PDF.');
        }
        extractedText = json.text;
      } else {
        extractedText = await file.text();
      }

      if (!extractedText.trim()) {
        throw new Error('The uploaded file appears to be empty.');
      }

      const cleanTitle = file.name.replace(/\.[^/.]+$/, '');
      onAddNote({
        id: `note-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        title: cleanTitle,
        subject: 'Uploaded',
        content: extractedText.trim().slice(0, 30000),
        language: detectNoteLang(extractedText),
        fileName: file.name,
        updatedAt: new Date().toISOString(),
      });
      setStatusMsg(`Imported "${file.name}" into your study notes library.`);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to upload study note.'
      );
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  function startEdit(note: StudyNote) {
    setEditingId(note.id);
    setTitle(note.title);
    setSubject(note.subject);
    setContent(note.content);
    setStatusMsg(null);
    setErrorMsg(null);
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
      {/* Left: Add / Upload Form */}
      <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              {editingId ? 'Edit study note' : 'Add study note'}
            </h2>
            <p className="text-sm text-slate-500 mt-1">
              ExamDesk searches these notes first before turning to web search.
            </p>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept=".txt,.md,.csv,.json,.pdf,text/plain,application/pdf"
            onChange={handleFileUpload}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-300 rounded-lg hover:bg-slate-100 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileUp className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{uploading ? 'Importing…' : 'Upload file'}</span>
          </button>
        </div>

        <p className="text-xs text-slate-500">
          Accepts PDF, TXT, Markdown, CSV, or JSON in English or Persian (فارسی).
        </p>

        <form onSubmit={handleSaveForm} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="note-title" className="text-xs font-medium text-slate-700">
              Title
            </label>
            <input
              id="note-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Chapter 4 — Thermodynamics"
              dir={detectTextDirection(title)}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="note-subject" className="text-xs font-medium text-slate-700">
              Subject
            </label>
            <input
              id="note-subject"
              type="text"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="e.g., Physics / فیزیک"
              dir={detectTextDirection(subject)}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="note-content" className="text-xs font-medium text-slate-700">
              Content
            </label>
            <textarea
              id="note-content"
              rows={8}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="Paste formulas, definitions, lecture notes, or Persian summaries…"
              dir={detectTextDirection(content)}
              className="w-full px-3 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600 leading-relaxed resize-y"
            />
          </div>

          {errorMsg && (
            <p role="alert" className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2">
              {errorMsg}
            </p>
          )}
          {statusMsg && (
            <p className="text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-md px-3 py-2">
              {statusMsg}
            </p>
          )}

          <div className="flex items-center gap-2 pt-1">
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>{editingId ? 'Save changes' : 'Save note'}</span>
            </button>
            {editingId && (
              <button
                type="button"
                onClick={() => {
                  setEditingId(null);
                  setTitle('');
                  setSubject('');
                  setContent('');
                }}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Cancel
              </button>
            )}
          </div>
        </form>
      </div>

      {/* Right: Library List */}
      <div className="lg:col-span-7 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              Study notes library
            </h2>
            <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
              {notes.length} {notes.length === 1 ? 'note' : 'notes'} indexed locally for priority lookup
            </p>
          </div>
          <div className="relative w-full sm:w-64">
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search notes…"
              className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600"
            />
          </div>
        </div>

        {filteredNotes.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2">
            <BookOpen className="w-6 h-6 text-slate-400 mx-auto" aria-hidden="true" />
            <p className="text-sm font-medium text-slate-700">No matching study notes</p>
            <p className="text-xs text-slate-500">
              Upload a PDF or paste lecture notes to prioritize them in Exam Question Answering Mode.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-200 bg-white border border-slate-200 rounded-xl overflow-hidden">
            {filteredNotes.map((note) => {
              const isRtl = detectTextDirection(note.title + note.content) === 'rtl';
              return (
                <article key={note.id} className="p-5 space-y-2.5">
                  <div className="flex items-start justify-between gap-4">
                    <div className={`min-w-0 space-y-1 ${isRtl ? 'rtl-block' : 'ltr-block'}`}>
                      <h3 className="text-base font-semibold text-slate-900">
                        {note.title}
                      </h3>
                      <p className="text-xs text-slate-500 flex flex-wrap items-center gap-x-2">
                        <span>{note.subject}</span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {note.language === 'fa'
                            ? 'فارسی'
                            : note.language === 'en'
                            ? 'English'
                            : 'Bilingual'}
                        </span>
                        {note.isStarter && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>Starter sample</span>
                          </>
                        )}
                        {note.fileName && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="truncate max-w-[180px]">{note.fileName}</span>
                          </>
                        )}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => startEdit(note)}
                        className="px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteNote(note.id)}
                        aria-label={`Delete ${note.title}`}
                        className="p-1.5 text-slate-400 hover:text-red-700 hover:bg-red-50 rounded-md transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                  <p
                    className={`text-sm text-slate-600 line-clamp-3 whitespace-pre-wrap leading-relaxed ${
                      isRtl ? 'rtl-block' : 'ltr-block'
                    }`}
                  >
                    {note.content}
                  </p>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
