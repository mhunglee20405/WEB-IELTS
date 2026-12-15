import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsArray,
  IsEnum,
  IsInt,
  IsMongoId,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { VocabPartOfSpeech } from 'src/database/schemas/passage-vocab.schema';
import { VocabReviewStatus } from 'src/database/schemas/user-vocab-notebook.schema';

export class CreatePassageVocabItemDto {
  @ApiPropertyOptional({ description: 'Optional client/item ID' })
  @IsOptional()
  @IsString()
  id?: string;

  @ApiPropertyOptional({ description: 'Parent ExamTest ObjectId' })
  @IsOptional()
  @IsString()
  testId?: string;

  @ApiPropertyOptional({ example: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  partNumber?: number;

  @ApiProperty({ example: 'bioluminescence' })
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  word: string;

  @ApiProperty({ enum: VocabPartOfSpeech, default: VocabPartOfSpeech.NOUN })
  @IsOptional()
  @IsEnum(VocabPartOfSpeech)
  partOfSpeech?: VocabPartOfSpeech;

  @ApiPropertyOptional({ example: '/ˌbaɪ.oʊˌluː.mɪˈnes.əns/' })
  @IsOptional()
  @IsString()
  @MaxLength(160)
  ipa?: string;

  @ApiProperty({ example: 'hiện tượng phát quang sinh học' })
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  meaningVi: string;

  @ApiPropertyOptional({ example: 'glow = emit light = produce natural illumination' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  paraphraseNote?: string;

  @ApiPropertyOptional({ example: 'Deep-sea creatures rely on bioluminescence to attract prey.' })
  @IsOptional()
  @IsString()
  @MaxLength(1200)
  contextSentence?: string;
}

export class UpdatePassageVocabItemDto {
  @ApiPropertyOptional()
  @ValidateIf((_o, v) => v !== undefined)
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  word?: string;

  @ApiPropertyOptional({ enum: VocabPartOfSpeech })
  @ValidateIf((_o, v) => v !== undefined)
  @IsEnum(VocabPartOfSpeech)
  partOfSpeech?: VocabPartOfSpeech;

  @ApiPropertyOptional()
  @ValidateIf((_o, v) => v !== undefined)
  @IsString()
  @MaxLength(160)
  ipa?: string;

  @ApiPropertyOptional()
  @ValidateIf((_o, v) => v !== undefined)
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  meaningVi?: string;

  @ApiPropertyOptional()
  @ValidateIf((_o, v) => v !== undefined)
  @IsString()
  @MaxLength(500)
  paraphraseNote?: string;

  @ApiPropertyOptional()
  @ValidateIf((_o, v) => v !== undefined)
  @IsString()
  @MaxLength(1200)
  contextSentence?: string;
}

export class SyncPassageVocabDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  testId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  partNumber?: number;

  @ApiProperty({ type: [CreatePassageVocabItemDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreatePassageVocabItemDto)
  items: CreatePassageVocabItemDto[];
}

export class CreateUserVocabDto {
  @ApiProperty({ description: 'Source Reading passage ObjectId (required)' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsMongoId({ message: 'passageId không đúng định dạng ObjectId.' })
  passageId: string;

  @ApiPropertyOptional()
  @ValidateIf((_o, v) => v !== undefined && v !== null && v !== '')
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsMongoId({ message: 'testId không đúng định dạng ObjectId.' })
  testId?: string;

  @ApiPropertyOptional()
  @ValidateIf((_o, v) => v !== undefined)
  @IsString()
  @MaxLength(240)
  sourcePassageTitle?: string;

  @ApiPropertyOptional()
  @ValidateIf((_o, v) => v !== undefined)
  @IsString()
  @MaxLength(240)
  sourceTestTitle?: string;

  @ApiPropertyOptional()
  @ValidateIf((_o, v) => v !== undefined && v !== null && v !== '')
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsMongoId({ message: 'sourcePassageVocabId không đúng định dạng ObjectId.' })
  sourcePassageVocabId?: string;

  @ApiProperty({ example: 'ubiquitous' })
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  word: string;

  @ApiPropertyOptional({ enum: VocabPartOfSpeech, default: VocabPartOfSpeech.NOUN })
  @ValidateIf((_o, v) => v !== undefined)
  @IsEnum(VocabPartOfSpeech)
  partOfSpeech?: VocabPartOfSpeech;

  @ApiPropertyOptional()
  @ValidateIf((_o, v) => v !== undefined)
  @IsString()
  @MaxLength(160)
  ipa?: string;

  @ApiPropertyOptional({ example: 'phổ biến khắp nơi' })
  @ValidateIf((_o, v) => v !== undefined)
  @IsString()
  @MaxLength(500)
  meaningVi?: string;

  @ApiPropertyOptional()
  @ValidateIf((_o, v) => v !== undefined)
  @IsString()
  @MaxLength(1200)
  contextSentence?: string;

  @ApiPropertyOptional()
  @ValidateIf((_o, v) => v !== undefined)
  @IsString()
  @MaxLength(1000)
  personalNote?: string;

  @ApiPropertyOptional()
  @ValidateIf((_o, v) => v !== undefined)
  @IsString()
  @MaxLength(500)
  paraphraseNote?: string;

  @ApiPropertyOptional({ enum: VocabReviewStatus, default: VocabReviewStatus.LEARNING })
  @ValidateIf((_o, v) => v !== undefined)
  @IsEnum(VocabReviewStatus)
  status?: VocabReviewStatus;
}

export class BulkSaveUserVocabDto {
  @ApiProperty({ description: 'Reading passage ObjectId' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsMongoId({ message: 'passageId không đúng định dạng ObjectId.' })
  passageId: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  testId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  sourcePassageTitle?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  sourceTestTitle?: string;

  @ApiPropertyOptional({ type: [CreatePassageVocabItemDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreatePassageVocabItemDto)
  items?: CreatePassageVocabItemDto[];
}

export class UpdateUserVocabDto {
  @ApiPropertyOptional({ enum: VocabPartOfSpeech })
  @ValidateIf((_o, v) => v !== undefined)
  @IsEnum(VocabPartOfSpeech)
  partOfSpeech?: VocabPartOfSpeech;

  @ApiPropertyOptional()
  @ValidateIf((_o, v) => v !== undefined)
  @IsString()
  @MaxLength(160)
  ipa?: string;

  @ApiPropertyOptional()
  @ValidateIf((_o, v) => v !== undefined)
  @IsString()
  @MaxLength(500)
  meaningVi?: string;

  @ApiPropertyOptional()
  @ValidateIf((_o, v) => v !== undefined)
  @IsString()
  @MaxLength(1200)
  contextSentence?: string;

  @ApiPropertyOptional()
  @ValidateIf((_o, v) => v !== undefined)
  @IsString()
  @MaxLength(1000)
  personalNote?: string;

  @ApiPropertyOptional()
  @ValidateIf((_o, v) => v !== undefined)
  @IsString()
  @MaxLength(500)
  paraphraseNote?: string;

  @ApiPropertyOptional({ enum: VocabReviewStatus })
  @ValidateIf((_o, v) => v !== undefined)
  @IsEnum(VocabReviewStatus)
  status?: VocabReviewStatus;
}

export class UpdateUserVocabStatusDto {
  @ApiProperty({ enum: VocabReviewStatus })
  @IsEnum(VocabReviewStatus)
  status: VocabReviewStatus;
}

export class UserVocabQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  search?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  passageId?: string;

  @ApiPropertyOptional({ enum: VocabReviewStatus })
  @IsOptional()
  @IsEnum(VocabReviewStatus)
  status?: VocabReviewStatus;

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
