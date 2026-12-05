import {
  IsArray,
  ValidateNested,
  ArrayMinSize,
  IsDefined,
  IsOptional,
  IsString,
  IsDateString,
  MinLength,
  MaxLength,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { SubmissionAnswerDto } from './submission-answer.dto';

export class CreateSubmissionDto {
  @ApiProperty({ type: [SubmissionAnswerDto], description: 'List of student answers' })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => SubmissionAnswerDto)
  answers: SubmissionAnswerDto[];
}

export class SubmitStudentAssignmentAnswersDto {
  @ApiProperty({
    description: 'Student answers as array of { questionId, value } or map { [questionId]: value }',
  })
  @IsDefined()
  answers: Array<{ questionId: string; value: unknown }> | Record<string, unknown>;
}

export class StudentAssignmentTranslationDto {
  @ApiPropertyOptional({ description: 'Vietnamese translation text' })
  @IsOptional()
  @IsString()
  @MaxLength(50000)
  translatedText?: string;

  @ApiPropertyOptional({ description: 'Vietnamese translation text (alias)' })
  @IsOptional()
  @IsString()
  @MaxLength(50000)
  textVi?: string;
}

export class StudentAssignmentExtensionDto {
  @ApiPropertyOptional({ example: '2026-12-10T23:00:00.000Z' })
  @IsOptional()
  @IsDateString()
  requestedDeadlineAt?: string;

  @ApiPropertyOptional({ example: '2026-12-10T23:00:00.000Z' })
  @IsOptional()
  @IsDateString()
  requestedDueAt?: string;

  @ApiProperty({ example: 'Em bị sốt xuất huyết phải nhập viện theo dõi.' })
  @IsString()
  @MinLength(5)
  @MaxLength(1000)
  reason: string;
}
