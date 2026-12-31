import type { StudyNote } from '../types.ts';

export const STARTER_NOTES: StudyNote[] = [
  {
    id: 'starter-calculus-1',
    title: 'Derivatives & Quadratic Formula Summary',
    subject: 'Mathematics',
    language: 'en',
    isStarter: true,
    updatedAt: '2026-12-31T00:00:00.000Z',
    content: `Power Rule of Differentiation:
For any real number n, the derivative of f(x) = x^n is f'(x) = n * x^(n-1).
Sum/Difference Rule: d/dx [f(x) + g(x)] = f'(x) + g'(x).
Constant Rule: The derivative of a constant c is 0.

Quadratic Formula:
For ax^2 + bx + c = 0 (a ≠ 0), the roots are given by:
x = (-b ± sqrt(b^2 - 4ac)) / (2a).
The discriminant Δ = b^2 - 4ac determines the number of real roots:
- Δ > 0: two distinct real roots
- Δ = 0: one repeated real root
- Δ < 0: two complex conjugate roots

Chain Rule:
If y = f(g(x)), then dy/dx = f'(g(x)) * g'(x).`,
  },
  {
    id: 'starter-biology-fa',
    title: 'خلاصه زیست‌شناسی: فتوسنتز و تنفس سلولی',
    subject: 'زیست‌شناسی',
    language: 'fa',
    isStarter: true,
    updatedAt: '2026-12-31T00:00:00.000Z',
    content: `میتوکندری (راکیزه):
میتوکندری نیروگاه سلول‌های یوکاریوتی است که در فرآیند تنفس سلولی هوازی، انرژی شیمیایی مواد غذایی را به شکل ATP تولید می‌کند. راکیزه دارای دو غشا (غشای بیرونی صاف و غشای درونی چین‌خورده به نام کریستا) و DNA حلقوی مستقل است.

کلروپلاست (سبزدیسه):
اندامک محل انجام فتوسنتز در گیاهان و جلبک‌ها است. کلروفیل موجود در غشای تیلاکوئیدها نور خورشید را جذب کرده و آب را تجزیه می‌کند که منجر به آزاد شدن اکسیژن (O2) می‌شود.

واکنش کلی فتوسنتز:
6CO2 + 6H2O + نور خورشید → C6H12O6 + 6O2`,
  },
];

export interface SampleQuestion {
  id: string;
  label: string;
  language: 'en' | 'fa';
  typeHint: string;
  text: string;
}

export const SAMPLE_QUESTIONS: SampleQuestion[] = [
  {
    id: 'sample-fa-mcq',
    label: 'Persian MCQ (Notes)',
    language: 'fa',
    typeHint: 'Multiple choice',
    text: `کدام اندامک سلولی مسئول اصلی تولید ATP در تنفس سلولی هوازی است؟
الف) کلروپلاست
ب) میتوکندری (راکیزه)
ج) لیزوزوم
د) دستگاه گلژی`,
  },
  {
    id: 'sample-math-en',
    label: 'Math Step-by-Step (Notes)',
    language: 'en',
    typeHint: 'Math',
    text: `Solve the quadratic equation 2x^2 - 5x - 3 = 0 using the quadratic formula, and verify both roots.`,
  },
  {
    id: 'sample-mcq-web',
    label: 'English MCQ (Web Search)',
    language: 'en',
    typeHint: 'Multiple choice',
    text: `Which protocol operates at the Transport Layer of the OSI model and guarantees ordered, reliable packet delivery?
A) UDP
B) IP
C) TCP
D) ARP`,
  },
  {
    id: 'sample-fa-written',
    label: 'Persian Written (Notes)',
    language: 'fa',
    typeHint: 'Written',
    text: `نقش کلروفیل در تیلاکوئیدهای کلروپلاست چیست و واکنش کلی فتوسنتز را بنویسید.`,
  },
];

export function detectTextDirection(text: string): 'rtl' | 'ltr' {
  const persianCount = (text.match(/[\u0600-\u06FF]/g) ?? []).length;
  const latinCount = (text.match(/[A-Za-z]/g) ?? []).length;
  return persianCount > latinCount ? 'rtl' : 'ltr';
}
