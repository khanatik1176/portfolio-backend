import { PartialType } from '@nestjs/mapped-types';
import { IsNotEmpty, IsObject, IsString, MaxLength } from 'class-validator';

export class CreateCvDto {
  @IsString() @IsNotEmpty() @MaxLength(80) name: string;
  /** Name, contact details and sections; shaped by the frontend's lib/cv.ts. */
  @IsObject() content: Record<string, unknown>;
  /** Font, spacing, headings and section order. */
  @IsObject() design: Record<string, unknown>;
}

export class UpdateCvDto extends PartialType(CreateCvDto) {}

export class CreateCvTemplateDto {
  @IsString() @IsNotEmpty() @MaxLength(40) name: string;
  @IsObject() design: Record<string, unknown>;
}

export class UpdateCvTemplateDto extends PartialType(CreateCvTemplateDto) {}
