import React, { useMemo } from 'react';
import { MathRenderer } from './MathRenderer';
import { computeAiAccuracy, computeExamStats } from '../utils/examStats';
import { formatScore } from '../utils/submissionStatus';

const BUCKETS = ['0–20%', '20–40%', '40–60%', '60–80%', '80–100%'];
const pct = (r: number | null) => (r === null ? '—' : `${Math.round(r * 100)}%`);

const Card: React.FC<{ label: string; value: React.ReactNode; hint?: string; color?: string }> = ({ label, value, hint, color }) => (
  <div style={{ flex: '1 1 150px', padding: '14px 16px', borderRadius: '10px', border: '1px solid var(--border-color)', backgroundColor: 'var(--surface-subtle)' }}>
    <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{label}</div>
    <div style={{ fontSize: '24px', fontWeight: 700, color: color || 'var(--text-primary)', marginTop: '2px' }}>{value}</div>
    {hint && <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '2px' }}>{hint}</div>}
  </div>
);

// Phổ điểm dạng cột ngang
const Histogram: React.FC<{ counts: number[] }> = ({ counts }) => {
  const max = Math.max(1, ...counts);
  const colors = ['#ef4444', '#f97316', '#eab308', '#22c55e', '#10b981'];
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
      {counts.map((c, i) => (
        <div key={i} style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px' }}>
          <span style={{ width: '62px', color: 'var(--text-muted)', flexShrink: 0 }}>{BUCKETS[i]}</span>
          <div style={{ flex: 1, height: '14px', borderRadius: '4px', backgroundColor: 'var(--surface-subtle)', overflow: 'hidden' }}>
            <div style={{ width: `${(c / max) * 100}%`, height: '100%', backgroundColor: colors[i], borderRadius: '4px', transition: 'width 0.3s' }} />
          </div>
          <span style={{ width: '24px', textAlign: 'right', fontWeight: 600 }}>{c}</span>
        </div>
      ))}
    </div>
  );
};

export const ExamStatsPanel: React.FC<{ exam: any; appeals: any[] }> = ({ exam, appeals }) => {
  const stats = useMemo(() => computeExamStats(exam), [exam]);
  const ai = useMemo(() => computeAiAccuracy(exam, appeals), [exam, appeals]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      {/* Tổng quan */}
      <div className="panel-card">
        <h3 style={{ marginBottom: '14px' }}>Tổng quan</h3>
        <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
          <Card label="Học sinh đã nộp bài" value={`${stats.studentsSubmitted}/${stats.studentCount}`} hint={stats.studentCount ? `${Math.round((stats.studentsSubmitted / stats.studentCount) * 100)}% lớp` : undefined} color="var(--info-color)" />
          <Card label="Điểm trung bình" value={stats.avgTotal === null ? '—' : `${formatScore(stats.avgTotal)} / ${formatScore(stats.maxTotal)}`} hint={`${stats.gradedStudents} học sinh đã chấm đủ`} color="var(--success-color)" />
          <Card label="Số câu hỏi" value={stats.questionCount} />
        </div>
        {stats.gradedStudents > 0 && (
          <div style={{ marginTop: '18px', maxWidth: '520px' }}>
            <div style={{ fontSize: '13px', fontWeight: 600, marginBottom: '8px' }}>Phổ điểm cả kỳ thi (theo % điểm tối đa)</div>
            <Histogram counts={stats.totalHistogram} />
          </div>
        )}
      </div>

      {/* Từng câu */}
      <div className="panel-card">
        <h3 style={{ marginBottom: '14px' }}>Theo từng câu hỏi</h3>
        {stats.perQuestion.length === 0 && <div style={{ color: 'var(--text-muted)' }}>Kỳ thi chưa có câu hỏi.</div>}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(340px, 100%), 1fr))', gap: '16px' }}>
          {stats.perQuestion.map((q) => (
            <div key={q.id} style={{ padding: '14px', borderRadius: '10px', border: '1px solid var(--border-color)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap', marginBottom: '10px' }}>
                <strong>{q.name}</strong>
                <span style={{ fontSize: '13px', color: 'var(--text-muted)' }}>
                  Nộp {q.submitted} · Chấm {q.graded} · Công bố {q.published}
                </span>
              </div>
              <div style={{ fontSize: '13px', marginBottom: '10px' }}>
                Điểm trung bình: <strong style={{ color: 'var(--success-color)' }}>{q.avgScore === null ? '—' : `${formatScore(q.avgScore)} / ${formatScore(q.maxScore)}`}</strong>
              </div>
              {q.graded > 0 && <Histogram counts={q.histogram} />}
              {q.wrongSteps.some((s) => s.wrong > 0) && (
                <div style={{ marginTop: '12px' }}>
                  <div style={{ fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>Ý bị sai nhiều nhất</div>
                  {q.wrongSteps.filter((s) => s.wrong > 0).slice(0, 3).map((s) => (
                    <div key={s.stepIndex} style={{ display: 'flex', gap: '8px', alignItems: 'baseline', fontSize: '13px', marginBottom: '4px' }}>
                      <span style={{ flexShrink: 0, fontWeight: 700, color: 'var(--error-color)' }}>{Math.round((s.wrong / s.total) * 100)}%</span>
                      <span style={{ flexShrink: 0, color: 'var(--text-muted)' }}>Ý {s.stepIndex}:</span>
                      <span style={{ minWidth: 0 }}><MathRenderer math={s.latex} /></span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Độ chính xác AI */}
      <div className="panel-card">
        <h3 style={{ marginBottom: '6px' }}>Độ chính xác của AI chấm bài</h3>
        <p style={{ fontSize: '13px', color: 'var(--text-muted)', marginBottom: '14px' }}>
          So kết luận ban đầu của AI với kết quả cuối cùng sau khi giáo viên duyệt (chỉ tính {ai.reviewed} bài đã công bố hoặc đã được sửa điểm).
        </p>
        {ai.reviewed === 0 ? (
          <div style={{ color: 'var(--text-muted)', fontSize: '14px' }}>Chưa có bài nào được duyệt.</div>
        ) : (
          <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
            <Card label="Ý chấm trùng với giáo viên" value={pct(ai.agreeRate)} hint={`${ai.steps} ý được so sánh`} color="var(--success-color)" />
            <Card label="Bài giáo viên phải sửa" value={pct(ai.changedRate)} hint={`${ai.changed}/${ai.reviewed} bài`} color="var(--warning-color)" />
            <Card label="Sai lệch điểm trung bình" value={ai.mae === null ? '—' : `${formatScore(ai.mae)}đ`} hint="|điểm AI − điểm cuối| mỗi bài" />
            <Card label="AI chấm oan" value={ai.aiTooStrict} hint="ý AI chấm sai, GV sửa thành đúng" color="var(--error-color)" />
            <Card label="AI bỏ sót lỗi" value={ai.aiMissed} hint="ý AI chấm đúng, GV sửa thành sai" color="var(--error-color)" />
            <Card label="Cờ nghi barem sai" value={ai.flaggedSteps} hint={`trên ${ai.flagged} bài`} />
            <Card label="Phản ánh của học sinh" value={ai.appeals} hint={`${ai.appealsResolved} đã giải quyết`} />
          </div>
        )}
      </div>
    </div>
  );
};
