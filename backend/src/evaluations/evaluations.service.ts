import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { OverrideEvaluationDto } from './dto/evaluation.dto';
import { Prisma, Role, SubmissionStatus } from '@prisma/client';

@Injectable()
export class EvaluationsService {
  constructor(private prisma: PrismaService) {}

  // Kết thúc trạng thái "Đang chờ chấm" (GRADING) khi AI worker trả về kết quả hoặc lỗi.
  // Kết quả AI mới luôn ở trạng thái "Chưa công bố" (kể cả bài đã công bố trước đó): giáo viên phải
  // xem lại rồi công bố lại, tránh để học sinh thấy ngay điểm AI chưa được duyệt.
  private async finishGrading(tx: Prisma.TransactionClient, submissionId: string) {
    await tx.submission.updateMany({
      where: { id: submissionId, status: SubmissionStatus.GRADING },
      data: { status: SubmissionStatus.SUBMITTED, isPublished: false },
    });
  }

  async saveAiEvaluation(data: {
    submission_id: string;
    total_score: number;
    steps: Array<{
      rubric_step_id: string;
      is_marked_incorrect: boolean;
      ai_reasoning: string;
      rubric_issue?: string | null;
      error_marks?: any[];
    }>;
  }) {
    const submission = await this.prisma.submission.findUnique({
      where: { id: data.submission_id },
    });
    if (!submission) {
      console.error(`Submission not found for AI evaluation: ${data.submission_id}`);
      return;
    }

    return this.prisma.$transaction(async (tx) => {
      // Delete old evaluation if exists
      const existing = await tx.evaluation.findFirst({
        where: { submissionId: data.submission_id },
      });
      if (existing) {
        await tx.stepEvaluation.deleteMany({
          where: { evaluationId: existing.id },
        });
        await tx.evaluation.delete({
          where: { id: existing.id },
        });
      }

      // Create new evaluation
      const evaluation = await tx.evaluation.create({
        data: {
          submissionId: data.submission_id,
          totalScore: data.total_score,
          aiTotalScore: data.total_score,
          isTeacherOverridden: false,
        },
      });

      // Create step evaluations
      await Promise.all(
        data.steps.map((step) =>
          tx.stepEvaluation.create({
            data: {
              evaluationId: evaluation.id,
              rubricStepId: step.rubric_step_id,
              isMarkedIncorrect: step.is_marked_incorrect,
              aiMarkedIncorrect: step.is_marked_incorrect,
              aiReasoning: step.ai_reasoning,
              rubricIssue: step.rubric_issue || null,
              errorMarks: step.error_marks?.length ? (step.error_marks as Prisma.InputJsonValue) : Prisma.DbNull,
            },
          }),
        ),
      );

      await this.finishGrading(tx, submission.id);

      console.log(`Saved AI evaluation for submission ${data.submission_id}`);
      return evaluation;
    });
  }

  async saveAiEvaluationError(submissionId: string, errorMessage: string) {
    const submission = await this.prisma.submission.findUnique({
      where: { id: submissionId },
      include: {
        question: {
          include: {
            rubricSteps: {
              orderBy: { stepIndex: 'asc' },
            },
          },
        },
      },
    });

    if (!submission) {
      console.error(`Submission not found for AI evaluation error: ${submissionId}`);
      return;
    }

    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.evaluation.findFirst({
        where: { submissionId },
      });
      if (existing) {
        await tx.stepEvaluation.deleteMany({
          where: { evaluationId: existing.id },
        });
        await tx.evaluation.delete({
          where: { id: existing.id },
        });
      }

      const evaluation = await tx.evaluation.create({
        data: {
          submissionId,
          totalScore: 0,
          isTeacherOverridden: false,
        },
      });

      const steps = submission.question?.rubricSteps || [];
      if (steps.length > 0) {
        await Promise.all(
          steps.map((step, idx) =>
            tx.stepEvaluation.create({
              data: {
                evaluationId: evaluation.id,
                rubricStepId: step.id,
                isMarkedIncorrect: true,
                aiReasoning: idx === 0 
                  ? `[LỖI CHẤM BÀI] ${errorMessage}` 
                  : `[LỖI CHẤM BÀI] Quá trình chấm bài qua mô hình AI bị gián đoạn.`,
              },
            }),
          ),
        );
      }

      await this.finishGrading(tx, submissionId);

      console.log(`Saved AI evaluation error for submission ${submissionId}: ${errorMessage}`);
      return evaluation;
    });
  }

  async getEvaluationBySubmission(submissionId: string, userId: string, role: Role) {
    const submission = await this.prisma.submission.findUnique({
      where: { id: submissionId },
      include: {
        evaluation: {
          include: {
            stepEvaluations: {
              include: {
                rubricStep: true,
              },
            },
          },
        },
      },
    });

    if (!submission) {
      throw new NotFoundException('Submission not found');
    }

    if (role === Role.STUDENT) {
      if (submission.studentId !== userId) {
        throw new BadRequestException('Forbidden');
      }
      if (!submission.isPublished) {
        throw new BadRequestException('Results not published yet');
      }
    }

    // Cờ "nghi barem sai" chỉ dành cho giáo viên
    if (role === Role.STUDENT && submission.evaluation) {
      delete (submission.evaluation as any).aiTotalScore;
      for (const st of submission.evaluation.stepEvaluations as any[]) {
        delete st.rubricIssue;
        delete st.aiMarkedIncorrect;
      }
    }
    return submission.evaluation;
  }

  async overrideEvaluation(evaluationId: string, dto: OverrideEvaluationDto) {
    const evaluation = await this.prisma.evaluation.findUnique({
      where: { id: evaluationId },
    });
    if (!evaluation) {
      throw new NotFoundException('Evaluation not found');
    }

    return this.prisma.$transaction(async (tx) => {
      // Update overall score
      await tx.evaluation.update({
        where: { id: evaluationId },
        data: {
          totalScore: dto.totalScore,
          isTeacherOverridden: true,
        },
      });

      // Update step evaluations (chỉ các ý thuộc đúng bài này)
      await Promise.all(
        dto.steps.map((step) =>
          tx.stepEvaluation.updateMany({
            where: { id: step.stepEvaluationId, evaluationId },
            data: {
              isMarkedIncorrect: step.isMarkedIncorrect,
              teacherFeedback: step.teacherFeedback,
              // Giáo viên gỡ khoanh sai
              ...(step.errorMarks !== undefined && {
                errorMarks: step.errorMarks.length ? (step.errorMarks as Prisma.InputJsonValue) : Prisma.DbNull,
              }),
            },
          }),
        ),
      );

      return tx.evaluation.findUnique({
        where: { id: evaluationId },
        include: {
          stepEvaluations: true,
        },
      });
    });
  }

  /**
   * Công bố hàng loạt. Bỏ qua bài chưa có kết quả, đang chờ AI chấm hoặc chấm lỗi;
   * trả về số bài đã công bố và lý do bỏ qua để giáo viên biết.
   */
  async publishMany(submissionIds: string[]) {
    const subs = await this.prisma.submission.findMany({
      where: { id: { in: submissionIds } },
      include: { evaluation: { include: { stepEvaluations: { select: { aiReasoning: true } } } } },
    });
    const skipped = { noResult: 0, grading: 0, error: 0, alreadyPublished: 0 };
    const ids: string[] = [];
    for (const sub of subs) {
      if (sub.status === SubmissionStatus.GRADING) skipped.grading++;
      else if (!sub.evaluation) skipped.noResult++;
      else if (sub.evaluation.stepEvaluations.some((s) => s.aiReasoning?.startsWith('[LỖI CHẤM BÀI]'))) skipped.error++;
      else if (sub.isPublished) skipped.alreadyPublished++;
      else ids.push(sub.id);
    }
    if (ids.length) {
      await this.prisma.submission.updateMany({
        where: { id: { in: ids } },
        data: { isPublished: true, status: SubmissionStatus.GRADED },
      });
    }
    return { published: ids.length, skipped };
  }

  async publishEvaluation(submissionId: string) {
    const submission = await this.prisma.submission.findUnique({
      where: { id: submissionId },
      include: { evaluation: true },
    });

    if (!submission) {
      throw new NotFoundException('Submission not found');
    }

    if (!submission.evaluation) {
      throw new BadRequestException('Cannot publish submission without AI/Teacher evaluation');
    }

    return this.prisma.submission.update({
      where: { id: submissionId },
      data: {
        isPublished: true,
        status: SubmissionStatus.GRADED,
      },
    });
  }
}
