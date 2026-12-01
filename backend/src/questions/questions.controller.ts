import { Controller, Post, Get, Put, Delete, Body, Param, UseGuards, Request, HttpCode } from '@nestjs/common';
import { AccessService } from '../common/access.service';
import { QuestionsService } from './questions.service';
import { CreateQuestionDto, CheckRubricDto } from './dto/question.dto';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { Role } from '@prisma/client';

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('questions')
export class QuestionsController {
  constructor(private questionsService: QuestionsService, private access: AccessService) {}

  // Soát barem bằng AI trước khi lưu (mỗi lần gọi tốn ~1 lượt LLM -> giới hạn riêng)
  @Roles(Role.TEACHER)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @HttpCode(200)
  @Post('check-rubric')
  async checkRubric(@Body() dto: CheckRubricDto) {
    return this.questionsService.checkRubric(dto);
  }

  @Roles(Role.TEACHER)
  @Post()
  async create(@Body() dto: CreateQuestionDto, @Request() req) {
    await this.access.assertExamOwner(req.user.id, dto.examId);
    return this.questionsService.create(dto);
  }

  @Roles(Role.TEACHER)
  @Put(':id')
  async update(@Param('id') id: string, @Body() dto: CreateQuestionDto, @Request() req) {
    await this.access.assertQuestionOwner(req.user.id, id);
    return this.questionsService.update(id, dto);
  }

  // Chi tiết câu hỏi có kèm barem (đáp án) -> chỉ giáo viên phụ trách được xem
  @Roles(Role.TEACHER)
  @Get(':id')
  async findOne(@Param('id') id: string, @Request() req) {
    await this.access.assertQuestionOwner(req.user.id, id);
    return this.questionsService.findOne(id);
  }

  @Roles(Role.TEACHER)
  @Delete(':id')
  async remove(@Param('id') id: string, @Request() req) {
    await this.access.assertQuestionOwner(req.user.id, id);
    return this.questionsService.remove(id);
  }
}
