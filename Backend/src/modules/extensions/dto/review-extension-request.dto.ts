import { IsEnum, IsOptional, IsString, MaxLength, IsDateString } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { ExtensionRequestStatus } from 'src/database/schemas/enums';

export class ReviewExtensionRequestDto {
  @ApiPropertyOptional({
    enum: [ExtensionRequestStatus.APPROVED, ExtensionRequestStatus.REJECTED],
    description: 'Decision status',
  })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.toLowerCase() : value))
  @IsEnum([ExtensionRequestStatus.APPROVED, ExtensionRequestStatus.REJECTED], {
    message: 'status must be either approved or rejected',
  })
  status?: ExtensionRequestStatus.APPROVED | ExtensionRequestStatus.REJECTED;

  @ApiPropertyOptional({
    enum: [ExtensionRequestStatus.APPROVED, ExtensionRequestStatus.REJECTED],
    description: 'Alternative alias for status',
  })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.toLowerCase() : value))
  @IsEnum([ExtensionRequestStatus.APPROVED, ExtensionRequestStatus.REJECTED], {
    message: 'decision must be either approved or rejected',
  })
  decision?: ExtensionRequestStatus.APPROVED | ExtensionRequestStatus.REJECTED;

  @ApiPropertyOptional({
    example: 'Đồng ý gia hạn thêm 2 ngày, chú ý hoàn thành đúng hạn mới.',
    description: 'Teacher/Admin comment on the review decision',
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reviewNote?: string;

  @ApiPropertyOptional({
    description: 'Alternative alias for reviewNote',
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  decisionNote?: string;

  @ApiPropertyOptional({
    description: 'Alternative alias for reviewNote in /decision endpoint',
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;

  @ApiPropertyOptional({
    description: 'Alternative alias for reviewNote in /decision endpoint',
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;

  @ApiPropertyOptional({
    example: '2026-12-05T23:59:59.999Z',
    description: 'Optional custom approved deadline override. Defaults to student requested deadline.',
  })
  @IsOptional()
  @IsDateString()
  approvedDeadlineAt?: string;
}

