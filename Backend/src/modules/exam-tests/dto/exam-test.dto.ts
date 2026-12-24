import {
  IsString,
  IsEnum,
  IsOptional,
  IsNumber,
  IsInt,
  Min,
  Max,
  IsBoolean,
  IsArray,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ExamSkill,
  ExamMode,
  ExamDifficulty,
  ExamPreset,
  ExamTestPurpose,
  ExamTestStatus,
  PartType,
  ExamQuestionType,
} from 'src/database/schemas/enums';

export class ExamOptionDto {
  @ApiProperty({ example: 'A' })
  @IsString()
  key: string;

  @ApiProperty({ example: 'Option A description' })
  @IsString()
  text: string;
}

export class ExamGradingDto {
  @ApiProperty({ example: ['A', 'TRUE'] })
  @IsArray()
  @IsString({ each: true })
  acceptedKeys: string[];

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  caseSensitive?: boolean;

  @ApiPropertyOptional({ example: 3 })
  @IsOptional()
  @IsNumber()
  @Min(1)
  maxWords?: number;
}

export class ExamQuestionDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  id?: string;

  @ApiProperty({ example: 1 })
  @IsNumber()
  @Min(1)
  number: number;

  @ApiProperty({ example: 'The study concluded that...' })
  @IsString()
  prompt: string;

  @ApiProperty({ enum: ExamQuestionType, example: ExamQuestionType.MULTIPLE_CHOICE_SINGLE })
  @IsEnum(ExamQuestionType)
  type: ExamQuestionType;

  @ApiProperty({ example: 1 })
  @IsNumber()
  @Min(0)
  points: number;

  @ApiPropertyOptional({ type: [ExamOptionDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ExamOptionDto)
  options?: ExamOptionDto[];

  @ApiPropertyOptional({ type: ExamGradingDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => ExamGradingDto)
  grading?: ExamGradingDto;

  @ApiPropertyOptional({ example: 'Từ "mitigate" mang nghĩa làm dịu/giảm nhẹ tác động.' })
  @IsOptional()
  @IsString()
  explanation?: string;

  @ApiPropertyOptional({ example: 2 })
  @IsOptional()
  @IsInt()
  @Min(1)
  maxSelections?: number;

  @ApiPropertyOptional({ description: 'Optional diagram / map / chart image URL' })
  @IsOptional()
  @IsString()
  diagramImageUrl?: string;

  @ApiPropertyOptional({ example: '(1)', description: 'Optional blank label for completion items' })
  @IsOptional()
  @IsString()
  blankLabel?: string;

  @ApiPropertyOptional({
    example: 'Paragraph B',
    description: 'Teacher/review reference paragraph locator (hidden during active student exams)',
  })
  @IsOptional()
  @IsString()
  referenceParagraph?: string;
}

export class CreateExamTestDto {
  @ApiProperty({ example: 'IELTS Reading Practice Test 01' })
  @IsString()
  title: string;

  @ApiPropertyOptional({ example: 'Đề luyện tập chuyên sâu' })
  @IsOptional()
  @IsString()
  subtitle?: string;

  @ApiProperty({ enum: ExamSkill, example: ExamSkill.READING })
  @IsEnum(ExamSkill)
  skill: ExamSkill;

  @ApiPropertyOptional({ example: 'Luyện tập Reading 3 passages' })
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional({ enum: ExamDifficulty, example: ExamDifficulty.TARGET_65 })
  @IsOptional()
  @IsString()
  difficulty?: string;

  @ApiPropertyOptional({ example: ['Academic', 'Reading'] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  tags?: string[];

  @ApiPropertyOptional({ enum: ExamPreset, default: ExamPreset.IELTS_ACADEMIC })
  @IsOptional()
  @IsEnum(ExamPreset)
  examPreset?: ExamPreset;

  @ApiPropertyOptional({ enum: ExamMode, isArray: true, default: [ExamMode.PART, ExamMode.FULL] })
  @IsOptional()
  @IsArray()
  @IsEnum(ExamMode, { each: true })
  allowedModes?: ExamMode[];

  @ApiPropertyOptional({ default: 70, minimum: 0, maximum: 100 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  passScore?: number;

  @ApiPropertyOptional({ example: 3600, description: 'Duration in seconds for full test' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(10800)
  fullDurationSeconds?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(86400)
  retryDurationSeconds?: number;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  translationEnabled?: boolean;

  @ApiPropertyOptional({ enum: ExamTestPurpose, default: ExamTestPurpose.PRACTICE })
  @IsOptional()
  @IsEnum(ExamTestPurpose)
  purpose?: ExamTestPurpose;

  @ApiPropertyOptional({ example: 'Q1-2027' })
  @IsOptional()
  @IsString()
  forecastQuarter?: string;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  forecastImageUrls?: string[];
}

class PartTimingDto {
  @IsString()
  id: string;

  @IsInt()
  @Min(0)
  @Max(10800)
  durationSeconds: number;
}

export class UpdateExamTestDto {
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PartTimingDto)
  publishedPartTimings?: PartTimingDto[];

  @ApiPropertyOptional({ example: 'Updated title' })
  @IsOptional()
  @IsString()
  title?: string;

  @ApiPropertyOptional({ example: 'Updated subtitle' })
  @IsOptional()
  @IsString()
  subtitle?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional({ enum: ExamDifficulty, example: ExamDifficulty.TARGET_65 })
  @IsOptional()
  @IsString()
  difficulty?: string;

  @ApiPropertyOptional({ example: ['Academic', 'Reading'] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  tags?: string[];

  @ApiPropertyOptional({ enum: ExamPreset })
  @IsOptional()
  @IsEnum(ExamPreset)
  examPreset?: ExamPreset;

  @ApiPropertyOptional({ enum: ExamMode, isArray: true })
  @IsOptional()
  @IsArray()
  @IsEnum(ExamMode, { each: true })
  allowedModes?: ExamMode[];

  @ApiPropertyOptional({ minimum: 0, maximum: 100 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  passScore?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(10800)
  fullDurationSeconds?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(86400)
  retryDurationSeconds?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  translationEnabled?: boolean;

  @ApiPropertyOptional({ enum: ExamTestPurpose })
  @IsOptional()
  @IsEnum(ExamTestPurpose)
  purpose?: ExamTestPurpose;

  @ApiPropertyOptional({ example: 'Q1-2027' })
  @IsOptional()
  @IsString()
  forecastQuarter?: string;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  forecastImageUrls?: string[];
}

export class CreateExamPartDto {
  @ApiPropertyOptional({ description: 'Optional existing ExamPart ObjectId to preserve across re-sync' })
  @IsOptional()
  @IsString()
  id?: string;

  @ApiProperty({ enum: PartType, example: PartType.PASSAGE })
  @IsEnum(PartType)
  type: PartType;

  @ApiProperty({ example: 1 })
  @IsNumber()
  @Min(1)
  ordinal: number;

  @ApiProperty({ example: 'Passage 1 — The History of Glass' })
  @IsString()
  title: string;

  @ApiPropertyOptional({ example: '<p>Glass was first produced in...</p>' })
  @IsOptional()
  @IsString()
  contentHtml?: string;

  @ApiPropertyOptional({ description: 'Reference Vietnamese translation unlocked after student submits translation' })
  @IsOptional()
  @IsString()
  sampleTranslationHtml?: string;

  @ApiPropertyOptional({ example: 30, description: 'Minimum word count required for student translation submission' })
  @IsOptional()
  @IsNumber()
  @Min(1)
  minTranslationWords?: number;

  @ApiPropertyOptional({ description: 'Asset ObjectId for audio' })
  @IsOptional()
  @IsString()
  audioAssetId?: string;

  @ApiPropertyOptional({ description: 'Direct audio playback stream URL' })
  @IsOptional()
  @IsString()
  audioPlaybackUrl?: string;

  @ApiPropertyOptional({ description: 'Audio transcript for teacher and review' })
  @IsOptional()
  @IsString()
  transcript?: string;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  audioAllowPause?: boolean;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  audioAllowSeek?: boolean;

  @ApiPropertyOptional({ default: null })
  @IsOptional()
  @IsNumber()
  audioMaxPlayCount?: number;

  @ApiPropertyOptional({ example: 1200 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(10800)
  durationSeconds?: number;
}

export class UpdateExamPartDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  title?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  @Min(1)
  ordinal?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  contentHtml?: string;

  @ApiPropertyOptional({ description: 'Reference Vietnamese translation unlocked after student submits translation' })
  @IsOptional()
  @IsString()
  sampleTranslationHtml?: string;

  @ApiPropertyOptional({ example: 30, description: 'Minimum word count required for student translation submission' })
  @IsOptional()
  @IsNumber()
  @Min(1)
  minTranslationWords?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  audioAssetId?: string;

  @ApiPropertyOptional({ description: 'Direct audio playback stream URL' })
  @IsOptional()
  @IsString()
  audioPlaybackUrl?: string;

  @ApiPropertyOptional({ description: 'Audio transcript for teacher and review' })
  @IsOptional()
  @IsString()
  transcript?: string;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  audioAllowPause?: boolean;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  audioAllowSeek?: boolean;

  @ApiPropertyOptional({ default: null })
  @IsOptional()
  @IsNumber()
  audioMaxPlayCount?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(10800)
  durationSeconds?: number;
}

export class CreateQuestionGroupDto {
  @ApiPropertyOptional({ example: 'Questions 1–5' })
  @IsOptional()
  @IsString()
  title?: string;

  @ApiPropertyOptional({ example: 'Choose TRUE, FALSE or NOT GIVEN' })
  @IsOptional()
  @IsString()
  instruction?: string;

  @ApiProperty({ enum: ExamQuestionType, example: ExamQuestionType.TRUE_FALSE_NOT_GIVEN })
  @IsEnum(ExamQuestionType)
  type: ExamQuestionType;

  @ApiProperty({ example: 1 })
  @IsNumber()
  @Min(1)
  order: number;

  @ApiPropertyOptional({ type: [ExamOptionDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ExamOptionDto)
  sharedOptions?: ExamOptionDto[];

  @ApiPropertyOptional({ example: 3 })
  @IsOptional()
  @IsNumber()
  @Min(1)
  maxWords?: number;

  @ApiPropertyOptional({ example: 2 })
  @IsOptional()
  @IsInt()
  @Min(1)
  maxSelections?: number;

  @ApiPropertyOptional({ description: 'Diagram / map / chart image URL' })
  @IsOptional()
  @IsString()
  diagramImageUrl?: string;

  @ApiPropertyOptional({ description: 'Rich formatted HTML stimulus with numbered blanks' })
  @IsOptional()
  @IsString()
  summaryTemplateHtml?: string;

  @ApiProperty({ type: [ExamQuestionDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ExamQuestionDto)
  questions: ExamQuestionDto[];
}

export class UpdateQuestionGroupDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  title?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  instruction?: string;

  @ApiPropertyOptional({ enum: ExamQuestionType })
  @IsOptional()
  @IsEnum(ExamQuestionType)
  type?: ExamQuestionType;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  @Min(1)
  order?: number;

  @ApiPropertyOptional({ type: [ExamOptionDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ExamOptionDto)
  sharedOptions?: ExamOptionDto[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  @Min(1)
  maxWords?: number;

  @ApiPropertyOptional({ example: 2 })
  @IsOptional()
  @IsInt()
  @Min(1)
  maxSelections?: number;

  @ApiPropertyOptional({ description: 'Diagram / map / chart image URL' })
  @IsOptional()
  @IsString()
  diagramImageUrl?: string;

  @ApiPropertyOptional({ description: 'Rich formatted HTML stimulus with numbered blanks' })
  @IsOptional()
  @IsString()
  summaryTemplateHtml?: string;

  @ApiPropertyOptional({ type: [ExamQuestionDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ExamQuestionDto)
  questions?: ExamQuestionDto[];
}

export class ReplaceQuestionGroupDto extends CreateQuestionGroupDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  id?: string;
}

export class ReplaceExamPartDto extends CreateExamPartDto {
  @ApiPropertyOptional({ type: [ReplaceQuestionGroupDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ReplaceQuestionGroupDto)
  questionGroups?: ReplaceQuestionGroupDto[];
}

export class ReplaceExamStructureDto {
  @ApiProperty({ type: [ReplaceExamPartDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ReplaceExamPartDto)
  parts: ReplaceExamPartDto[];
}

export class ExamTestQueryDto {
  @ApiPropertyOptional({ enum: ExamSkill })
  @IsOptional()
  @IsEnum(ExamSkill)
  skill?: ExamSkill;

  @ApiPropertyOptional({ enum: ExamMode })
  @IsOptional()
  @IsEnum(ExamMode)
  mode?: ExamMode;

  @ApiPropertyOptional({ enum: ExamDifficulty, example: ExamDifficulty.TARGET_65 })
  @IsOptional()
  @IsString()
  difficulty?: string;

  @ApiPropertyOptional({ example: 'Cambridge' })
  @IsOptional()
  @IsString()
  search?: string;

  @ApiPropertyOptional({ enum: ExamTestStatus })
  @IsOptional()
  @IsEnum(ExamTestStatus)
  status?: ExamTestStatus;

  @ApiPropertyOptional({ enum: ExamTestPurpose })
  @IsOptional()
  @IsEnum(ExamTestPurpose)
  purpose?: ExamTestPurpose;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({ default: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  @Max(100)
  limit?: number = 20;
}

