import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Role } from '@prisma/client';
import { PrismaService } from '../prisma.service';

/**
 * Kiểm tra quyền truy cập theo kỳ thi:
 * - Giáo viên chỉ thao tác trên kỳ thi do mình tạo (đề, bài nộp, điểm, học sinh).
 * - Học sinh chỉ xem được kỳ thi mình được ghi danh.
 * Trước đây các endpoint chỉ kiểm tra vai trò, nên giáo viên này sửa được kỳ thi của giáo viên khác.
 */
@Injectable()
export class AccessService {
  constructor(private prisma: PrismaService) {}

  private deny(): never {
    throw new ForbiddenException('Bạn không có quyền truy cập kỳ thi này');
  }

  async assertExamOwner(teacherId: string, examId: string) {
    const exam = await this.prisma.exam.findUnique({ where: { id: examId }, select: { teacherId: true } });
    if (!exam) throw new NotFoundException('Không tìm thấy kỳ thi');
    if (exam.teacherId !== teacherId) this.deny();
  }

  async assertQuestionOwner(teacherId: string, questionId: string) {
    const q = await this.prisma.question.findUnique({ where: { id: questionId }, select: { exam: { select: { teacherId: true } } } });
    if (!q) throw new NotFoundException('Không tìm thấy câu hỏi');
    if (q.exam.teacherId !== teacherId) this.deny();
  }

  // Giáo viên: phải phụ trách kỳ thi; học sinh: phải được ghi danh
  async assertQuestionReadable(userId: string, role: Role, questionId: string) {
    const q = await this.prisma.question.findUnique({
      where: { id: questionId },
      select: { exam: { select: { teacherId: true, students: { where: { studentId: userId }, select: { studentId: true } } } } },
    });
    if (!q) throw new NotFoundException('Không tìm thấy câu hỏi');
    const allowed = role === Role.TEACHER ? q.exam.teacherId === userId : q.exam.students.length > 0;
    if (!allowed) this.deny();
  }

  async assertSubmissionsOwner(teacherId: string, submissionIds: string[]) {
    if (submissionIds.length === 0) return;
    const subs = await this.prisma.submission.findMany({
      where: { id: { in: submissionIds } },
      select: { question: { select: { exam: { select: { teacherId: true } } } } },
    });
    if (subs.length !== new Set(submissionIds).size) throw new NotFoundException('Không tìm thấy bài nộp');
    if (subs.some((s) => s.question.exam.teacherId !== teacherId)) this.deny();
  }

  async assertEvaluationOwner(teacherId: string, evaluationId: string) {
    const ev = await this.prisma.evaluation.findUnique({
      where: { id: evaluationId },
      select: { submission: { select: { question: { select: { exam: { select: { teacherId: true } } } } } } },
    });
    if (!ev) throw new NotFoundException('Không tìm thấy kết quả chấm');
    if (ev.submission.question.exam.teacherId !== teacherId) this.deny();
  }
}
