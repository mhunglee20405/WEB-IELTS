import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ApiBearerAuth, ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import { MockExamsService } from './mock-exams.service';
import { CreateMockExamSessionDto, TeacherMockExamsQueryDto } from './dto/mock-exam.dto';
import { Roles } from 'src/common/decorators/roles.decorator';
import { RolesGuard } from 'src/common/guards/roles.guard';
import { CurrentUser } from 'src/common/decorators/current-user.decorator';
import { UserDocument } from 'src/database/schemas/user.schema';
import { UserRole } from 'src/database/schemas/enums';

@ApiTags('Mock Exams')
@Controller('mock-exams')
@UseGuards(AuthGuard('jwt'), RolesGuard)
@ApiBearerAuth()
export class MockExamsController {
  constructor(private readonly mockExamsService: MockExamsService) {}

  @Post()
  @Roles(UserRole.TEACHER, UserRole.ADMIN)
  @ApiOperation({ summary: 'Create a 90-min combined Listening + Reading mock exam session' })
  create(@Body() dto: CreateMockExamSessionDto, @CurrentUser() actor: UserDocument) {
    return this.mockExamsService.createSession(dto, actor);
  }

  @Get('student')
  @Roles(UserRole.STUDENT, UserRole.TEACHER, UserRole.ADMIN)
  @ApiOperation({ summary: 'List mock exam sessions visible to the authenticated student' })
  listStudent(@CurrentUser() student: UserDocument) {
    return this.mockExamsService.listForStudent(student);
  }

  @Get('teacher')
  @Roles(UserRole.TEACHER, UserRole.ADMIN)
  @ApiOperation({ summary: 'List mock exam sessions managed by the teacher/admin' })
  listTeacher(
    @CurrentUser() actor: UserDocument,
    @Query() query: TeacherMockExamsQueryDto,
  ) {
    return this.mockExamsService.listForTeacher(actor, query);
  }

  @Post(':id/start')
  @Roles(UserRole.STUDENT)
  @ApiOperation({ summary: 'Start or resume a 90-min combined mock exam session (Placement gated)' })
  @ApiParam({ name: 'id', description: 'MockExamSession ObjectId' })
  start(@Param('id') id: string, @CurrentUser() student: UserDocument) {
    return this.mockExamsService.startSession(id, student);
  }

  @Post(':id/advance-to-reading')
  @Roles(UserRole.STUDENT)
  @ApiOperation({ summary: 'Advance from submitted Listening leg to 60-min Reading leg' })
  @ApiParam({ name: 'id', description: 'MockExamSession ObjectId' })
  advanceToReading(@Param('id') id: string, @CurrentUser() student: UserDocument) {
    return this.mockExamsService.advanceToReading(id, student);
  }

  @Get(':id/monitor')
  @Roles(UserRole.TEACHER, UserRole.ADMIN)
  @ApiOperation({ summary: 'Get live monitor breakdown and scoreboard for a mock exam session' })
  @ApiParam({ name: 'id', description: 'MockExamSession ObjectId' })
  getMonitor(@Param('id') id: string, @CurrentUser() actor: UserDocument) {
    return this.mockExamsService.getMonitor(id, actor);
  }
}
