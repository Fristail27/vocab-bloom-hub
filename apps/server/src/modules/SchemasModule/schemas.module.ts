import { DatasetRecordsService } from './dataset-records.service';
import { DatasetRecordsController } from './dataset-records.controller';
import { Module } from '@nestjs/common';
import { SchemasController } from './schemas.controller';
import { SchemasService } from './schemas.service';

@Module({
  controllers: [SchemasController, DatasetRecordsController],
  providers: [SchemasService, DatasetRecordsService],
})
export class SchemasModule {}
