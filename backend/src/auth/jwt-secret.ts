// JWT secret dùng chung cho JwtModule (ký token) và JwtStrategy (kiểm tra token).
// Repo là public nên secret mặc định ai cũng đọc được: trên production mà thiếu JWT_SECRET
// thì bất kỳ ai cũng tự ký được token giáo viên. Vì vậy production bắt buộc phải cấu hình.
const DEV_FALLBACK_SECRET = 'dev-only-insecure-secret-change-me';

export function getJwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (secret && secret.length >= 16) return secret;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('JWT_SECRET chưa được cấu hình (hoặc ngắn hơn 16 ký tự) trên production. Hãy đặt biến môi trường JWT_SECRET.');
  }
  if (!secret) console.warn('[Security] JWT_SECRET chưa được cấu hình, đang dùng secret mặc định chỉ dành cho môi trường dev.');
  return secret || DEV_FALLBACK_SECRET;
}
