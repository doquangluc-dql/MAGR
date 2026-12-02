// Tiện ích cho hạn nộp bài (deadline) của kỳ thi

export const isExpired = (deadline?: string | null): boolean => !!deadline && Date.now() > new Date(deadline).getTime();

export const formatDeadline = (deadline: string): string =>
  new Date(deadline).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' });

// "còn 2 ngày 3 giờ" / "còn 45 phút"
export const timeLeft = (deadline: string): string => {
  const ms = new Date(deadline).getTime() - Date.now();
  if (ms <= 0) return 'đã hết hạn';
  const minutes = Math.floor(ms / 60000);
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  if (days > 0) return `còn ${days} ngày${hours ? ` ${hours} giờ` : ''}`;
  if (hours > 0) return `còn ${hours} giờ${mins ? ` ${mins} phút` : ''}`;
  return `còn ${Math.max(1, mins)} phút`;
};

// Sắp hết hạn (< 24 giờ) -> tô màu cảnh báo
export const isClosingSoon = (deadline?: string | null): boolean =>
  !!deadline && !isExpired(deadline) && new Date(deadline).getTime() - Date.now() < 24 * 3600 * 1000;

// Chuyển qua lại với giá trị của <input type="datetime-local"> (giờ địa phương, không có múi giờ)
export const toLocalInput = (iso?: string | null): string => {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

export const fromLocalInput = (value: string): string | null => (value ? new Date(value).toISOString() : null);
