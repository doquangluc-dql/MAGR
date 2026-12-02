// Tính toán bảng điểm, thống kê kỳ thi và độ chính xác của AI từ dữ liệu kỳ thi (phía giáo viên).
import { getMssv, isEvaluationError, questionMaxScore } from './submissionStatus';

const round2 = (n: number) => Math.round(n * 100) / 100;

// Bài có kết quả chấm dùng được (không phải lỗi chấm)
const gradedEval = (sub: any) => (sub?.evaluation && !isEvaluationError(sub.evaluation) ? sub.evaluation : null);

// ---------------------------------------------------------------- Bảng điểm CSV
const csvCell = (v: unknown) => {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export const buildGradeCsv = (exam: any): string => {
  const questions = exam.questions || [];
  const header = ['STT', 'MSSV', 'Họ tên', 'Email', ...questions.map((q: any, i: number) => q.name || `Câu ${i + 1}`), 'Tổng điểm', 'Tổng tối đa', 'Ghi chú'];
  const maxTotal = round2(questions.reduce((s: number, q: any) => s + questionMaxScore(q), 0));
  const rows = (exam.students || []).map((en: any, idx: number) => {
    const st = en.student || {};
    let total = 0;
    const notes: string[] = [];
    const cells = questions.map((q: any, qi: number) => {
      const sub = (q.submissions || []).find((s: any) => s.studentId === st.id);
      const label = q.name || `Câu ${qi + 1}`;
      if (!sub || sub.status === 'NOT_SUBMITTED') {
        notes.push(`${label}: chưa nộp`);
        return '';
      }
      const ev = gradedEval(sub);
      if (!ev) {
        notes.push(`${label}: chưa chấm`);
        return '';
      }
      if (!sub.isPublished) notes.push(`${label}: chưa công bố`);
      total += ev.totalScore;
      return round2(ev.totalScore);
    });
    return [idx + 1, getMssv(st.email), st.name, st.email, ...cells, round2(total), maxTotal, notes.join('; ')];
  });
  // BOM để Excel đọc đúng tiếng Việt (UTF-8)
  return '﻿' + [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n');
};

export const downloadText = (filename: string, text: string, mime = 'text/csv;charset=utf-8') => {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

// ---------------------------------------------------------------- Thống kê kỳ thi
export interface QuestionStats {
  id: string;
  name: string;
  maxScore: number;
  submitted: number;
  graded: number;
  published: number;
  avgScore: number | null;
  histogram: number[]; // 5 nhóm theo % điểm: [0-20), [20-40), [40-60), [60-80), [80-100]
  wrongSteps: { stepIndex: number; latex: string; wrong: number; total: number }[]; // sai nhiều nhất trước
}

const bucketOf = (ratio: number) => Math.min(4, Math.max(0, Math.floor(ratio * 5 - 1e-9)));

export const computeExamStats = (exam: any) => {
  const students = exam.students || [];
  const questions = exam.questions || [];
  const perQuestion: QuestionStats[] = questions.map((q: any, qi: number) => {
    const maxScore = questionMaxScore(q);
    const subs = (q.submissions || []).filter((s: any) => s.status !== 'NOT_SUBMITTED');
    const graded = subs.map(gradedEval).filter(Boolean);
    const histogram = [0, 0, 0, 0, 0];
    graded.forEach((ev: any) => histogram[bucketOf(maxScore > 0 ? ev.totalScore / maxScore : 0)]++);
    const wrongSteps = [...(q.rubricSteps || [])]
      .map((rs: any) => {
        const evals = graded.flatMap((ev: any) => ev.stepEvaluations || []).filter((se: any) => se.rubricStepId === rs.id);
        return { stepIndex: rs.stepIndex, latex: rs.latexContent, wrong: evals.filter((se: any) => se.isMarkedIncorrect).length, total: evals.length };
      })
      .filter((x) => x.total > 0)
      .sort((a, b) => b.wrong / b.total - a.wrong / a.total || a.stepIndex - b.stepIndex);
    return {
      id: q.id,
      name: q.name || `Câu ${qi + 1}`,
      maxScore,
      submitted: subs.length,
      graded: graded.length,
      published: subs.filter((s: any) => s.isPublished).length,
      avgScore: graded.length ? round2(graded.reduce((s: number, ev: any) => s + ev.totalScore, 0) / graded.length) : null,
      histogram,
      wrongSteps,
    };
  });

  // Tổng điểm từng học sinh (chỉ tính học sinh đã được chấm đủ mọi câu đã nộp)
  const maxTotal = questions.reduce((s: number, q: any) => s + questionMaxScore(q), 0);
  const totals: number[] = [];
  let studentsSubmitted = 0;
  students.forEach((en: any) => {
    const sid = en.student?.id || en.studentId;
    const subs = questions.map((q: any) => (q.submissions || []).find((s: any) => s.studentId === sid)).filter((s: any) => s && s.status !== 'NOT_SUBMITTED');
    if (subs.length) studentsSubmitted++;
    if (subs.length && subs.every((s: any) => gradedEval(s))) totals.push(subs.reduce((t: number, s: any) => t + gradedEval(s).totalScore, 0));
  });
  const totalHistogram = [0, 0, 0, 0, 0];
  totals.forEach((t) => totalHistogram[bucketOf(maxTotal > 0 ? t / maxTotal : 0)]++);

  return {
    studentCount: students.length,
    studentsSubmitted,
    questionCount: questions.length,
    maxTotal: round2(maxTotal),
    avgTotal: totals.length ? round2(totals.reduce((a, b) => a + b, 0) / totals.length) : null,
    gradedStudents: totals.length,
    totalHistogram,
    perQuestion,
  };
};

// ---------------------------------------------------------------- Độ chính xác của AI
/**
 * So kết luận gốc của AI với kết quả cuối cùng sau khi giáo viên duyệt.
 * Chỉ tính bài giáo viên đã duyệt (đã công bố hoặc đã sửa điểm). Bài chưa sửa thì kết quả cuối = kết quả AI.
 * Bài đã bị sửa trước khi hệ thống lưu kết luận gốc của AI (aiMarkedIncorrect rỗng) thì bỏ qua.
 */
export const computeAiAccuracy = (exam: any, appeals: any[]) => {
  let steps = 0, agree = 0, aiTooStrict = 0, aiMissed = 0;
  let reviewed = 0, changed = 0, absErr = 0, scorePairs = 0, flagged = 0, flaggedSteps = 0;
  (exam.questions || []).forEach((q: any) =>
    (q.submissions || []).forEach((sub: any) => {
      const ev = gradedEval(sub);
      if (!ev || !(sub.isPublished || ev.isTeacherOverridden)) return;
      reviewed++;
      let evChanged = false;
      let hasFlag = false;
      (ev.stepEvaluations || []).forEach((se: any) => {
        if (se.rubricIssue) { flaggedSteps++; hasFlag = true; }
        const ai = se.aiMarkedIncorrect ?? (ev.isTeacherOverridden ? null : se.isMarkedIncorrect);
        if (ai === null || ai === undefined) return;
        steps++;
        if (ai === se.isMarkedIncorrect) agree++;
        else {
          evChanged = true;
          if (ai && !se.isMarkedIncorrect) aiTooStrict++; // AI chấm sai, giáo viên sửa thành đúng
          else aiMissed++; // AI chấm đúng, giáo viên sửa thành sai
        }
      });
      if (hasFlag) flagged++;
      const aiScore = ev.aiTotalScore ?? (ev.isTeacherOverridden ? null : ev.totalScore);
      if (aiScore !== null && aiScore !== undefined) {
        scorePairs++;
        absErr += Math.abs(aiScore - ev.totalScore);
        if (Math.abs(aiScore - ev.totalScore) > 1e-9) evChanged = true;
      }
      if (evChanged) changed++;
    }),
  );
  const resolved = appeals.filter((a) => a.status === 'RESOLVED').length;
  return {
    reviewed,
    steps,
    agreeRate: steps ? agree / steps : null,
    aiTooStrict,
    aiMissed,
    changedRate: reviewed ? changed / reviewed : null,
    changed,
    mae: scorePairs ? round2(absErr / scorePairs) : null,
    flagged,
    flaggedSteps,
    appeals: appeals.length,
    appealsResolved: resolved,
  };
};
