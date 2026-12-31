import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Check,
  Send,
  AlertCircle,
  Loader2,
} from 'lucide-react';
import { detectTextDirection } from '../data/seedData.ts';
import type {
  AnswerOutputMode,
  ExamAnswerResponse,
  StudyNote,
  TelegramStatus,
} from '../types.ts';

interface TelegramBotViewProps {
  notes: StudyNote[];
}

interface BotMessage {
  id: string;
  sender: 'user' | 'bot';
  text: string;
  answer?: ExamAnswerResponse;
  mode?: AnswerOutputMode;
}

export function TelegramBotView({ notes }: TelegramBotViewProps) {
  const [status, setStatus] = useState<TelegramStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [settingWebhook, setSettingWebhook] = useState(false);
  const [webhookMessage, setWebhookMessage] = useState<string | null>(null);
  const [webhookError, setWebhookError] = useState<string | null>(null);
  const [copiedWebhook, setCopiedWebhook] = useState(false);

  // Interactive preview chat using the real /api/exam/answer endpoint
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [messages, setMessages] = useState<BotMessage[]>([
    {
      id: 'welcome',
      sender: 'bot',
      text: 'Exam Question Answering Mode ready.\nSend any multiple-choice, written, or math question in English or Persian (فارسی). I will check your uploaded study notes first and verify online when needed.',
    },
  ]);

  useEffect(() => {
    let active = true;
    fetch('/api/telegram/status')
      .then((res) => res.json())
      .then((data: TelegramStatus) => {
        if (active) setStatus(data);
      })
      .catch(() => {
        if (active) setStatus(null);
      })
      .finally(() => {
        if (active) setLoadingStatus(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleRegisterWebhook() {
    setSettingWebhook(true);
    setWebhookMessage(null);
    setWebhookError(null);
    try {
      const res = await fetch('/api/telegram/setup-webhook', { method: 'POST' });
      const data = (await res.json()) as {
        ok?: boolean;
        webhookUrl?: string;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Could not register Telegram webhook.');
      }
      setWebhookMessage(`Webhook connected to ${data.webhookUrl}`);
    } catch (err) {
      setWebhookError(
        err instanceof Error ? err.message : 'Failed to connect webhook.'
      );
    } finally {
      setSettingWebhook(false);
    }
  }

  async function handleCopyWebhookUrl() {
    if (!status?.webhookUrl) return;
    try {
      await navigator.clipboard.writeText(status.webhookUrl);
      setCopiedWebhook(true);
      setTimeout(() => setCopiedWebhook(false), 1800);
    } catch {
      // Ignore if clipboard blocked
    }
  }

  function formatPreviewText(res: ExamAnswerResponse, mode: AnswerOutputMode): string {
    if (res.cannotAnswer) {
      return res.unavailableReason || 'Reliable information unavailable.';
    }
    const isFa = res.detectedLanguage === 'fa';
    const header = res.correctOption
      ? isFa
        ? `پاسخ نهایی: گزینه ${res.correctOption} — ${res.finalAnswer}`
        : `Answer: Option ${res.correctOption} — ${res.finalAnswer}`
      : isFa
      ? `پاسخ نهایی: ${res.finalAnswer}`
      : `Answer: ${res.finalAnswer}`;

    if (mode === 'answer_only') {
      return header;
    }
    if (mode === 'image_card') {
      return `${header}\n\n${res.conciseSummary || res.explanation}`;
    }

    const parts = [header];
    if (res.solutionSteps.length > 0) {
      parts.push(
        res.solutionSteps
          .map((s) => `${s.stepNumber}. ${s.title}${s.expression ? ` (${s.expression})` : ''}`)
          .join('\n')
      );
    }
    if (res.explanation) {
      parts.push(res.explanation);
    }
    if (res.sources.length > 0) {
      parts.push(
        `${isFa ? 'منابع' : 'Sources'}: ${res.sources
          .slice(0, 2)
          .map((s) => s.title)
          .join(' · ')}`
      );
    }
    return parts.join('\n\n');
  }

  async function handleSendPreview(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || sending) return;

    const userMsg: BotMessage = {
      id: `u-${Date.now()}`,
      sender: 'user',
      text: trimmed,
    };
    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setSending(true);

    try {
      const res = await fetch('/api/exam/answer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          questionText: trimmed,
          outputMode: 'with_explanation',
          concise: false,
          language: 'auto',
          notes,
        }),
      });
      const data = (await res.json()) as ExamAnswerResponse & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Could not process question.');
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `b-${Date.now()}`,
          sender: 'bot',
          text: formatPreviewText(data, 'with_explanation'),
          answer: data,
          mode: 'with_explanation',
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          sender: 'bot',
          text: err instanceof Error ? err.message : 'Something went wrong.',
        },
      ]);
    } finally {
      setSending(false);
    }
  }

  function handleInlineModeSwitch(msgId: string, mode: AnswerOutputMode) {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === msgId && m.answer
          ? { ...m, mode, text: formatPreviewText(m.answer, mode) }
          : m
      )
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
      {/* Left: Server-Side Webhook Setup Guide */}
      <div className="lg:col-span-5 space-y-6">
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              Telegram bot webhook
            </h2>
            <p className="text-sm text-slate-500 mt-1 leading-relaxed">
              This app ships with a server-side webhook endpoint that supports text,
              photo questions, Persian and English answers, and inline mode buttons.
            </p>
          </div>

          {loadingStatus ? (
            <p className="text-xs text-slate-500">Checking server environment…</p>
          ) : (
            <dl className="divide-y divide-slate-200 border border-slate-200 rounded-lg text-sm">
              <div className="px-4 py-3 flex items-center justify-between gap-3">
                <dt className="font-mono text-xs text-slate-700">
                  TELEGRAM_BOT_TOKEN
                </dt>
                <dd className="inline-flex items-center gap-1.5 text-xs font-medium">
                  {status?.tokenConfigured ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                      <span className="text-emerald-800">
                        Configured{status.botUsername ? ` (@${status.botUsername})` : ''}
                      </span>
                    </>
                  ) : (
                    <>
                      <AlertCircle className="w-3.5 h-3.5 text-amber-700" aria-hidden="true" />
                      <span className="text-amber-800">Not set</span>
                    </>
                  )}
                </dd>
              </div>
              <div className="px-4 py-3 flex items-center justify-between gap-3">
                <dt className="font-mono text-xs text-slate-700">
                  TELEGRAM_WEBHOOK_SECRET
                </dt>
                <dd className="inline-flex items-center gap-1.5 text-xs font-medium">
                  {status?.webhookSecretConfigured ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                      <span className="text-emerald-800">Verified header on</span>
                    </>
                  ) : (
                    <span className="text-slate-500">Optional</span>
                  )}
                </dd>
              </div>
              <div className="px-4 py-3 flex items-center justify-between gap-3">
                <dt className="font-mono text-xs text-slate-700">
                  SUPABASE_URL &amp; KEY
                </dt>
                <dd className="inline-flex items-center gap-1.5 text-xs font-medium">
                  {status?.supabaseConfigured ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                      <span className="text-emerald-800">Sync active</span>
                    </>
                  ) : (
                    <span className="text-slate-500">Optional</span>
                  )}
                </dd>
              </div>
            </dl>
          )}

          {status?.webhookUrl && (
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-slate-700">Webhook endpoint</p>
              <div className="flex items-center gap-2">
                <code className="flex-1 min-w-0 truncate px-3 py-2 text-xs font-mono bg-slate-50 border border-slate-200 rounded-lg text-slate-700">
                  {status.webhookUrl}
                </code>
                <button
                  type="button"
                  onClick={handleCopyWebhookUrl}
                  aria-label="Copy webhook URL"
                  className="p-2 text-slate-600 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer shrink-0"
                >
                  {copiedWebhook ? (
                    <Check className="w-4 h-4 text-emerald-700" aria-hidden="true" />
                  ) : (
                    <Copy className="w-4 h-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>
          )}

          <p className="text-xs text-slate-600 leading-relaxed">
            Add <code className="font-mono text-slate-800">TELEGRAM_BOT_TOKEN</code>{' '}
            (and optionally <code className="font-mono text-slate-800">TELEGRAM_WEBHOOK_SECRET</code>{' '}
            and Supabase variables) inside <strong>Settings &gt; Secrets</strong>. Credentials
            stay strictly on the server and are never stored in browser code.
          </p>

          {webhookMessage && (
            <p className="text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-md px-3 py-2">
              {webhookMessage}
            </p>
          )}
          {webhookError && (
            <p className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2">
              {webhookError}
            </p>
          )}

          <button
            type="button"
            onClick={handleRegisterWebhook}
            disabled={!status?.tokenConfigured || settingWebhook}
            className="w-full px-4 py-2.5 text-sm font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            {settingWebhook ? 'Connecting webhook…' : 'Connect Telegram webhook'}
          </button>
        </div>
      </div>

      {/* Right: Interactive Bot Preview */}
      <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col min-h-[520px]">
        <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Bot conversation preview
            </h3>
            <p className="text-xs text-slate-500">
              Tests the exact inline keyboard flow used by the Telegram webhook
            </p>
          </div>
          <span className="text-xs text-slate-500 tabular-nums">
            {notes.length} notes active
          </span>
        </div>

        <div className="flex-1 p-5 space-y-4 overflow-y-auto max-h-[440px]">
          {messages.map((msg) => {
            const isRtl = detectTextDirection(msg.text) === 'rtl';
            return (
              <div
                key={msg.id}
                className={`flex flex-col ${
                  msg.sender === 'user' ? 'items-end' : 'items-start'
                }`}
              >
                <div
                  className={`max-w-[85%] rounded-xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                    msg.sender === 'user'
                      ? 'bg-blue-700 text-white'
                      : 'bg-slate-100 text-slate-900 border border-slate-200'
                  } ${isRtl ? 'rtl-block' : 'ltr-block'}`}
                >
                  {msg.text}
                </div>

                {msg.sender === 'bot' && msg.answer && !msg.answer.cannotAnswer && (
                  <div className="flex flex-wrap items-center gap-1.5 mt-2">
                    {(
                      [
                        { id: 'answer_only', label: '1. Answer only' },
                        { id: 'with_explanation', label: '2. Explanation' },
                        { id: 'image_card', label: '3. Concise card' },
                      ] as const
                    ).map((btn) => (
                      <button
                        key={btn.id}
                        type="button"
                        onClick={() => handleInlineModeSwitch(msg.id, btn.id)}
                        className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          msg.mode === btn.id
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        {btn.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
          {sending && (
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              <span>Searching notes and preparing answer…</span>
            </div>
          )}
        </div>

        <form
          onSubmit={handleSendPreview}
          className="p-4 border-t border-slate-200 bg-slate-50/50 flex items-center gap-2"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Send a test exam question (English or فارسی)…"
            dir={detectTextDirection(input)}
            className="flex-1 min-w-0 px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600"
          />
          <button
            type="submit"
            disabled={!input.trim() || sending}
            aria-label="Send test question"
            className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Send className="w-4 h-4" aria-hidden="true" />
            <span>Send</span>
          </button>
        </form>
      </div>
    </div>
  );
}
