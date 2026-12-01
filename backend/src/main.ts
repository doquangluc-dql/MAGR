import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { ValidationPipe } from '@nestjs/common';
import helmet from 'helmet';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  // Chạy sau reverse proxy (Render): lấy IP thật của client từ X-Forwarded-For để giới hạn tốc độ đúng người
  app.set('trust proxy', 1);

  // Header bảo mật cơ bản (chống clickjacking, sniff MIME, ...)
  app.use(helmet());

  // CORS: CORS_ORIGINS="https://magr.vercel.app,http://localhost:5173" -> chỉ các trang này gọi được API.
  // Chưa cấu hình thì cho phép mọi nguồn như trước (để không làm hỏng môi trường đang chạy).
  const origins = (process.env.CORS_ORIGINS || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  if (origins.length === 0) {
    console.warn('[Security] CORS_ORIGINS chưa được cấu hình, API đang cho phép mọi nguồn gọi tới.');
  }
  app.enableCors({ origin: origins.length > 0 ? origins : true });

  // Validate incoming JSON body models
  app.useGlobalPipes(new ValidationPipe({ transform: true }));

  await app.listen(3000, '0.0.0.0');
  console.log(`Application is running on: ${await app.getUrl()}`);
}
bootstrap();
