import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Clock } from 'lucide-react';
import { formatDeadline, fromLocalInput, isClosingSoon, isExpired, timeLeft, toLocalInput } from '../utils/deadline';
import { apiErrorMessage } from '../utils/apiError';

// Tự cập nhật mỗi phút để dòng "còn X giờ" luôn đúng
const useMinuteTick = () => {
  const [, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 60_000);
    return () => clearInterval(id);
  }, []);
};

/** Huy hiệu hạn nộp: xanh (còn hạn), vàng (< 24 giờ), đỏ (đã hết hạn). */
export const DeadlineBadge: React.FC<{ deadline?: string | null; compact?: boolean }> = ({ deadline, compact }) => {
  useMinuteTick();
  if (!deadline) return null;
  const expired = isExpired(deadline);
  const soon = isClosingSoon(deadline);
  const color = expired ? 'var(--error-color)' : soon ? 'var(--warning-color)' : 'var(--success-color)';
  const bg = expired ? 'var(--error-bg)' : soon ? 'var(--warning-bg)' : 'var(--success-bg)';
  return (
    <span
      style={{
        display: 'inline-flex', alignItems: 'center', gap: '6px', padding: compact ? '2px 8px' : '6px 12px',
        borderRadius: '9999px', backgroundColor: bg, color, fontSize: compact ? '12px' : '13px', fontWeight: 600,
      }}
    >
      <Clock size={compact ? 12 : 14} />
      {expired ? `Đã hết hạn nộp (${formatDeadline(deadline)})` : `Hạn nộp ${formatDeadline(deadline)} · ${timeLeft(deadline)}`}
    </span>
  );
};

/** Giáo viên: xem / đặt / đổi / bỏ hạn nộp của kỳ thi. */
export const ExamDeadlineEditor: React.FC<{ exam: any; onSaved: () => void }> = ({ exam, onSaved }) => {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(toLocalInput(exam.deadline));
  const [saving, setSaving] = useState(false);

  useEffect(() => setValue(toLocalInput(exam.deadline)), [exam.id, exam.deadline]);

  const save = async (deadline: string | null) => {
    setSaving(true);
    try {
      await axios.put(`/exams/${exam.id}/deadline`, { deadline });
      setEditing(false);
      onSaved();
    } catch (err) {
      alert('Không thể lưu hạn nộp: ' + apiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  if (!editing) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginTop: '6px' }}>
        {exam.deadline ? (
          <DeadlineBadge deadline={exam.deadline} />
        ) : (
          <span style={{ fontSize: '13px', color: 'var(--text-muted)' }}>Chưa đặt hạn nộp (học sinh nộp bất cứ lúc nào)</span>
        )}
        <button className="btn btn-secondary" style={{ padding: '4px 10px', fontSize: '12px', minHeight: 'unset' }} onClick={() => setEditing(true)}>
          {exam.deadline ? 'Đổi hạn nộp' : 'Đặt hạn nộp'}
        </button>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginTop: '6px' }}>
      <input
        type="datetime-local"
        className="form-input"
        style={{ width: 'auto', padding: '6px 10px' }}
        value={value}
        onChange={(e) => setValue(e.target.value)}
      />
      <button className="btn btn-primary" style={{ padding: '6px 12px', fontSize: '13px', minHeight: 'unset' }} disabled={saving || !value} onClick={() => save(fromLocalInput(value))}>
        Lưu
      </button>
      {exam.deadline && (
        <button className="btn btn-secondary" style={{ padding: '6px 12px', fontSize: '13px', minHeight: 'unset' }} disabled={saving} onClick={() => save(null)}>
          Bỏ hạn nộp
        </button>
      )}
      <button className="btn btn-secondary" style={{ padding: '6px 12px', fontSize: '13px', minHeight: 'unset' }} onClick={() => { setEditing(false); setValue(toLocalInput(exam.deadline)); }}>
        Hủy
      </button>
    </div>
  );
};
