import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { CvService } from './cv.service.js';
import {
  CreateCvDto,
  CreateCvTemplateDto,
  UpdateCvDto,
  UpdateCvTemplateDto,
} from './dto/cv.dto.js';

/** Admin only: CVs hold private contact details. */
@UseGuards(JwtAuthGuard)
@Controller('cvs')
export class CvController {
  constructor(private readonly cvs: CvService) {}

  @Get()
  findAll() {
    return this.cvs.findAll();
  }

  @Post()
  create(@Body() dto: CreateCvDto) {
    return this.cvs.create(dto);
  }

  @Get('templates')
  findTemplates() {
    return this.cvs.findTemplates();
  }

  @Post('templates')
  createTemplate(@Body() dto: CreateCvTemplateDto) {
    return this.cvs.createTemplate(dto);
  }

  @Patch('templates/:id')
  updateTemplate(@Param('id') id: string, @Body() dto: UpdateCvTemplateDto) {
    return this.cvs.updateTemplate(id, dto);
  }

  @Delete('templates/:id')
  removeTemplate(@Param('id') id: string) {
    return this.cvs.removeTemplate(id);
  }

  @Patch(':id')
  update(@Param('id') id: string, @Body() dto: UpdateCvDto) {
    return this.cvs.update(id, dto);
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.cvs.remove(id);
  }
}
