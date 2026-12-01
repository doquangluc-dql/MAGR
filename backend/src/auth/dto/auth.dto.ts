import { IsEmail, IsNotEmpty, IsEnum, IsOptional, MinLength, MaxLength, Matches } from 'class-validator';
import { Role } from '@prisma/client';

export class RegisterDto {
  @IsEmail()
  email: string;

  @IsNotEmpty()
  @MinLength(8, { message: 'Mật khẩu phải có ít nhất 8 ký tự' })
  @MaxLength(72) // bcrypt chỉ dùng 72 byte đầu
  password: string;

  @IsNotEmpty()
  @MaxLength(100)
  name: string;

  // Chỉ còn để tương thích ngược: tự đăng ký luôn là STUDENT, gửi TEACHER sẽ bị từ chối
  @IsOptional()
  @IsEnum(Role)
  role?: Role;
}

export class LoginDto {
  @IsEmail()
  email: string;

  @IsNotEmpty()
  password: string;
}

export class RequestPasswordCodeDto {
  @IsEmail()
  email: string;
}

export class ResetPasswordDto {
  @IsEmail()
  email: string;

  @Matches(/^\d{6}$/, { message: 'Mã xác minh gồm 6 chữ số' })
  code: string;

  @MinLength(8, { message: 'Mật khẩu mới phải có ít nhất 8 ký tự' })
  @MaxLength(72)
  newPassword: string;
}
