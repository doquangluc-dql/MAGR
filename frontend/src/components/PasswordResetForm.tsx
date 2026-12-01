import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { apiErrorMessage } from '../utils/apiError';

interface PasswordResetFormProps {
  // Đang đăng nhập: email cố định là email tài khoản (đổi mật khẩu); bỏ trống: tự nhập (quên mật khẩu)
  fixedEmail?: string;
  onDone: (message: string) => void;
  onCancel?: () => void;
}

/**
 * Đổi / đặt lại mật khẩu có xác minh qua email:
 * B1. Gửi mã OTP 6 số tới email đăng nhập.  B2. Nhập mã + mật khẩu mới.
 */
export const PasswordResetForm: React.FC<PasswordResetFormProps> = ({ fixedEmail, onDone, onCancel }) => {
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState(fixedEmail || '');
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [info, setInfo] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const requestCode = async () => {
    setError('');
    setLoading(true);
    try {
      const res = await axios.post('/auth/password/request-code', { email });
      setInfo(res.data?.message || 'Đã gửi mã xác minh.');
      setStep('code');
      setCooldown(60);
    } catch (err) {
      setError(apiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  const submitReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (newPassword !== confirm) {
      setError('Mật khẩu nhập lại không khớp.');
      return;
    }
    setLoading(true);
    try {
      const res = await axios.post('/auth/password/reset', { email, code, newPassword });
      onDone(res.data?.message || 'Đổi mật khẩu thành công.');
    } catch (err) {
      setError(apiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div>
      {error && (
        <div style={{ backgroundColor: 'var(--error-bg)', color: 'var(--error-color)', padding: '10px 12px', borderRadius: '6px', fontSize: '13px', marginBottom: '16px' }}>
          {error}
        </div>
      )}

      {step === 'email' ? (
        <form onSubmit={(e) => { e.preventDefault(); requestCode(); }}>
          <div className="form-group">
            <label className="form-label">Email đăng nhập</label>
            {fixedEmail ? (
              <div style={{ fontWeight: 600, wordBreak: 'break-all' }}>{fixedEmail}</div>
            ) : (
              <input type="email" className="form-input" placeholder="name@gm.uit.edu.vn" value={email} onChange={(e) => setEmail(e.target.value)} required />
            )}
            <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '6px' }}>
              Mã xác minh 6 số sẽ được gửi tới email này để xác nhận đúng là bạn.
            </div>
          </div>
          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
            <button type="submit" className="btn btn-primary" style={{ flex: 1 }} disabled={loading || !email}>
              {loading ? 'Đang gửi...' : 'Gửi mã xác minh'}
            </button>
            {onCancel && <button type="button" className="btn btn-secondary" onClick={onCancel}>Hủy</button>}
          </div>
        </form>
      ) : (
        <form onSubmit={submitReset}>
          <div style={{ fontSize: '13px', color: 'var(--success-color)', marginBottom: '16px' }}>{info}</div>
          <div className="form-group">
            <label className="form-label">Mã xác minh (6 số)</label>
            <input
              className="form-input"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="\d{6}"
              maxLength={6}
              placeholder="123456"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
              style={{ letterSpacing: '6px', fontSize: '20px', textAlign: 'center' }}
              required
            />
          </div>
          <div className="form-group">
            <label className="form-label">Mật khẩu mới (tối thiểu 8 ký tự)</label>
            <input type="password" className="form-input" autoComplete="new-password" minLength={8} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} required />
          </div>
          <div className="form-group">
            <label className="form-label">Nhập lại mật khẩu mới</label>
            <input type="password" className="form-input" autoComplete="new-password" minLength={8} value={confirm} onChange={(e) => setConfirm(e.target.value)} required />
          </div>
          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
            <button type="submit" className="btn btn-primary" style={{ flex: 1 }} disabled={loading || code.length !== 6}>
              {loading ? 'Đang xử lý...' : 'Đổi mật khẩu'}
            </button>
            {onCancel && <button type="button" className="btn btn-secondary" onClick={onCancel}>Hủy</button>}
          </div>
          <div style={{ marginTop: '14px', fontSize: '13px', textAlign: 'center', color: 'var(--text-secondary)' }}>
            Chưa nhận được mã? Kiểm tra thư mục Spam, hoặc{' '}
            {cooldown > 0 ? (
              <span style={{ color: 'var(--text-muted)' }}>gửi lại sau {cooldown}s</span>
            ) : (
              <span style={{ color: 'var(--primary-color)', cursor: 'pointer', fontWeight: 600 }} onClick={requestCode}>gửi lại mã</span>
            )}
          </div>
        </form>
      )}
    </div>
  );
};
