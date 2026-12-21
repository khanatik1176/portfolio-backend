import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { StorageService, type StoredFile } from '../storage/storage.service.js';

export interface Upload {
  buffer: Buffer;
  originalname: string;
}

/** Recognises an image by its first bytes; the name and type a browser sends can't be trusted. */
function imageType(file: Buffer) {
  if (file.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])))
    return 'jpeg';
  if (file.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47])))
    return 'png';
  if (
    file.toString('latin1', 0, 4) === 'RIFF' &&
    file.toString('latin1', 8, 12) === 'WEBP'
  )
    return 'webp';
  return null;
}

/** The library of uploaded pictures and CVs. The bucket itself is the list, so there's no table to keep in step. */
@Injectable()
export class MediaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
  ) {}

  async list() {
    const [photos, cvs] = await Promise.all([
      this.storage.list('photos'),
      this.storage.list('cv'),
    ]);
    return { photos, cvs };
  }

  /** `previews` holds pictures of project websites, which the library doesn't list. */
  addPhoto(
    file?: Upload,
    folder: 'photos' | 'previews' = 'photos',
  ): Promise<StoredFile> {
    const type = file && imageType(file.buffer);
    if (!type)
      throw new BadRequestException('Choose a JPG, PNG or WebP picture');
    return this.storage.upload(folder, file.buffer, {
      name: file.originalname,
      extension: type === 'jpeg' ? 'jpg' : type,
      type: `image/${type}`,
    });
  }

  async addCv(file?: Upload): Promise<StoredFile> {
    if (file?.buffer.toString('latin1', 0, 5) !== '%PDF-')
      throw new BadRequestException('Choose a PDF file');
    const settings = await this.prisma.siteSettings.findFirst({
      select: { ownerName: true },
    });
    const owner = (settings?.ownerName ?? '')
      .replace(/[^\w\s-]/g, '')
      .trim()
      .replace(/\s+/g, '-');
    return this.storage.upload('cv', file.buffer, {
      name: file.originalname,
      extension: 'pdf',
      type: 'application/pdf',
      downloadAs: `${owner || 'My'}-CV.pdf`,
    });
  }

  /** Deletes a file, unless something still shows it. */
  async remove(url: string) {
    if (!this.storage.owns(url))
      throw new NotFoundException('That file is not in the library');
    const [settings, cvs, sections, items] = await Promise.all([
      this.prisma.siteSettings.findFirst(),
      this.prisma.cv.findMany({ select: { name: true, content: true } }),
      this.prisma.section.findMany({ select: { content: true } }),
      this.prisma.sectionItem.findMany({
        select: { imageUrl: true, data: true },
      }),
    ]);
    const uses = (value: unknown) =>
      JSON.stringify(value ?? null).includes(url);
    const cv = cvs.find((c) => uses(c.content));
    if (cv)
      throw new ConflictException(
        `Your saved CV “${cv.name}” uses this file. Change it there first.`,
      );
    if (uses([settings, sections, items])) {
      throw new ConflictException(
        'Your site is using this file. Choose another one first.',
      );
    }
    await this.storage.remove(url);
  }
}
