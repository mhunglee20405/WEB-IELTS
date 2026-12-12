import {
  IsOptional,
  IsEnum,
  IsIn,
  IsInt,
  Min,
  Max,
  IsMongoId,
  IsDateString,
  IsString,
} from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { AssignmentStatus, StudentAssignmentStatus } from 'src/database/schemas/enums';

function normalizeAssignmentQueryStatus(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const lower = value.trim().toLowerCase();
  if (lower === 'active') return AssignmentStatus.PUBLISHED;
  return lower;
}

const VALID_STUDENT_QUERY_STATUSES = [
  ...Object.values(StudentAssignmentStatus),
  ...Object.values(AssignmentStatus),
] as const;

export class AssignmentQueryDto {
  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 20;

  @ApiPropertyOptional({ description: 'Filter by Course ObjectId' })
  @IsOptional()
  @IsMongoId()
  courseId?: string;

  @ApiPropertyOptional({ enum: VALID_STUDENT_QUERY_STATUSES })
  @IsOptional()
  @Transform(({ value }) => normalizeAssignmentQueryStatus(value))
  @IsIn(VALID_STUDENT_QUERY_STATUSES)
  status?: AssignmentStatus | StudentAssignmentStatus;

  @ApiPropertyOptional({ example: '2026-11-20', description: 'Filter by assigned VN date (YYYY-MM-DD)' })
  @IsOptional()
  @IsString()
  assignedDate?: string;

  @ApiPropertyOptional({ description: 'Filter openAt >= from' })
  @IsOptional()
  @IsDateString()
  from?: string;

  @ApiPropertyOptional({ description: 'Filter deadlineAt <= to' })
  @IsOptional()
  @IsDateString()
  to?: string;
}

const STUDENT_TABS = ['all', 'today', 'open', 'upcoming', 'passed', 'failed', 'overdue'] as const;

export class StudentAssignmentQueryDto {
  @ApiPropertyOptional({ enum: [...STUDENT_TABS] })
  @IsOptional()
  @IsIn(STUDENT_TABS)
  tab?: typeof STUDENT_TABS[number];

  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 20;

  @ApiPropertyOptional({ description: 'Filter by Course ObjectId' })
  @IsOptional()
  @IsMongoId()
  courseId?: string;

  @ApiPropertyOptional({
    enum: [
      StudentAssignmentStatus.NOT_STARTED,
      StudentAssignmentStatus.IN_PROGRESS,
      StudentAssignmentStatus.SUBMITTED,
      StudentAssignmentStatus.PASSED,
      StudentAssignmentStatus.OVERDUE,
      StudentAssignmentStatus.EXCUSED,
    ],
  })
  @IsOptional()
  @Transform(({ value }) => normalizeAssignmentQueryStatus(value))
  @IsIn(VALID_STUDENT_QUERY_STATUSES)
  status?: StudentAssignmentStatus | AssignmentStatus;

  @ApiPropertyOptional({ example: '2026-11-20', description: 'Filter by assigned VN date (YYYY-MM-DD)' })
  @IsOptional()
  @IsString()
  assignedDate?: string;

  @ApiPropertyOptional({ description: 'Filter openAt >= from' })
  @IsOptional()
  @IsDateString()
  from?: string;

  @ApiPropertyOptional({ description: 'Filter deadlineAt <= to' })
  @IsOptional()
  @IsDateString()
  to?: string;
}

