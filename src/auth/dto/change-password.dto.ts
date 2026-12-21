import { IsString, Matches, MaxLength, MinLength } from 'class-validator';

export class ChangePasswordDto {
  @Matches(/^\d{6}$/, { message: 'Enter the 6-digit code from the email' })
  code: string;

  // bcrypt only reads the first 72 bytes.
  @IsString()
  @MinLength(8)
  @MaxLength(72)
  newPassword: string;
}
