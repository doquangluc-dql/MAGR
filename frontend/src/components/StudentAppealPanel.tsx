import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { MathRenderer } from './MathRenderer';

interface StudentAppealPanelProps {
  examId: string;
  // Câu đang xem (đã công bố điểm); submissions[0] là bài của chính học sinh
  question: any;
}

// <select> không hiển thị được công thức: đổi LaTeX sang chữ thường dễ đọc (Δ, ∂, (a)/(b)...)
const SYMBOLS: Record<string, string> = {
  partial: '∂', Delta: 'Δ', delta: 'δ', alpha: 'α', beta: 'β', gamma: 'γ', sigma: 'σ', pi: 'π', lambda: 'λ',
  theta: 'θ', mu: 'μ', infty: '∞', sqrt: '√', cdot: '·', times: '×', leq: '≤', geq: '≥', neq: '≠', pm: '±',
  Rightarrow: '⇒', rightarrow: '→', to: '→', approx: '≈', log: 'log', ln: 'ln', sin: 'sin', cos: 'cos',
};
const plainMath = (latex: string) => {
  let text = latex
    .replace(/\$/g, '')
    .replace(/\\(left|right|displaystyle|,|;|!|quad|qquad)/g, '')
    .replace(/\\ /g, ' ')
    .replace(/\\(hat|bar|vec|tilde|overline|text|mathrm|mathbf|operatorname)\{([^{}]*)\}/g, '$2');
  // \frac lồng nhau: gỡ dần từ trong ra ngoài
  for (let i = 0; i < 5 && /\\d?frac/.test(text); i++) {
    text = text.replace(/\\d?frac\{([^{}]*)\}\{([^{}]*)\}/g, '($1)/($2)');
  }
  text = text
    .replace(/\\([a-zA-Z]+)/g, (_, name: string) => SYMBOLS[name] ?? name)
    .replace(/[{}]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > 60 ? text.slice(0, 60) + '…' : text;
};

// Học sinh phản ánh kết quả chấm của câu đang xem: chọn ý chấm, nhập tiêu đề và mô tả.
// Chỉ được hiển thị khi câu đã công bố điểm (trước đó học sinh không nhận được barem).
export const StudentAppealPanel: React.FC<StudentAppealPanelProps> = ({ examId, question }) => {
  const [myAppeals, setMyAppeals] = useState<any[]>([]);
  const [stepId, setStepId] = useState('');
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [sending, setSending] = useState(false);

  const submission = question?.submissions?.[0];
  const submissionId = submission?.id;
  const rubricSteps = [...(question?.rubricSteps || [])].sort((a: any, b: any) => a.stepIndex - b.stepIndex);
  // Phản ánh của chính câu này
  const appeals = myAppeals.filter((a) => a.submission?.id === submissionId);

  // Ý chấm (rubricStepId, '' = cả câu) đã có phản ánh đang chờ giáo viên trả lời -> không gửi thêm được
  const pendingKeys = new Set(appeals.filter((a) => a.status === 'OPEN').map((a) => a.rubricStepId || ''));
  const PENDING_NOTE = ' — đang chờ giáo viên trả lời';
  const allPending = pendingKeys.has('') && rubricSteps.every((s: any) => pendingKeys.has(s.id));

  // Ý đang chọn đã có phản ánh chờ trả lời -> tự chuyển sang ý đầu tiên còn gửi được
  const pendingSignature = [...pendingKeys].sort().join(',');
  useEffect(() => {
    if (!pendingKeys.has(stepId)) return;
    const free = ['', ...rubricSteps.map((s: any) => s.id)].find((k) => !pendingKeys.has(k));
    if (free !== undefined) setStepId(free);
  }, [pendingSignature, submissionId, stepId]);

  // Đổi sang câu khác thì làm mới form
  useEffect(() => {
    setStepId('');
    setTitle('');
    setContent('');
  }, [question?.id]);

  const loadMine = async () => {
    try {
      const res = await axios.get('/appeals/mine', { params: { examId } });
      setMyAppeals(res.data);
    } catch (err) {
      console.error('Không tải được danh sách phản ánh', err);
    }
  };

  useEffect(() => {
    loadMine();
  }, [examId]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!submissionId || !title.trim() || !content.trim()) return;
    setSending(true);
    try {
      await axios.post('/appeals', {
        submissionId,
        rubricStepId: stepId || undefined,
        title,
        content,
      });
      setTitle('');
      setContent('');
      setStepId('');
      await loadMine();
      alert('Đã gửi phản ánh tới giáo viên.');
    } catch (err: any) {
      alert('Không thể gửi phản ánh: ' + (err.response?.data?.message || err.message));
    } finally {
      setSending(false);
    }
  };

  if (!submission?.isPublished || !submission.evaluation) return null;

  return (
    <div className="panel-card" style={{ marginTop: '24px', borderLeft: '4px solid #f59e0b' }}>
      <h3 style={{ marginBottom: '16px' }}>Phản ánh kết quả chấm</h3>

      <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div>
            <div className="form-group" style={{ margin: 0 }}>
              <label className="form-label">Ý chấm cần phản ánh</label>
              <select className="form-input" value={stepId} onChange={(e) => setStepId(e.target.value)}>
                <option value="" disabled={pendingKeys.has('')}>Cả câu hỏi{pendingKeys.has('') ? PENDING_NOTE : ''}</option>
                {rubricSteps.map((s: any) => {
                    const ev = submission.evaluation?.stepEvaluations?.find((x: any) => x.rubricStepId === s.id);
                    const verdict = ev ? (ev.isMarkedIncorrect ? ' — bị chấm sai' : ' — được chấm đúng') : '';
                    return (
                      <option key={s.id} value={s.id} disabled={pendingKeys.has(s.id)}>
                        Ý {s.stepIndex} ({s.maxScore}đ): {plainMath(s.latexContent)}
                        {pendingKeys.has(s.id) ? PENDING_NOTE : verdict}
                      </option>
                    );
                  })}
              </select>
            </div>
          </div>
          <div className="form-group" style={{ margin: 0 }}>
            <label className="form-label">Tiêu đề phản ánh</label>
            <input
              className="form-input"
              maxLength={120}
              placeholder="Tiêu đề ngắn gọn cho phản ánh"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
              style={{ marginBottom: '12px' }}
            />
            <label className="form-label">Mô tả vấn đề</label>
            <textarea
              className="form-input"
              rows={4}
              maxLength={2000}
              placeholder="Mô tả vấn đề cần giải đáp"
              value={content}
              onChange={(e) => setContent(e.target.value)}
              required
              style={{ width: '100%', resize: 'vertical' }}
            />
          </div>
          <div>
            {pendingKeys.has(stepId) && !allPending && (
              <div style={{ fontSize: '13px', color: 'var(--warning-color)', marginBottom: '8px' }}>
                Ý này đã có phản ánh đang chờ giáo viên trả lời, hãy chọn ý khác.
              </div>
            )}
            {allPending && (
              <div style={{ fontSize: '13px', color: 'var(--warning-color)', marginBottom: '8px' }}>
                Tất cả các ý của câu này đều đang có phản ánh chờ giáo viên trả lời.
              </div>
            )}
            <button type="submit" className="btn btn-primary" disabled={sending || !title.trim() || !content.trim() || pendingKeys.has(stepId)}>
              {sending ? 'Đang gửi...' : 'Gửi phản ánh'}
            </button>
          </div>
        </form>

      {appeals.length > 0 && (
        <div style={{ marginTop: '24px' }}>
          <h4 style={{ marginBottom: '10px' }}>Phản ánh đã gửi</h4>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {appeals.map((a) => {
              const resolved = a.status === 'RESOLVED';
              return (
                <div key={a.id} style={{ padding: '12px', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', fontSize: '13px', marginBottom: '6px' }}>
                    <span>
                      <strong>{a.rubricStep ? `Ý ${a.rubricStep.stepIndex}` : a.stepLabel ? a.stepLabel.split(':')[0] : 'Cả câu hỏi'}</strong>
                      <span style={{ color: 'var(--text-muted)' }}> · {new Date(a.createdAt).toLocaleString('vi-VN')}</span>
                    </span>
                    <span className={`badge ${resolved ? 'badge-success' : 'badge-warning'}`}>{resolved ? 'Đã giải quyết' : 'Đang chờ giáo viên'}</span>
                  </div>
                  {a.title && <div style={{ fontWeight: 600, fontSize: '15px', marginBottom: '4px' }}>{a.title}</div>}
                  <div style={{ whiteSpace: 'pre-wrap', fontSize: '14px', color: a.title ? 'var(--text-secondary)' : undefined }}>{a.content}</div>
                  {a.teacherReply && (
                    <div style={{ marginTop: '8px', paddingTop: '8px', borderTop: '1px solid var(--border-color)', color: 'var(--primary-color)', fontSize: '14px' }}>
                      <strong>Giáo viên trả lời:</strong> <MathRenderer math={a.teacherReply} />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
