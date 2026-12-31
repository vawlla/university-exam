import { useState } from 'react';
import { BookOpen, Clock, Globe, Trash2 } from 'lucide-react';
import type { HistoryEntry, QuestionType } from '../types.ts';

interface HistoryViewProps {
  entries: HistoryEntry[];
  onSelectEntry: (entry: HistoryEntry) => void;
  onDeleteEntry: (id: string) => void;
  onClearAll: () => void;
}

const TYPE_OPTIONS: Array<{ value: 'all' | QuestionType; label: string }> = [
  { value: 'all', label: 'All types' },
  { value: 'multiple_choice', label: 'Multiple choice' },
  { value: 'math', label: 'Math' },
  { value: 'written', label: 'Written' },
  { value: 'image_based', label: 'Image' },
];

export function HistoryView({
  entries,
  onSelectEntry,
  onDeleteEntry,
  onClearAll,
}: HistoryViewProps) {
  const [typeFilter, setTypeFilter] = useState<'all' | QuestionType>('all');
  const [langFilter, setLangFilter] = useState<'all' | 'en' | 'fa'>('all');

  const filtered = entries.filter((item) => {
    if (typeFilter !== 'all' && item.response.questionType !== typeFilter) {
      return false;
    }
    if (langFilter !== 'all' && item.response.detectedLanguage !== langFilter) {
      return false;
    }
    return true;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">Revision history</h2>
          <p className="text-sm text-slate-500 mt-1 tabular-nums">
            {entries.length} solved {entries.length === 1 ? 'question' : 'questions'} saved on this device
          </p>
        </div>

        {entries.length > 0 && (
          <button
            type="button"
            onClick={onClearAll}
            className="px-3 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 hover:text-red-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Clear history
          </button>
        )}
      </div>

      {/* Interactive Filter Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
          {TYPE_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => setTypeFilter(opt.value)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                typeFilter === opt.value
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
          {(
            [
              { value: 'all', label: 'All languages' },
              { value: 'en', label: 'English' },
              { value: 'fa', label: 'فارسی' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => setLangFilter(opt.value)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                langFilter === opt.value
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center space-y-2">
          <Clock className="w-6 h-6 text-slate-400 mx-auto" aria-hidden="true" />
          <p className="text-sm font-medium text-slate-700">No questions found</p>
          <p className="text-xs text-slate-500">
            Answered exam questions will appear here for quick review and image export.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-slate-200 bg-white border border-slate-200 rounded-xl overflow-hidden">
          {filtered.map((item) => {
            const isFa = item.response.detectedLanguage === 'fa';
            return (
              <div
                key={item.id}
                className="p-5 hover:bg-slate-50/70 transition-colors flex items-start justify-between gap-4"
              >
                <button
                  type="button"
                  onClick={() => onSelectEntry(item)}
                  className={`flex-1 min-w-0 space-y-1.5 cursor-pointer ${
                    isFa ? 'rtl-block' : 'ltr-block'
                  }`}
                >
                  <p className="text-xs text-slate-500 flex flex-wrap items-center gap-x-2">
                    <span className="capitalize">
                      {item.response.questionType.replace('_', ' ')}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{isFa ? 'فارسی' : 'English'}</span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1">
                      {item.response.sourceKind === 'study_notes' ? (
                        <BookOpen className="w-3 h-3 text-emerald-700" aria-hidden="true" />
                      ) : (
                        <Globe className="w-3 h-3 text-blue-700" aria-hidden="true" />
                      )}
                      <span>
                        {item.response.sourceKind === 'study_notes'
                          ? 'Study notes'
                          : item.response.sourceKind === 'internet_search'
                          ? 'Web search'
                          : item.response.sourceKind === 'hybrid'
                          ? 'Hybrid'
                          : 'Unavailable'}
                      </span>
                    </span>
                  </p>
                  <p className="text-sm font-semibold text-slate-900 line-clamp-2">
                    {item.questionPreview}
                  </p>
                  {!item.response.cannotAnswer && (
                    <p className="text-xs text-emerald-800 line-clamp-1">
                      {item.response.correctOption
                        ? isFa
                          ? `گزینه ${item.response.correctOption} — `
                          : `Option ${item.response.correctOption} — `
                        : ''}
                      {item.response.finalAnswer}
                    </p>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => onDeleteEntry(item.id)}
                  aria-label="Remove history entry"
                  className="p-2 text-slate-400 hover:text-red-700 hover:bg-red-50 rounded-md transition-colors shrink-0 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
