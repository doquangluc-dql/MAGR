import { Injectable, BadRequestException, UnauthorizedException, ForbiddenException, Logger } from '@nestjs/common';
import { Role } from '@prisma/client';
import { PrismaService } from '../prisma.service';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { randomInt } from 'crypto';
import { RegisterDto, LoginDto, RequestPasswordCodeDto, ResetPasswordDto } from './dto/auth.dto';
import { MailService } from '../mail/mail.service';

const CODE_TTL_MS = 10 * 60 * 1000; // mã OTP sống 10 phút
const CODE_COOLDOWN_MS = 60 * 1000; // mỗi tài khoản tối đa 1 mã / phút
const CODE_MAX_ATTEMPTS = 5; // sai 5 lần thì mã bị khóa

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private prisma: PrismaService,
    private jwtService: JwtService,
    private mailService: MailService,
  ) {}

  async register(dto: RegisterDto) {
    // Tự đăng ký chỉ tạo tài khoản học sinh; tài khoản giáo viên do quản trị tạo trong database
    if (dto.role === Role.TEACHER) {
      throw new ForbiddenException('Không thể tự đăng ký tài khoản giáo viên. Vui lòng liên hệ quản trị viên.');
    }
    const existing = await this.prisma.user.findUnique({
      where: { email: dto.email },
    });
    if (existing) {
      throw new BadRequestException('Email already registered');
    }

    const hashedPassword = await bcrypt.hash(dto.password, 10);
    const user = await this.prisma.user.create({
      data: {
        email: dto.email,
        password: hashedPassword,
        name: dto.name,
        role: Role.STUDENT,
      },
    });

    return {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
    };
  }

  async login(dto: LoginDto) {
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email },
    });
    if (!user) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const valid = await bcrypt.compare(dto.password, user.password);
    if (!valid) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const payload = { sub: user.id, email: user.email, role: user.role };
    return {
      access_token: this.jwtService.sign(payload),
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
      },
    };
  }

  /**
   * Gửi mã OTP 6 số về email đăng nhập để xác minh khi đổi / quên mật khẩu.
   * Luôn trả cùng một thông báo dù email có tồn tại hay không (không để lộ email nào đã đăng ký).
   */
  async requestPasswordCode(dto: RequestPasswordCodeDto) {
    const genericResponse = { message: 'Nếu email tồn tại trong hệ thống, mã xác minh đã được gửi tới email đó.' };
    const email = dto.email.trim().toLowerCase();
    const user = await this.prisma.user.findFirst({ where: { email: { equals: email, mode: 'insensitive' } } });
    if (!user) return genericResponse;

    const latest = await this.prisma.passwordResetCode.findFirst({
      where: { userId: user.id },
      orderBy: { createdAt: 'desc' },
    });
    if (latest && Date.now() - latest.createdAt.getTime() < CODE_COOLDOWN_MS) {
      throw new BadRequestException('Bạn vừa yêu cầu mã, vui lòng đợi 1 phút rồi thử lại.');
    }

    const code = randomInt(0, 1_000_000).toString().padStart(6, '0');
    await this.prisma.$transaction([
      // Chỉ mã mới nhất có hiệu lực
      this.prisma.passwordResetCode.deleteMany({ where: { userId: user.id } }),
      this.prisma.passwordResetCode.create({
        data: { userId: user.id, codeHash: await bcrypt.hash(code, 10), expiresAt: new Date(Date.now() + CODE_TTL_MS) },
      }),
    ]);

    await this.mailService.send(
      user.email,
      `[MAGR] Mã xác minh đổi mật khẩu: ${code}`,
      `Xin chào ${user.name},\n\nMã xác minh đổi mật khẩu MAGR của bạn là: ${code}\nMã có hiệu lực trong 10 phút.\n\nNếu bạn không yêu cầu đổi mật khẩu, hãy bỏ qua email này.`,
      `<p>Xin chào <b>${user.name}</b>,</p><p>Mã xác minh đổi mật khẩu MAGR của bạn là:</p>` +
        `<p style="font-size:28px;font-weight:bold;letter-spacing:6px">${code}</p>` +
        `<p>Mã có hiệu lực trong 10 phút.</p><p style="color:#64748b">Nếu bạn không yêu cầu đổi mật khẩu, hãy bỏ qua email này.</p>`,
    );
    this.logger.log(`Đã gửi mã đổi mật khẩu cho user ${user.id}`);
    return genericResponse;
  }

  // Kiểm tra mã OTP rồi đặt mật khẩu mới; mọi phiên đăng nhập cũ bị vô hiệu hóa
  async resetPassword(dto: ResetPasswordDto) {
    const invalid = new BadRequestException('Mã xác minh không đúng hoặc đã hết hạn.');
    const email = dto.email.trim().toLowerCase();
    const user = await this.prisma.user.findFirst({ where: { email: { equals: email, mode: 'insensitive' } } });
    if (!user) throw invalid;

    const record = await this.prisma.passwordResetCode.findFirst({
      where: { userId: user.id, usedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
    });
    if (!record) throw invalid;
    if (record.attempts >= CODE_MAX_ATTEMPTS) {
      throw new BadRequestException('Bạn đã nhập sai quá nhiều lần. Vui lòng yêu cầu mã mới.');
    }

    const ok = await bcrypt.compare(dto.code, record.codeHash);
    if (!ok) {
      const attempts = record.attempts + 1;
      await this.prisma.passwordResetCode.update({ where: { id: record.id }, data: { attempts } });
      const left = CODE_MAX_ATTEMPTS - attempts;
      throw new BadRequestException(
        left > 0 ? `Mã xác minh không đúng (còn ${left} lần thử).` : 'Bạn đã nhập sai quá nhiều lần. Vui lòng yêu cầu mã mới.',
      );
    }

    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: user.id },
        data: { password: await bcrypt.hash(dto.newPassword, 10), passwordChangedAt: now },
      }),
      this.prisma.passwordResetCode.deleteMany({ where: { userId: user.id } }),
    ]);
    this.logger.log(`User ${user.id} đã đổi mật khẩu`);
    return { message: 'Đổi mật khẩu thành công. Vui lòng đăng nhập lại bằng mật khẩu mới.' };
  }
}
