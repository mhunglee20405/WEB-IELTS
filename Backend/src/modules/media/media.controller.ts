import {
  Controller,
  Get,
  Post,
  Put,
  Param,
  Body,
  UseGuards,
  Req,
  Res,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuthGuard } from '@nestjs/passport';
import {
  ApiTags,
  ApiOperation,
  ApiBearerAuth,
  ApiParam,
} from '@nestjs/swagger';
import { MediaService } from './media.service';
import {
  AudioUploadCompleteDto,
  AudioUploadIntentDto,
  ImageUploadCompleteDto,
  ImageUploadIntentDto,
} from './dto/media.dto';
import { RolesGuard } from 'src/common/guards/roles.guard';
import { Roles } from 'src/common/decorators/roles.decorator';
import { CurrentUser } from 'src/common/decorators/current-user.decorator';
import { UserDocument } from 'src/database/schemas/user.schema';
import { UserRole } from 'src/database/schemas/enums';

export function extractRequestOrigin(
  req: any,
  configService?: ConfigService,
): string {
  const configuredPublicUrl = (
    configService?.get<string>('publicApiUrl') ||
    process.env.PUBLIC_API_URL ||
    ''
  ).trim();
  if (configuredPublicUrl) {
    return configuredPublicUrl.replace(/\/+$/, '');
  }

  const isProd =
    (configService?.get<string>('nodeEnv') || process.env.NODE_ENV) === 'production';
  if (!isProd) {
    const rawHost = typeof req?.get === 'function' ? req.get('host') : req?.headers?.host;
    if (rawHost) {
      const host = String(rawHost).split(',')[0].trim();
      if (/^(localhost|127\.0\.0\.1)(:\d{1,5})?$/i.test(host)) {
        const proto = req?.protocol === 'https' ? 'https' : 'http';
        return `${proto}://${host}`;
      }
    }
  }

  return '';
}

@ApiTags('Media & Audio Storage')
@Controller('media/audio')
export class MediaController {
  constructor(
    private readonly mediaService: MediaService,
    @Optional() private readonly configService?: ConfigService,
  ) {}

  @Get(':assetId/playback')
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get signed playback stream URL for listening section audio' })
  @ApiParam({ name: 'assetId', description: 'Audio Asset ObjectId / key' })
  getPlayback(
    @Param('assetId') assetId: string,
    @CurrentUser() actor: UserDocument,
    @Req() req: any,
  ) {
    return this.mediaService.getPlaybackUrl(
      assetId,
      actor,
      extractRequestOrigin(req, this.configService),
    );
  }

  @Post('upload-intent')
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles(UserRole.TEACHER, UserRole.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Obtain signed upload URL for teacher audio file (Max 50MB)' })
  createUploadIntent(
    @Body() dto: AudioUploadIntentDto,
    @CurrentUser() actor: UserDocument,
    @Req() req: any,
  ) {
    return this.mediaService.createUploadIntent(
      dto,
      actor,
      extractRequestOrigin(req, this.configService),
    );
  }

  @Post('upload-init')
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles(UserRole.TEACHER, UserRole.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Obtain signed upload URL (alias for upload-intent)' })
  uploadInit(
    @Body() dto: AudioUploadIntentDto,
    @CurrentUser() actor: UserDocument,
    @Req() req: any,
  ) {
    return this.mediaService.createUploadIntent(
      dto,
      actor,
      extractRequestOrigin(req, this.configService),
    );
  }

  @Post('upload-complete')
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles(UserRole.TEACHER, UserRole.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Acknowledge audio upload complete and attach metadata' })
  uploadComplete(
    @Body() dto: AudioUploadCompleteDto,
    @CurrentUser() actor: UserDocument,
  ) {
    return this.mediaService.completeUpload(dto, actor);
  }

  @Put('upload/:filename')
  @ApiOperation({ summary: 'Upload raw audio binary file directly to GridFS/disk storage' })
  uploadFile(
    @Param('filename') filename: string,
    @Req() req: any,
  ) {
    return this.mediaService.handleBinaryUpload(
      filename,
      req,
      extractRequestOrigin(req, this.configService),
    );
  }

  @Get('stream/:filename')
  @ApiOperation({ summary: 'Stream audio file with HTTP Range support' })
  streamAudio(
    @Param('filename') filename: string,
    @Req() req: any,
    @Res() res: any,
  ) {
    return this.mediaService.streamAudio(filename, req, res);
  }
}

@ApiTags('Media & Image Storage')
@Controller('media/images')
export class MediaImagesController {
  constructor(
    private readonly mediaService: MediaService,
    @Optional() private readonly configService?: ConfigService,
  ) {}

  @Post('upload-intent')
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles(UserRole.TEACHER, UserRole.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Obtain signed upload URL for exam diagram/map/chart image (Max 10MB)' })
  createImageUploadIntent(
    @Body() dto: ImageUploadIntentDto,
    @CurrentUser() actor: UserDocument,
    @Req() req: any,
  ) {
    return this.mediaService.createImageUploadIntent(
      dto,
      actor,
      extractRequestOrigin(req, this.configService),
    );
  }

  @Post('upload-complete')
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles(UserRole.TEACHER, UserRole.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Verify S3/R2 uploaded image magic bytes and mark asset READY' })
  completeImageUpload(
    @Body() dto: ImageUploadCompleteDto,
    @CurrentUser() actor: UserDocument,
  ) {
    return this.mediaService.completeImageUpload(dto, actor);
  }

  @Put('upload/:filename')
  @ApiOperation({ summary: 'Upload raw image binary file directly to GridFS/disk storage' })
  uploadImageFile(
    @Param('filename') filename: string,
    @Req() req: any,
  ) {
    return this.mediaService.handleImageBinaryUpload(
      filename,
      req,
      extractRequestOrigin(req, this.configService),
    );
  }

  @Get('stream/:filename')
  @ApiOperation({ summary: 'Serve uploaded exam diagram/map/chart image' })
  streamImage(
    @Param('filename') filename: string,
    @Res() res: any,
  ) {
    return this.mediaService.streamImage(filename, res);
  }
}
