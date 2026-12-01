import React from 'react';
import { MathRenderer } from './MathRenderer';

/**
 * Hiển thị đoạn "chỗ sai" do AI trích ra: văn bản thường + công thức $...$, phần sai bọc trong \textcolor{red}{...}.
 * - \textcolor nằm TRONG $...$: để KaTeX tự tô màu.
 * - \textcolor nằm NGOÀI $...$: tách ra và hiển thị bằng chữ đỏ đậm (KaTeX không xử lý được chữ ngoài công thức).
 * Không có $ nào mà có lệnh LaTeX (vd. \frac) -> coi cả đoạn là công thức.
 */
const MARK = '\\textcolor{red}{';

// Tìm vị trí } đóng tương ứng với { mở tại vị trí start
const matchBrace = (s: string, start: number): number => {
  let depth = 0;
  for (let i = start; i < s.length; i++) {
    if (s[i] === '{') depth++;
    else if (s[i] === '}') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
};

type Part = { red: boolean; text: string };

const splitOutsideMath = (src: string): Part[] => {
  const parts: Part[] = [];
  let buf = '';
  let inMath = false;
  let i = 0;
  while (i < src.length) {
    if (src[i] === '$') {
      inMath = !inMath;
      buf += src[i++];
      continue;
    }
    if (!inMath && src.startsWith(MARK, i)) {
      const open = i + MARK.length - 1;
      const close = matchBrace(src, open);
      if (close > 0) {
        if (buf) parts.push({ red: false, text: buf });
        parts.push({ red: true, text: src.slice(open + 1, close) });
        buf = '';
        i = close + 1;
        continue;
      }
    }
    buf += src[i++];
  }
  if (buf) parts.push({ red: false, text: buf });
  return parts;
};

// Đoạn không có $ nhưng chứa lệnh toán (vd. \frac, \sqrt) -> hiển thị như công thức
const MATH_CMD = /\\(frac|dfrac|sqrt|cdot|times|le|leq|ge|geq|neq|pm|Delta|alpha|beta|pi|infty|sum|int|lim|Rightarrow|hat|bar|vec)\b|[\^_]/;
const asMath = (t: string) => (!t.includes('$') && MATH_CMD.test(t) ? `$${t}$` : t);

export const ErrorFocus: React.FC<{ focus: string }> = ({ focus }) => {
  const text = (focus || '').trim();
  if (!text) return null;
  return (
    <span>
      {splitOutsideMath(text).map((p, i) =>
        p.red ? (
          <strong key={i} style={{ color: 'var(--error-color)' }}>
            <MathRenderer math={asMath(p.text)} />
          </strong>
        ) : (
          <MathRenderer key={i} math={asMath(p.text)} />
        ),
      )}
    </span>
  );
};
