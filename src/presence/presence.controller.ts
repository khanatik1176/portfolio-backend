import {
  BadRequestException,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
} from '@nestjs/common';
import { PresenceService } from './presence.service.js';

@Controller('presence')
export class PresenceController {
  constructor(private readonly presence: PresenceService) {}

  @Get()
  count() {
    return this.presence.count();
  }

  /** Called by the landing page while someone is looking at it. */
  @HttpCode(200)
  @Post(':id')
  checkIn(@Param('id') id: string) {
    if (!/^[0-9a-f]{32}$/.test(id))
      throw new BadRequestException('Invalid viewer id');
    return this.presence.checkIn(id);
  }
}
