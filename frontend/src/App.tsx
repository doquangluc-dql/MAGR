import React, { useState, useEffect, useRef } from 'react';
import axios from 'axios';
import {
  Home,
  BookOpen,
  FileCheck,
  LogOut,
  ChevronLeft,
  User,
  Plus,
  PlusCircle,
  FolderPlus,
  CheckCircle,
  AlertTriangle,
  Upload,
  Eye,
  Trash,
  UserPlus,
  ArrowRight,
  TrendingUp,
  FileText,
  HelpCircle,
  Settings,
  Sun,
  Moon,
  Menu,
  X,
  Camera,
  ImagePlus,
  ChevronDown,
  Check,
  KeyRound
} from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { MathRenderer } from './components/MathRenderer';
import { ImageViewerWithBbox } from './components/ImageViewerWithBbox';
import { QuestionStudentTable } from './components/QuestionStudentTable';
import { TranscriptPanel, getValidTranscript } from './components/TranscriptPanel';
import { ErrorMarkedImage, ErrorMark } from './components/ErrorMarkedImage';
import { ErrorFocus } from './components/ErrorFocus';
import { DeadlineBadge, ExamDeadlineEditor } from './components/ExamDeadline';
import { isExpired, fromLocalInput } from './utils/deadline';
import { ExamStatsPanel } from './components/ExamStatsPanel';
import { buildGradeCsv, downloadText } from './utils/examStats';
import { TeacherAppealsPanel } from './components/TeacherAppealsPanel';
import { StudentAppealPanel } from './components/StudentAppealPanel';
import { formatScore, isEvaluationError, getEvaluationErrorMessage, needsGrading, questionMaxScore, hasRubricIssue, getGradingState } from './utils/submissionStatus';
import { compressImage, formatBytes } from './utils/imageCompress';
import { apiErrorMessage } from './utils/apiError';
import { PasswordResetForm } from './components/PasswordResetForm';

// Configure Axios defaults
// Cấu hình URL gọi tới Backend (Render hoặc Localhost)
axios.defaults.baseURL = import.meta.env.VITE_API_URL || `http://${window.location.hostname}:3000`;

const DashboardContent: React.FC = () => {
  const { user, logout } = useAuth();
  // Máy tính: thu gọn = ẩn hẳn thanh bên trái (mở lại bằng nút ☰); nhớ lựa chọn khi tải lại trang
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('sidebarCollapsed') === '1';
    } catch {
      return false;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem('sidebarCollapsed', sidebarCollapsed ? '1' : '0');
    } catch {
      /* bỏ qua khi trình duyệt chặn localStorage */
    }
  }, [sidebarCollapsed]);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [examMenuOpen, setExamMenuOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<string>(
    window.location.hash ? window.location.hash.replace('#', '') : 'home'
  );
  
  // Ghi nhớ giao diện sáng/tối giữa các lần tải trang
  const [isDarkMode, setIsDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('theme') !== 'light';
    } catch {
      return true;
    }
  });
  useEffect(() => {
    document.body.classList.toggle('light-theme', !isDarkMode);
    try {
      localStorage.setItem('theme', isDarkMode ? 'dark' : 'light');
    } catch {
      /* bỏ qua khi trình duyệt chặn localStorage */
    }
  }, [isDarkMode]);
  const [showSettings, setShowSettings] = useState(false);
  const [showChangePassword, setShowChangePassword] = useState(false);

  const toggleTheme = () => setIsDarkMode((d) => !d);

  const handleLogout = () => {
    if (window.confirm('Bạn có chắc chắn muốn đăng xuất không?')) {
      logout();
    }
  };

  const isTeacher = user?.role === 'TEACHER';
  const userControls = (
    <div className="user-controls">
      <div className="user-chip" title={user?.email}>
        <span className="user-name">{user?.name}</span>
        <span className={`role-badge ${isTeacher ? 'role-teacher' : 'role-student'}`}>{isTeacher ? 'Giáo viên' : 'Sinh viên'}</span>
      </div>
      <button className="btn-icon" onClick={toggleTheme} title="Giao diện Sáng/Tối" aria-label="Giao diện Sáng/Tối">
        {isDarkMode ? <Sun size={18} /> : <Moon size={18} />}
      </button>
      <button className="btn-icon btn-logout" onClick={handleLogout} title="Đăng xuất" aria-label="Đăng xuất">
        <LogOut size={18} />
      </button>
    </div>
  );

  // Điện thoại: chọn mục trong menu trượt xong thì tự đóng menu
  useEffect(() => {
    setMobileNavOpen(false);
  }, [activeTab]);

  useEffect(() => {
    const currentHash = window.location.hash.replace('#', '');
    if (currentHash !== activeTab) {
      if (!currentHash) {
        window.history.replaceState(null, '', `#${activeTab}`);
      } else {
        window.history.pushState(null, '', `#${activeTab}`);
      }
    }
  }, [activeTab]);

  useEffect(() => {
    const handlePopState = () => {
      const hash = window.location.hash.replace('#', '');
      setActiveTab(hash || 'home');
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Data State
  const [exams, setExams] = useState<any[]>([]);
  const [selectedExam, setSelectedExam] = useState<any>(null);
  const [submissions, setSubmissions] = useState<any[]>([]);
  const [selectedSubmission, setSelectedSubmission] = useState<any>(null);

  // Form States
  const [newExamTitle, setNewExamTitle] = useState('');
  const [newExamDeadline, setNewExamDeadline] = useState('');
  const [newQuestionName, setNewQuestionName] = useState('');
  const [newQuestionContent, setNewQuestionContent] = useState('');
  const [rubricSteps, setRubricSteps] = useState<Array<{ stepIndex: number; latexContent: string; maxScore: number }>>([
    { stepIndex: 1, latexContent: '', maxScore: 0.25 }
  ]);
  const [enrollStudentEmail, setEnrollStudentEmail] = useState('');
  const [enrollStudentName, setEnrollStudentName] = useState('');
  const [enrollMode, setEnrollMode] = useState<'existing' | 'new'>('existing');
  const [enrollErrorMessage, setEnrollErrorMessage] = useState('');
  const [studentsList, setStudentsList] = useState<any[]>([]);

  // Student Upload States
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadProgress, setUploadProgress] = useState('');
  const [isUploading, setIsUploading] = useState(false);
  // Ảnh xem trước để học sinh kiểm tra ảnh chụp trước khi nộp
  const [filePreviewUrl, setFilePreviewUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!selectedFile) {
      setFilePreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(selectedFile);
    setFilePreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [selectedFile]);

  // Grading Override States
  const [overrideTotalScore, setOverrideTotalScore] = useState<number>(0);
  const [overrideSteps, setOverrideSteps] = useState<Array<{ stepEvaluationId: string; isMarkedIncorrect: boolean; teacherFeedback: string; errorMarks?: any[] }>>([]);

  // UI Control States
  const [showCreateExamForm, setShowCreateExamForm] = useState(false);
  const [examSubTab, setExamSubTab] = useState<'questions' | 'students' | 'appeals' | 'stats'>('questions');
  const [showAddQuestionForm, setShowAddQuestionForm] = useState(false);
  const [showEnrollStudentForm, setShowEnrollStudentForm] = useState(false);
  const [isEditingExam, setIsEditingExam] = useState(false);
  const [editExamTitle, setEditExamTitle] = useState('');
  const [selectedQuestionForSubmissions, setSelectedQuestionForSubmissions] = useState<any>(null);
  const [editingQuestion, setEditingQuestion] = useState<any>(null);
  const [selectedQuestionForStudent, setSelectedQuestionForStudent] = useState<any>(null);

  const [examAppeals, setExamAppeals] = useState<any[]>([]);
  const [selectedForGrading, setSelectedForGrading] = useState<Set<string>>(new Set());
  const [hoveredBoxId, setHoveredBoxId] = useState<string | null>(null);
  const [checkingRubric, setCheckingRubric] = useState(false);
  // Trang đang xem (đọc được trong callback/timer mà không bị giá trị cũ của closure)
  const viewRef = useRef<{ tab: string; subId: string | null }>({ tab: activeTab, subId: null });
  // Tăng mỗi lần đổi trang: tác vụ async bắt đầu ở trang cũ sẽ không tự chuyển trang nữa
  const navSeq = useRef(0);
  useEffect(() => {
    navSeq.current += 1;
  }, [activeTab]);
  useEffect(() => {
    viewRef.current = { tab: activeTab, subId: selectedSubmission?.id ?? null };
  }, [activeTab, selectedSubmission]);
  // Học sinh: ý đang được chọn để liên kết khung đỏ trên ảnh <-> nhận xét
  const [activeErrorStep, setActiveErrorStep] = useState<string | null>(null);
  const selectErrorStep = (stepId: string | null) => {
    setActiveErrorStep(stepId);
    if (stepId) {
      setTimeout(() => document.getElementById(`step-${stepId}`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 50);
    }
  };
  // Khung đỏ của các ý bị chấm sai (chỉ có khi đã công bố điểm)
  const buildErrorMarks = (evaluation: any, rubricSteps: any[]): ErrorMark[] =>
    (evaluation?.stepEvaluations || [])
      .filter((st: any) => st.isMarkedIncorrect && Array.isArray(st.errorMarks))
      .flatMap((st: any) => {
        const idx = rubricSteps?.find((r: any) => r.id === st.rubricStepId)?.stepIndex;
        return st.errorMarks
          .filter((m: any) => Array.isArray(m.bbox) && m.bbox.length === 4)
          .map((m: any, i: number) => ({ key: `${st.id}-${i}`, stepKey: st.id, label: String(idx ?? '!'), bbox: m.bbox }));
      });
  const [rubricReview, setRubricReview] = useState<{ issues: { step_index: number; message: string }[]; resolve: (save: boolean) => void } | null>(null);

  const getSubmissionStatusInfo = (sub: any) => {
    if (!sub || sub.status === 'NOT_SUBMITTED') {
      return {
        label: 'Chưa nộp',
        className: 'badge badge-error'
      };
    }
    if (sub.status === 'GRADED' || (sub.isPublished && sub.evaluation)) {
      return {
        label: 'Đã chấm',
        className: 'badge badge-success'
      };
    }
    if (sub.status === 'LATE') {
      return {
        label: 'Đã nộp muộn',
        className: 'badge badge-warning'
      };
    }
    // GRADING là trạng thái nội bộ phía giáo viên; học sinh vẫn chỉ thấy "Đã nộp"
    if (sub.status === 'SUBMITTED' || sub.status === 'GRADING') {
      return {
        label: 'Đã nộp',
        className: 'badge badge-info'
      };
    }
    return {
      label: 'Chưa nộp',
      className: 'badge badge-error'
    };
  };

  // Fetch initial dashboard info
  const fetchExams = async () => {
    try {
      const res = await axios.get('/exams');
      setExams(res.data);
      return res.data;
    } catch (err) {
      console.error('Failed to fetch exams', err);
      return [];
    }
  };

  useEffect(() => {
    const initData = async () => {
      const loadedExams = await fetchExams();
      if (loadedExams && loadedExams.length > 0) {
        const currentHash = window.location.hash ? window.location.hash.replace('#', '') : activeTab;
        const savedExamId = localStorage.getItem('selectedExamId');
        const matched = savedExamId ? loadedExams.find((e: any) => e.id === savedExamId) : null;
        
        if (currentHash === 'student-exams' || currentHash === 'exams') {
          const targetId = matched ? matched.id : loadedExams[0].id;
          handleSelectExam(targetId, undefined, true);
        } else if (user?.role === 'TEACHER' && matched && (currentHash === 'grading' || currentHash === 'question-grading')) {
          restoreGradingView(matched.id, currentHash);
        } else if (matched) {
          handleSelectExam(matched.id, undefined, false);
        }
      }
    };

    initData();
    if (user?.role === 'TEACHER') {
      // Mock/fetch student list for enrollment
      setStudentsList([
        { id: 'student-uuid-1', name: 'Nguyễn Văn A', email: 'studentA@gmail.com' },
        { id: 'student-uuid-2', name: 'Trần Thị B', email: 'studentB@gmail.com' }
      ]);
    }
  }, [user]);

  // Actions
  const handleCreateExam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newExamTitle) return;
    try {
      const res = await axios.post('/exams', { title: newExamTitle, ...(newExamDeadline && { deadline: fromLocalInput(newExamDeadline) }) });
      setNewExamTitle('');
      setNewExamDeadline('');
      await fetchExams();
      // Mở luôn kỳ thi vừa tạo, thay vì đứng yên ở form (trước đây trông như không tạo được)
      if (res.data?.id) {
        await handleSelectExam(res.data.id);
      }
    } catch (err: any) {
      const status = err.response?.status;
      const detail = err.response?.data?.message || err.message;
      alert(`Không thể tạo kỳ thi${status ? ` (HTTP ${status})` : ''}: ${detail}`);
    }
  };

  const handleSelectExam = async (examId: string, keepSelectedQuestionId?: string, overrideTab: boolean = true) => {
    try {
      const res = await axios.get(`/exams/${examId}`);
      const examData = res.data;
      setSelectedExam(examData);
      localStorage.setItem('selectedExamId', examId);
      setEditExamTitle(examData.title);
      setIsEditingExam(false);
      setExamSubTab('questions');
      setShowAddQuestionForm(false);
      setShowEnrollStudentForm(false);
      setSelectedQuestionForSubmissions(null);
      setEditingQuestion(null);
      if (user?.role === 'TEACHER') {
        loadExamAppeals(examId);
      }

      if (keepSelectedQuestionId) {
        const foundQ = examData.questions?.find((x: any) => x.id === keepSelectedQuestionId);
        setSelectedQuestionForStudent(foundQ || null);
      } else {
        setSelectedQuestionForStudent(null);
      }

      if (overrideTab) {
        if (user?.role === 'TEACHER') {
          setActiveTab('exams');
        } else {
          setActiveTab('student-exams');
        }
      }
      return examData;
    } catch (err) {
      console.error('Cannot load exam details', err);
      alert('Không thể tải chi tiết kỳ thi');
      return null;
    }
  };

  // Tải lại trang khi đang ở #question-grading / #grading: mở lại đúng câu hỏi và bài làm đang xem
  const restoreGradingView = async (examId: string, hash: string) => {
    const examData = await handleSelectExam(examId, undefined, false);
    const questionId = localStorage.getItem('gradingQuestionId');
    const q = examData?.questions?.find((x: any) => x.id === questionId);
    if (!q) {
      setActiveTab('exams');
      return;
    }
    try {
      const res = await axios.get(`/submissions/question/${q.id}`);
      setSelectedQuestionForSubmissions(q);
      setSubmissions(res.data);
      const sub = hash === 'grading' ? res.data.find((s: any) => s.id === localStorage.getItem('gradingSubmissionId')) : null;
      if (sub) {
        await handleSelectSubmissionForGrading(sub);
      } else {
        setActiveTab('question-grading');
      }
    } catch (err) {
      console.error('Không khôi phục được trang chấm bài', err);
      setActiveTab('exams');
    }
  };

  const handleUpdateExam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedExam || !editExamTitle) return;
    try {
      await axios.put(`/exams/${selectedExam.id}`, { title: editExamTitle });
      alert('Đã cập nhật tên kỳ thi thành công');
      setIsEditingExam(false);
      const res = await axios.get(`/exams/${selectedExam.id}`);
      setSelectedExam(res.data);
      fetchExams();
    } catch (err) {
      alert('Không thể cập nhật tên kỳ thi');
    }
  };

  const handleDeleteExam = async () => {
    if (!selectedExam) return;
    const ok = window.confirm('Bạn có chắc chắn muốn xóa kỳ thi này không? Toàn bộ câu hỏi, bài làm và kết quả chấm điểm liên quan sẽ bị xóa vĩnh viễn.');
    if (!ok) return;
    try {
      await axios.delete(`/exams/${selectedExam.id}`);
      alert('Đã xóa kỳ thi thành công');
      setSelectedExam(null);
      fetchExams();
      setActiveTab('home');
    } catch (err) {
      alert('Không thể xóa kỳ thi');
    }
  };

  const handleEnrollStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedExam || !enrollStudentEmail) return;
    if (enrollMode === 'new' && !enrollStudentName.trim()) {
      setEnrollErrorMessage('Vui lòng nhập họ và tên học sinh.');
      return;
    }
    setEnrollErrorMessage('');
    try {
      await axios.post(`/exams/${selectedExam.id}/students`, {
        email: enrollStudentEmail.trim(),
        name: enrollMode === 'new' ? enrollStudentName.trim() : undefined,
        isNewAccount: enrollMode === 'new'
      });
      alert(enrollMode === 'new' ? 'Đã tạo tài khoản và thêm học sinh vào kỳ thi thành công!' : 'Đã thêm học sinh vào kỳ thi thành công!');
      handleSelectExam(selectedExam.id);
      setEnrollStudentEmail('');
      setEnrollStudentName('');
      setEnrollErrorMessage('');
    } catch (err: any) {
      console.error(err);
      const serverMsg = err.response?.data?.message;
      const displayMsg = Array.isArray(serverMsg) ? serverMsg.join(', ') : serverMsg;
      const errorText = displayMsg || (enrollMode === 'new'
        ? 'Lỗi khi tạo tài khoản học sinh. Vui lòng kiểm tra lại.'
        : 'Lỗi thêm học sinh. Hãy kiểm tra xem email học sinh có chính xác không.');
      setEnrollErrorMessage(errorText);
    }
  };

  const handleFileUploadCSV = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const text = event.target?.result as string;
        const rows = text.split('\n').map(row => row.trim()).filter(row => row);
        const students = [];
        
        // Skip header if exists
        let startIdx = 0;
        if (rows[0].toLowerCase().includes('mssv')) startIdx = 1;
        
        for (let i = startIdx; i < rows.length; i++) {
          const parts = rows[i].split(',');
          if (parts.length >= 2) {
            students.push({ mssv: parts[0].trim(), name: parts[1].trim() });
          }
        }
        
        if (students.length === 0) {
          alert('Không tìm thấy dữ liệu hợp lệ trong file CSV. Định dạng cần thiết: mssv,name');
          return;
        }
        
        const res = await axios.post(`/exams/${selectedExam.id}/students/import`, { students });
        alert(`Thành công! Đã xử lý ${res.data.totalProcessed} sinh viên. Thêm mới ${res.data.addedCount} sinh viên vào kỳ thi.`);
        handleSelectExam(selectedExam.id);
      } catch (err) {
        console.error(err);
        alert('Lỗi khi tải file CSV. Vui lòng kiểm tra lại định dạng.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleRemoveStudentFromExam = async (studentId: string) => {
    if (!window.confirm('Bạn có chắc chắn muốn xóa học sinh này khỏi kỳ thi?')) return;
    try {
      await axios.delete(`/exams/${selectedExam.id}/students/${studentId}`);
      alert('Đã xóa học sinh khỏi kỳ thi');
      handleSelectExam(selectedExam.id);
    } catch (err) {
      alert('Lỗi khi xóa học sinh');
    }
  };

  const handleAddRubricStep = () => {
    setRubricSteps([
      ...rubricSteps,
      { stepIndex: rubricSteps.length + 1, latexContent: '', maxScore: 0.25 }
    ]);
  };

  const handleRemoveRubricStep = (index: number) => {
    const updated = rubricSteps.filter((_, i) => i !== index).map((step, i) => ({
      ...step,
      stepIndex: i + 1
    }));
    setRubricSteps(updated);
  };

  /**
   * Soát barem bằng AI trước khi lưu. Có nghi vấn -> hiện hộp thoại để giáo viên chọn sửa hoặc vẫn lưu.
   * Dịch vụ soát lỗi / chưa cấu hình thì không chặn việc lưu.
   */
  const reviewRubricBeforeSave = async (content: string, steps: any[]): Promise<boolean> => {
    setCheckingRubric(true);
    try {
      const res = await axios.post('/questions/check-rubric', {
        content,
        rubricSteps: steps.map((s: any) => ({ stepIndex: s.stepIndex, latexContent: s.latexContent, maxScore: Number(s.maxScore) })),
      });
      const issues = res.data?.issues || [];
      if (issues.length === 0) return true;
      return await new Promise<boolean>((resolve) => setRubricReview({ issues, resolve }));
    } catch (err) {
      console.warn('Không soát được barem, vẫn cho lưu', err);
      return true;
    } finally {
      setCheckingRubric(false);
    }
  };

  const handleCreateQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedExam || !newQuestionContent) return;
    if (!(await reviewRubricBeforeSave(newQuestionContent, rubricSteps))) return;
    try {
      await axios.post('/questions', {
        examId: selectedExam.id,
        name: newQuestionName || 'Câu hỏi',
        content: newQuestionContent,
        rubricSteps: rubricSteps
      });
      setNewQuestionName('');
      setNewQuestionContent('');
      setRubricSteps([{ stepIndex: 1, latexContent: '', maxScore: 0.25 }]);
      alert('Đã tạo câu hỏi và barem chấm thành công');
      await handleSelectExam(selectedExam.id);
      setActiveTab('exams');
    } catch (err) {
      alert('Không thể tạo câu hỏi');
    }
  };

  const loadExamAppeals = async (examId: string) => {
    try {
      const res = await axios.get(`/appeals/exam/${examId}`);
      setExamAppeals(res.data);
    } catch (err) {
      console.error('Không tải được phản ánh của kỳ thi', err);
      setExamAppeals([]);
    }
  };

  // Tải lại dữ liệu kỳ thi + bài nộp của câu đang chọn mà không reset giao diện
  const refreshTeacherExamData = async () => {
    if (!selectedExam) return;
    try {
      const res = await axios.get(`/exams/${selectedExam.id}`);
      setSelectedExam(res.data);
      if (selectedQuestionForSubmissions) {
        const subsRes = await axios.get(`/submissions/question/${selectedQuestionForSubmissions.id}`);
        setSubmissions(subsRes.data);
      }
    } catch (err) {
      console.error('Không thể làm mới dữ liệu kỳ thi', err);
    }
  };

  // Trang chấm bài của một câu hỏi: gửi AI chấm các bài giáo viên đã tích chọn
  const handleGradeSelected = async () => {
    const chosen = submissions.filter((s: any) => selectedForGrading.has(s.id));
    if (chosen.length === 0) return;
    const regrade = chosen.filter((s: any) => s.evaluation && !isEvaluationError(s.evaluation)).length;
    const republish = chosen.filter((s: any) => s.isPublished).length;
    const msg = `Gửi AI chấm ${chosen.length} bài đã chọn?` +
      (regrade > 0 ? `\n\nLưu ý: ${regrade} bài đã có điểm sẽ bị chấm lại và ghi đè kết quả cũ (kể cả điểm giáo viên đã sửa).` : '') +
      (republish > 0 ? `\n${republish} bài đã công bố sẽ chuyển về "Chưa công bố" cho tới khi bạn công bố lại.` : '');
    if (!window.confirm(msg)) return;

    try {
      await axios.post('/submissions/trigger-grading', { submissionIds: chosen.map((s: any) => s.id) });
      setSelectedForGrading(new Set());
      await refreshTeacherExamData();
      setTimeout(refreshTeacherExamData, 10000);
      setTimeout(refreshTeacherExamData, 30000);
    } catch (err: any) {
      alert('Lỗi kích hoạt chấm điểm: ' + (err.response?.data?.message || err.message));
    }
  };

  // Công bố hàng loạt các bài đã chọn (bỏ qua bài chưa chấm / đang chấm / chấm lỗi)
  const handlePublishSelected = async () => {
    const chosen = submissions.filter((s: any) => selectedForGrading.has(s.id));
    if (chosen.length === 0) return;
    const ready = chosen.filter((s: any) => getGradingState(s) === 'graded' && !s.isPublished);
    const flagged = ready.filter(hasRubricIssue).length;
    if (ready.length === 0) {
      alert('Không có bài nào trong số đã chọn đủ điều kiện công bố (cần đã chấm xong, chưa công bố, không lỗi).');
      return;
    }
    const msg = `Công bố điểm ${ready.length} bài cho học sinh?` +
      (chosen.length > ready.length ? `\n(${chosen.length - ready.length} bài chưa chấm xong / chấm lỗi / đã công bố sẽ được bỏ qua)` : '') +
      (flagged > 0 ? `\n\n⚠ ${flagged} bài có ý "Cần xem" (AI nghi barem sai hoặc học sinh giải cách khác). Nên kiểm tra trước khi công bố.` : '');
    if (!window.confirm(msg)) return;
    try {
      const res = await axios.post('/evaluations/publish-batch', { submissionIds: ready.map((s: any) => s.id) });
      setSelectedForGrading(new Set());
      await refreshTeacherExamData();
      alert(`Đã công bố ${res.data.published} bài.`);
    } catch (err: any) {
      alert('Không thể công bố: ' + apiErrorMessage(err));
    }
  };

  // Xuất bảng điểm cả kỳ thi ra CSV (mở được bằng Excel)
  const handleExportGrades = async () => {
    if (!selectedExam) return;
    try {
      const res = await axios.get(`/exams/${selectedExam.id}`); // dữ liệu mới nhất
      const safe = (res.data.title || 'ky-thi').replace(/[\\/:*?"<>|]+/g, '-').trim();
      downloadText(`Bang-diem-${safe}.csv`, buildGradeCsv(res.data));
    } catch (err: any) {
      alert('Không thể xuất bảng điểm: ' + apiErrorMessage(err));
    }
  };

  // Từ một phản ánh, mở trang chấm chi tiết của bài nộp tương ứng
  const handleOpenAppealSubmission = async (questionId: string, submissionId: string) => {
    try {
      const res = await axios.get(`/submissions/question/${questionId}`);
      const q = selectedExam?.questions?.find((x: any) => x.id === questionId);
      setSelectedQuestionForSubmissions(q || null);
      setSubmissions(res.data);
      const sub = res.data.find((s: any) => s.id === submissionId);
      if (sub) handleSelectSubmissionForGrading(sub);
    } catch (err) {
      alert('Không thể mở bài nộp');
    }
  };

  // Lấy lại trạng thái chép bài của bài đang mở (giữ nguyên phần đánh giá đã tải)
  const reloadSelectedTranscript = async (): Promise<string | null> => {
    if (!selectedSubmission) return null;
    const res = await axios.get(`/submissions/question/${selectedSubmission.questionId}`);
    const fresh = res.data.find((s: any) => s.id === selectedSubmission.id);
    if (!fresh) return null;
    setSelectedSubmission((prev: any) =>
      prev && prev.id === fresh.id
        ? { ...prev, transcript: fresh.transcript, transcriptStatus: fresh.transcriptStatus, ocrBboxes: fresh.ocrBboxes, ocrStatus: fresh.ocrStatus }
        : prev,
    );
    return fresh.transcriptStatus;
  };

  const handleRetranscribe = async () => {
    if (!selectedSubmission) return;
    try {
      await axios.post(`/submissions/${selectedSubmission.id}/transcribe`);
      setSelectedSubmission((prev: any) => ({ ...prev, transcriptStatus: 'PROCESSING' }));
      // Hỏi lại mỗi 3 giây cho tới khi chép xong (tối đa ~3 phút, có thể phải chờ GPU OCR)
      for (let i = 0; i < 60; i++) {
        await new Promise((r) => setTimeout(r, 3000));
        const status = await reloadSelectedTranscript();
        if (status !== 'PROCESSING') break;
      }
    } catch (err: any) {
      alert('Không thể chép bài: ' + (err.response?.data?.message || err.message));
    }
  };

  const handleLoadSubmissions = async (questionId: string) => {
    const q = selectedExam?.questions?.find((x: any) => x.id === questionId);
    setSelectedQuestionForSubmissions(q);
    try {
      const res = await axios.get(`/submissions/question/${questionId}`);
      setSubmissions(res.data);
      setSelectedForGrading(new Set());
      localStorage.setItem('gradingQuestionId', questionId);
      setActiveTab('question-grading');
    } catch (err) {
      alert('Không thể tải danh sách bài nộp');
    }
  };

  const handleUpdateQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingQuestion || !selectedExam) return;
    if (!(await reviewRubricBeforeSave(editingQuestion.content, editingQuestion.rubricSteps || []))) return;
    try {
      await axios.put(`/questions/${editingQuestion.id}`, {
        examId: selectedExam.id,
        name: editingQuestion.name || 'Câu hỏi',
        content: editingQuestion.content,
        rubricSteps: editingQuestion.rubricSteps
      });
      alert('Đã cập nhật câu hỏi thành công');
      setEditingQuestion(null);
      await handleSelectExam(selectedExam.id);
      setActiveTab('exams');
    } catch (err) {
      alert('Không thể cập nhật câu hỏi. Vui lòng thử lại.');
    }
  };

  const handleDeleteQuestion = async (questionId: string) => {
    const ok = window.confirm('Bạn có chắc chắn muốn xóa câu hỏi này? Toàn bộ barem, bài làm học sinh và điểm số liên quan sẽ bị xóa vĩnh viễn.');
    if (!ok) return;
    try {
      await axios.delete(`/questions/${questionId}`);
      alert('Đã xóa câu hỏi thành công');
      if (selectedQuestionForSubmissions && selectedQuestionForSubmissions.id === questionId) {
        setSelectedQuestionForSubmissions(null);
        setSubmissions([]);
      }
      handleSelectExam(selectedExam.id);
    } catch (err) {
      alert('Không thể xóa câu hỏi. Vui lòng thử lại.');
    }
  };

  const handleSelectSubmissionForGrading = async (sub: any, navigate = true) => {
    const seq = navSeq.current;
    if (navigate) {
      localStorage.setItem('gradingSubmissionId', sub.id);
      localStorage.setItem('gradingQuestionId', sub.questionId);
    }
    // Người dùng đã sang trang khác trong lúc chờ API -> không kéo họ quay lại
    const stale = () =>
      navigate ? navSeq.current !== seq : !(viewRef.current.tab === 'grading' && viewRef.current.subId === sub.id);
    try {
      const res = await axios.get(`/evaluations/submission/${sub.id}`);
      if (stale()) return;
      const evalData = res.data;
      setSelectedSubmission({ ...sub, evaluation: evalData });

      if (evalData) {
        setOverrideTotalScore(evalData.totalScore);
        setOverrideSteps(
          evalData.stepEvaluations.map((step: any) => ({
            stepEvaluationId: step.id,
            isMarkedIncorrect: step.isMarkedIncorrect,
            teacherFeedback: step.teacherFeedback || '',
            errorMarks: Array.isArray(step.errorMarks) ? step.errorMarks : []
          }))
        );
      } else {
        setOverrideTotalScore(0);
        setOverrideSteps([]);
      }
      if (navigate) setActiveTab('grading');
    } catch (err) {
      if (stale()) return;
      // If no evaluation exists yet, we can still load submission metadata
      setSelectedSubmission({ ...sub, evaluation: null });
      setOverrideTotalScore(0);
      setOverrideSteps([]);
      if (navigate) setActiveTab('grading');
    }
  };

  const handleTriggerAiGrading = async (submissionId: string) => {
    if (
      selectedSubmission?.id === submissionId &&
      selectedSubmission.isPublished &&
      !window.confirm('Bài này đã công bố điểm. Chấm lại sẽ ghi đè kết quả cũ và chuyển bài về "Chưa công bố" cho tới khi bạn công bố lại. Tiếp tục?')
    ) {
      return;
    }
    try {
      await axios.post('/submissions/trigger-grading', { submissionIds: [submissionId] });
      alert('Đã gửi yêu cầu AI chấm bài! Hệ thống đang xử lý và sẽ tự động cập nhật kết quả trong giây lát.');

      const questionId = selectedQuestionForSubmissions?.id;
      const refreshSubmission = async () => {
        try {
          if (questionId) {
            const subsRes = await axios.get(`/submissions/question/${questionId}`);
            // Chỉ cập nhật khi người dùng vẫn đang ở đúng câu hỏi / đúng bài; không chuyển trang
            if (localStorage.getItem('gradingQuestionId') === questionId) setSubmissions(subsRes.data);
            const found = subsRes.data.find((s: any) => s.id === submissionId);
            if (found) {
              handleSelectSubmissionForGrading(found, false);
            }
          }
        } catch (e) {
          console.error('Lỗi khi làm mới bài nộp:', e);
        }
      };

      // Refresh ngay để hiện "Đang chờ chấm", rồi refresh lại sau 3 giây và 7 giây
      refreshSubmission();
      setTimeout(refreshSubmission, 3000);
      setTimeout(refreshSubmission, 7000);
    } catch (err: any) {
      alert('Lỗi kích hoạt chấm điểm: ' + (err.response?.data?.message || err.message));
    }
  };

  const handleSaveOverride = async () => {
    if (!selectedSubmission?.evaluation) return;
    try {
      await axios.put(`/evaluations/${selectedSubmission.evaluation.id}/override`, {
        totalScore: overrideTotalScore,
        steps: overrideSteps
      });
      alert('Ghi đè kết quả thành công');
      handleSelectSubmissionForGrading(selectedSubmission);
    } catch (err) {
      alert('Lỗi ghi đè kết quả');
    }
  };

  const handlePublishEvaluation = async (submissionId: string) => {
    try {
      await axios.post(`/evaluations/submission/${submissionId}/publish`);
      alert('Đã công bố điểm số tới học sinh');
      handleSelectSubmissionForGrading(selectedSubmission);
    } catch (err) {
      alert('Không thể công bố kết quả. Kiểm tra xem đã chấm điểm chưa.');
    }
  };

  // Student Actions
  const handleStudentUpload = async (questionId: string) => {
    if (!selectedFile) {
      alert('Vui lòng chọn một file ảnh');
      return;
    }
    setIsUploading(true);
    setUploadProgress('Đang nén ảnh...');
    try {
      // 0. Nén + xoay đúng chiều ảnh chụp điện thoại để upload nhanh hơn
      const file = await compressImage(selectedFile);

      // 1. Get Presigned S3 URL from Backend
      setUploadProgress('Đang chuẩn bị upload...');
      const res = await axios.post('/submissions/presigned-url', {
        questionId,
        contentType: file.type
      });

      const { presignedUrl, imageUrl } = res.data;
      setUploadProgress(`Đang tải ảnh lên (${formatBytes(file.size)})...`);

      // 2. Upload file directly to S3/MinIO using native fetch (prevents JWT auth header leak)
      const uploadResponse = await fetch(presignedUrl, {
        method: 'PUT',
        body: file,
        headers: {
          'Content-Type': file.type
        }
      });

      if (!uploadResponse.ok) {
        throw new Error(`Failed to upload to S3: ${uploadResponse.statusText}`);
      }

      setUploadProgress('Đang xác nhận bài làm...');

      // 3. Confirm submission in backend
      await axios.post('/submissions', {
        questionId,
        imageUrl
      });

      setUploadProgress('Nộp bài thành công!');
      setSelectedFile(null);
      if (selectedExam) {
        await handleSelectExam(selectedExam.id, questionId, false);
      }
    } catch (err) {
      console.error(err);
      setUploadProgress('Lỗi trong quá trình nộp bài, vui lòng thử lại');
    } finally {
      setIsUploading(false);
    }
  };

  const handleDeleteSubmission = async (submissionId: string) => {
    if (!window.confirm('Bạn có chắc chắn muốn gỡ bài làm này? Hành động này sẽ xóa file ảnh và toàn bộ kết quả chấm điểm của câu hỏi này.')) {
      return;
    }
    try {
      await axios.delete(`/submissions/${submissionId}`);
      alert('Đã gỡ bài làm thành công!');
      if (selectedExam) {
        await handleSelectExam(selectedExam.id, selectedQuestionForStudent?.id, false);
      }
    } catch (err) {
      console.error(err);
      alert('Có lỗi xảy ra khi gỡ bài làm.');
    }
  };

  return (
    <div className="app-shell">
      {/* Thanh trên cùng (chỉ hiện trên điện thoại) */}
      <div className="mobile-topbar">
        <button className="btn-icon" onClick={() => setMobileNavOpen(true)} aria-label="Mở menu">
          <Menu size={20} />
        </button>
        <div className="logo-text">MAGR</div>
        {userControls}
      </div>
      {mobileNavOpen && <div className="sidebar-backdrop" onClick={() => setMobileNavOpen(false)} />}

      {/* Soát barem: AI nghi barem có lỗi trước khi lưu */}
      {rubricReview && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 1000, backgroundColor: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}>
          <div className="panel-card" style={{ width: 'min(560px, 100%)', backgroundColor: 'var(--bg-card)', borderLeft: '4px solid var(--warning-color)' }}>
            <h3 style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
              <AlertTriangle size={20} style={{ color: 'var(--warning-color)' }} /> Barem có thể có sai sót
            </h3>
            <p style={{ fontSize: '13px', color: 'var(--text-secondary)', marginBottom: '14px' }}>
              AI soát barem và phát hiện các điểm sau. Hệ thống chấm bám theo barem, nên lỗi trong barem sẽ làm học sinh làm đúng bị chấm sai.
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '18px', maxHeight: '50vh', overflowY: 'auto' }}>
              {rubricReview.issues.map((it, i) => (
                <div key={i} style={{ padding: '10px 12px', borderRadius: '6px', backgroundColor: 'var(--warning-bg)', fontSize: '14px' }}>
                  <strong>{it.step_index > 0 ? `Ý ${it.step_index}: ` : 'Toàn barem: '}</strong>
                  <MathRenderer math={it.message} />
                </div>
              ))}
            </div>
            <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
              <button className="btn btn-primary" style={{ flex: 1 }} onClick={() => { rubricReview.resolve(false); setRubricReview(null); }}>
                Quay lại sửa barem
              </button>
              <button className="btn btn-secondary" style={{ flex: 1 }} onClick={() => { rubricReview.resolve(true); setRubricReview(null); }}>
                Barem đúng, vẫn lưu
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Đổi mật khẩu: xác minh bằng mã gửi về email đăng nhập */}
      {showChangePassword && user && (
        <div
          style={{ position: 'fixed', inset: 0, zIndex: 1000, backgroundColor: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}
          onClick={() => setShowChangePassword(false)}
        >
          <div className="panel-card" style={{ width: 'min(440px, 100%)', backgroundColor: 'var(--bg-card)' }} onClick={(e) => e.stopPropagation()}>
            <h3 style={{ marginBottom: '16px' }}>Đổi mật khẩu</h3>
            <PasswordResetForm
              fixedEmail={user.email}
              onCancel={() => setShowChangePassword(false)}
              onDone={(msg) => {
                setShowChangePassword(false);
                alert(msg);
                logout(); // mọi phiên cũ đã bị vô hiệu hóa, đăng nhập lại bằng mật khẩu mới
              }}
            />
          </div>
        </div>
      )}

      {/* Sidebar */}
      <div className={`sidebar ${sidebarCollapsed ? 'collapsed' : ''} ${mobileNavOpen ? 'mobile-open' : ''}`}>
        <div className="sidebar-header">
          <div className="logo-text">MAGR</div>
          <button className="btn-icon sidebar-collapse-btn" onClick={() => setSidebarCollapsed(true)} title="Ẩn thanh bên">
            <ChevronLeft size={18} />
          </button>
          {mobileNavOpen && (
            <button className="btn-icon" onClick={() => setMobileNavOpen(false)} aria-label="Đóng menu">
              <X size={18} />
            </button>
          )}
        </div>

        <div className="sidebar-menu">
          <div className="menu-group-label">TỔNG QUAN</div>
          <div className={`menu-item ${activeTab === 'home' ? 'active' : ''}`} onClick={() => setActiveTab('home')}>
            <Home size={18} />
            <span className="menu-item-text">Trang chủ</span>
          </div>

          <div className="menu-group-label">KỲ THI</div>
          {user?.role === 'TEACHER' ? (
            <div
              className={`menu-item ${activeTab === 'exams' ? 'active' : ''}`}
              onClick={() => {
                setActiveTab('exams');
                if (!selectedExam && exams.length > 0) {
                  const savedId = localStorage.getItem('selectedExamId');
                  const targetId = (savedId && exams.some(e => e.id === savedId)) ? savedId : exams[0].id;
                  handleSelectExam(targetId, undefined, true);
                }
              }}
            >
              <BookOpen size={18} />
              <span className="menu-item-text">Quản lý kỳ thi</span>
            </div>
          ) : (
            <div
              className={`menu-item ${activeTab === 'student-exams' ? 'active' : ''}`}
              onClick={() => {
                setActiveTab('student-exams');
                if (!selectedExam && exams.length > 0) {
                  const savedId = localStorage.getItem('selectedExamId');
                  const targetId = (savedId && exams.some(e => e.id === savedId)) ? savedId : exams[0].id;
                  handleSelectExam(targetId, undefined, true);
                }
              }}
            >
              <BookOpen size={18} />
              <span className="menu-item-text">Kỳ thi của tôi</span>
            </div>
          )}

          {selectedSubmission && user?.role === 'TEACHER' && (
            <div className={`menu-item ${activeTab === 'grading' ? 'active' : ''}`} onClick={() => setActiveTab('grading')}>
              <FileCheck size={18} />
              <span className="menu-item-text">Chấm điểm bài làm</span>
            </div>
          )}
        </div>

        <div className="sidebar-footer" style={{ position: 'relative' }}>
          <div className="menu-item" onClick={() => setShowSettings(!showSettings)}>
            <Settings size={18} />
            <span className="menu-item-text">Cài đặt</span>
          </div>
          
          {showSettings && (
            <div style={{ position: 'absolute', bottom: '60px', left: '16px', right: '16px', backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: '8px', padding: '8px', zIndex: 10 }}>
              <div className="menu-item" style={{ marginBottom: 0 }} onClick={() => { setShowSettings(false); setShowChangePassword(true); }}>
                <KeyRound size={18} />
                <span className="menu-item-text">Đổi mật khẩu</span>
              </div>
            </div>
          )}

          <div style={{ fontSize: '11px', color: 'var(--text-muted)', textAlign: 'center', marginTop: '12px' }}>
            Phiên bản v1.1.0
          </div>
        </div>
      </div>

      {/* Main Content Area */}
      <div className="main-content">
        <div className="desktop-only" style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          {sidebarCollapsed && (
            <button className="btn-icon" onClick={() => setSidebarCollapsed(false)} title="Hiện thanh bên" aria-label="Hiện thanh bên">
              <Menu size={18} />
            </button>
          )}
          <div className="breadcrumb" style={{ marginBottom: 0 }}>
            <span>Hệ thống</span>
            <span className="breadcrumb-separator">/</span>
            <span className="breadcrumb-active">
              {activeTab === 'home' && 'Trang chủ'}
              {activeTab === 'exams' && 'Quản lý kỳ thi'}
              {activeTab === 'student-exams' && 'Kỳ thi của tôi'}
              {activeTab === 'grading' && 'Chấm điểm bài làm'}
              {activeTab === 'question-grading' && 'Chấm bài theo câu hỏi'}
            </span>
          </div>
          </div>
          {userControls}
        </div>

        {/* TAB 1: HOME */}
        {activeTab === 'home' && (
          <div>
            <h3>Danh sách kỳ thi</h3>
            {user?.role === 'TEACHER' && (
              <button className="btn btn-primary" style={{ marginTop: '16px' }} onClick={() => { setActiveTab('create-exam'); setNewExamTitle(''); }}>
                + Tạo kỳ thi mới
              </button>
            )}
            <div className="table-container" style={{ marginTop: '16px' }}>
              <table className="app-table">
                <thead>
                  <tr>
                    <th className="hide-mobile">STT</th>
                    <th>Tên kỳ thi</th>
                    {user?.role !== 'TEACHER' && <th>Số bài đã nộp</th>}
                  </tr>
                </thead>
                <tbody>
                  {exams.map((ex, index) => {
                    const submittedCount = ex.questions?.filter((q: any) => q.submissions?.length > 0 && q.submissions[0].status !== 'NOT_SUBMITTED').length || 0;
                    return (
                      <tr key={ex.id} onClick={() => handleSelectExam(ex.id)} style={{ cursor: 'pointer' }}>
                        <td className="hide-mobile" style={{ width: '60px' }}>{index + 1}</td>
                        <td>
                          <div style={{ fontWeight: '600' }}>{ex.title}</div>
                          {ex.deadline && <div style={{ marginTop: '4px' }}><DeadlineBadge deadline={ex.deadline} compact /></div>}
                          {user?.role === 'TEACHER' && (
                            <div className="hide-mobile" style={{ fontSize: '11px', color: 'var(--text-muted)', fontFamily: 'monospace', marginTop: '2px' }}>ID: {ex.id}</div>
                          )}
                        </td>
                        {user?.role !== 'TEACHER' && <td>{`${submittedCount}/${ex.questions?.length || 0}`}</td>}
                      </tr>
                    );
                  })}
                  {exams.length === 0 && (
                    <tr>
                      <td colSpan={user?.role === 'TEACHER' ? 2 : 3} style={{ textAlign: 'center', color: 'var(--text-muted)' }}>
                        Không có kỳ thi nào hoạt động.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 2: TEACHER EXAM MANAGEMENT */}
        {activeTab === 'exams' && selectedExam && (
          <div>
            <div className="page-header" style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                {isEditingExam ? (
                  <form onSubmit={handleUpdateExam} style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
                    <input
                      type="text"
                      className="form-input"
                      value={editExamTitle}
                      onChange={(e) => setEditExamTitle(e.target.value)}
                      style={{ fontSize: '24px', fontWeight: 'bold', width: 'min(300px, 60vw)' }}
                    />
                    <button type="submit" className="btn btn-primary">Lưu</button>
                    <button type="button" className="btn btn-secondary" onClick={() => setIsEditingExam(false)}>Hủy</button>
                  </form>
                ) : (
                  <>
                    <h1 className="page-title" style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
                      {selectedExam.title}
                      <button className="btn btn-secondary" style={{ padding: '4px 8px', fontSize: '12px' }} onClick={() => setIsEditingExam(true)}>
                        Sửa tên
                      </button>
                    </h1>
                    <p className="page-subtitle">ID Kỳ thi: {selectedExam.id}</p>
                    <ExamDeadlineEditor exam={selectedExam} onSaved={() => { refreshTeacherExamData(); fetchExams(); }} />
                  </>
                )}
              </div>
              <div>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  <button className="btn btn-secondary" onClick={handleExportGrades} title="Tải bảng điểm (CSV, mở bằng Excel)">
                    Xuất bảng điểm
                  </button>
                  <button className="btn btn-primary" style={{ backgroundColor: '#ef4444' }} onClick={handleDeleteExam}>
                    Xóa kỳ thi
                  </button>
                </div>
              </div>
            </div>

            {/* Overview statistics card */}
            <div className="stat-card" style={{ display: 'flex', gap: '32px', flexWrap: 'wrap', marginBottom: '32px' }}>
              <div>
                <div className="stat-label">Số câu hỏi đề thi</div>
                <div className="stat-value" style={{ color: 'var(--primary-color)', fontSize: '28px' }}>
                  {selectedExam.questions?.length || 0}
                </div>
              </div>
              <div style={{ borderLeft: '1px solid var(--border-color)', paddingLeft: '32px' }}>
                <div className="stat-label">Số học sinh đã ghi danh</div>
                <div className="stat-value" style={{ color: 'var(--success-color)', fontSize: '28px' }}>
                  {selectedExam.students?.length || 0}
                </div>
              </div>
            </div>

            {/* Sub-tab selection menu bar */}
            <div className="subtab-bar" style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', borderBottom: '1px solid var(--border-color)', marginBottom: '24px', paddingBottom: '8px' }}>
              <button
                className={`btn ${examSubTab === 'questions' ? 'btn-primary' : 'btn-secondary'}`}
                style={{ padding: '8px 16px', borderRadius: '20px' }}
                onClick={() => setExamSubTab('questions')}
              >
                Đề thi
              </button>
              <button
                className={`btn ${examSubTab === 'students' ? 'btn-primary' : 'btn-secondary'}`}
                style={{ padding: '8px 16px', borderRadius: '20px' }}
                onClick={() => setExamSubTab('students')}
              >
                Danh sách học sinh
              </button>
              <button
                className={`btn ${examSubTab === 'appeals' ? 'btn-primary' : 'btn-secondary'}`}
                style={{ padding: '8px 16px', borderRadius: '20px' }}
                onClick={() => { setExamSubTab('appeals'); loadExamAppeals(selectedExam.id); }}
              >
                Giải đáp thắc mắc
                {examAppeals.filter((a) => a.status === 'OPEN').length > 0 && (
                  <span className="badge badge-warning" style={{ marginLeft: '6px', fontSize: '11px', padding: '1px 7px' }}>
                    {examAppeals.filter((a) => a.status === 'OPEN').length}
                  </span>
                )}
              </button>
              <button
                className={`btn ${examSubTab === 'stats' ? 'btn-primary' : 'btn-secondary'}`}
                style={{ padding: '8px 16px', borderRadius: '20px' }}
                onClick={() => { setExamSubTab('stats'); refreshTeacherExamData(); loadExamAppeals(selectedExam.id); }}
              >
                Thống kê
              </button>
            </div>

            {examSubTab === 'stats' && <ExamStatsPanel exam={selectedExam} appeals={examAppeals} />}

            {/* Sub-tab 3: APPEALS */}
            {examSubTab === 'appeals' && (
              <TeacherAppealsPanel
                appeals={examAppeals}
                questions={selectedExam.questions || []}
                onChanged={() => loadExamAppeals(selectedExam.id)}
                onOpenSubmission={handleOpenAppealSubmission}
              />
            )}

            {/* Sub-tab 1: QUESTIONS */}
            {examSubTab === 'questions' && (
              <div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
                  <h3>Danh sách các câu hỏi đã tạo</h3>
                  <div style={{ display: 'flex', gap: '12px' }}>
                    <button className="btn btn-secondary" onClick={() => setActiveTab('view-rubrics')}>
                      Xem Barem
                    </button>
                    <button className="btn btn-primary" onClick={() => {
                      setActiveTab('create-question');
                      setNewQuestionName('Câu hỏi ' + ((selectedExam.questions?.length || 0) + 1));
                      setNewQuestionContent('');
                      setRubricSteps([{ stepIndex: 1, latexContent: '', maxScore: 0.25 }]);
                    }}>
                      + Thêm câu hỏi
                    </button>
                  </div>
                </div>

                {/* Questions Table */}
                <div className="table-container">
                  <table className="app-table">
                    <thead>
                      <tr>
                        <th>STT</th>
                        <th>Tên câu hỏi</th>
                        <th>Điểm số tối đa</th>
                        <th>Số bài nộp</th>
                        <th>Số bài đã chấm</th>
                        <th>Thao tác</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selectedExam.questions?.map((q: any, qIdx: number) => {
                        const maxScore = q.rubricSteps?.reduce((acc: number, step: any) => acc + step.maxScore, 0) || 0;
                        const submissionsCount = q.submissions?.length || 0;
                        const gradedCount = q.submissions?.filter((s: any) => s.status === 'GRADED').length || 0;

                        return (
                          <tr key={q.id} onClick={() => handleLoadSubmissions(q.id)} style={{ cursor: 'pointer' }}>
                            <td style={{ width: '60px' }}>{qIdx + 1}</td>
                            <td style={{ fontWeight: '600' }}>{q.name || `Câu hỏi ${qIdx + 1}`}</td>
                            <td style={{ fontWeight: 'bold', color: 'var(--primary-color)' }}>{formatScore(maxScore)}đ</td>
                            <td>{submissionsCount}</td>
                            <td>{gradedCount}</td>
                            <td>
                              <div style={{ display: 'flex', gap: '8px' }}>
                                <button className="btn btn-secondary" style={{ padding: '6px 12px', fontSize: '13px' }} onClick={(e) => { e.stopPropagation(); setEditingQuestion(JSON.parse(JSON.stringify(q))); setActiveTab('edit-question'); }}>
                                  Chỉnh sửa barem
                                </button>
                                <button className="btn btn-secondary" style={{ padding: '6px 12px', fontSize: '13px', backgroundColor: '#ef4444', color: 'white' }} onClick={(e) => { e.stopPropagation(); handleDeleteQuestion(q.id); }}>
                                  Xóa
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                      {(selectedExam.questions?.length === 0 || !selectedExam.questions) && (
                        <tr>
                          <td colSpan={6} style={{ textAlign: 'center', color: 'var(--text-muted)' }}>
                            Chưa có câu hỏi nào trong đề thi.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Sub-tab 2: STUDENTS */}
            {examSubTab === 'students' && (
              <div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
                  <h3>Danh sách học sinh đã ghi danh</h3>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <label className="btn btn-secondary" style={{ cursor: 'pointer' }}>
                      <Upload size={16} style={{ marginRight: '8px' }} /> Tải lên CSV
                      <input type="file" accept=".csv" style={{ display: 'none' }} onChange={handleFileUploadCSV} />
                    </label>
                    <button className="btn btn-primary" onClick={() => setShowEnrollStudentForm(!showEnrollStudentForm)}>
                      {showEnrollStudentForm ? 'Đóng form' : '+ Thêm học sinh'}
                    </button>
                  </div>
                </div>

                {/* Form to Enroll Student */}
                {showEnrollStudentForm && (
                  <div className="panel-card" style={{ maxWidth: '520px', marginBottom: '24px' }}>
                    <h3 style={{ marginBottom: '16px' }}>Thêm học sinh vào kỳ thi</h3>
                    
                    {/* 2 nút chuyển đổi chế độ tài khoản */}
                    <div style={{ marginBottom: '18px' }}>
                      <label className="form-label" style={{ marginBottom: '8px', display: 'block', fontWeight: 600 }}>
                        Trạng thái tài khoản
                      </label>
                      <div style={{ display: 'flex', gap: '10px' }}>
                        <button
                          type="button"
                          className={`btn ${enrollMode === 'existing' ? 'btn-primary' : 'btn-secondary'}`}
                          style={{
                            flex: 1,
                            padding: '9px 12px',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '8px',
                            fontWeight: enrollMode === 'existing' ? 600 : 500,
                            borderRadius: '8px',
                            cursor: 'pointer'
                          }}
                          onClick={() => {
                            setEnrollMode('existing');
                            setEnrollErrorMessage('');
                          }}
                        >
                          <span style={{
                            width: '12px',
                            height: '12px',
                            borderRadius: '50%',
                            border: `2px solid ${enrollMode === 'existing' ? '#fff' : 'var(--text-muted)'}`,
                            backgroundColor: enrollMode === 'existing' ? '#fff' : 'transparent',
                            display: 'inline-block'
                          }} />
                          Đã có tài khoản
                        </button>
                        <button
                          type="button"
                          className={`btn ${enrollMode === 'new' ? 'btn-primary' : 'btn-secondary'}`}
                          style={{
                            flex: 1,
                            padding: '9px 12px',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '8px',
                            fontWeight: enrollMode === 'new' ? 600 : 500,
                            borderRadius: '8px',
                            cursor: 'pointer'
                          }}
                          onClick={() => {
                            setEnrollMode('new');
                            setEnrollErrorMessage('');
                          }}
                        >
                          <span style={{
                            width: '12px',
                            height: '12px',
                            borderRadius: '50%',
                            border: `2px solid ${enrollMode === 'new' ? '#fff' : 'var(--text-muted)'}`,
                            backgroundColor: enrollMode === 'new' ? '#fff' : 'transparent',
                            display: 'inline-block'
                          }} />
                          Chưa có tài khoản
                        </button>
                      </div>
                    </div>

                    {/* Hiển thị lỗi nếu email đã tồn tại hoặc không tìm thấy */}
                    {enrollErrorMessage && (
                      <div style={{
                        padding: '10px 14px',
                        backgroundColor: '#fee2e2',
                        border: '1px solid #ef4444',
                        borderRadius: '8px',
                        color: '#b91c1c',
                        fontSize: '0.88rem',
                        marginBottom: '16px',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px'
                      }}>
                        <AlertTriangle size={18} style={{ flexShrink: 0 }} />
                        <span>{enrollErrorMessage}</span>
                      </div>
                    )}

                    <form onSubmit={handleEnrollStudent}>
                      {/* Khi chọn Chưa có tài khoản: hiển thị thêm ô Họ và Tên */}
                      {enrollMode === 'new' && (
                        <div className="form-group" style={{ marginBottom: '16px' }}>
                          <label className="form-label">
                            Họ và Tên học sinh <span style={{ color: '#ef4444' }}>*</span>
                          </label>
                          <input
                            type="text"
                            className="form-input"
                            placeholder="Ví dụ: Nguyễn Văn A"
                            value={enrollStudentName}
                            onChange={(e) => {
                              setEnrollStudentName(e.target.value);
                              if (enrollErrorMessage) setEnrollErrorMessage('');
                            }}
                            required
                          />
                        </div>
                      )}

                      <div className="form-group" style={{ marginBottom: '16px' }}>
                        <label className="form-label">
                          Email học sinh <span style={{ color: '#ef4444' }}>*</span>
                        </label>
                        <input
                          type="email"
                          className="form-input"
                          placeholder={enrollMode === 'new' ? "studentA@gmail.com" : "Nhập email học sinh đã có tài khoản..."}
                          value={enrollStudentEmail}
                          onChange={(e) => {
                            setEnrollStudentEmail(e.target.value);
                            if (enrollErrorMessage) setEnrollErrorMessage('');
                          }}
                          required
                        />
                      </div>

                      {enrollMode === 'new' && (
                        <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)', marginBottom: '16px' }}>
                          💡 <em>Học sinh mới sẽ được cấp mật khẩu mặc định là: <strong>123456</strong></em>
                        </div>
                      )}

                      <button type="submit" className="btn btn-primary btn-full">
                        {enrollMode === 'new' ? 'Tạo tài khoản & Thêm vào kỳ thi' : 'Thêm học sinh'}
                      </button>
                    </form>
                  </div>
                )}

                {/* Students Table */}
                <div className="table-container">
                  <table className="app-table">
                    <thead>
                      <tr>
                        <th>STT</th>
                        <th>Học sinh</th>
                        <th>Email</th>
                        <th>ID Học sinh</th>
                        <th>Thao tác</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selectedExam.students?.map((s: any, sIdx: number) => (
                        <tr key={s.student.id}>
                          <td style={{ width: '60px' }}>{sIdx + 1}</td>
                          <td style={{ fontWeight: '600' }}>{s.student.name}</td>
                          <td>{s.student.email}</td>
                          <td style={{ color: 'var(--text-muted)', fontFamily: 'monospace' }}>{s.student.id}</td>
                          <td>
                            <button className="btn btn-secondary" style={{ padding: '4px 8px', fontSize: '12px', color: '#ef4444' }} onClick={() => handleRemoveStudentFromExam(s.student.id)}>
                              Xóa
                            </button>
                          </td>
                        </tr>
                      ))}
                      {(selectedExam.students?.length === 0 || !selectedExam.students) && (
                        <tr>
                          <td colSpan={5} style={{ textAlign: 'center', color: 'var(--text-muted)' }}>
                            Chưa có học sinh nào được thêm vào kỳ thi.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

          </div>
        )}

        {/* TAB 3: STUDENT EXAM DETAIL & SUBMISSION */}
        {activeTab === 'student-exams' && (
          <div>
            {!selectedExam ? (
              <div className="panel-card" style={{ textAlign: 'center', padding: '48px 24px' }}>
                <BookOpen size={48} style={{ color: 'var(--primary-color)', margin: '0 auto 16px', opacity: 0.8 }} />
                <h3 style={{ marginBottom: '8px' }}>Kỳ thi của tôi</h3>
                {exams.length > 0 ? (
                  <div>
                    <p style={{ color: 'var(--text-secondary)', marginBottom: '24px' }}>
                      Chọn một kỳ thi để xem danh sách câu hỏi và thực hiện nộp bài:
                    </p>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', maxWidth: '600px', margin: '0 auto' }}>
                      {exams.map((ex: any) => (
                        <div
                          key={ex.id}
                          className="panel-card"
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            cursor: 'pointer',
                            border: '1px solid var(--border-color)',
                            padding: '16px 20px',
                            transition: 'all 0.2s ease',
                            textAlign: 'left'
                          }}
                          onClick={() => handleSelectExam(ex.id)}
                        >
                          <div>
                            <div style={{ fontWeight: '600', fontSize: '16px' }}>{ex.title}</div>
                            <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '2px' }}>
                              Số câu hỏi: {ex.questions?.length || 0}
                            </div>
                          </div>
                          <button className="btn btn-primary" onClick={() => handleSelectExam(ex.id)}>
                            Vào làm bài →
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <p style={{ color: 'var(--text-secondary)', marginTop: '12px' }}>
                    Hiện tại bạn chưa được ghi danh vào kỳ thi nào. Vui lòng liên hệ giáo viên để được thêm vào danh sách thi.
                  </p>
                )}
              </div>
            ) : !selectedQuestionForStudent ? (
              /* VIEW 1: OVERVIEW & QUESTION TABLE */
              <div>
                <div className="page-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '16px' }}>
                  <div style={{ position: 'relative', minWidth: 0 }}>
                    {exams.length > 1 ? (
                      <button
                        type="button"
                        className="exam-switch-trigger"
                        onClick={() => setExamMenuOpen(!examMenuOpen)}
                        aria-expanded={examMenuOpen}
                        title="Đổi kỳ thi"
                      >
                        <h1 className="page-title" style={{ margin: 0 }}>{selectedExam.title}</h1>
                        <ChevronDown size={28} className={`exam-switch-icon ${examMenuOpen ? 'open' : ''}`} />
                      </button>
                    ) : (
                      <h1 className="page-title">{selectedExam.title}</h1>
                    )}
                    {selectedExam.deadline && <div style={{ marginTop: '8px' }}><DeadlineBadge deadline={selectedExam.deadline} /></div>}
                    {examMenuOpen && (
                      <>
                        <div style={{ position: 'fixed', inset: 0, zIndex: 40 }} onClick={() => setExamMenuOpen(false)} />
                        <div className="exam-switch-menu">
                          {exams.map((ex: any) => (
                            <div
                              key={ex.id}
                              className={`exam-switch-item ${ex.id === selectedExam.id ? 'active' : ''}`}
                              onClick={() => {
                                setExamMenuOpen(false);
                                if (ex.id !== selectedExam.id) handleSelectExam(ex.id);
                              }}
                            >
                              <span>{ex.title}</span>
                              {ex.id === selectedExam.id && <Check size={16} />}
                            </div>
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                </div>

                {/* Stat cards summary */}
                <div className="stat-card" style={{ display: 'flex', gap: '32px', flexWrap: 'wrap', marginBottom: '24px' }}>
                  <div>
                    <div className="stat-label">Tiến độ nộp bài</div>
                    <div className="stat-value" style={{ color: 'var(--info-color)', fontSize: '24px', fontWeight: 'bold' }}>
                      {selectedExam.questions?.filter((q: any) => q.submissions?.[0] && q.submissions[0].status !== 'NOT_SUBMITTED').length || 0} / {selectedExam.questions?.length || 0}
                    </div>
                  </div>
                  <div>
                    <div className="stat-label">Tổng điểm đạt được</div>
                    <div className="stat-value" style={{ color: 'var(--success-color)', fontSize: '24px', fontWeight: 'bold' }}>
                      {formatScore(
                        selectedExam.questions?.reduce((sum: number, q: any) => {
                          const sub = q.submissions?.[0];
                          return sum + (sub?.isPublished && sub?.evaluation ? sub.evaluation.totalScore : 0);
                        }, 0) || 0
                      )}đ / {formatScore(
                        selectedExam.questions?.reduce((sum: number, q: any) => {
                          return sum + questionMaxScore(q);
                        }, 0) || 0
                      )}đ
                    </div>
                  </div>
                </div>

                {/* Table of Questions */}
                <div className="panel-card">
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
                    <h3 style={{ margin: 0 }}>Danh sách câu hỏi</h3>
                    <span style={{ fontSize: '13px', color: 'var(--text-muted)' }}>
                      Nhấn vào câu hỏi để xem đề bài và nộp bài làm
                    </span>
                  </div>

                  <div className="table-container">
                    <table className="app-table">
                      <thead>
                        <tr>
                          <th className="hide-mobile" style={{ width: '70px', textAlign: 'center' }}>STT</th>
                          <th>Tên câu hỏi</th>
                          <th style={{ width: '160px', textAlign: 'center' }}>Điểm số</th>
                          <th style={{ width: '160px', textAlign: 'center' }}>Trạng thái</th>
                          <th className="hide-mobile" style={{ width: '140px', textAlign: 'center' }}>Thao tác</th>
                        </tr>
                      </thead>
                      <tbody>
                        {selectedExam.questions?.map((q: any, idx: number) => {
                          const sub = q.submissions?.[0];
                          const maxQScore = questionMaxScore(q);
                          const statusInfo = getSubmissionStatusInfo(sub);
                          const isSubmitted = sub && sub.status !== 'NOT_SUBMITTED';

                          return (
                            <tr
                              key={q.id}
                              onClick={() => setSelectedQuestionForStudent(q)}
                              style={{ cursor: 'pointer', transition: 'background-color 0.15s ease' }}
                            >
                              <td className="hide-mobile" style={{ textAlign: 'center', fontWeight: '600' }}>{idx + 1}</td>
                              <td>
                                <div style={{ fontWeight: '600', color: 'var(--text-primary)' }}>
                                  {q.name || `Câu ${idx + 1}`}
                                </div>
                                <div className="hide-mobile" style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '2px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 'min(400px, 45vw)' }}>
                                  {q.content?.replace(/\$+/g, '').slice(0, 70)}...
                                </div>
                              </td>
                              <td style={{ textAlign: 'center', fontWeight: '600' }}>
                                {sub?.status === 'GRADED' || (sub?.isPublished && sub?.evaluation) ? (
                                  (() => {
                                    // Đủ điểm: xanh; được một phần: vàng; 0 điểm: xám
                                    const score = sub.evaluation?.totalScore || 0;
                                    const color = score >= maxQScore && maxQScore > 0
                                      ? 'var(--success-color)'
                                      : score > 0 ? 'var(--warning-color)' : 'var(--text-muted)';
                                    return (
                                      <span style={{ color }}>
                                        {formatScore(score)} / {formatScore(maxQScore)}
                                      </span>
                                    );
                                  })()
                                ) : (
                                  <span style={{ color: 'var(--text-muted)' }}>
                                    - / {formatScore(maxQScore)}
                                  </span>
                                )}
                              </td>
                              <td style={{ textAlign: 'center' }}>
                                <span className={statusInfo.className}>{statusInfo.label}</span>
                              </td>
                              <td className="hide-mobile" style={{ textAlign: 'center' }}>
                                <button
                                  className={`btn ${isSubmitted ? 'btn-secondary' : 'btn-primary'}`}
                                  style={{ padding: '6px 14px', fontSize: '12px', borderRadius: '6px' }}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSelectedQuestionForStudent(q);
                                  }}
                                >
                                  {isSubmitted ? 'Xem bài làm →' : 'Nộp bài →'}
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                        {(!selectedExam.questions || selectedExam.questions.length === 0) && (
                          <tr>
                            <td colSpan={5} style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '24px' }}>
                              Kỳ thi này hiện chưa có câu hỏi nào.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            ) : (
              /* VIEW 2: SINGLE QUESTION DETAIL & SUBMISSION */
              <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                {/* Back button and quick navigation */}
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', justifyContent: 'space-between', alignItems: 'center' }}>
                  <button
                    className="btn btn-secondary"
                    onClick={() => {
                      setSelectedQuestionForStudent(null);
                      setSelectedFile(null);
                      setUploadProgress('');
                    }}
                    style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
                  >
                    <ChevronLeft size={18} />
                    Quay lại danh sách câu hỏi
                  </button>

                  <div style={{ display: 'flex', gap: '8px' }}>
                    {(() => {
                      const currentIdx = selectedExam.questions.findIndex((x: any) => x.id === selectedQuestionForStudent.id);
                      const prevQ = currentIdx > 0 ? selectedExam.questions[currentIdx - 1] : null;
                      const nextQ = currentIdx < selectedExam.questions.length - 1 ? selectedExam.questions[currentIdx + 1] : null;
                      return (
                        <>
                          <button
                            className="btn btn-secondary"
                            disabled={!prevQ}
                            onClick={() => {
                              setSelectedQuestionForStudent(prevQ);
                              setSelectedFile(null);
                              setUploadProgress('');
                            }}
                            style={{ fontSize: '13px', padding: '6px 12px' }}
                          >
                            ← Câu trước
                          </button>
                          <button
                            className="btn btn-secondary"
                            disabled={!nextQ}
                            onClick={() => {
                              setSelectedQuestionForStudent(nextQ);
                              setSelectedFile(null);
                              setUploadProgress('');
                            }}
                            style={{ fontSize: '13px', padding: '6px 12px' }}
                          >
                            Câu tiếp theo →
                          </button>
                        </>
                      );
                    })()}
                  </div>
                </div>

                {/* Selected Question Detail Card */}
                {(() => {
                  const q = selectedQuestionForStudent;
                  const sub = q.submissions?.[0];
                  const maxQScore = questionMaxScore(q);
                  const statusInfo = getSubmissionStatusInfo(sub);
                  const qIdx = selectedExam.questions.findIndex((x: any) => x.id === q.id);

                  return (
                    <div className="panel-card" style={{ borderLeft: '4px solid var(--primary-color)' }}>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', borderBottom: '1px solid var(--border-color)', paddingBottom: '14px' }}>
                        <div>
                          <h2 style={{ margin: '0 0 4px 0', fontSize: '20px' }}>
                            {q.name || `Câu ${qIdx + 1}`}
                          </h2>
                          <div style={{ fontSize: '13px', color: 'var(--text-muted)' }}>
                            Điểm tối đa của câu: <strong style={{ color: 'var(--primary-color)' }}>{formatScore(maxQScore)}đ</strong>
                          </div>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                          {/* Đã có điểm công bố: chỉ hiện điểm; chưa có thì hiện trạng thái nộp bài */}
                          {sub?.isPublished && sub?.evaluation ? (
                            <span className="badge badge-success" style={{ fontSize: '15px', padding: '6px 16px' }}>
                              {formatScore(sub.evaluation.totalScore || 0)}đ
                            </span>
                          ) : (
                            <span className={statusInfo.className} style={{ fontSize: '13px', padding: '6px 14px' }}>
                              {statusInfo.label}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Math Question Problem Statement */}
                      <div style={{ marginBottom: '24px' }}>
                        <div className="form-label" style={{ marginBottom: '8px', fontSize: '14px', fontWeight: 600 }}>
                          Đề bài:
                        </div>
                        <div className="step-math" style={{ padding: '16px', borderRadius: '8px', backgroundColor: 'var(--surface-subtle)' }}>
                          <MathRenderer math={q.content} />
                        </div>
                      </div>

                      {selectedExam.deadline && !isExpired(selectedExam.deadline) && (!sub || sub.status === 'NOT_SUBMITTED') && (
                        <div style={{ marginBottom: '12px' }}><DeadlineBadge deadline={selectedExam.deadline} /></div>
                      )}
                      {/* Submit Section or Submitted View */}
                      {(!sub || sub.status === 'NOT_SUBMITTED') && isExpired(selectedExam.deadline) ? (
                        <div style={{ border: '2px dashed var(--error-color)', borderRadius: '12px', padding: '24px 16px', textAlign: 'center', backgroundColor: 'var(--error-bg)' }}>
                          <h4 style={{ color: 'var(--error-color)', marginBottom: '6px' }}>Đã hết hạn nộp bài</h4>
                          <p style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>
                            Kỳ thi này đã khóa nộp bài. Liên hệ giáo viên nếu bạn cần được gia hạn.
                          </p>
                        </div>
                      ) : (!sub || sub.status === 'NOT_SUBMITTED') ? (
                        <div style={{ backgroundColor: 'var(--surface-subtle)', border: '2px dashed var(--border-color)', borderRadius: '12px', padding: '24px 16px', textAlign: 'center' }}>
                          <Upload size={36} style={{ color: 'var(--primary-color)', marginBottom: '12px' }} />
                          <h4 style={{ marginBottom: '8px' }}>Tải ảnh bài làm tự luận của bạn cho câu hỏi này</h4>
                          <p style={{ color: 'var(--text-secondary)', fontSize: '13px', marginBottom: '20px' }}>
                            Chụp thẳng, đủ sáng, rõ toàn bộ phần lời giải. Ảnh sẽ được tự động nén trước khi gửi.
                          </p>

                          {/* Ảnh xem trước */}
                          {filePreviewUrl && (
                            <div style={{ marginBottom: '16px' }}>
                              <img
                                src={filePreviewUrl}
                                alt="Ảnh bài làm đã chọn"
                                style={{ maxWidth: '100%', maxHeight: '50vh', objectFit: 'contain', borderRadius: '8px', border: '1px solid var(--border-color)' }}
                              />
                              <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '6px', wordBreak: 'break-all' }}>
                                {selectedFile?.name} · {selectedFile ? formatBytes(selectedFile.size) : ''}
                              </div>
                            </div>
                          )}

                          <div style={{ display: 'flex', justifyContent: 'center', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
                            {/* capture="environment": điện thoại mở thẳng camera sau; máy tính thì mở chọn file */}
                            <input
                              type="file"
                              accept="image/*"
                              capture="environment"
                              onChange={(e) => { setSelectedFile(e.target.files?.[0] || null); setUploadProgress(''); e.target.value = ''; }}
                              style={{ display: 'none' }}
                              id={`camera-upload-${q.id}`}
                            />
                            <input
                              type="file"
                              accept="image/*"
                              onChange={(e) => { setSelectedFile(e.target.files?.[0] || null); setUploadProgress(''); e.target.value = ''; }}
                              style={{ display: 'none' }}
                              id={`file-upload-${q.id}`}
                            />
                            <label htmlFor={`camera-upload-${q.id}`} className="btn btn-secondary" style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                              <Camera size={16} /> {selectedFile ? 'Chụp lại' : 'Chụp ảnh'}
                            </label>
                            <label htmlFor={`file-upload-${q.id}`} className="btn btn-secondary" style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                              <ImagePlus size={16} /> Chọn từ thư viện
                            </label>
                            <button
                              className="btn btn-primary"
                              onClick={() => handleStudentUpload(q.id)}
                              disabled={!selectedFile || isUploading}
                              style={{ padding: '8px 20px', flexBasis: filePreviewUrl ? '100%' : 'auto' }}
                            >
                              {isUploading ? 'Đang nộp...' : 'Tải lên & Nộp bài'}
                            </button>
                          </div>
                          {uploadProgress && (
                            <div style={{ marginTop: '16px', fontSize: '14px', color: 'var(--primary-color)', fontWeight: 'bold' }}>
                              {uploadProgress}
                            </div>
                          )}
                        </div>
                      ) : (
                        <div>
                          <div style={{ display: 'flex', gap: '24px', alignItems: 'start', flexWrap: 'wrap' }}>
                            <div style={{ flex: 1, minWidth: 'min(320px, 100%)' }}>
                              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                                {sub.submittedAt && (
                                  <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                                    Thời gian nộp: {new Date(sub.submittedAt).toLocaleString('vi-VN')}
                                  </div>
                                )}
                              </div>

                              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center', marginBottom: '16px' }}>
                                <a
                                  href={sub.imageUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="btn btn-secondary"
                                  style={{ display: 'inline-flex', alignItems: 'center', textDecoration: 'none', fontSize: '12px', padding: '6px 12px', gap: '6px' }}
                                >
                                  <Eye size={14} /> Xem ảnh gốc
                                </a>
                                {!isExpired(selectedExam.deadline) && (
                                  <button
                                    className="btn btn-secondary"
                                    style={{ backgroundColor: '#ef4444', color: 'white', border: 'none', fontSize: '12px', padding: '6px 12px', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                                    onClick={() => handleDeleteSubmission(sub.id)}
                                  >
                                    <Trash size={14} /> Gỡ bài làm
                                  </button>
                                )}
                              </div>

                              <ErrorMarkedImage
                                imageUrl={sub.imageUrl}
                                alt="Bài làm của bạn"
                                marks={sub.isPublished ? buildErrorMarks(sub.evaluation, q.rubricSteps) : []}
                                activeStepKey={activeErrorStep}
                                onSelectStep={selectErrorStep}
                              />
                            </div>

                            {/* Graded Details display */}
                            {sub.isPublished && sub.evaluation && (
                              <div style={{ flex: 1.2, minWidth: 'min(320px, 100%)' }}>
                                <h4 style={{ marginBottom: '14px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                                  <CheckCircle size={18} style={{ color: 'var(--success-color)' }} />
                                  Kết quả chấm chi tiết
                                </h4>
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                                  {[...(sub.evaluation.stepEvaluations || [])]
                                    .map((step: any) => ({ step, rubric: q.rubricSteps?.find((r: any) => r.id === step.rubricStepId) }))
                                    .sort((a: any, b: any) => (a.rubric?.stepIndex ?? 999) - (b.rubric?.stepIndex ?? 999))
                                    .map(({ step, rubric }: any, sIdx: number) => {
                                    const marks = step.isMarkedIncorrect && Array.isArray(step.errorMarks) ? step.errorMarks : [];
                                    return (
                                    <div
                                      key={step.id}
                                      id={`step-${step.id}`}
                                      className={`step-item ${step.isMarkedIncorrect ? 'incorrect' : 'correct'} ${activeErrorStep === step.id ? 'step-active' : ''}`}
                                      onClick={marks.length ? () => selectErrorStep(activeErrorStep === step.id ? null : step.id) : undefined}
                                      style={marks.length ? { cursor: 'pointer' } : undefined}
                                    >
                                      <div className="step-header">
                                        <span className="step-title">
                                          Ý {rubric?.stepIndex ?? sIdx + 1}
                                          {rubric && <span style={{ fontWeight: 400, color: 'var(--text-muted)', fontSize: '13px' }}> ({formatScore(rubric.maxScore)}đ)</span>}
                                        </span>
                                        <span className={`badge ${step.isMarkedIncorrect ? 'badge-error' : 'badge-success'}`}>
                                          {step.isMarkedIncorrect ? 'Sai sót logic' : 'Chính xác'}
                                        </span>
                                      </div>
                                      {rubric?.latexContent && (
                                        <div className="step-math" style={{ marginBottom: '8px' }}>
                                          <MathRenderer math={rubric.latexContent} />
                                        </div>
                                      )}
                                      <div className="step-reasoning">
                                        <div><MathRenderer math={(step.aiReasoning || '').replace(/\s*\n+\s*/g, ' ')} /></div>
                                        {marks.filter((m: any) => m.focus).map((m: any, i: number) => (
                                          <div key={i} className="error-focus">
                                            <strong style={{ color: 'var(--error-color)' }}>Chỗ sai{marks.length > 1 ? ` ${i + 1}` : ''}: </strong>
                                            <ErrorFocus focus={m.focus} />
                                          </div>
                                        ))}
                                        {step.teacherFeedback && (
                                          <div style={{ marginTop: '8px', borderTop: '1px solid var(--border-color)', paddingTop: '6px', color: 'var(--primary-color)' }}>
                                            <strong>Phản hồi từ Giáo viên:</strong> {step.teacherFeedback}
                                          </div>
                                        )}
                                      </div>
                                    </div>
                                    );
                                  })}
                                </div>
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}
                {/* Phản ánh kết quả chấm: chỉ mở khi câu đang xem đã được công bố điểm */}
                {selectedQuestionForStudent.submissions?.[0]?.isPublished && selectedQuestionForStudent.submissions[0].evaluation && (
                  <StudentAppealPanel examId={selectedExam.id} question={selectedQuestionForStudent} />
                )}
              </div>
            )}
          </div>
        )}

        {/* TAB: CHẤM BÀI THEO CÂU HỎI (danh sách học sinh + chọn bài để AI chấm) */}
        {activeTab === 'question-grading' && (
          selectedExam && selectedQuestionForSubmissions ? (
            <div>
              <div className="page-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
                <div>
                  <h1 className="page-title">
                    Chấm bài: {selectedQuestionForSubmissions.name || `Câu ${selectedExam.questions?.findIndex((x: any) => x.id === selectedQuestionForSubmissions.id) + 1}`}
                  </h1>
                  <p className="page-subtitle">{selectedExam.title}</p>
                </div>
                <button className="btn btn-secondary" onClick={() => { setActiveTab('exams'); setExamSubTab('questions'); }}>
                  <ChevronLeft size={16} style={{ marginRight: '4px' }} /> Quay lại danh sách câu hỏi
                </button>
              </div>

              <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                <button className="btn btn-primary" disabled={selectedForGrading.size === 0} onClick={handleGradeSelected}>
                  Chấm {selectedForGrading.size > 0 ? `${selectedForGrading.size} ` : ''}bài đã chọn
                </button>
                <button className="btn btn-primary" style={{ backgroundColor: 'var(--success-color)' }} disabled={selectedForGrading.size === 0} onClick={handlePublishSelected}>
                  Công bố {selectedForGrading.size > 0 ? `${selectedForGrading.size} ` : ''}bài đã chọn
                </button>
                <button
                  className="btn btn-secondary"
                  onClick={() => setSelectedForGrading(new Set(submissions.filter(needsGrading).map((s: any) => s.id)))}
                >
                  Chọn tất cả bài chưa chấm
                </button>
                <button
                  className="btn btn-secondary"
                  onClick={() => setSelectedForGrading(new Set(submissions.filter((s: any) => getGradingState(s) === 'graded' && !s.isPublished).map((s: any) => s.id)))}
                >
                  Chọn bài đã chấm chưa công bố
                </button>
                {selectedForGrading.size > 0 && (
                  <button className="btn btn-secondary" onClick={() => setSelectedForGrading(new Set())}>Bỏ chọn</button>
                )}
                <button className="btn btn-secondary" onClick={refreshTeacherExamData} style={{ marginLeft: 'auto' }}>
                  Làm mới
                </button>
              </div>

              <QuestionStudentTable
                enrollments={selectedExam.students || []}
                submissions={submissions}
                openAppealsBySubmission={examAppeals
                  .filter((a) => a.status === 'OPEN')
                  .reduce((acc: Record<string, number>, a) => {
                    acc[a.submissionId] = (acc[a.submissionId] || 0) + 1;
                    return acc;
                  }, {})}
                onOpenGrading={handleSelectSubmissionForGrading}
                selectedIds={selectedForGrading}
                onSelectionChange={setSelectedForGrading}
              />
            </div>
          ) : (
            <div className="panel-card" style={{ textAlign: 'center', padding: '40px' }}>
              <p style={{ marginBottom: '16px' }}>Chưa chọn câu hỏi để chấm.</p>
              <button className="btn btn-primary" onClick={() => setActiveTab(selectedExam ? 'exams' : 'home')}>Về trang kỳ thi</button>
            </div>
          )
        )}

        {activeTab === 'grading' && !selectedSubmission && (
          <div className="panel-card" style={{ textAlign: 'center', padding: '40px' }}>
            <p style={{ color: 'var(--text-muted)' }}>Đang tải bài làm…</p>
          </div>
        )}

        {/* TAB 4: TEACHER GRADING INTERFACE */}
        {activeTab === 'grading' && selectedSubmission && (
          <div>
            <div className="page-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
              <div>
                <h1 className="page-title">Bài làm: {selectedSubmission.student?.name}</h1>
                <p className="page-subtitle">Chi tiết bài làm và giao diện điều chỉnh barem điểm AI</p>
              </div>
              {selectedQuestionForSubmissions && (
                <button className="btn btn-secondary" onClick={async () => { setActiveTab('question-grading'); await refreshTeacherExamData(); }}>
                  <ChevronLeft size={16} style={{ marginRight: '4px' }} /> Quay lại danh sách học sinh
                </button>
              )}
            </div>

            <div className="grading-split">
              {/* Left Column: Image viewer with OCR BBox Overlay */}
              <div className="image-panel" style={{ height: '100%', minHeight: 'unset', alignItems: 'stretch', justifyContent: 'flex-start', flexDirection: 'column', overflowY: 'auto' }}>
                <ImageViewerWithBbox
                  imageUrl={selectedSubmission.imageUrl}
                  bboxes={selectedSubmission.ocrBboxes}
                  regions={getValidTranscript(selectedSubmission)?.regions}
                  errorMarks={(selectedSubmission.evaluation?.stepEvaluations || []).flatMap((st: any, i: number) => {
                    const o = overrideSteps[i];
                    if (!o?.isMarkedIncorrect) return [];
                    return (o.errorMarks || []).map((m: any, j: number) => ({ key: `${st.id}-${j}`, label: String(st.rubricStep?.stepIndex ?? i + 1), bbox: m.bbox }));
                  })}
                  hoveredBoxId={hoveredBoxId}
                  onHoverBox={setHoveredBoxId}
                  ocrStatus={selectedSubmission.ocrStatus}
                  ocrContent={selectedSubmission.ocrContent}
                  altText={`Bài làm của ${selectedSubmission.student?.name || 'học sinh'}`}
                />
                <TranscriptPanel
                  submission={selectedSubmission}
                  hoveredBoxId={hoveredBoxId}
                  onHoverBox={setHoveredBoxId}
                  onRetranscribe={handleRetranscribe}
                />
              </div>

              {/* Right Column: AI grading output & feedback override inputs */}
              <div className="data-panel">
                <div className="panel-card">
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
                    <h3>Đánh giá qua AI</h3>
                    <button className="btn btn-primary" onClick={() => handleTriggerAiGrading(selectedSubmission.id)}>
                      Chạy AI Chấm bài
                    </button>
                  </div>

                  {/* Cảnh báo nếu mô hình AI chấm lỗi */}
                  {selectedSubmission.evaluation && isEvaluationError(selectedSubmission.evaluation) && (
                    <div style={{
                      backgroundColor: 'rgba(239, 68, 68, 0.12)',
                      border: '1px solid #ef4444',
                      borderRadius: '8px',
                      padding: '16px',
                      marginBottom: '20px'
                    }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#ef4444', fontWeight: 'bold', fontSize: '15px', marginBottom: '6px' }}>
                        <AlertTriangle size={20} />
                        <span>Mô hình AI chấm bài bị lỗi!</span>
                      </div>
                      <div style={{ fontSize: '13px', color: 'var(--text-secondary)', lineHeight: '1.5', marginBottom: '12px' }}>
                        Chi tiết lỗi: <strong>{getEvaluationErrorMessage(selectedSubmission.evaluation)}</strong>
                      </div>
                      <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginBottom: '12px' }}>
                        Giáo viên có thể bấm "Chạy AI Chấm bài" để kích hoạt chấm lại, hoặc tự nhập điểm và nhận xét thủ công ở các bước bên dưới.
                      </div>
                      <button
                        className="btn btn-primary"
                        style={{ fontSize: '12px', padding: '6px 14px' }}
                        onClick={() => handleTriggerAiGrading(selectedSubmission.id)}
                      >
                        Thử chấm lại với AI
                      </button>
                    </div>
                  )}

                  {!selectedSubmission.evaluation ? (
                    <div style={{ padding: '24px', backgroundColor: 'var(--surface-subtle)', border: '1px dashed var(--border-color)', borderRadius: '8px', textAlign: 'center', color: 'var(--text-secondary)' }}>
                      <AlertTriangle size={32} style={{ marginBottom: '12px' }} />
                      <div>Bài làm này chưa được chạy chấm điểm. Vui lòng bấm nút 'Chạy AI Chấm bài' phía trên để kích hoạt chấm bài.</div>
                    </div>
                  ) : (
                    <div>
                      {/* Overall points */}
                      <div className="stat-card" style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', justifyContent: 'space-between', alignItems: 'center' }}>
                        <div>
                          <div className="stat-label">Tổng điểm đánh giá</div>
                          <div className="stat-value">{formatScore(overrideTotalScore)}đ</div>
                          {selectedSubmission.evaluation.isTeacherOverridden && (
                            <span style={{ fontSize: '11px', color: 'var(--primary-color)' }}>(Giáo viên đã sửa kết quả)</span>
                          )}
                        </div>

                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px' }}>
                          <button className="btn btn-secondary" onClick={() => handlePublishEvaluation(selectedSubmission.id)} disabled={selectedSubmission.isPublished}>
                            {selectedSubmission.isPublished ? 'Đã công bố' : 'Công bố kết quả'}
                          </button>
                        </div>
                      </div>

                      {/* Steps details and inputs */}
                      <h4 style={{ marginBottom: '16px' }}>Barem điểm chi tiết từng bước</h4>

                      {selectedSubmission.evaluation.stepEvaluations?.map((step: any, idx: number) => {
                        const localOverride = overrideSteps[idx];
                        if (!localOverride) return null;

                        return (
                          <div key={step.id} className={`step-item ${localOverride.isMarkedIncorrect ? 'incorrect' : 'correct'}`} style={{ borderLeftWidth: '4px' }}>
                            <div className="step-header">
                              <span className="step-title">Bước {idx + 1}: <MathRenderer math={step.rubricStep?.latexContent || ''} /></span>
                              <div style={{ display: 'flex', gap: '8px' }}>
                                <label style={{ fontSize: '12px', display: 'flex', alignItems: 'center', gap: '4px', cursor: 'pointer' }}>
                                  <input
                                    type="checkbox"
                                    checked={localOverride.isMarkedIncorrect}
                                    onChange={(e) => {
                                      const updated = [...overrideSteps];
                                      updated[idx].isMarkedIncorrect = e.target.checked;
                                      setOverrideSteps(updated);
                                    }}
                                  />
                                  Sai logic
                                </label>
                              </div>
                            </div>

                            <div className="step-math" style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                              Barem max: +{formatScore(step.rubricStep?.maxScore || 0)}đ
                            </div>

                            {localOverride.isMarkedIncorrect && (localOverride.errorMarks?.length ?? 0) > 0 && (
                              <div style={{ marginBottom: '10px' }}>
                                <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginBottom: '4px' }}>Chỗ sai được khoanh trên ảnh (gỡ nếu AI khoanh nhầm):</div>
                                {(localOverride.errorMarks || []).map((m: any, j: number) => (
                                  <div key={j} className="error-focus" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginTop: '4px' }}>
                                    <span><ErrorFocus focus={m.focus || 'Khung khoanh không có mô tả'} /></span>
                                    <button
                                      type="button"
                                      className="btn btn-secondary"
                                      style={{ padding: '2px 8px', fontSize: '12px', minHeight: 'unset', flexShrink: 0 }}
                                      onClick={() => {
                                        const updated = [...overrideSteps];
                                        updated[idx] = { ...updated[idx], errorMarks: (updated[idx].errorMarks || []).filter((_: any, k: number) => k !== j) };
                                        setOverrideSteps(updated);
                                      }}
                                    >
                                      ✕ Gỡ
                                    </button>
                                  </div>
                                ))}
                              </div>
                            )}

                            {step.rubricIssue && (
                              <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-start', padding: '10px 12px', marginBottom: '10px', borderRadius: '6px', backgroundColor: 'var(--warning-bg)', border: '1px solid var(--warning-color)', fontSize: '13px' }}>
                                <AlertTriangle size={16} style={{ color: 'var(--warning-color)', flexShrink: 0, marginTop: '2px' }} />
                                <div>
                                  <strong style={{ color: 'var(--warning-color)' }}>Cần giáo viên xem lại: </strong>
                                  <MathRenderer math={step.rubricIssue} />
                                  <div style={{ color: 'var(--text-muted)', marginTop: '4px' }}>
                                    AI vẫn chấm theo barem. Nếu barem sai hoặc cách giải của học sinh hợp lệ, hãy sửa điểm bên dưới hoặc sửa barem rồi chấm lại.
                                  </div>
                                </div>
                              </div>
                            )}

                            <div className="step-reasoning" style={{ marginBottom: '12px' }}>
                              <strong>AI Reasoning:</strong> <MathRenderer math={step.aiReasoning || ''} />
                            </div>

                            <div className="form-group">
                              <label className="form-label" style={{ fontSize: '12px' }}>Ý kiến giáo viên ghi đè (Teacher Feedback):</label>
                              <input
                                type="text"
                                className="form-input"
                                placeholder="Ghi nhận xét điều chỉnh tại đây..."
                                value={localOverride.teacherFeedback}
                                onChange={(e) => {
                                  const updated = [...overrideSteps];
                                  updated[idx].teacherFeedback = e.target.value;
                                  setOverrideSteps(updated);
                                }}
                                style={{ padding: '8px 12px', fontSize: '13px' }}
                              />
                            </div>
                          </div>
                        );
                      })}

                      {/* Total score slider or input */}
                      <div className="form-group" style={{ marginTop: '24px', borderTop: '1px solid var(--border-color)', paddingTop: '20px' }}>
                        <label className="form-label">Điều chỉnh tổng điểm giáo viên:</label>
                        <input
                          type="number"
                          step="0.05"
                          className="form-input"
                          value={overrideTotalScore}
                          onChange={(e) => setOverrideTotalScore(parseFloat(e.target.value) || 0)}
                          style={{ width: '120px' }}
                        />
                      </div>

                      <button className="btn btn-primary" onClick={handleSaveOverride} style={{ marginTop: '12px' }}>
                        Lưu kết quả ghi đè
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 5: CREATE EXAM VIEW */}
        {activeTab === 'create-exam' && (
          <div>
            <div className="page-header">
              <h1 className="page-title">Tạo kỳ thi mới</h1>
              <p className="page-subtitle">Tạo một kỳ thi tự luận mới và thiết lập đề bài</p>
            </div>
            <div className="panel-card" style={{ maxWidth: '600px', margin: '0 auto', borderLeft: '4px solid var(--primary-color)' }}>
              <form onSubmit={handleCreateExam}>
                <div className="form-group">
                  <label className="form-label">Tên kỳ thi</label>
                  <input
                    type="text"
                    className="form-input"
                    placeholder="Ví dụ: Giữa kỳ I - Đại số tuyến tính 2026"
                    value={newExamTitle}
                    onChange={(e) => setNewExamTitle(e.target.value)}
                    required
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Hạn nộp bài (không bắt buộc)</label>
                  <input
                    type="datetime-local"
                    className="form-input"
                    value={newExamDeadline}
                    onChange={(e) => setNewExamDeadline(e.target.value)}
                  />
                  <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '6px' }}>
                    Sau hạn này học sinh không thể nộp, nộp lại hay gỡ bài. Có thể đổi hoặc bỏ hạn sau.
                  </div>
                </div>
                <div style={{ display: 'flex', gap: '16px', marginTop: '32px' }}>
                  <button type="submit" className="btn btn-primary" style={{ flex: 1 }}>
                    Tạo kỳ thi
                  </button>
                  <button type="button" className="btn btn-secondary" onClick={() => { setActiveTab('home'); setNewExamTitle(''); }} style={{ flex: 1 }}>
                    Quay lại
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* TAB 6: CREATE QUESTION VIEW */}
        {activeTab === 'create-question' && selectedExam && (
          <div>
            <div className="page-header">
              <h1 className="page-title">Thêm câu hỏi mới</h1>
              <p className="page-subtitle">Kỳ thi: {selectedExam.title}</p>
            </div>

            <div className="panel-card" style={{ borderLeft: '4px solid var(--primary-color)' }}>
              <form onSubmit={handleCreateQuestion}>
                <div className="form-group" style={{ marginBottom: '20px' }}>
                  <label className="form-label">Tên câu hỏi</label>
                  <input
                    type="text"
                    className="form-input"
                    value={newQuestionName}
                    onChange={(e) => setNewQuestionName(e.target.value)}
                    placeholder="Ví dụ: Câu 1"
                    required
                  />
                </div>

                <div className="form-group" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px', marginBottom: '24px' }}>
                  <div>
                    <label className="form-label">Đề bài (Gõ mã LaTeX)</label>
                    <textarea
                      className="form-input"
                      rows={6}
                      placeholder="Ví dụ: Cho hàm mật độ xác suất của biến ngẫu nhiên $X$..."
                      value={newQuestionContent}
                      onChange={(e) => setNewQuestionContent(e.target.value)}
                      style={{ resize: 'vertical', fontFamily: 'monospace' }}
                      required
                    />
                  </div>
                  <div>
                    <label className="form-label">Xem trước đề bài (LaTeX Live Preview)</label>
                    <div style={{ padding: '16px', backgroundColor: 'var(--surface-subtle)', border: '1px solid var(--border-color)', borderRadius: 'var(--border-radius-md)', minHeight: '150px', overflowY: 'auto' }}>
                      <MathRenderer math={newQuestionContent || 'Đề bài trống...'} />
                    </div>
                  </div>
                </div>

                {/* Rubric steps list */}
                <div style={{ marginBottom: '24px' }}>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                    <span className="form-label">Barem điểm từng bước (Rubric)</span>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={handleAddRubricStep}
                      style={{ padding: '4px 8px', fontSize: '12px' }}
                    >
                      + Thêm bước
                    </button>
                  </div>

                  {rubricSteps.map((step, idx) => (
                    <div key={idx} style={{ padding: '16px', border: '1px solid var(--border-color)', borderRadius: '8px', marginBottom: '16px', backgroundColor: 'var(--surface-subtle)' }}>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                        <span style={{ fontWeight: 'bold' }}>Bước {step.stepIndex}</span>
                        <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                            <label style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>Barem điểm:</label>
                            <input
                              type="number"
                              step="0.05"
                              className="form-input"
                              value={step.maxScore}
                              onChange={(e) => {
                                const updated = [...rubricSteps];
                                updated[idx].maxScore = parseFloat(e.target.value) || 0;
                                setRubricSteps(updated);
                              }}
                              style={{ width: '80px', padding: '4px 8px' }}
                              required
                            />
                            <span style={{ fontSize: '13px' }}>đ</span>
                          </div>
                          {rubricSteps.length > 1 && (
                            <button
                              type="button"
                              className="btn-icon"
                              onClick={() => handleRemoveRubricStep(idx)}
                              style={{ color: '#ef4444' }}
                            >
                              <Trash size={14} />
                            </button>
                          )}
                        </div>
                      </div>

                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
                        <div>
                          <input
                            type="text"
                            className="form-input"
                            placeholder="Mô tả barem bằng LaTeX"
                            value={step.latexContent}
                            onChange={(e) => {
                              const updated = [...rubricSteps];
                              updated[idx].latexContent = e.target.value;
                              setRubricSteps(updated);
                            }}
                            style={{ fontFamily: 'monospace' }}
                            required
                          />
                        </div>
                        <div style={{ padding: '8px 12px', backgroundColor: 'var(--bg-primary)', border: '1px solid var(--border-color)', borderRadius: '6px', fontSize: '13px', display: 'flex', alignItems: 'center', minHeight: '38px', overflowX: 'auto' }}>
                          <MathRenderer math={step.latexContent || 'Bước trống...'} />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                <div style={{ display: 'flex', gap: '16px' }}>
                  <button type="submit" className="btn btn-primary" style={{ flex: 1 }} disabled={checkingRubric}>
                    {checkingRubric ? 'Đang soát barem...' : 'Tạo câu hỏi & Barem điểm'}
                  </button>
                  <button type="button" className="btn btn-secondary" onClick={() => { setActiveTab('exams'); }} style={{ flex: 1 }}>
                    Quay lại
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* TAB 7: EDIT QUESTION VIEW */}
        {activeTab === 'edit-question' && editingQuestion && (
          <div>
            <div className="page-header">
              <h1 className="page-title">Chỉnh sửa câu hỏi</h1>
              <p className="page-subtitle">Kỳ thi: {selectedExam?.title}</p>
            </div>

            <div className="panel-card" style={{ borderLeft: '4px solid var(--primary-color)' }}>
              <form onSubmit={handleUpdateQuestion}>
                <div className="form-group" style={{ marginBottom: '20px' }}>
                  <label className="form-label">Tên câu hỏi</label>
                  <input
                    type="text"
                    className="form-input"
                    value={editingQuestion.name}
                    onChange={(e) => setEditingQuestion({ ...editingQuestion, name: e.target.value })}
                    placeholder="Ví dụ: Câu 1"
                    required
                  />
                </div>

                <div className="form-group" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px', marginBottom: '24px' }}>
                  <div>
                    <label className="form-label">Đề bài (Gõ mã LaTeX)</label>
                    <textarea
                      className="form-input"
                      rows={6}
                      placeholder="Ví dụ: Cho hàm mật độ xác suất của biến ngẫu nhiên $X$..."
                      value={editingQuestion.content}
                      onChange={(e) => setEditingQuestion({ ...editingQuestion, content: e.target.value })}
                      style={{ resize: 'vertical', fontFamily: 'monospace' }}
                      required
                    />
                  </div>
                  <div>
                    <label className="form-label">Xem trước đề bài (LaTeX Live Preview)</label>
                    <div style={{ padding: '16px', backgroundColor: 'var(--surface-subtle)', border: '1px solid var(--border-color)', borderRadius: 'var(--border-radius-md)', minHeight: '150px', overflowY: 'auto' }}>
                      <MathRenderer math={editingQuestion.content || 'Đề bài trống...'} />
                    </div>
                  </div>
                </div>

                {/* Rubric steps list */}
                <div style={{ marginBottom: '24px' }}>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                    <span className="form-label">Barem điểm từng bước (Rubric)</span>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => {
                        const steps = editingQuestion.rubricSteps || [];
                        setEditingQuestion({
                          ...editingQuestion,
                          rubricSteps: [
                            ...steps,
                            { stepIndex: steps.length + 1, latexContent: '', maxScore: 0.25 }
                          ]
                        });
                      }}
                      style={{ padding: '4px 8px', fontSize: '12px' }}
                    >
                      + Thêm bước
                    </button>
                  </div>

                  {editingQuestion.rubricSteps?.map((step: any, idx: number) => (
                    <div key={idx} style={{ padding: '16px', border: '1px solid var(--border-color)', borderRadius: '8px', marginBottom: '16px', backgroundColor: 'var(--surface-subtle)' }}>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                        <span style={{ fontWeight: 'bold' }}>Bước {step.stepIndex}</span>
                        <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                            <label style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>Barem điểm:</label>
                            <input
                              type="number"
                              step="0.05"
                              className="form-input"
                              value={step.maxScore}
                              onChange={(e) => {
                                const steps = [...editingQuestion.rubricSteps];
                                steps[idx].maxScore = parseFloat(e.target.value) || 0;
                                setEditingQuestion({ ...editingQuestion, rubricSteps: steps });
                              }}
                              style={{ width: '80px', padding: '4px 8px' }}
                              required
                            />
                            <span style={{ fontSize: '13px' }}>đ</span>
                          </div>
                          {editingQuestion.rubricSteps.length > 1 && (
                            <button
                              type="button"
                              className="btn-icon"
                              onClick={() => {
                                const steps = editingQuestion.rubricSteps
                                  .filter((_: any, i: number) => i !== idx)
                                  .map((s: any, i: number) => ({ ...s, stepIndex: i + 1 }));
                                setEditingQuestion({ ...editingQuestion, rubricSteps: steps });
                              }}
                              style={{ color: '#ef4444' }}
                            >
                              <Trash size={14} />
                            </button>
                          )}
                        </div>
                      </div>

                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
                        <div>
                          <input
                            type="text"
                            className="form-input"
                            placeholder="Mô tả barem bằng LaTeX"
                            value={step.latexContent}
                            onChange={(e) => {
                              const steps = [...editingQuestion.rubricSteps];
                              steps[idx].latexContent = e.target.value;
                              setEditingQuestion({ ...editingQuestion, rubricSteps: steps });
                            }}
                            style={{ fontFamily: 'monospace' }}
                            required
                          />
                        </div>
                        <div style={{ padding: '8px 12px', backgroundColor: 'var(--bg-primary)', border: '1px solid var(--border-color)', borderRadius: '6px', fontSize: '13px', display: 'flex', alignItems: 'center', minHeight: '38px', overflowX: 'auto' }}>
                          <MathRenderer math={step.latexContent || 'Bước trống...'} />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                <div style={{ display: 'flex', gap: '16px' }}>
                  <button type="submit" className="btn btn-primary" style={{ flex: 1 }} disabled={checkingRubric}>
                    {checkingRubric ? 'Đang soát barem...' : 'Lưu thay đổi câu hỏi & Barem'}
                  </button>
                  <button type="button" className="btn btn-secondary" onClick={() => { setActiveTab('exams'); }} style={{ flex: 1 }}>
                    Quay lại
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* TAB 8: VIEW RUBRICS VIEW */}
        {activeTab === 'view-rubrics' && selectedExam && (
          <div>
            <div className="page-header" style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <h1 className="page-title">Tổng hợp Đề thi & Barem</h1>
                <p className="page-subtitle">Kỳ thi: {selectedExam.title}</p>
              </div>
              <button className="btn btn-secondary" onClick={() => setActiveTab('exams')}>
                Quay lại
              </button>
            </div>

            {/* Purple highlight ribbon */}
            <div style={{
              backgroundColor: 'rgba(168, 85, 247, 0.08)',
              border: '1px solid rgba(168, 85, 247, 0.15)',
              padding: '12px 24px',
              borderRadius: '8px',
              textAlign: 'center',
              fontWeight: 'bold',
              color: 'var(--accent-color)',
              marginBottom: '24px',
              fontSize: '15px'
            }}>
              Số câu hỏi: {selectedExam.questions?.length || 0} | Tổng Điểm Toàn Đề: {formatScore(
                selectedExam.questions?.reduce((acc: number, q: any) => {
                  const qScore = q.rubricSteps?.reduce((sum: number, s: any) => sum + s.maxScore, 0) || 0;
                  return acc + qScore;
                }, 0) || 0
              )}đ
            </div>

            {/* Rubrics Grid Table */}
            <div className="table-container">
              <table className="app-table" style={{ borderCollapse: 'collapse', width: '100%', border: '1px solid var(--border-color)' }}>
                <thead>
                  <tr style={{ backgroundColor: 'var(--surface-subtle)' }}>
                    <th style={{ width: '150px', border: '1px solid var(--border-color)', textAlign: 'center' }}>CÂU</th>
                    <th style={{ border: '1px solid var(--border-color)' }}>NỘI DUNG</th>
                    <th style={{ width: '120px', border: '1px solid var(--border-color)', textAlign: 'center' }}>ĐIỂM</th>
                  </tr>
                </thead>
                <tbody>
                  {selectedExam.questions?.map((q: any, qIdx: number) => {
                    const qMaxScore = q.rubricSteps?.reduce((acc: number, s: any) => acc + s.maxScore, 0) || 0;
                    const steps = q.rubricSteps || [];

                    return (
                      <React.Fragment key={q.id}>
                        {/* Row for Question Header & Body */}
                        <tr style={{ backgroundColor: 'rgba(59, 130, 246, 0.03)' }}>
                          <td
                            rowSpan={steps.length + 1}
                            style={{
                              border: '1px solid var(--border-color)',
                              textAlign: 'center',
                              fontWeight: 'bold',
                              verticalAlign: 'middle',
                              backgroundColor: 'var(--surface-subtle)'
                            }}
                          >
                            <div style={{ fontSize: '15px' }}>{qIdx + 1}</div>
                            <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '4px' }}>
                              ({formatScore(qMaxScore)}đ)
                            </div>
                          </td>
                          <td style={{ border: '1px solid var(--border-color)', padding: '12px' }}>
                            <div style={{ color: '#3b82f6', fontWeight: 'bold', fontSize: '12px', textTransform: 'uppercase', marginBottom: '4px' }}>
                              Đề bài:
                            </div>
                            <div className="step-math" style={{ margin: 0, padding: 0, backgroundColor: 'transparent', border: 'none' }}>
                              <MathRenderer math={q.content} />
                            </div>
                          </td>
                          <td style={{ border: '1px solid var(--border-color)', textAlign: 'center' }}></td>
                        </tr>

                        {/* Rows for Rubric Steps */}
                        {steps.map((step: any) => (
                          <tr key={step.id}>
                            <td style={{ border: '1px solid var(--border-color)', padding: '12px', paddingLeft: '24px' }}>
                              <div className="step-math" style={{ margin: 0, padding: 0, backgroundColor: 'transparent', border: 'none' }}>
                                <MathRenderer math={step.latexContent} />
                              </div>
                            </td>
                            <td
                              style={{
                                border: '1px solid var(--border-color)',
                                textAlign: 'center',
                                fontWeight: 'bold',
                                color: 'var(--text-secondary)'
                              }}
                            >
                              {formatScore(step.maxScore)}đ
                            </td>
                          </tr>
                        ))}
                      </React.Fragment>
                    );
                  })}
                  {(!selectedExam.questions || selectedExam.questions.length === 0) && (
                    <tr>
                      <td colSpan={3} style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '24px' }}>
                        Kỳ thi này chưa có câu hỏi và barem nào.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

// Unified Register & Login view
const AuthView: React.FC = () => {
  const { login } = useAuth();
  const [isRegister, setIsRegister] = useState(false);
  const [isResetting, setIsResetting] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      if (isRegister) {
        // Tự đăng ký luôn là tài khoản học sinh (tài khoản giáo viên do quản trị tạo)
        await axios.post('/auth/register', { email, password, name });
        alert('Đăng ký tài khoản thành công! Hãy đăng nhập.');
        setIsRegister(false);
      } else {
        // Login API call
        const res = await axios.post('/auth/login', { email, password });
        login(res.data.access_token, res.data.user);
      }
    } catch (err: any) {
      setError(apiErrorMessage(err));
    }
  };

  if (isResetting) {
    return (
      <div className="auth-container">
        <div className="auth-card">
          <h2 className="auth-title">MAGR</h2>
          <p className="auth-subtitle">Đặt lại mật khẩu</p>
          <PasswordResetForm
            onDone={(msg) => {
              setIsResetting(false);
              setError('');
              setNotice(msg);
            }}
            onCancel={() => setIsResetting(false)}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="auth-container">
      <div className="auth-card">
        <h2 className="auth-title">MAGR</h2>
        <p className="auth-subtitle">
          {isRegister ? 'Đăng ký tài khoản hệ thống tự luận' : 'Đăng nhập vào cổng chấm điểm tự động'}
        </p>

        {error && (
          <div style={{ backgroundColor: 'var(--error-bg)', color: 'var(--error-color)', padding: '12px', borderRadius: '6px', fontSize: '13px', marginBottom: '20px', textAlign: 'center', border: '1px solid rgba(239, 68, 68, 0.2)' }}>
            {error}
          </div>
        )}
        {notice && !error && (
          <div style={{ backgroundColor: 'var(--success-bg)', color: 'var(--success-color)', padding: '12px', borderRadius: '6px', fontSize: '13px', marginBottom: '20px', textAlign: 'center' }}>
            {notice}
          </div>
        )}

        <form onSubmit={handleSubmit}>
          {isRegister && (
            <div className="form-group">
              <label className="form-label">Tên hiển thị</label>
              <input
                type="text"
                className="form-input"
                placeholder="Nguyễn Văn A"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </div>
          )}

          <div className="form-group">
            <label className="form-label">Email</label>
            <input
              type="email"
              className="form-input"
              placeholder="name@gmail.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>

          <div className="form-group">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
              <label className="form-label">Mật khẩu</label>
              {!isRegister && (
                <span style={{ fontSize: '12px', color: 'var(--primary-color)', cursor: 'pointer', fontWeight: 600 }} onClick={() => { setError(''); setNotice(''); setIsResetting(true); }}>
                  Quên mật khẩu?
                </span>
              )}
            </div>
            <input
              type="password"
              className="form-input"
              placeholder="••••••••"
              autoComplete={isRegister ? 'new-password' : 'current-password'}
              minLength={isRegister ? 8 : undefined}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
            {isRegister && <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '6px' }}>Tối thiểu 8 ký tự. Trang này chỉ tạo tài khoản học sinh.</div>}
          </div>

          <button type="submit" className="btn btn-primary btn-full" style={{ marginTop: '12px' }}>
            {isRegister ? 'Đăng ký tài khoản' : 'Đăng nhập'}
          </button>
        </form>

        <div style={{ marginTop: '24px', textAlign: 'center', fontSize: '13px', color: 'var(--text-secondary)' }}>
          {isRegister ? (
            <div>
              Đã có tài khoản?{' '}
              <span style={{ color: 'var(--primary-color)', cursor: 'pointer', fontWeight: 'bold' }} onClick={() => setIsRegister(false)}>
                Đăng nhập ngay
              </span>
            </div>
          ) : (
            <div>
              Chưa có tài khoản?{' '}
              <span style={{ color: 'var(--primary-color)', cursor: 'pointer', fontWeight: 'bold' }} onClick={() => setIsRegister(true)}>
                Đăng ký ngay
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

const AppContent: React.FC = () => {
  const { isAuthenticated, loading } = useAuth();

  if (loading) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '100vh', backgroundColor: 'var(--bg-primary)' }}>
        <div>Đang tải ứng dụng...</div>
      </div>
    );
  }

  return isAuthenticated ? <DashboardContent /> : <AuthView />;
};

const App: React.FC = () => {
  return (
    <AuthProvider>
      <AppContent />
    </AuthProvider>
  );
};

export default App;
