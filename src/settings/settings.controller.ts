import {
  Body,
  Controller,
  Get,
  Patch,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';

import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { CvUpload, PhotoUpload } from '../media/media.controller.js';
import type { Upload } from '../media/media.service.js';
import { UpdateSettingsDto } from './dto/update-settings.dto.js';
import { SettingsService } from './settings.service.js';

@Controller('settings')
export class SettingsController {
  constructor(private readonly settings: SettingsService) {}

  @Get()
  get() {
    return this.settings.get();
  }

  @UseGuards(JwtAuthGuard)
  @Patch()
  update(@Body() dto: UpdateSettingsDto) {
    return this.settings.update(dto);
  }

  @UseGuards(JwtAuthGuard)
  @Post('avatar')
  @UseInterceptors(PhotoUpload())
  uploadAvatar(@UploadedFile() file?: Upload) {
    return this.settings.uploadAvatar(file);
  }

  @UseGuards(JwtAuthGuard)
  @Post('resume')
  @UseInterceptors(CvUpload())
  uploadResume(@UploadedFile() file?: Upload) {
    return this.settings.uploadResume(file);
  }
}
