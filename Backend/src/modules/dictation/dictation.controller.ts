import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from 'src/common/decorators/current-user.decorator';
import { Roles } from 'src/common/decorators/roles.decorator';
import { RolesGuard } from 'src/common/guards/roles.guard';
import { UserRole } from 'src/database/schemas/enums';
import { UserDocument } from 'src/database/schemas/user.schema';
import { DictationService } from './dictation.service';
import {
  CreateDictationExerciseDto,
  DictationQueryDto,
  ImportDictationFromListeningDto,
  SaveDictationProgressDto,
  UpdateDictationExerciseDto,
} from './dto/dictation.dto';

@ApiTags('Dictation (Student)')
@ApiBearerAuth()
@UseGuards(AuthGuard('jwt'), RolesGuard)
@Roles(UserRole.STUDENT, UserRole.TEACHER, UserRole.ADMIN)
@Controller('dictation')
export class DictationController {
  constructor(private readonly dictationService: DictationService) {}

  @Post('from-listening')
  @Roles(UserRole.TEACHER, UserRole.ADMIN)
  @ApiOperation({ summary: 'Import a Listening ExamTest transcript into a DRAFT dictation exercise' })
  importFromListening(
    @Body() dto: ImportDictationFromListeningDto,
    @CurrentUser() actor: UserDocument,
  ) {
    return this.dictationService.importFromListeningTest(dto, actor);
  }

  @Get()
  @ApiOperation({ summary: 'List published dictation exercises with student progress' })
  list(@CurrentUser() actor: UserDocument, @Query() query: DictationQueryDto) {
    return this.dictationService.listForStudent(actor, query);
  }

  @Post(':id/sentences/:sentenceId/split')
  @Roles(UserRole.TEACHER, UserRole.ADMIN)
  @ApiOperation({ summary: 'Split a long dictation sentence into two sentences with fresh IDs' })
  splitSentence(
    @Param('id') id: string,
    @Param('sentenceId') sentenceId: string,
    @CurrentUser() actor: UserDocument,
  ) {
    return this.dictationService.splitSentence(id, sentenceId, actor);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get published dictation exercise detail with student progress' })
  getOne(@Param('id') id: string, @CurrentUser() actor: UserDocument) {
    return this.dictationService.getForStudent(id, actor);
  }

  @Put(':id/progress')
  @ApiOperation({ summary: 'Save student dictation progress and listen counts' })
  saveProgress(
    @Param('id') id: string,
    @Body() dto: SaveDictationProgressDto,
    @CurrentUser() actor: UserDocument,
  ) {
    return this.dictationService.saveProgress(id, dto, actor);
  }

  @Post(':id/reset')
  @ApiOperation({ summary: 'Reset student progress for a dictation exercise' })
  resetProgress(@Param('id') id: string, @CurrentUser() actor: UserDocument) {
    return this.dictationService.resetProgress(id, actor);
  }
}

@ApiTags('Dictation (Teacher)')
@ApiBearerAuth()
@UseGuards(AuthGuard('jwt'), RolesGuard)
@Roles(UserRole.TEACHER, UserRole.ADMIN)
@Controller('teacher/dictation')
export class TeacherDictationController {
  constructor(private readonly dictationService: DictationService) {}

  @Get()
  @ApiOperation({ summary: 'List dictation exercises authored by teacher (or all for admin)' })
  list(@CurrentUser() actor: UserDocument, @Query() query: DictationQueryDto) {
    return this.dictationService.listForTeacher(actor, query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get dictation exercise detail for teacher editing' })
  getOne(@Param('id') id: string, @CurrentUser() actor: UserDocument) {
    return this.dictationService.getForTeacher(id, actor);
  }

  @Post()
  @ApiOperation({ summary: 'Create a new dictation exercise draft' })
  create(@Body() dto: CreateDictationExerciseDto, @CurrentUser() actor: UserDocument) {
    return this.dictationService.create(dto, actor);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update a dictation exercise (saves isolated draft if PUBLISHED)' })
  update(
    @Param('id') id: string,
    @Body() dto: UpdateDictationExerciseDto,
    @CurrentUser() actor: UserDocument,
  ) {
    return this.dictationService.update(id, dto, actor);
  }

  @Post(':id/publish')
  @ApiOperation({ summary: 'Publish a dictation exercise or promote pending draft changes' })
  publish(@Param('id') id: string, @CurrentUser() actor: UserDocument) {
    return this.dictationService.publish(id, actor);
  }

  @Post(':id/archive')
  @ApiOperation({ summary: 'Archive a dictation exercise' })
  archive(@Param('id') id: string, @CurrentUser() actor: UserDocument) {
    return this.dictationService.archive(id, actor);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete a dictation exercise' })
  remove(@Param('id') id: string, @CurrentUser() actor: UserDocument) {
    return this.dictationService.remove(id, actor);
  }
}
