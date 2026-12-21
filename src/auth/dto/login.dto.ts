import { Transform } from 'class-transformer';
import { IsEmail, IsString, Matches, MinLength } from 'class-validator';

export class LoginDto {
  // Phones capitalise the first letter and autofill can add a space; emails are stored in lower case.
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsEmail()
  email: string;

  @IsString()
  @MinLength(6)
  password: string;
}

export class CodeLoginDto {
  @Matches(/^\d{6}$/, { message: 'Enter the 6-digit code from the email' })
  code: string;
}
