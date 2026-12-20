import {
  IsArray,
  ArrayNotEmpty,
  ArrayUnique,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsMongoId,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { ExtensionRequestStatus } from 'src/database/schemas/enums';
import { IsValidVnDate } from 'src/common/decorators/is-valid-vn-date.decorator';

export class CreateExtensionRequestDto {
  @ApiProperty({ description: 'StudentAssignment ObjectId' })
  @IsMongoId()
  studentAssignmentId: string;

  @ApiProperty({
    example: '2026-12-05T23:59:59.999Z',
    description: 'Requested new deadline (must be later than current effective deadline)',
  })
  @IsDateString()
  requestedDeadlineAt: string;

  @ApiProperty({
    example: 'Bị ốm đột xuất phải đi khám tại bệnh viện, xin phép lùi hạn nộp 2 ngày.',
    description: 'Reason for requesting extension',
  })
  @IsString()
  @MinLength(10)
  @MaxLength(500)
  reason: string;
}

export class CreateDayExtensionRequestDto {
  @ApiProperty({ example: '2026-12-20', description: 'Target Asia/Ho_Chi_Minh date (YYYY-MM-DD)' })
  @IsValidVnDate({ message: 'dateVn must be a valid calendar date (YYYY-MM-DD)' })
  dateVn: string;

  @ApiProperty({ example: 2, minimum: 1, maximum: 7 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(7)
  extendDays: number;

  @ApiPropertyOptional({
    example: 'Em bị ốm nên xin phép gia hạn cả ngày hôm nay.',
    description: 'Optional for AUTO_QUOTA; required non-empty (max 500 chars) for MANUAL_REVIEW',
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;

  @ApiPropertyOptional({
    default: false,
    description: 'Set true to request manual teacher review instead of consuming auto-quota',
  })
  @IsOptional()
  @IsBoolean()
  requestManualReview?: boolean;
}

export class ReviewBatchExtensionDto {
  @ApiProperty({ type: [String] })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayUnique()
  @IsString({ each: true })
  expectedItems: string[];

  @ApiProperty({
    enum: [ExtensionRequestStatus.APPROVED, ExtensionRequestStatus.REJECTED],
  })
  @Transform(({ value }) => (typeof value === 'string' ? value.toLowerCase() : value))
  @IsEnum([ExtensionRequestStatus.APPROVED, ExtensionRequestStatus.REJECTED], {
    message: 'status must be either approved or rejected',
  })
  status: ExtensionRequestStatus.APPROVED | ExtensionRequestStatus.REJECTED;

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reviewNote?: string;
}

