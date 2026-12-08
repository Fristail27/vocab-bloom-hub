import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  DefaultValuePipe,
  Query,
  ParseIntPipe,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { ApiProperty, ApiTags } from '@nestjs/swagger';
import { IsObject } from 'class-validator';
import { ChangeActionE } from '../../../types';
import { AdminGuard } from '../AuthModule/guards/admin.guard';
import { DatasetRecordsService } from './dataset-records.service';

class RecordDTO {
  @ApiProperty({
    type: Object,
    description: 'Values keyed by the immutable field IDs of the dataset revision.',
  })
  @IsObject()
  values!: Record<string, unknown>;
}

@ApiTags('Datasets')
@Controller('/api/en/datasets/:name')
@UseGuards(AdminGuard)
export class DatasetRecordsController {
  constructor(private readonly records: DatasetRecordsService) {}

  @Get('word-records/:wordId')
  word(@Param('name') name: string, @Param('wordId', ParseIntPipe) wordId: number) {
    return this.records.word(name, wordId);
  }
  @Get('records/:entity')
  list(
    @Param('name') name: string,
    @Param('entity') entity: string,
    @Query('after', new DefaultValuePipe(0), ParseIntPipe) after: number,
  ) {
    return this.records.list(name, entity, after);
  }
  @Post('records/:entity')
  create(@Param('name') name: string, @Param('entity') entity: string, @Body() body: RecordDTO) {
    return this.records.record(name, entity, ChangeActionE.create, undefined, body.values);
  }
  @Get('records/:entity/:id')
  read(@Param('name') name: string, @Param('entity') entity: string, @Param('id', ParseIntPipe) id: number) {
    return this.records.record(name, entity, 'read', id);
  }
  @Put('records/:entity/:id')
  update(
    @Param('name') name: string,
    @Param('entity') entity: string,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: RecordDTO,
  ) {
    return this.records.record(name, entity, ChangeActionE.update, id, body.values);
  }
  @Delete('records/:entity/:id')
  remove(@Param('name') name: string, @Param('entity') entity: string, @Param('id', ParseIntPipe) id: number) {
    return this.records.record(name, entity, ChangeActionE.delete, id);
  }
}
