// Nén ảnh bài làm trước khi upload: ảnh chụp điện thoại thường 3–10MB, upload qua 4G rất chậm.
// - Thu nhỏ cạnh dài về tối đa MAX_SIDE px (OCR/Gemini đều dùng ảnh nhỏ hơn mức này).
// - Xoay đúng chiều theo EXIF rồi lưu JPEG không còn cờ xoay -> box OCR và ảnh hiển thị luôn khớp.
// Lỗi giải mã (định dạng lạ, trình duyệt cũ) thì trả lại file gốc, không chặn việc nộp bài.

const MAX_SIDE = 2400;
const QUALITY = 0.85;

const loadBitmap = async (file: File): Promise<ImageBitmap | HTMLImageElement> => {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch {
      // một số trình duyệt không hỗ trợ tùy chọn -> dùng <img> bên dưới
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode(); // <img> hiện đại tự áp dụng xoay EXIF
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
};

export const compressImage = async (file: File): Promise<File> => {
  if (!file.type.startsWith('image/') || file.type === 'image/gif') return file;
  try {
    const source = await loadBitmap(file);
    const w = 'naturalWidth' in source ? source.naturalWidth : source.width;
    const h = 'naturalHeight' in source ? source.naturalHeight : source.height;
    const scale = Math.min(1, MAX_SIDE / Math.max(w, h));

    const canvas = document.createElement('canvas');
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    if ('close' in source) source.close();

    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', QUALITY));
    // Ảnh đã nhỏ sẵn mà nén lại còn to hơn thì giữ ảnh gốc
    if (!blob || (blob.size >= file.size && file.type === 'image/jpeg')) return file;

    const name = file.name.replace(/\.[^.]+$/, '') + '.jpg';
    return new File([blob], name, { type: 'image/jpeg', lastModified: Date.now() });
  } catch (err) {
    console.warn('Không nén được ảnh, dùng ảnh gốc', err);
    return file;
  }
};

export const formatBytes = (bytes: number) =>
  bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)}MB` : `${Math.round(bytes / 1024)}KB`;
