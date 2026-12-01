import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// Áp dụng giao diện sáng/tối đã lưu ngay từ đầu (kể cả trang đăng nhập), tránh nháy màu khi tải trang
try {
  if (localStorage.getItem('theme') === 'light') document.body.classList.add('light-theme');
} catch {
  /* bỏ qua khi trình duyệt chặn localStorage */
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
