import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module.js';
import { MediaModule } from '../media/media.module.js';
import { StorageModule } from '../storage/storage.module.js';
import { ProjectDraftService } from './project-draft.service.js';
import { SitePreviewService } from './site-preview.service.js';
import { SectionsController } from './sections.controller.js';
import { SectionsService } from './sections.service.js';

@Module({
  imports: [AiModule, MediaModule, StorageModule],
  controllers: [SectionsController],
  providers: [SectionsService, ProjectDraftService, SitePreviewService],
  exports: [SectionsService],
})
export class SectionsModule {}
