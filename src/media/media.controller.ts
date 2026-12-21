import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { IsString } from 'class-validator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { MediaService, type Upload } from './media.service.js';

const MB = 1024 * 1024;
export const PhotoUpload = () =>
  FileInterceptor('file', { limits: { fileSize: 5 * MB, files: 1 } });
export const CvUpload = () =>
  FileInterceptor('file', { limits: { fileSize: 10 * MB, files: 1 } });

class DeleteFileDto {
  @IsString() url: string;
}

@UseGuards(JwtAuthGuard)
@Controller('media')
export class MediaController {
  constructor(private readonly media: MediaService) {}

  @Get()
  list() {
    return this.media.list();
  }

  @Post('photos')
  @UseInterceptors(PhotoUpload())
  addPhoto(@UploadedFile() file?: Upload) {
    return this.media.addPhoto(file);
  }

  @Post('cvs')
  @UseInterceptors(CvUpload())
  addCv(@UploadedFile() file?: Upload) {
    return this.media.addCv(file);
  }

  @Delete()
  @HttpCode(204)
  remove(@Body() dto: DeleteFileDto) {
    return this.media.remove(dto.url);
  }
}
