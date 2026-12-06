import { IsString, MinLength, MaxLength, Matches } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class ChangePasswordDto {
  @ApiProperty({ example: 'OldPassword@123!', maxLength: 128 })
  @IsString()
  @MinLength(1, { message: 'Vui lòng cung cấp mật khẩu hiện tại.' })
  @MaxLength(128, { message: 'Mật khẩu hiện tại không được vượt quá 128 ký tự.' })
  currentPassword: string;

  @ApiProperty({
    example: 'NewSecurePass@2026!',
    minLength: 8,
    maxLength: 128,
    description: '8-128 characters, at least 1 uppercase, 1 lowercase, 1 digit, and 1 special character',
  })
  @IsString()
  @MinLength(8, { message: 'Mật khẩu mới phải có ít nhất 8 ký tự.' })
  @MaxLength(128, { message: 'Mật khẩu mới không được vượt quá 128 ký tự.' })
  @Matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z\d\s]).{8,128}$/, {
    message: 'Mật khẩu mới phải chứa từ 8 đến 128 ký tự, gồm chữ hoa, chữ thường, số và ký tự đặc biệt.',
  })
  newPassword: string;
}
