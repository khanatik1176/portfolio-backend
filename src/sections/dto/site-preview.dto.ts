import { IsUrl, MaxLength } from 'class-validator';

export class SitePreviewDto {
  /** A website anyone can open. */
  @IsUrl(
    { protocols: ['http', 'https'], require_protocol: true },
    { message: 'Enter a full web address, like https://example.com' },
  )
  @MaxLength(1000)
  url: string;
}
