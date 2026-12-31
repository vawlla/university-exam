import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express, { type Request, type Response } from 'express';
import { createServer as createViteServer } from 'vite';
import {
  answerExamQuestion,
  extractTextFromDocument,
  formatTelegramReplyText,
} from './server/examEngine.ts';
import type { AnswerOutputMode, ExamAnswerResponse, StudyNote } from './src/types.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ALLOWED_IMAGE_MIME = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);
const ALLOWED_DOC_MIME = new Set(['application/pdf']);

const MAX_QUESTION_LEN = 6000;
const MAX_NOTE_CONTENT_LEN = 30000;
const MAX_NOTES_COUNT = 50;

// In-memory store for Telegram bot cached answers & webhook notes (keyed by random UUID)
const telegramAnswerCache = new Map<string, ExamAnswerResponse>();
let serverSyncedNotes: StudyNote[] = [];

function timingSafeCompare(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function sanitizeNotes(raw: unknown): StudyNote[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, MAX_NOTES_COUNT)
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item, idx): StudyNote => {
      const language: StudyNote['language'] =
        item.language === 'fa' || item.language === 'en' || item.language === 'mixed'
          ? item.language
          : 'mixed';
      return {
        id: typeof item.id === 'string' ? item.id.slice(0, 80) : `note-${idx}`,
        title: typeof item.title === 'string' ? item.title.slice(0, 160).trim() : 'Untitled Note',
        subject: typeof item.subject === 'string' ? item.subject.slice(0, 80).trim() : 'General',
        content: typeof item.content === 'string' ? item.content.slice(0, MAX_NOTE_CONTENT_LEN) : '',
        language,
        fileName: typeof item.fileName === 'string' ? item.fileName.slice(0, 120) : undefined,
        updatedAt:
          typeof item.updatedAt === 'string' ? item.updatedAt : new Date().toISOString(),
        isStarter: Boolean(item.isStarter),
      };
    })
    .filter((n) => n.content.trim().length > 0);
}

async function sendTelegramMessage(
  chatId: number | string,
  text: string,
  answerId?: string
): Promise<void> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) return;

  const replyMarkup = answerId
    ? {
        inline_keyboard: [
          [
            { text: '1. Answer only', callback_data: `mode:answer_only:${answerId}` },
            { text: '2. Explanation', callback_data: `mode:with_explanation:${answerId}` },
          ],
          [{ text: '3. Concise summary', callback_data: `mode:image_card:${answerId}` }],
        ],
      }
    : undefined;

  await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      text: text.slice(0, 4000),
      disable_web_page_preview: true,
      reply_markup: replyMarkup,
    }),
  });
}

async function downloadTelegramPhoto(
  fileId: string
): Promise<{ data: string; mimeType: string } | undefined> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) return undefined;

  const fileRes = await fetch(
    `https://api.telegram.org/bot${token}/getFile?file_id=${encodeURIComponent(fileId)}`
  );
  if (!fileRes.ok) return undefined;
  const fileJson = (await fileRes.json()) as {
    ok?: boolean;
    result?: { file_path?: string };
  };
  const filePath = fileJson.result?.file_path;
  if (!fileJson.ok || !filePath || filePath.includes('..')) return undefined;

  const imgRes = await fetch(`https://api.telegram.org/file/bot${token}/${filePath}`);
  if (!imgRes.ok) return undefined;
  const buf = Buffer.from(await imgRes.arrayBuffer());
  if (buf.length > 5 * 1024 * 1024) return undefined;

  const mimeType = filePath.endsWith('.png')
    ? 'image/png'
    : filePath.endsWith('.webp')
    ? 'image/webp'
    : 'image/jpeg';
  return { data: buf.toString('base64'), mimeType };
}

async function syncNotesToSupabaseIfConfigured(notes: StudyNote[]): Promise<boolean> {
  const supabaseUrl = process.env.SUPABASE_URL?.trim();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!supabaseUrl || !serviceKey) return false;

  try {
    const parsed = new URL(supabaseUrl);
    if (parsed.protocol !== 'https:') return false;
    const res = await fetch(`${parsed.origin}/rest/v1/study_notes`, {
      method: 'POST',
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates',
      },
      body: JSON.stringify(
        notes.map((n) => ({
          id: n.id,
          title: n.title,
          subject: n.subject,
          content: n.content,
          language: n.language,
          updated_at: n.updatedAt,
        }))
      ),
    });
    return res.ok;
  } catch {
    return false;
  }
}

async function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '10mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  // Sync study notes from client so the Telegram webhook can search them too
  app.post('/api/notes/sync', async (req: Request, res: Response) => {
    const cleanNotes = sanitizeNotes(req.body?.notes);
    serverSyncedNotes = cleanNotes;
    const supabaseSynced = await syncNotesToSupabaseIfConfigured(cleanNotes);
    res.json({ ok: true, count: cleanNotes.length, supabaseSynced });
  });

  // Extract text from an uploaded PDF study note
  app.post('/api/notes/extract-pdf', async (req: Request, res: Response) => {
    try {
      const data = typeof req.body?.data === 'string' ? req.body.data : '';
      const mimeType = typeof req.body?.mimeType === 'string' ? req.body.mimeType : '';

      if (!data || !ALLOWED_DOC_MIME.has(mimeType)) {
        res.status(400).json({ error: 'Please upload a valid PDF document.' });
        return;
      }

      if (data.length > 8 * 1024 * 1024) {
        res.status(400).json({ error: 'PDF file is too large (max ~6 MB).' });
        return;
      }

      const extractedText = await extractTextFromDocument(data, mimeType);
      if (!extractedText) {
        res.status(422).json({ error: 'No readable text could be extracted from this PDF.' });
        return;
      }

      res.json({ text: extractedText });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'PDF extraction failed.';
      res.status(500).json({ error: message });
    }
  });

  // Core Exam Question Answering endpoint
  app.post('/api/exam/answer', async (req: Request, res: Response) => {
    try {
      const body = req.body ?? {};
      const questionText =
        typeof body.questionText === 'string'
          ? body.questionText.slice(0, MAX_QUESTION_LEN)
          : '';

      const outputMode: AnswerOutputMode =
        body.outputMode === 'answer_only' ||
        body.outputMode === 'with_explanation' ||
        body.outputMode === 'image_card'
          ? body.outputMode
          : 'with_explanation';

      const concise = Boolean(body.concise);
      const language =
        body.language === 'en' || body.language === 'fa' || body.language === 'auto'
          ? body.language
          : 'auto';

      let image: { data: string; mimeType: string } | undefined;
      if (body.image && typeof body.image === 'object') {
        const imgData = typeof body.image.data === 'string' ? body.image.data : '';
        const imgMime =
          typeof body.image.mimeType === 'string' ? body.image.mimeType : '';
        if (imgData && !ALLOWED_IMAGE_MIME.has(imgMime)) {
          res
            .status(400)
            .json({ error: 'Unsupported image format. Use PNG, JPEG, WebP, or GIF.' });
          return;
        }
        if (imgData.length > 8 * 1024 * 1024) {
          res.status(400).json({ error: 'Image is too large (max ~6 MB).' });
          return;
        }
        if (imgData && imgMime) {
          image = { data: imgData, mimeType: imgMime };
        }
      }

      if (!questionText.trim() && !image) {
        res.status(400).json({ error: 'Provide a question or upload an image.' });
        return;
      }

      const notes = sanitizeNotes(body.notes);
      if (notes.length > 0) {
        serverSyncedNotes = notes;
      }

      const answer = await answerExamQuestion({
        questionText,
        image,
        outputMode,
        concise,
        language,
        notes,
      });

      res.json(answer);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to answer the question right now.';
      res.status(500).json({ error: message });
    }
  });

  // Telegram status (never exposes raw secrets!)
  app.get('/api/telegram/status', async (_req: Request, res: Response) => {
    const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
    const appUrl = process.env.APP_URL?.trim();
    const webhookUrl = appUrl ? `${appUrl.replace(/\/+$/, '')}/api/telegram/webhook` : null;

    let botUsername: string | undefined;
    if (token) {
      try {
        const meRes = await fetch(`https://api.telegram.org/bot${token}/getMe`);
        if (meRes.ok) {
          const meData = (await meRes.json()) as {
            ok?: boolean;
            result?: { username?: string };
          };
          if (meData.ok) botUsername = meData.result?.username;
        }
      } catch {
        // Leave botUsername undefined if Telegram API unreachable
      }
    }

    res.json({
      tokenConfigured: Boolean(token),
      webhookSecretConfigured: Boolean(process.env.TELEGRAM_WEBHOOK_SECRET?.trim()),
      supabaseConfigured: Boolean(
        process.env.SUPABASE_URL?.trim() && process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
      ),
      appUrlConfigured: Boolean(appUrl),
      webhookUrl,
      botUsername,
    });
  });

  // Register Telegram webhook using server-side env token
  app.post('/api/telegram/setup-webhook', async (_req: Request, res: Response) => {
    const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
    const appUrl = process.env.APP_URL?.trim();
    const webhookSecret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();

    if (!token) {
      res.status(400).json({
        error: 'TELEGRAM_BOT_TOKEN is not set in Settings > Secrets.',
      });
      return;
    }
    if (!appUrl) {
      res.status(400).json({
        error: 'APP_URL is not configured on the server.',
      });
      return;
    }

    const webhookUrl = `${appUrl.replace(/\/+$/, '')}/api/telegram/webhook`;
    try {
      const payload: Record<string, string> = { url: webhookUrl };
      if (webhookSecret) {
        payload.secret_token = webhookSecret;
      }
      const tgRes = await fetch(`https://api.telegram.org/bot${token}/setWebhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const tgData = (await tgRes.json()) as { ok?: boolean; description?: string };
      if (!tgData.ok) {
        res.status(502).json({
          error: tgData.description || 'Telegram rejected the webhook registration.',
        });
        return;
      }
      res.json({ ok: true, webhookUrl });
    } catch {
      res.status(502).json({ error: 'Failed to reach the Telegram Bot API.' });
    }
  });

  // Live Telegram webhook receiver
  app.post('/api/telegram/webhook', async (req: Request, res: Response) => {
    const configuredSecret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
    if (configuredSecret) {
      const incoming = String(req.headers['x-telegram-bot-api-secret-token'] ?? '');
      if (!incoming || !timingSafeCompare(incoming, configuredSecret)) {
        res.status(401).json({ error: 'Unauthorized webhook request.' });
        return;
      }
    }

    // Acknowledge quickly so Telegram doesn't retry while Gemini runs
    res.status(200).json({ ok: true });

    const update = req.body;
    if (!update || typeof update !== 'object') return;

    try {
      // Handle inline keyboard mode switches
      if (update.callback_query?.data && update.callback_query?.message?.chat?.id) {
        const data = String(update.callback_query.data);
        const chatId = update.callback_query.message.chat.id;
        const match = data.match(/^mode:(answer_only|with_explanation|image_card):(.+)$/);
        if (match) {
          const mode = match[1] as AnswerOutputMode;
          const answerId = match[2];
          const cached = telegramAnswerCache.get(answerId);
          if (cached) {
            await sendTelegramMessage(
              chatId,
              formatTelegramReplyText(cached, mode),
              answerId
            );
          } else {
            await sendTelegramMessage(
              chatId,
              'That answer has expired. Please resend your question.'
            );
          }
        }
        return;
      }

      const message = update.message;
      if (!message?.chat?.id) return;

      const chatId = message.chat.id;
      const text =
        typeof message.text === 'string'
          ? message.text.trim()
          : typeof message.caption === 'string'
          ? message.caption.trim()
          : '';

      if (text === '/start' || text === '/help') {
        await sendTelegramMessage(
          chatId,
          'Exam Question Answering Mode ready.\nSend any multiple-choice, written, math, or photo question in English or Persian (فارسی). I will search your uploaded study notes first, and verify online if needed.'
        );
        return;
      }

      let image: { data: string; mimeType: string } | undefined;
      if (Array.isArray(message.photo) && message.photo.length > 0) {
        const largest = message.photo[message.photo.length - 1];
        if (typeof largest?.file_id === 'string') {
          image = await downloadTelegramPhoto(largest.file_id);
        }
      }

      if (!text && !image) return;

      const result = await answerExamQuestion({
        questionText: text,
        image,
        outputMode: 'with_explanation',
        concise: false,
        language: 'auto',
        notes: serverSyncedNotes,
      });

      // Keep cache bounded
      if (telegramAnswerCache.size > 200) {
        const oldestKey = telegramAnswerCache.keys().next().value;
        if (oldestKey) telegramAnswerCache.delete(oldestKey);
      }
      telegramAnswerCache.set(result.id, result);

      await sendTelegramMessage(
        chatId,
        formatTelegramReplyText(result, 'with_explanation'),
        result.id
      );
    } catch (err) {
      console.error('Telegram webhook processing error:', err instanceof Error ? err.message : 'unknown');
    }
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (isProd) {
    app.use(express.static(path.resolve(__dirname, 'dist')));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.resolve(__dirname, 'dist/index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const port = Number(process.env.PORT || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`ExamDesk server running on http://localhost:${port}`);
  });
}

createApp().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
