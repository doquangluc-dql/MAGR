import { Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { CreateQuestionDto, CheckRubricDto } from './dto/question.dto';

@Injectable()
export class QuestionsService {
  constructor(private prisma: PrismaService) {}

  // URL endpoint soát barem trên Modal: MODAL_RUBRIC_CHECK_URL, hoặc suy ra từ MODAL_WORKER_URL
  // (cùng app magr-ai-worker: ...-grade-submission... -> ...-check-rubric...)
  private rubricCheckUrl(): string | null {
    if (process.env.MODAL_RUBRIC_CHECK_URL) return process.env.MODAL_RUBRIC_CHECK_URL;
    const worker = process.env.MODAL_WORKER_URL;
    return worker && worker.includes('grade-submission') ? worker.replace('grade-submission', 'check-rubric') : null;
  }

  /**
   * Nhờ AI soát barem (tính sai, công thức sai...) trước khi lưu câu hỏi.
   * Chỉ trả về cảnh báo để giáo viên tự quyết, không sửa barem.
   */
  async checkRubric(dto: CheckRubricDto): Promise<{ issues: { step_index: number; message: string }[] }> {
    const url = this.rubricCheckUrl();
    if (!url) throw new ServiceUnavailableException('Chưa cấu hình dịch vụ soát barem');
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (process.env.WORKER_TOKEN) headers['X-Worker-Token'] = process.env.WORKER_TOKEN;
    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        problem_description: dto.content,
        rubric_steps: [...dto.rubricSteps]
          .sort((a, b) => a.stepIndex - b.stepIndex)
          .map((s) => ({ step_index: s.stepIndex, latex_content: s.latexContent, max_score: s.maxScore })),
      }),
      signal: AbortSignal.timeout(90_000),
    }).catch((err) => {
      throw new ServiceUnavailableException(`Không kết nối được dịch vụ soát barem: ${err.message}`);
    });
    const out: any = await res.json().catch(() => null);
    if (!res.ok || out?.status !== 'success') {
      throw new ServiceUnavailableException(out?.error_message || `Dịch vụ soát barem lỗi (HTTP ${res.status})`);
    }
    return { issues: out.issues || [] };
  }

  async create(dto: CreateQuestionDto) {
    // Check if exam exists
    const exam = await this.prisma.exam.findUnique({
      where: { id: dto.examId },
    });
    if (!exam) {
      throw new NotFoundException('Exam not found');
    }

    return this.prisma.$transaction(async (tx) => {
      const question = await tx.question.create({
        data: {
          examId: dto.examId,
          name: dto.name,
          content: dto.content,
        },
      });

      const rubricSteps = await Promise.all(
        dto.rubricSteps.map((step) =>
          tx.rubricStep.create({
            data: {
              questionId: question.id,
              stepIndex: step.stepIndex,
              latexContent: step.latexContent,
              maxScore: step.maxScore,
            },
          }),
        ),
      );

      return {
        ...question,
        rubricSteps,
      };
    });
  }

  async findOne(id: string) {
    const question = await this.prisma.question.findUnique({
      where: { id },
      include: {
        rubricSteps: {
          orderBy: { stepIndex: 'asc' },
        },
      },
    });

    if (!question) {
      throw new NotFoundException('Question not found');
    }

    return question;
  }

  async update(id: string, dto: CreateQuestionDto) {
    const question = await this.prisma.question.findUnique({
      where: { id },
      include: { rubricSteps: true }
    });
    if (!question) {
      throw new NotFoundException('Question not found');
    }

    return this.prisma.$transaction(async (tx) => {
      const existingSteps = question.rubricSteps;
      const newSteps = dto.rubricSteps;
      const newStepIndexes = newSteps.map(s => s.stepIndex);

      // 1. Delete steps that are no longer in the new list (and their evaluations)
      const stepsToDelete = existingSteps.filter(s => !newStepIndexes.includes(s.stepIndex));
      if (stepsToDelete.length > 0) {
        const idsToDelete = stepsToDelete.map(s => s.id);
        await tx.stepEvaluation.deleteMany({
          where: { rubricStepId: { in: idsToDelete } }
        });
        await tx.rubricStep.deleteMany({
          where: { id: { in: idsToDelete } }
        });
      }

      // 2. Update existing steps or Create new ones
      const rubricSteps = await Promise.all(
        newSteps.map(async (step) => {
          const existing = existingSteps.find(s => s.stepIndex === step.stepIndex);
          if (existing) {
            return tx.rubricStep.update({
              where: { id: existing.id },
              data: {
                latexContent: step.latexContent,
                maxScore: step.maxScore
              }
            });
          } else {
            return tx.rubricStep.create({
              data: {
                questionId: id,
                stepIndex: step.stepIndex,
                latexContent: step.latexContent,
                maxScore: step.maxScore
              }
            });
          }
        })
      );

      // 3. Update question basic info
      const updatedQuestion = await tx.question.update({
        where: { id },
        data: {
          name: dto.name,
          content: dto.content,
        },
      });

      rubricSteps.sort((a, b) => a.stepIndex - b.stepIndex);

      return {
        ...updatedQuestion,
        rubricSteps,
      };
    });
  }

  async remove(id: string) {
    const question = await this.prisma.question.findUnique({
      where: { id },
    });
    if (!question) {
      throw new NotFoundException('Question not found');
    }

    return this.prisma.$transaction(async (tx) => {
      // Find all submissions for this question
      const submissions = await tx.submission.findMany({
        where: { questionId: id },
        include: { evaluation: true },
      });
      const submissionIds = submissions.map((s) => s.id);
      const evaluationIds = submissions
        .map((s) => s.evaluation?.id)
        .filter(Boolean) as string[];

      // Delete Step Evaluations
      await tx.stepEvaluation.deleteMany({
        where: { evaluationId: { in: evaluationIds } },
      });

      // Delete Evaluations
      await tx.evaluation.deleteMany({
        where: { submissionId: { in: submissionIds } },
      });

      // Delete Submissions
      await tx.submission.deleteMany({
        where: { questionId: id },
      });

      // Delete Rubric Steps
      await tx.rubricStep.deleteMany({
        where: { questionId: id },
      });

      // Delete Question
      return tx.question.delete({
        where: { id },
      });
    });
  }
}
