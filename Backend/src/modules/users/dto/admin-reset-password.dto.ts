import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';

export class AdminResetPasswordDto {
  @ApiPropertyOptional({
    minLength: 8,
    maxLength: 128,
    description: 'Optional custom temporary password; if omitted, one is auto-generated',
  })
  @IsOptional()
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  @Matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).+$/, {
    message:
      'Password must contain at least one uppercase letter, one lowercase letter, and one number',
  })
  newPassword?: string;

  @ApiPropertyOptional({
    default: true,
    description: 'Require the user (student or teacher) to change password on next login',
  })
  @IsOptional()
  @IsBoolean()
  requirePasswordChange?: boolean;

  @ApiPropertyOptional({
    maxLength: 300,
    description: 'Optional reason recorded in AuditLog metadata',
  })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  reason?: string;
}
