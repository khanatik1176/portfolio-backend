import { Injectable } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  CreateCvDto,
  CreateCvTemplateDto,
  UpdateCvDto,
  UpdateCvTemplateDto,
} from './dto/cv.dto.js';

/** The owner's CVs and their own CV templates. Never part of the public portfolio. */
@Injectable()
export class CvService {
  constructor(private readonly prisma: PrismaService) {}

  findAll() {
    return this.prisma.cv.findMany({ orderBy: { updatedAt: 'desc' } });
  }

  create({ name, content, design }: CreateCvDto) {
    return this.prisma.cv.create({
      data: {
        name,
        content: content as Prisma.InputJsonObject,
        design: design as Prisma.InputJsonObject,
      },
    });
  }

  update(id: string, { name, content, design }: UpdateCvDto) {
    return this.prisma.cv.update({
      where: { id },
      data: {
        name,
        content: content as Prisma.InputJsonObject | undefined,
        design: design as Prisma.InputJsonObject | undefined,
      },
    });
  }

  remove(id: string) {
    return this.prisma.cv.delete({ where: { id } });
  }

  findTemplates() {
    return this.prisma.cvTemplate.findMany({ orderBy: { createdAt: 'asc' } });
  }

  createTemplate({ name, design }: CreateCvTemplateDto) {
    return this.prisma.cvTemplate.create({
      data: { name, design: design as Prisma.InputJsonObject },
    });
  }

  updateTemplate(id: string, { name, design }: UpdateCvTemplateDto) {
    return this.prisma.cvTemplate.update({
      where: { id },
      data: { name, design: design as Prisma.InputJsonObject | undefined },
    });
  }

  removeTemplate(id: string) {
    return this.prisma.cvTemplate.delete({ where: { id } });
  }
}
