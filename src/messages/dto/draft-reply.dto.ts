import { IsOptional, IsString, MaxLength } from 'class-validator';

export class DraftReplyDto {
  /** What the owner wants to say, e.g. "I'm free from January". */
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
}
