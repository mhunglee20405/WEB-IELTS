import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ApiBearerAuth, ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import { DailyGoalsService } from './daily-goals.service';
import {
  CreateDailyGoalDto,
  TeacherDailyGoalQueryDto,
  UpdateDailyGoalDto,
} from './dto/daily-goal.dto';
import { Roles } from 'src/common/decorators/roles.decorator';
import { RolesGuard } from 'src/common/guards/roles.guard';
import { CurrentUser } from 'src/common/decorators/current-user.decorator';
import { UserDocument } from 'src/database/schemas/user.schema';
import { UserRole } from 'src/database/schemas/enums';

@ApiTags('Daily Goals')
@Controller('daily-goals')
@UseGuards(AuthGuard('jwt'), RolesGuard)
@ApiBearerAuth()
export class DailyGoalsController {
  constructor(private readonly dailyGoalsService: DailyGoalsService) {}

  @Post()
  @Roles(UserRole.TEACHER, UserRole.ADMIN)
  @ApiOperation({ summary: 'Create a daily goal for a course' })
  create(@Body() dto: CreateDailyGoalDto, @CurrentUser() actor: UserDocument) {
    return this.dailyGoalsService.create(dto, actor);
  }

  @Get('reading-options/:courseId')
  @Roles(UserRole.TEACHER, UserRole.ADMIN)
  readingOptions(@Param('courseId') courseId: string, @CurrentUser() actor: UserDocument) {
    return this.dailyGoalsService.readingOptions(courseId, actor);
  }

  @Get('teacher')
  @Roles(UserRole.TEACHER, UserRole.ADMIN)
  @ApiOperation({ summary: 'List daily goals managed by the teacher/admin' })
  listForTeacher(
    @CurrentUser() actor: UserDocument,
    @Query() query: TeacherDailyGoalQueryDto,
  ) {
    return this.dailyGoalsService.listForTeacher(actor, query);
  }

  @Get('student/today')
  @Roles(UserRole.STUDENT)
  @ApiOperation({ summary: 'Get authenticated student daily goals for today (Asia/Ho_Chi_Minh)' })
  getStudentToday(@CurrentUser() student: UserDocument) {
    return this.dailyGoalsService.getStudentTodayGoals(student);
  }

  @Patch(':id')
  @Roles(UserRole.TEACHER, UserRole.ADMIN)
  @ApiOperation({ summary: 'Update a daily goal' })
  @ApiParam({ name: 'id', description: 'DailyGoal ObjectId' })
  update(
    @Param('id') id: string,
    @Body() dto: UpdateDailyGoalDto,
    @CurrentUser() actor: UserDocument,
  ) {
    return this.dailyGoalsService.update(id, dto, actor);
  }
}
