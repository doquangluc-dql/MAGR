import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { OcrStatus, Prisma, SubmissionStatus, TranscriptStatus } from '@prisma/client';
import { PrismaService } from '../prisma.service';

const STUCK_AFTER_MS = 15 * 60 * 1000; // chấm / chép / OCR quá 15 phút coi như bị kẹt
const CHECK_EVERY_MS = 5 * 60 * 1000;

/**
 * Gỡ các bài bị kẹt ở trạng thái đang xử lý. Các lời gọi Modal chạy nền trong process backend,
 * nên nếu backend restart giữa chừng thì bài sẽ đứng mãi ở "Đang chờ chấm" / "Đang chép bài" / "Đang OCR".
 * Job chạy lúc khởi động và mỗi 5 phút, trả bài về trạng thái để giáo viên bấm làm lại.
 */
@Injectable()
export class StuckJobsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(StuckJobsService.name);
  private timer: NodeJS.Timeout | null = null;

  constructor(private prisma: PrismaService) {}

  onModuleInit() {
    // Chạy lần đầu sau khi app đã sẵn sàng, rồi lặp lại định kỳ
    setTimeout(() => this.run(), 30_000);
    this.timer = setInterval(() => this.run(), CHECK_EVERY_MS);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async run() {
    const cutoff = new Date(Date.now() - STUCK_AFTER_MS);
    try {
      // 1. Chấm bài: bài đã công bố trước đó quay về GRADED, còn lại về SUBMITTED.
      //    Bài GRADING cũ (trước khi có gradingStartedAt) cũng được tính là kẹt.
      const stuckGrading = { status: SubmissionStatus.GRADING, OR: [{ gradingStartedAt: { lt: cutoff } }, { gradingStartedAt: null }] };
      const g1 = await this.prisma.submission.updateMany({
        where: { ...stuckGrading, isPublished: true },
        data: { status: SubmissionStatus.GRADED, gradingStartedAt: null },
      });
      const g2 = await this.prisma.submission.updateMany({
        where: { ...stuckGrading, isPublished: false },
        data: { status: SubmissionStatus.SUBMITTED, gradingStartedAt: null },
      });

      // 2. Chép bài: đánh dấu lỗi để giao diện hiện nút "Thử lại"
      const stuckTranscripts = await this.prisma.submission.findMany({
        where: {
          transcriptStatus: TranscriptStatus.PROCESSING,
          OR: [{ transcriptStartedAt: { lt: cutoff } }, { transcriptStartedAt: null }],
        },
        select: { id: true, imageUrl: true },
      });
      for (const s of stuckTranscripts) {
        await this.prisma.submission.update({
          where: { id: s.id },
          data: {
            transcriptStatus: TranscriptStatus.FAILED,
            transcriptStartedAt: null,
            transcript: {
              image_url: s.imageUrl,
              error_message: 'Quá thời gian chờ chép bài (hệ thống có thể đã khởi động lại). Vui lòng thử lại.',
              createdAt: new Date().toISOString(),
            } as Prisma.InputJsonValue,
          },
        });
      }

      // 3. OCR lúc nộp bài
      const o = await this.prisma.submission.updateMany({
        where: { ocrStatus: OcrStatus.PROCESSING, OR: [{ submittedAt: { lt: cutoff } }, { submittedAt: null }] },
        data: { ocrStatus: OcrStatus.FAILED },
      });

      const total = g1.count + g2.count + stuckTranscripts.length + o.count;
      if (total > 0) {
        this.logger.warn(
          `Gỡ bài bị kẹt: chấm ${g1.count + g2.count}, chép bài ${stuckTranscripts.length}, OCR ${o.count}`,
        );
      }
    } catch (err: any) {
      this.logger.error(`Lỗi khi gỡ bài bị kẹt: ${err.message}`);
    }
  }
}
