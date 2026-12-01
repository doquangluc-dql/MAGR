import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { PrismaModule } from './prisma.module';
import { AuthModule } from './auth/auth.module';
import { ExamsModule } from './exams/exams.module';
import { QuestionsModule } from './questions/questions.module';
import { SubmissionsModule } from './submissions/submissions.module';
import { EvaluationsModule } from './evaluations/evaluations.module';
import { AppealsModule } from './appeals/appeals.module';
import { MailModule } from './mail/mail.module';

@Module({
  imports: [
    // Chống spam / quá tải: mặc định mỗi IP tối đa 120 request / phút cho mọi API
    // (các endpoint đăng nhập, đổi mật khẩu có giới hạn chặt hơn bằng @Throttle)
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 120 }]),
    MailModule,
    PrismaModule,
    AuthModule,
    ExamsModule,
    QuestionsModule,
    SubmissionsModule,
    EvaluationsModule,
    AppealsModule,
  ],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
