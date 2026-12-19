import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsMongoId,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { DictationKind, ExamDifficulty, ExamTestStatus } from 'src/database/schemas/enums';

function preserveStrictBoolean({ obj, key }: { obj: Record<string, unknown>; key: string }) {
  const raw = obj?.[key];
  if (raw === true || raw === false) return raw;
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  return raw;
}

export class DictationSentenceInputDto {
  @ApiPropertyOptional({ description: 'Existing sentence subdocument ID when editing' })
  @ValidateIf((_o, v) => v !== undefined && v !== null && v !== '')
  @IsString()
  @MaxLength(64)
  id?: string | null;

  @ApiPropertyOptional({ example: 1 })
  @ValidateIf((_o, v) => v !== undefined)
  @Type(() => Number)
  @IsInt()
  @Min(1)
  order?: number;

  @ApiProperty({ example: 'Good morning, how can I help you today?' })
  @IsString()
  @MinLength(1)
  @MaxLength(1200)
  text: string;

  @ApiPropertyOptional({ example: 0 })
  @ValidateIf((_o, v) => v !== undefined && v !== null)
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  startTime?: number | null;

  @ApiPropertyOptional({ example: 4.5 })
  @ValidateIf((_o, v) => v !== undefined && v !== null)
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  endTime?: number | null;

  @ApiPropertyOptional()
  @ValidateIf((_o, v) => v !== undefined && v !== null && v !== '')
  @IsMongoId({ message: 'audioAssetId của câu không đúng định dạng ObjectId.' })
  audioAssetId?: string | null;

  @ApiPropertyOptional()
  @ValidateIf((_o, v) => v !== undefined && v !== null)
  @IsString()
  @MaxLength(1000)
  audioPlaybackUrl?: string | null;

  @ApiPropertyOptional({ example: 'Chào buổi sáng, tôi có thể giúp gì cho bạn hôm nay?' })
  @ValidateIf((_o, v) => v !== undefined && v !== null)
  @IsString()
  @MaxLength(1200)
  translationVi?: string | null;

  @ApiPropertyOptional({ example: 1 })
  @ValidateIf((_o, v) => v !== undefined && v !== null)
  @Type(() => Number)
  @IsInt()
  @Min(1)
  sectionOrdinal?: number | null;

  @ApiPropertyOptional({ example: 'Section 1 — Hotel Booking' })
  @ValidateIf((_o, v) => v !== undefined && v !== null)
  @IsString()
  @MaxLength(240)
  sectionTitle?: string | null;
}

export class CreateDictationExerciseDto {
  @ApiProperty({ example: 'IELTS Listening Part 1 — Hotel Reservation' })
  @IsString()
  @MinLength(1)
  @MaxLength(240)
  title: string;

  @ApiPropertyOptional({ example: 'Luyện nghe chép số điện thoại, tên riêng và ngày đặt phòng' })
  @ValidateIf((_o, v) => v !== undefined && v !== null)
  @IsString()
  @MaxLength(320)
  subtitle?: string | null;

  @ApiPropertyOptional()
  @ValidateIf((_o, v) => v !== undefined && v !== null)
  @IsString()
  @MaxLength(2000)
  description?: string | null;

  @ApiPropertyOptional({ enum: DictationKind, default: DictationKind.LISTENING_SECTION })
  @ValidateIf((_o, v) => v !== undefined)
  @IsEnum(DictationKind)
  kind?: DictationKind;

  @ApiPropertyOptional()
  @ValidateIf((_o, v) => v !== undefined && v !== null && v !== '')
  @IsMongoId({ message: 'sourceExamTestId không đúng định dạng ObjectId.' })
  sourceExamTestId?: string | null;

  @ApiPropertyOptional()
  @ValidateIf((_o, v) => v !== undefined && v !== null)
  @IsString()
  @MaxLength(64)
  sourcePartId?: string | null;

  @ApiPropertyOptional({ enum: ExamDifficulty, default: ExamDifficulty.INTERMEDIATE })
  @ValidateIf((_o, v) => v !== undefined)
  @IsEnum(ExamDifficulty)
  difficulty?: ExamDifficulty;

  @ApiPropertyOptional({ type: [String] })
  @ValidateIf((_o, v) => v !== undefined)
  @IsArray()
  @IsString({ each: true })
  tags?: string[];

  @ApiPropertyOptional()
  @ValidateIf((_o, v) => v !== undefined && v !== null && v !== '')
  @IsMongoId({ message: 'audioAssetId không đúng định dạng ObjectId.' })
  audioAssetId?: string | null;

  @ApiPropertyOptional()
  @ValidateIf((_o, v) => v !== undefined && v !== null)
  @IsString()
  @MaxLength(1000)
  audioPlaybackUrl?: string | null;

  @ApiProperty({ type: [DictationSentenceInputDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => DictationSentenceInputDto)
  sentences: DictationSentenceInputDto[];
}

export class UpdateDictationExerciseDto {
  @ApiPropertyOptional()
  @ValidateIf((_o, v) => v !== undefined)
  @IsString()
  @MinLength(1)
  @MaxLength(240)
  title?: string;

  @ApiPropertyOptional()
  @ValidateIf((_o, v) => v !== undefined && v !== null)
  @IsString()
  @MaxLength(320)
  subtitle?: string | null;

  @ApiPropertyOptional()
  @ValidateIf((_o, v) => v !== undefined && v !== null)
  @IsString()
  @MaxLength(2000)
  description?: string | null;

  @ApiPropertyOptional({ enum: DictationKind })
  @ValidateIf((_o, v) => v !== undefined)
  @IsEnum(DictationKind)
  kind?: DictationKind;

  @ApiPropertyOptional()
  @ValidateIf((_o, v) => v !== undefined && v !== null && v !== '')
  @IsMongoId({ message: 'sourceExamTestId không đúng định dạng ObjectId.' })
  sourceExamTestId?: string | null;

  @ApiPropertyOptional()
  @ValidateIf((_o, v) => v !== undefined && v !== null)
  @IsString()
  @MaxLength(64)
  sourcePartId?: string | null;

  @ApiPropertyOptional({ enum: ExamDifficulty })
  @ValidateIf((_o, v) => v !== undefined)
  @IsEnum(ExamDifficulty)
  difficulty?: ExamDifficulty;

  @ApiPropertyOptional({ type: [String] })
  @ValidateIf((_o, v) => v !== undefined)
  @IsArray()
  @IsString({ each: true })
  tags?: string[];

  @ApiPropertyOptional()
  @ValidateIf((_o, v) => v !== undefined && v !== null && v !== '')
  @IsMongoId({ message: 'audioAssetId không đúng định dạng ObjectId.' })
  audioAssetId?: string | null;

  @ApiPropertyOptional()
  @ValidateIf((_o, v) => v !== undefined && v !== null)
  @IsString()
  @MaxLength(1000)
  audioPlaybackUrl?: string | null;

  @ApiPropertyOptional({ type: [DictationSentenceInputDto] })
  @ValidateIf((_o, v) => v !== undefined)
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => DictationSentenceInputDto)
  sentences?: DictationSentenceInputDto[];

  @ApiPropertyOptional({ description: 'Optimistic concurrency revision for teacher authoring' })
  @ValidateIf((_o, v) => v !== undefined)
  @Type(() => Number)
  @IsInt()
  @Min(1)
  expectedEditRevision?: number;
}

export class ImportDictationFromListeningDto {
  @ApiProperty({ description: 'Source Listening ExamTest ID' })
  @IsMongoId({ message: 'examTestId không đúng định dạng ObjectId.' })
  examTestId: string;

  @ApiPropertyOptional({ description: 'Optional single Listening part ID to import as LISTENING_SECTION' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  partId?: string;
}

export class DictationQueryDto {
  @ApiPropertyOptional({ enum: ExamTestStatus })
  @IsOptional()
  @IsEnum(ExamTestStatus)
  status?: ExamTestStatus;

  @ApiPropertyOptional({ enum: DictationKind })
  @IsOptional()
  @IsEnum(DictationKind)
  kind?: DictationKind;

  @ApiPropertyOptional({ enum: DictationKind, description: 'Exclude a specific dictation kind (legacy untyped docs treated as LISTENING_SECTION)' })
  @IsOptional()
  @IsEnum(DictationKind)
  excludeKind?: DictationKind;

  @ApiPropertyOptional({ description: 'Filter exercises imported from a specific Listening ExamTest' })
  @IsOptional()
  @IsMongoId({ message: 'sourceExamTestId không đúng định dạng ObjectId.' })
  sourceExamTestId?: string;

  @ApiPropertyOptional({ description: 'Filter exercises imported from Listening tests the student has submitted' })
  @IsOptional()
  @Transform(preserveStrictBoolean)
  @IsBoolean()
  fromCompletedTests?: boolean;

  @ApiPropertyOptional({ enum: ExamDifficulty })
  @IsOptional()
  @IsEnum(ExamDifficulty)
  difficulty?: ExamDifficulty;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  search?: string;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ default: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

export class DictationSentenceStatInputDto {
  @ApiPropertyOptional()
  @ValidateIf((_o, v) => v !== undefined && v !== null && v !== '')
  @IsString()
  @MaxLength(64)
  sentenceId?: string;

  @ApiProperty()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  sentenceIndex: number;

  @ApiProperty()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(50)
  listenCount: number;

  @ApiProperty()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  attempts: number;

  @ApiProperty()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(5)
  hintsUsed: number;

  @ApiProperty()
  @Transform(preserveStrictBoolean)
  @IsBoolean()
  completed: boolean;

  @ApiPropertyOptional()
  @ValidateIf((_o, v) => v !== undefined)
  @Transform(preserveStrictBoolean)
  @IsBoolean()
  incomplete?: boolean;

  @ApiPropertyOptional()
  @ValidateIf((_o, v) => v !== undefined)
  @Transform(preserveStrictBoolean)
  @IsBoolean()
  skipped?: boolean;

  @ApiPropertyOptional()
  @ValidateIf((_o, v) => v !== undefined && v !== null)
  @IsString()
  @MaxLength(1200)
  userText?: string;
}

export class SaveDictationProgressDto {
  @ApiProperty()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  currentSentenceIndex: number;

  @ApiProperty({ type: [Number] })
  @IsArray()
  @Type(() => Number)
  @IsInt({ each: true })
  completedSentenceIndices: number[];

  @ApiPropertyOptional({ type: [String] })
  @ValidateIf((_o, v) => v !== undefined)
  @IsArray()
  @IsString({ each: true })
  completedSentenceIds?: string[];

  @ApiPropertyOptional({ type: [String] })
  @ValidateIf((_o, v) => v !== undefined)
  @IsArray()
  @IsString({ each: true })
  incompleteSentenceIds?: string[];

  @ApiPropertyOptional({ type: [Number] })
  @ValidateIf((_o, v) => v !== undefined)
  @IsArray()
  @Type(() => Number)
  @IsInt({ each: true })
  incompleteSentenceIndices?: number[];

  @ApiPropertyOptional({ type: [DictationSentenceStatInputDto] })
  @ValidateIf((_o, v) => v !== undefined)
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => DictationSentenceStatInputDto)
  sentenceStats?: DictationSentenceStatInputDto[];

  @ApiPropertyOptional()
  @ValidateIf((_o, v) => v !== undefined)
  @Type(() => Number)
  @IsInt()
  @Min(0)
  totalListens?: number;

  @ApiPropertyOptional()
  @ValidateIf((_o, v) => v !== undefined)
  @Transform(preserveStrictBoolean)
  @IsBoolean()
  completed?: boolean;

  @ApiPropertyOptional({ description: 'Session reset counter to reject stale saves across resets' })
  @ValidateIf((_o, v) => v !== undefined)
  @Type(() => Number)
  @IsInt()
  @Min(0)
  resetCount?: number;

  @ApiPropertyOptional({ description: 'Expected exercise contentVersion seen by the client' })
  @ValidateIf((_o, v) => v !== undefined)
  @Type(() => Number)
  @IsInt()
  @Min(1)
  contentVersion?: number;

  @ApiPropertyOptional({ description: 'Expected progress revision for optimistic concurrency' })
  @ValidateIf((_o, v) => v !== undefined)
  @Type(() => Number)
  @IsInt()
  @Min(0)
  expectedRevision?: number;
}
