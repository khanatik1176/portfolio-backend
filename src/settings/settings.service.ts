import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { RevalidateService } from '../revalidate/revalidate.service.js';
import { StorageService } from '../storage/storage.service.js';
import { MediaService, type Upload } from '../media/media.service.js';
import { UpdateSettingsDto } from './dto/update-settings.dto.js';

const SETTINGS_ID = 1;

@Injectable()
export class SettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly revalidate: RevalidateService,
    private readonly media: MediaService,
    private readonly storage: StorageService,
  ) {}

  get() {
    return this.prisma.siteSettings.upsert({
      where: { id: SETTINGS_ID },
      update: {},
      create: { id: SETTINGS_ID },
    });
  }

  async update(dto: UpdateSettingsDto) {
    const settings = await this.prisma.siteSettings.upsert({
      where: { id: SETTINGS_ID },
      update: dto,
      create: { id: SETTINGS_ID, ...dto },
    });
    await this.revalidate.portfolio();
    return settings;
  }

  async uploadAvatar(file?: Upload) {
    const { url } = await this.media.addPhoto(file);
    return this.save({ avatarUrl: url }, url);
  }

  async uploadResume(file?: Upload) {
    const { url } = await this.media.addCv(file);
    return this.save({ resumeUrl: url }, url);
  }

  /** Stores the new address, or takes the file back down if that fails. */
  private async save(dto: UpdateSettingsDto, url: string) {
    try {
      return await this.update(dto);
    } catch (err) {
      await this.storage.remove(url);
      throw err;
    }
  }
}
