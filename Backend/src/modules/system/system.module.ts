import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { User, UserSchema } from 'src/database/schemas/user.schema';
import {
  SystemSettings,
  SystemSettingsSchema,
} from 'src/database/schemas/system-settings.schema';
import { AuditModule } from '../audit/audit.module';
import { SystemService } from './system.service';
import { SystemController } from './system.controller';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: User.name, schema: UserSchema },
      { name: SystemSettings.name, schema: SystemSettingsSchema },
    ]),
    AuditModule,
  ],
  controllers: [SystemController],
  providers: [SystemService],
  exports: [SystemService],
})
export class SystemModule {}
