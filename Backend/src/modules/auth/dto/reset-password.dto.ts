import { IsString, MinLength, MaxLength, Matches } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class ResetPasswordDto {
  @ApiProperty({ example: 'reset-token-uuid' })
  @IsString()
  @MinLength(6, { message: 'Mã đặt lại mật khẩu không hợp lệ.' })
  token: string;

  @ApiProperty({ example: 'NewSecurePass@2026!', minLength: 8, maxLength: 128 })
  @IsString()
  @MinLength(8, { message: 'Mật khẩu mới phải có ít nhất 8 ký tự.' })
  @MaxLength(128, { message: 'Mật khẩu mới không được vượt quá 128 ký tự.' })
  @Matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z\d\s]).{8,128}$/, {
    message: 'Mật khẩu mới phải chứa từ 8 đến 128 ký tự, gồm chữ hoa, chữ thường, số và ký tự đặc biệt.',
  })
  newPassword: string;
}
