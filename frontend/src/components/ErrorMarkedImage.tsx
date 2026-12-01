import React from 'react';

export interface ErrorMark {
  key: string; // id duy nhất của khung
  stepKey: string; // ý chấm mà khung thuộc về (để liên kết với nhận xét)
  label: string; // nhãn hiển thị trên khung, vd "2" (= Ý 2)
  bbox: [number, number, number, number]; // [x1, y1, x2, y2] thang 0-999
}

interface ErrorMarkedImageProps {
  imageUrl: string;
  marks: ErrorMark[];
  activeStepKey?: string | null;
  onSelectStep?: (stepKey: string | null) => void;
  alt?: string;
}

/**
 * Ảnh bài làm có khoanh đỏ những chỗ sai. Mỗi khung mang số của ý chấm tương ứng;
 * bấm khung -> làm nổi bật nhận xét của ý đó (và ngược lại, chọn ý -> khung sáng lên, các khung khác mờ đi).
 */
export const ErrorMarkedImage: React.FC<ErrorMarkedImageProps> = ({ imageUrl, marks, activeStepKey, onSelectStep, alt }) => {
  const hasActive = !!activeStepKey && marks.some((m) => m.stepKey === activeStepKey);

  return (
    <div>
      <div style={{ position: 'relative', display: 'block', width: 'fit-content', maxWidth: '100%', margin: '0 auto' }}>
        <img
          src={imageUrl}
          alt={alt || 'Bài làm'}
          onClick={() => onSelectStep?.(null)}
          style={{ display: 'block', maxWidth: '100%', maxHeight: '70vh', objectFit: 'contain', borderRadius: '8px', border: '1px solid var(--border-color)' }}
        />
        {marks.map((m) => {
          const [x1, y1, x2, y2] = m.bbox;
          const active = m.stepKey === activeStepKey;
          const dimmed = hasActive && !active;
          return (
            <button
              key={m.key}
              type="button"
              aria-label={`Lỗi ở ý ${m.label}`}
              title={`Xem nhận xét ý ${m.label}`}
              onClick={(e) => {
                e.stopPropagation();
                onSelectStep?.(active ? null : m.stepKey);
              }}
              className={`error-mark ${active ? 'active' : ''} ${dimmed ? 'dimmed' : ''}`}
              style={{
                left: `${(x1 / 999) * 100}%`,
                top: `${(y1 / 999) * 100}%`,
                width: `${((x2 - x1) / 999) * 100}%`,
                height: `${((y2 - y1) / 999) * 100}%`,
              }}
            >
              <span className="error-mark-label">{m.label}</span>
            </button>
          );
        })}
      </div>
      {marks.length > 0 && (
        <div style={{ fontSize: '12px', color: 'var(--text-muted)', textAlign: 'center', marginTop: '8px' }}>
          Khung đỏ là chỗ sai, số trên khung là ý tương ứng. Bấm vào khung để xem nhận xét.
        </div>
      )}
    </div>
  );
};
