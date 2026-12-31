import type { NoteMatch, StudyNote } from '../src/types.ts';

const PERSIAN_STOP_WORDS = new Set([
  'از', 'به', 'در', 'با', 'برای', 'که', 'این', 'آن', 'یک', 'را', 'و', 'یا', 'است',
  'هست', 'نیست', 'شود', 'شد', 'می', 'چه', 'چرا', 'کدام', 'چگونه', 'کجا', 'کی',
  'آیا', 'دارد', 'بود', 'باشد', 'کرد', 'کنند', 'هم', 'تا', 'بر', 'روی', 'زیر',
  'بین', 'های', 'ها', 'تر', 'ترین', 'گزینه', 'صحیح', 'غلط', 'سوال', 'پاسخ', 'جواب',
]);

const ENGLISH_STOP_WORDS = new Set([
  'the', 'is', 'at', 'which', 'on', 'a', 'an', 'and', 'or', 'of', 'to', 'in',
  'for', 'with', 'that', 'this', 'what', 'why', 'how', 'when', 'where', 'who',
  'are', 'was', 'were', 'be', 'been', 'being', 'by', 'from', 'as', 'it', 'its',
  'correct', 'answer', 'question', 'option', 'following', 'true', 'false', 'select',
  'find', 'calculate', 'solve', 'explain', 'give', 'write', 'does', 'do', 'did',
  'can', 'could', 'would', 'should', 'will', 'about', 'into', 'than', 'then',
]);

export function normalizeText(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '') // strip Arabic diacritics
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/ة/g, 'ه')
    .replace(/أ|إ|آ/g, 'ا')
    .replace(/\u200c/g, ' ') // convert ZWNJ to space for matching
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[^\p{L}\p{N}\s+\-*/=^().]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenize(raw: string): string[] {
  const norm = normalizeText(raw);
  if (!norm) return [];
  const rawTokens = norm.split(' ');
  return rawTokens.filter((token) => {
    if (token.length < 2) return false;
    if (ENGLISH_STOP_WORDS.has(token) || PERSIAN_STOP_WORDS.has(token)) return false;
    return true;
  });
}

function splitIntoChunks(content: string, maxChars = 650): string[] {
  const paragraphs = content
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  const chunks: string[] = [];
  let buffer = '';

  for (const para of paragraphs) {
    if ((buffer + '\n\n' + para).length <= maxChars) {
      buffer = buffer ? `${buffer}\n\n${para}` : para;
    } else {
      if (buffer) chunks.push(buffer);
      if (para.length <= maxChars) {
        buffer = para;
      } else {
        // Slice long paragraph cleanly by sentences/lines
        const parts = para.split(/(?<=[.!?؟;\n])\s+/);
        let sub = '';
        for (const part of parts) {
          if ((sub + ' ' + part).length <= maxChars) {
            sub = sub ? `${sub} ${part}` : part;
          } else {
            if (sub) chunks.push(sub.trim());
            sub = part.slice(0, maxChars);
          }
        }
        buffer = sub;
      }
    }
  }
  if (buffer) chunks.push(buffer);
  return chunks.length > 0 ? chunks : [content.slice(0, maxChars)];
}

export function searchStudyNotes(
  query: string,
  notes: StudyNote[],
  limit = 5
): NoteMatch[] {
  if (!Array.isArray(notes) || notes.length === 0) return [];

  const queryTokens = tokenize(query);
  const queryNorm = normalizeText(query);

  if (queryTokens.length === 0) {
    // No text query yet (e.g., pure image question before transcription)
    return [];
  }

  const uniqueQueryTokens = Array.from(new Set(queryTokens));
  const queryBigrams = new Set<string>();
  for (let i = 0; i < queryTokens.length - 1; i++) {
    queryBigrams.add(`${queryTokens[i]} ${queryTokens[i + 1]}`);
  }

  const candidates: NoteMatch[] = [];

  for (const note of notes) {
    if (!note || typeof note.content !== 'string' || !note.content.trim()) continue;
    const titleNorm = normalizeText(`${note.title} ${note.subject ?? ''}`);
    const titleTokens = new Set(tokenize(`${note.title} ${note.subject ?? ''}`));
    const chunks = splitIntoChunks(note.content);

    let bestChunkScore = 0;
    let bestExcerpt = chunks[0] ?? '';

    for (const chunk of chunks) {
      const chunkNorm = normalizeText(chunk);
      const chunkTokens = tokenize(chunk);
      const chunkTokenSet = new Set(chunkTokens);

      let matchedCount = 0;
      let prefixMatchBonus = 0;
      for (const qToken of uniqueQueryTokens) {
        if (chunkTokenSet.has(qToken)) {
          matchedCount += 1;
        } else if (qToken.length >= 4 && chunkTokens.some((ct) => ct.startsWith(qToken.slice(0, 4)) || qToken.startsWith(ct.slice(0, 4)))) {
          prefixMatchBonus += 0.35;
        }
        if (titleTokens.has(qToken)) {
          matchedCount += 0.6;
        }
      }

      let bigramBonus = 0;
      for (const bg of queryBigrams) {
        if (chunkNorm.includes(bg) || titleNorm.includes(bg)) {
          bigramBonus += 0.85;
        }
      }

      // Direct substring boost for short exact terms/formulas
      const exactTermBoost = queryNorm.length >= 6 && chunkNorm.includes(queryNorm.slice(0, 20)) ? 1.5 : 0;

      const rawScore = matchedCount + prefixMatchBonus + bigramBonus + exactTermBoost;
      const normalizedScore = Math.min(1, rawScore / Math.max(2.2, Math.sqrt(uniqueQueryTokens.length) * 1.45));

      if (normalizedScore > bestChunkScore) {
        bestChunkScore = normalizedScore;
        bestExcerpt = chunk;
      }
    }

    if (bestChunkScore >= 0.18) {
      candidates.push({
        noteId: note.id,
        noteTitle: note.title,
        subject: note.subject || 'General',
        excerpt: bestExcerpt.length > 520 ? `${bestExcerpt.slice(0, 520).trim()}…` : bestExcerpt,
        score: Number(bestChunkScore.toFixed(2)),
      });
    }
  }

  return candidates
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

export function detectLanguageFromText(text: string): 'fa' | 'en' {
  const persianChars = (text.match(/[\u0600-\u06FF]/g) ?? []).length;
  const latinChars = (text.match(/[A-Za-z]/g) ?? []).length;
  return persianChars > latinChars ? 'fa' : 'en';
}
