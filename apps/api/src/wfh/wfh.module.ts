import { Module } from '@nestjs/common';
import { WfhService } from './wfh.service';
import { WfhController } from './wfh.controller';

@Module({
  controllers: [WfhController],
  providers: [WfhService],
  exports: [WfhService],
})
export class WfhModule {}
