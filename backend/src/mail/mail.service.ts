import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import * as nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';

/**
 * Gửi email qua SMTP (mặc định Gmail: smtp.gmail.com:465 + App Password).
 * Biến môi trường: SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, MAIL_FROM.
 * Chưa cấu hình SMTP: ở dev thì in nội dung email ra log; ở production thì báo lỗi 503.
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private transporter: Transporter | null = null;

  constructor() {
    const { SMTP_USER, SMTP_PASS } = process.env;
    if (SMTP_USER && SMTP_PASS) {
      const port = Number(process.env.SMTP_PORT || 465);
      this.transporter = nodemailer.createTransport({
        host: process.env.SMTP_HOST || 'smtp.gmail.com',
        port,
        secure: port === 465,
        auth: { user: SMTP_USER, pass: SMTP_PASS },
      });
    }
  }

  async send(to: string, subject: string, text: string, html?: string) {
    if (!this.transporter) {
      if (process.env.NODE_ENV === 'production') {
        this.logger.error('Chưa cấu hình SMTP_USER / SMTP_PASS, không gửi được email.');
        throw new ServiceUnavailableException('Hệ thống chưa cấu hình gửi email, vui lòng liên hệ giáo viên.');
      }
      this.logger.warn(`[DEV - chưa cấu hình SMTP] Email tới ${to} | ${subject}\n${text}`);
      return;
    }
    await this.transporter.sendMail({
      from: process.env.MAIL_FROM || `MAGR <${process.env.SMTP_USER}>`,
      to,
      subject,
      text,
      html,
    });
  }
}
