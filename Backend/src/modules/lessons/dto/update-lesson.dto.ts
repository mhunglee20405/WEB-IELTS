import {
  IsString,
  IsOptional,
  IsDateString,
  IsUrl,
  IsEnum,
  MinLength,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { Transform } from 'class-transformer';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { LessonStatus, LessonType } from 'src/database/schemas/enums';

const emptyToUndefined = ({ value }: { value: unknown }) =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

export class UpdateLessonDto {
  @ApiPropertyOptional({ example: 'Reading Passage 1 — Updated' })
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(200)
  title?: string;

  @ApiPropertyOptional({ example: '2026-11-15T12:00:00.000Z' })
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsDateString()
  startAt?: string;

  @ApiPropertyOptional({ example: '2026-11-15T12:00:00.000Z' })
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsDateString()
  startTime?: string;

  @ApiPropertyOptional({ example: '2026-11-15T13:30:00.000Z' })
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsDateString()
  endAt?: string;

  @ApiPropertyOptional({ example: '2026-11-15T13:30:00.000Z' })
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsDateString()
  endTime?: string;

  @ApiPropertyOptional({ example: 'https://meet.google.com/abc-defg-hij' })
  @IsOptional()
  @IsString()
  @ValidateIf((_, value) => typeof value === 'string' && value.trim() !== '')
  @IsUrl({ protocols: ['https'], require_protocol: true })
  meetUrl?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  content?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  description?: string;

  @ApiPropertyOptional({ enum: LessonStatus })
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsEnum(LessonStatus)
  status?: LessonStatus;

  @ApiPropertyOptional({ enum: LessonType, example: LessonType.LIVE_MEET })
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsEnum(LessonType)
  type?: LessonType;

  @ApiPropertyOptional({ example: 'Asia/Ho_Chi_Minh' })
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsString()
  timezone?: string;

  @ApiPropertyOptional({ example: 'Giáo viên bận công tác' })
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsString()
  @MaxLength(500)
  cancelReason?: string;
}
