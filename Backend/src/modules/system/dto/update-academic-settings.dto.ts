import {
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  Min,
} from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';

export class UpdateAcademicSettingsDto {
  @ApiPropertyOptional({ example: '06:00', description: 'Daily assignment open time in HH:mm (Asia/Ho_Chi_Minh)' })
  @IsOptional()
  @IsString()
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/, {
    message: 'dailyOpenTimeHm must be a valid 24h time in HH:mm format',
  })
  dailyOpenTimeHm?: string;

  @ApiPropertyOptional({ example: 24, minimum: 1, maximum: 168 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(168)
  dailyWindowHours?: number;

  @ApiPropertyOptional({ example: 70, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  @Max(100)
  passScorePercent?: number;

  @ApiPropertyOptional({ example: 3, minimum: 0, maximum: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(20)
  maxExtensionsPerMonth?: number;

  @ApiPropertyOptional({ example: 1, minimum: 0, maximum: 10 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(10)
  overduePenaltyPoints?: number;
}
