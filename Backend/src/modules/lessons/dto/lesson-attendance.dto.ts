import {
  IsArray,
  IsDateString,
  IsMongoId,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { Transform } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

const emptyToUndefined = ({ value }: { value: unknown }) =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

export class UpdateLessonAttendanceDto {
  @ApiProperty({
    type: [String],
    example: ['6763b1f00000000000000001'],
    description: 'Enrolled student ObjectIds marked absent for this lesson',
  })
  @IsArray()
  @IsMongoId({ each: true })
  absentStudentIds: string[];
}

export class CancelLessonDto {
  @ApiPropertyOptional({ example: 'Giáo viên bận công tác đột xuất' })
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;

  @ApiPropertyOptional({ example: '2026-12-22T12:00:00.000Z' })
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsDateString()
  makeupStartAt?: string;

  @ApiPropertyOptional({ example: '2026-12-22T13:30:00.000Z' })
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsDateString()
  makeupEndAt?: string;

  @ApiPropertyOptional({ example: 'Học bù: Reading Passage 1' })
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(200)
  makeupTitle?: string;
}

export class CalendarFeedQueryDto {
  @ApiPropertyOptional({ example: '2026-12-01T00:00:00.000Z' })
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsDateString()
  from?: string;

  @ApiPropertyOptional({ example: '2026-12-31T23:59:59.999Z' })
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsDateString()
  to?: string;

  @ApiPropertyOptional({ description: 'Optional course ObjectId filter' })
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsMongoId()
  courseId?: string;
}
