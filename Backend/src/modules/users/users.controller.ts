import {
  Controller,
  Get,
  Post,
  Patch,
  Param,
  Body,
  Query,
  UseGuards,
  ParseIntPipe,
  DefaultValuePipe,
  ForbiddenException,
  HttpCode,
  HttpStatus,
  Header,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import {
  ApiTags,
  ApiOperation,
  ApiBearerAuth,
  ApiQuery,
  ApiParam,
} from '@nestjs/swagger';
import { UsersService } from './users.service';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto, UpdateUserStatusDto, UpdateOwnProfileDto } from './dto/update-user.dto';
import { AdminResetPasswordDto } from './dto/admin-reset-password.dto';
import { Roles } from 'src/common/decorators/roles.decorator';
import { RolesGuard } from 'src/common/guards/roles.guard';
import { CurrentUser } from 'src/common/decorators/current-user.decorator';
import { UserDocument } from 'src/database/schemas/user.schema';
import { UserRole, UserStatus } from 'src/database/schemas/enums';
import { hasRole, isAdminActor } from 'src/common/utils/role.util';
import { Types } from 'mongoose';

@ApiTags('Users')
@Controller('users')
@UseGuards(AuthGuard('jwt'), RolesGuard)
@ApiBearerAuth()
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Post()
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: 'Create a new user (Admin only)' })
  async create(@Body() createUserDto: CreateUserDto) {
    const user = await this.usersService.create(createUserDto);
    return this.usersService.sanitize(user);
  }

  @Get()
  @Roles(UserRole.ADMIN, UserRole.TEACHER)
  @ApiOperation({ summary: 'List all users (Admin: all; Teacher: students only)' })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiQuery({ name: 'role', required: false, enum: UserRole })
  @ApiQuery({ name: 'status', required: false, enum: UserStatus })
  @ApiQuery({ name: 'search', required: false, type: String })
  async findAll(
    @CurrentUser() actor: UserDocument,
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number,
    @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit: number,
    @Query('role') role?: UserRole,
    @Query('status') status?: UserStatus,
    @Query('search') search?: string,
  ) {
    const effectiveRole = !isAdminActor(actor) ? UserRole.STUDENT : role;
    return this.usersService.findAll(page, limit, effectiveRole, status, search, actor);
  }

  @Get('teachers')
  @Roles(UserRole.ADMIN, UserRole.TEACHER)
  @ApiOperation({ summary: 'List active teachers and admins for course assignment cards' })
  @ApiQuery({ name: 'search', required: false, type: String })
  async listTeachers(@Query('search') search?: string) {
    return this.usersService.listActiveTeachers(search);
  }

  @Get('students/roster')
  @Roles(UserRole.TEACHER, UserRole.ADMIN)
  @ApiOperation({ summary: 'List 7-column student roster metrics scoped to teacher courses' })
  @ApiQuery({ name: 'courseId', required: false, type: String })
  @ApiQuery({ name: 'search', required: false, type: String })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  async listTeacherStudentRoster(
    @CurrentUser() actor: UserDocument,
    @Query('courseId') courseId?: string,
    @Query('search') search?: string,
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page = 1,
    @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit = 20,
  ) {
    return this.usersService.getTeacherStudentRoster(actor, {
      courseId,
      search,
      page,
      limit,
    });
  }

  @Get('me')
  @ApiOperation({ summary: 'Get own profile' })
  async getMe(@CurrentUser() user: UserDocument) {
    return this.usersService.sanitize(user);
  }

  @Patch('me')
  @ApiOperation({ summary: 'Update own profile (whitelisted fields: fullName, phone)' })
  async updateMe(@CurrentUser() user: UserDocument, @Body() updateDto: UpdateOwnProfileDto) {
    return this.usersService.updateOwnProfile(
      (user._id as Types.ObjectId).toHexString(),
      updateDto,
    );
  }

  @Get(':id')
  @Roles(UserRole.ADMIN, UserRole.TEACHER)
  @ApiOperation({ summary: 'Get user by ID (Admin/Teacher)' })
  async findOne(@Param('id') id: string, @CurrentUser() currentUser: UserDocument) {
    const user = await this.usersService.findById(id);
    if (
      !isAdminActor(currentUser) &&
      (currentUser._id as Types.ObjectId).toHexString() !== id
    ) {
      if (
        hasRole(user, UserRole.ADMIN) ||
        hasRole(user, UserRole.TEACHER) ||
        !hasRole(user, UserRole.STUDENT)
      ) {
        throw new ForbiddenException('Teachers are not authorized to view non-student accounts');
      }
    }
    if (typeof this.usersService.sanitizeForViewer === 'function') {
      return this.usersService.sanitizeForViewer(user, currentUser);
    }
    return this.usersService.sanitize(user);
  }

  @Patch(':id')
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: 'Update user (Admin only)' })
  async update(
    @Param('id') id: string,
    @Body() updateDto: UpdateUserDto,
    @CurrentUser() actor?: UserDocument,
  ) {
    const updated = await this.usersService.update(id, updateDto, actor);
    return this.usersService.sanitize(updated);
  }

  @Patch(':id/status')
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: 'Update user status (Admin only)' })
  async updateStatus(
    @Param('id') id: string,
    @Body() dto: UpdateUserStatusDto,
    @CurrentUser() actor?: UserDocument,
  ) {
    const updated = await this.usersService.updateStatus(id, dto, actor);
    return this.usersService.sanitize(updated);
  }

  @Post(':id/reset-password')
  @Roles(UserRole.ADMIN)
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Reset a student or teacher password and return one-time temporary password (Admin only)',
  })
  @ApiParam({ name: 'id', description: 'Student or teacher user ObjectId' })
  async resetUserPassword(
    @Param('id') id: string,
    @Body() dto: AdminResetPasswordDto,
    @CurrentUser() actor: UserDocument,
  ) {
    return this.usersService.adminResetUserPassword(id, dto, actor);
  }
}

