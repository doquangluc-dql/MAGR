// Lấy thông báo lỗi dễ đọc từ lỗi axios (class-validator trả message dạng mảng)
export const apiErrorMessage = (err: any, fallback = 'Có lỗi xảy ra, vui lòng thử lại.'): string => {
  const msg = err?.response?.data?.message;
  if (Array.isArray(msg)) return msg.join('. ');
  return typeof msg === 'string' && msg ? msg : fallback;
};
