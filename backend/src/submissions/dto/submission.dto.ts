import { IsNotEmpty, IsString, IsArray, IsIn, ArrayMaxSize, ArrayNotEmpty } from 'class-validator';

// Chỉ nhận ảnh (không cho tải lên file thực thi, HTML, PDF...)
export const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];

export class GetPresignedUrlDto {
  @IsNotEmpty()
  @IsString()
  questionId: string;

  @IsIn(ALLOWED_IMAGE_TYPES, { message: 'Chỉ chấp nhận ảnh JPG, PNG, WEBP hoặc HEIC' })
  contentType: string;
}

export class ConfirmSubmissionDto {
  @IsNotEmpty()
  @IsString()
  questionId: string;

  @IsNotEmpty()
  @IsString()
  imageUrl: string;
}

export class TriggerGradingDto {
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(500)
  @IsString({ each: true })
  submissionIds: string[];
}
