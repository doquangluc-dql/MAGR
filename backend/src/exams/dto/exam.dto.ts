import { IsString, IsArray, IsOptional, IsBoolean, IsDateString, ValidateIf } from 'class-validator';

export class CreateExamDto {
  @IsString()
  title: string;

  // ISO 8601, vd. "2026-12-20T23:59:00.000Z"; bỏ trống = không có hạn nộp
  @IsOptional()
  @IsDateString({}, { message: 'Hạn nộp không hợp lệ' })
  deadline?: string;
}

export class SetDeadlineDto {
  // null = bỏ hạn nộp
  @ValidateIf((o) => o.deadline !== null)
  @IsDateString({}, { message: 'Hạn nộp không hợp lệ' })
  deadline: string | null;
}

export class EnrollStudentsDto {
  @IsOptional()
  @IsArray()
  studentIds?: string[];

  @IsOptional()
  @IsString()
  email?: string;

  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsBoolean()
  isNewAccount?: boolean;
}
export class ImportStudentsDto {
  @IsArray()
  students: { mssv: string; name: string }[];
}
