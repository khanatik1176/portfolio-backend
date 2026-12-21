import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class ReplyMessageDto {
  @IsString() @IsNotEmpty() @MaxLength(10000) body: string;
}
