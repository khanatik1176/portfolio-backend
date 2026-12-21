import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module.js';
import { MessagesController } from './messages.controller.js';
import { MailService } from './mail.service.js';
import { ReplyDraftService } from './reply-draft.service.js';
import { MessagesService } from './messages.service.js';

@Module({
  imports: [AiModule],
  controllers: [MessagesController],
  providers: [MessagesService, MailService, ReplyDraftService],
  exports: [MailService],
})
export class MessagesModule {}
