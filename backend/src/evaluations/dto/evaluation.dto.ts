import { IsNotEmpty, IsNumber, IsBoolean, IsArray, ValidateNested, IsString, IsOptional } from 'class-validator';
import { Type } from 'class-transformer';

export class OverrideStepDto {
  @IsNotEmpty()
  @IsString()
  stepEvaluationId: string;

  @IsNotEmpty()
  @IsBoolean()
  isMarkedIncorrect: boolean;

  @IsString()
  teacherFeedback: string;

  // Danh sách khoanh lỗi giữ lại (giáo viên có thể gỡ khoanh sai); bỏ trống = không đổi
  @IsOptional()
  @IsArray()
  errorMarks?: any[];
}

export class OverrideEvaluationDto {
  @IsNotEmpty()
  @IsNumber()
  totalScore: number;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => OverrideStepDto)
  steps: OverrideStepDto[];
}
