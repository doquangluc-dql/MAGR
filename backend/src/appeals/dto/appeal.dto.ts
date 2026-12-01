import { IsString, IsOptional, IsNotEmpty, IsIn, MaxLength } from 'class-validator';

export class CreateAppealDto {
  @IsString()
  @IsNotEmpty()
  submissionId: string;

  // Bỏ trống = phản ánh chung cho cả câu hỏi
  @IsOptional()
  @IsString()
  rubricStepId?: string;

  @IsString()
  @IsNotEmpty({ message: 'Vui lòng nhập tiêu đề phản ánh' })
  @MaxLength(120, { message: 'Tiêu đề tối đa 120 ký tự' })
  title: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  content: string;
}

export class UpdateAppealDto {
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  teacherReply?: string;

  @IsOptional()
  @IsIn(['OPEN', 'RESOLVED'])
  status?: 'OPEN' | 'RESOLVED';
}
