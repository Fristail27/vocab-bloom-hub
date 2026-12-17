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
import {
  Allow,
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsInt,
  IsString,
  IsBoolean,
  Min,
  IsObject,
} from 'class-validator';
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

class SelectionDTO {
  @IsInt() schema_id!: number;
  @IsInt() revision!: number;
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ArrayUnique()
  @IsInt({ each: true })
  @Min(1, { each: true })
  ids!: number[];
}
class RequestDTO extends SelectionDTO {
  @IsArray() @ArrayMinSize(1) @ArrayUnique() @IsString({ each: true }) fields!: string[];
}
class BulkDTO extends SelectionDTO {
  @IsString() field!: string;
  @Allow() value!: unknown;
}
class ReviewDTO {
  @IsString() token!: string;
  @IsBoolean() checked!: boolean;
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
    @Query('q') q?: string,
    @Query('missing') missing?: string,
  ) {
    return this.records.list(name, entity, after, q, missing);
  }
  @Get('records/:entity/stats')
  stats(@Param('name') name: string, @Param('entity') entity: string) {
    return this.records.stats(name, entity);
  }
  @Post('records/:entity/selection')
  selection(@Param('name') name: string, @Param('entity') entity: string, @Body() body: RequestDTO) {
    return this.records.selection(name, entity, body);
  }
  @Post('records/:entity/bulk')
  bulk(@Param('name') name: string, @Param('entity') entity: string, @Body() body: BulkDTO) {
    return this.records.bulk(name, entity, body);
  }
  @Get('records/:entity/:id/activity')
  activity(
    @Param('name') name: string,
    @Param('entity') entity: string,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.records.activity(name, entity, id);
  }
  @Post('records/:entity/:id/review')
  review(
    @Param('name') name: string,
    @Param('entity') entity: string,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: ReviewDTO,
  ) {
    return this.records.review(name, entity, id, body.token, body.checked);
  }
  @Post('records/:entity/:id/revert/:change')
  revert(
    @Param('name') name: string,
    @Param('entity') entity: string,
    @Param('id', ParseIntPipe) id: number,
    @Param('change', ParseIntPipe) change: number,
  ) {
    return this.records.revert(name, entity, id, change);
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
