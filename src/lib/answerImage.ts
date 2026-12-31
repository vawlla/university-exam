import type { ExamAnswerResponse, QuestionType, SourceKind } from '../types.ts';

export type CardTheme = 'paper' | 'slate';

const TYPE_LABELS: Record<QuestionType, { en: string; fa: string }> = {
  multiple_choice: { en: 'Multiple Choice', fa: 'تستی (چهارگزینه‌ای)' },
  written: { en: 'Written Answer', fa: 'پاسخ تشریحی' },
  math: { en: 'Mathematics', fa: 'حل ریاضی' },
  image_based: { en: 'Image Question', fa: 'سوال تصویری' },
  unknown: { en: 'Exam Question', fa: 'سوال امتحانی' },
};

const SOURCE_LABELS: Record<SourceKind, { en: string; fa: string }> = {
  study_notes: { en: 'Study Notes', fa: 'جزوه بارگذاری‌شده' },
  internet_search: { en: 'Internet Search', fa: 'جستجوی اینترنتی' },
  hybrid: { en: 'Notes + Web Search', fa: 'جزوه و جستجوی وب' },
  unavailable: { en: 'Unavailable', fa: 'نامشخص' },
};

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const paragraphs = text.replace(/\r/g, '').split('\n');
  const lines: string[] = [];

  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) {
      if (lines.length > 0 && lines[lines.length - 1] !== '') {
        lines.push('');
      }
      continue;
    }

    const words = trimmed.split(/\s+/);
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        current = word;
      }
    }
    if (current) lines.push(current);
  }

  return lines;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export async function renderAnswerCardPng(
  answer: ExamAnswerResponse,
  theme: CardTheme,
  concise: boolean
): Promise<string> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // Proceed even if font promise fails
    }
  }

  const isFa = answer.detectedLanguage === 'fa';
  const isDark = theme === 'slate';

  const colors = isDark
    ? {
        bg: '#0F172A',
        surface: '#1E293B',
        border: '#334155',
        ink: '#F8FAFC',
        muted: '#94A3B8',
        accent: '#60A5FA',
        accentBg: '#172554',
        emerald: '#34D399',
        emeraldBg: '#064E3B',
        amber: '#FBBF24',
      }
    : {
        bg: '#F8FAFC',
        surface: '#FFFFFF',
        border: '#CBD5E1',
        ink: '#0F172A',
        muted: '#475569',
        accent: '#1D4ED8',
        accentBg: '#EFF6FF',
        emerald: '#047857',
        emeraldBg: '#ECFDF5',
        amber: '#B45309',
      };

  const baseFont = isFa
    ? '"Vazirmatn", "Plus Jakarta Sans", sans-serif'
    : '"Plus Jakarta Sans", "Vazirmatn", sans-serif';
  const monoFont = '"IBM Plex Mono", ui-monospace, monospace';

  const width = 1080;
  const scale = 2;
  const padX = 72;
  const contentW = width - padX * 2;
  const textX = isFa ? width - padX : padX;
  const textAlign: CanvasTextAlign = isFa ? 'right' : 'left';

  // First pass: measure exact height
  const measureCanvas = document.createElement('canvas');
  measureCanvas.width = width;
  measureCanvas.height = 400;
  const mctx = measureCanvas.getContext('2d')!;
  mctx.direction = isFa ? 'rtl' : 'ltr';

  mctx.font = `500 22px ${baseFont}`;
  const qLines = wrapLines(
    mctx,
    answer.extractedQuestion.slice(0, 320),
    contentW - 48
  ).slice(0, 6);

  const mainAnswerText = answer.cannotAnswer
    ? answer.unavailableReason || 'Reliable information unavailable.'
    : answer.correctOption
    ? isFa
      ? `گزینه ${answer.correctOption} — ${answer.finalAnswer}`
      : `Option ${answer.correctOption} — ${answer.finalAnswer}`
    : answer.finalAnswer;

  mctx.font = `700 32px ${baseFont}`;
  const aLines = wrapLines(mctx, mainAnswerText, contentW - 56).slice(0, 6);

  const bodyText = concise
    ? answer.conciseSummary || answer.explanation
    : answer.explanation;
  mctx.font = `400 21px ${baseFont}`;
  const eLines = bodyText && !answer.cannotAnswer
    ? wrapLines(mctx, bodyText.slice(0, concise ? 360 : 780), contentW).slice(0, concise ? 6 : 12)
    : [];

  const stepsToRender =
    !answer.cannotAnswer && answer.solutionSteps.length > 0
      ? answer.solutionSteps.slice(0, concise ? 3 : 6)
      : [];

  let computedHeight = 76; // top margin
  computedHeight += 42; // header brand + metadata
  computedHeight += 36; // divider gap
  computedHeight += 34 + qLines.length * 34 + 34; // question box
  computedHeight += 28; // gap
  computedHeight += 40 + aLines.length * 46 + 34; // answer highlight box

  if (stepsToRender.length > 0) {
    computedHeight += 36; // section gap
    computedHeight += 34; // label
    for (const s of stepsToRender) {
      computedHeight += 36 + (s.expression ? 32 : 0) + 18;
    }
  }

  if (eLines.length > 0) {
    computedHeight += 32;
    computedHeight += 34 + eLines.length * 34;
  }

  const sourcePreview = answer.sources.slice(0, 2);
  computedHeight += 48 + 30 + sourcePreview.length * 28 + 64; // footer + sources

  const height = Math.max(600, Math.min(2200, computedHeight));

  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(scale, scale);

  // Canvas background
  ctx.fillStyle = colors.bg;
  ctx.fillRect(0, 0, width, height);

  // Subtle top accent hairline
  ctx.fillStyle = colors.accent;
  ctx.fillRect(0, 0, width, 6);

  // Header
  ctx.direction = 'ltr';
  ctx.textAlign = 'left';
  ctx.fillStyle = colors.ink;
  ctx.font = `700 26px "Fraunces", Georgia, serif`;
  ctx.fillText('ExamDesk', padX, 74);

  const metaText = `${TYPE_LABELS[answer.questionType][isFa ? 'fa' : 'en']}  ·  ${
    SOURCE_LABELS[answer.sourceKind][isFa ? 'fa' : 'en']
  }`;
  ctx.textAlign = 'right';
  ctx.direction = isFa ? 'rtl' : 'ltr';
  ctx.fillStyle = colors.muted;
  ctx.font = `500 18px ${baseFont}`;
  ctx.fillText(metaText, width - padX, 72);

  // Hairline divider
  let y = 102;
  ctx.strokeStyle = colors.border;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(padX, y);
  ctx.lineTo(width - padX, y);
  ctx.stroke();

  y += 32;

  // Question card
  const qBoxH = 38 + qLines.length * 34 + 26;
  drawRoundedRect(ctx, padX, y, contentW, qBoxH, 12);
  ctx.fillStyle = colors.surface;
  ctx.fill();
  ctx.strokeStyle = colors.border;
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.direction = isFa ? 'rtl' : 'ltr';
  ctx.textAlign = textAlign;
  ctx.fillStyle = colors.muted;
  ctx.font = `600 16px ${baseFont}`;
  ctx.fillText(isFa ? 'سوال' : 'Question', isFa ? width - padX - 24 : padX + 24, y + 32);

  ctx.fillStyle = colors.ink;
  ctx.font = `500 22px ${baseFont}`;
  qLines.forEach((line, idx) => {
    ctx.fillText(line, isFa ? width - padX - 24 : padX + 24, y + 66 + idx * 34);
  });

  y += qBoxH + 26;

  // Final Answer card
  const aBoxH = 42 + aLines.length * 46 + 26;
  drawRoundedRect(ctx, padX, y, contentW, aBoxH, 12);
  ctx.fillStyle = answer.cannotAnswer
    ? isDark
      ? '#451A03'
      : '#FFFBEB'
    : colors.emeraldBg;
  ctx.fill();
  ctx.strokeStyle = answer.cannotAnswer ? colors.amber : colors.emerald;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = answer.cannotAnswer ? colors.amber : colors.emerald;
  ctx.font = `600 16px ${baseFont}`;
  ctx.fillText(
    answer.cannotAnswer
      ? isFa
        ? 'اطلاعات معتبر موجود نیست'
        : 'Reliable Information Unavailable'
      : isFa
      ? 'پاسخ نهایی'
      : 'Final Answer',
    isFa ? width - padX - 28 : padX + 28,
    y + 34
  );

  ctx.fillStyle = colors.ink;
  ctx.font = `700 32px ${baseFont}`;
  aLines.forEach((line, idx) => {
    ctx.fillText(line, isFa ? width - padX - 28 : padX + 28, y + 78 + idx * 46);
  });

  y += aBoxH + 34;

  // Math steps
  if (stepsToRender.length > 0) {
    ctx.fillStyle = colors.accent;
    ctx.font = `600 17px ${baseFont}`;
    ctx.fillText(isFa ? 'مراحل حل محاسباتی' : 'Solution Steps', textX, y);
    y += 30;

    for (const step of stepsToRender) {
      ctx.fillStyle = colors.ink;
      ctx.font = `600 20px ${baseFont}`;
      const label = `${step.stepNumber}. ${step.title}`;
      ctx.fillText(label, textX, y);
      y += 28;

      if (step.expression) {
        ctx.direction = 'ltr';
        ctx.textAlign = isFa ? 'right' : 'left';
        ctx.fillStyle = colors.accent;
        ctx.font = `500 20px ${monoFont}`;
        ctx.fillText(step.expression.slice(0, 74), textX, y);
        ctx.direction = isFa ? 'rtl' : 'ltr';
        ctx.textAlign = textAlign;
        y += 30;
      }

      y += 14;
    }
    y += 10;
  }

  // Explanation
  if (eLines.length > 0) {
    ctx.fillStyle = colors.muted;
    ctx.font = `600 17px ${baseFont}`;
    ctx.fillText(
      concise
        ? isFa
          ? 'خلاصه پاسخ'
          : 'Summary'
        : isFa
        ? 'توضیح علمی'
        : 'Explanation',
      textX,
      y
    );
    y += 32;

    ctx.fillStyle = colors.ink;
    ctx.font = `400 21px ${baseFont}`;
    eLines.forEach((line, idx) => {
      ctx.fillText(line, textX, y + idx * 34);
    });
    y += eLines.length * 34 + 26;
  }

  // Footer divider + sources
  const footerY = height - 48 - sourcePreview.length * 28 - 22;
  ctx.strokeStyle = colors.border;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(padX, footerY);
  ctx.lineTo(width - padX, footerY);
  ctx.stroke();

  let sy = footerY + 28;
  ctx.fillStyle = colors.muted;
  ctx.font = `600 15px ${baseFont}`;
  ctx.fillText(
    sourcePreview.length > 0
      ? isFa
        ? 'منابع:'
        : 'Sources:'
      : isFa
      ? 'منبع: بررسی‌شده توسط ExamDesk'
      : 'Verified by ExamDesk',
    textX,
    sy
  );
  sy += 26;

  ctx.font = `400 15px ${baseFont}`;
  for (const src of sourcePreview) {
    const label = src.title.length > 76 ? `${src.title.slice(0, 76)}…` : src.title;
    ctx.fillText(`• ${label}`, textX, sy);
    sy += 26;
  }

  return canvas.toDataURL('image/png');
}
