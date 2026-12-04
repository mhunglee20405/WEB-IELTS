import {
  Controller,
  Get,
  Post,
  Patch,
  Body,
  Headers,
  HttpCode,
  HttpStatus,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiHeader,
  ApiBearerAuth,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Roles } from 'src/common/decorators/roles.decorator';
import { RolesGuard } from 'src/common/guards/roles.guard';
import { CurrentUser } from 'src/common/decorators/current-user.decorator';
import { UserDocument } from 'src/database/schemas/user.schema';
import { UserRole } from 'src/database/schemas/enums';
import { SystemService } from './system.service';
import { BootstrapAdminDto } from './dto/bootstrap-admin.dto';
import { UpdateAcademicSettingsDto } from './dto/update-academic-settings.dto';

@ApiTags('System')
@Controller('system')
export class SystemController {
  constructor(private readonly systemService: SystemService) {}

  @Get('settings')
  @UseGuards(AuthGuard('jwt'))
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get active system-wide academic policy settings' })
  async getAcademicSettings() {
    return this.systemService.getAcademicSettings();
  }

  @Patch('settings')
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles(UserRole.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Update core academic policy settings (Admin only)' })
  async updateAcademicSettings(
    @Body() dto: UpdateAcademicSettingsDto,
    @CurrentUser() actor: UserDocument,
  ) {
    return this.systemService.updateAcademicSettings(dto, actor);
  }

  @Get('setup-status')
  @ApiOperation({ summary: 'Check if system has been initialized with an initial administrator' })
  @ApiResponse({ status: 200, description: 'Returns initialization status' })
  async getSetupStatus() {
    return this.systemService.getSetupStatus();
  }

  @Post('bootstrap-admin')
  @HttpCode(HttpStatus.CREATED)
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @ApiOperation({ summary: 'One-time secure bootstrap of the initial Administrator on a clean system' })
  @ApiHeader({ name: 'x-setup-token', required: false, description: 'Optional setup token' })
  @ApiResponse({ status: 201, description: 'Administrator successfully initialized' })
  @ApiResponse({ status: 409, description: 'System already initialized. Bootstrap disabled.' })
  @ApiResponse({ status: 401, description: 'Invalid setup token' })
  async bootstrapAdmin(
    @Body() dto: BootstrapAdminDto,
    @Headers('x-setup-token') headerToken?: string,
  ) {
    return this.systemService.bootstrapAdmin(dto, headerToken);
  }
}
