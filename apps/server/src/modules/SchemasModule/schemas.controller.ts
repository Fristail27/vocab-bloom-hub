import {
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiProperty, ApiTags } from '@nestjs/swagger';
import { IsInt, IsObject, Min } from 'class-validator';
import { schemaTemplates } from './templates';
import type { SchemaDefinitionT, SchemaTemplateSummaryT } from '../../../types/dictionary-schema';
import { AdminGuard } from '../AuthModule/guards/admin.guard';
import { SchemasService } from './schemas.service';

class CreateSchemaDTO {
  @ApiProperty({
    type: Object,
    description: 'Dictionary blueprint with a name and a list of entities and their fields.',
  })
  @IsObject()
  definition!: SchemaDefinitionT;
}
class UpdateSchemaDTO extends CreateSchemaDTO {
  @ApiProperty({ minimum: 1, description: 'The current revision being edited.' })
  @IsInt()
  @Min(1)
  revision!: number;
}

@ApiTags('Dictionary schemas')
@UseGuards(AdminGuard)
@Controller('/api/schemas')
export class SchemasController {
  constructor(private readonly schemas: SchemasService) {}
  @Get()
  list() {
    return this.schemas.list();
  }
  @Get('templates')
  templates(): SchemaTemplateSummaryT[] {
    return schemaTemplates.map(({ key, language, definition }) => ({
      key,
      language,
      name: definition.name,
      entities: definition.entities.map((entity) => entity.label),
    }));
  }
  @Get('templates/:key')
  template(@Param('key') key: string): SchemaDefinitionT {
    const template = schemaTemplates.find((item) => item.key === key);
    if (!template) throw new NotFoundException();
    return template.definition;
  }
  @Get(':id/revisions/:revision')
  read(@Param('id', ParseIntPipe) id: number, @Param('revision', ParseIntPipe) revision: number) {
    return this.schemas.read(id, revision);
  }
  @Post()
  create(@Body() body: CreateSchemaDTO) {
    return this.schemas.publish(body.definition);
  }
  @Put(':id')
  update(@Param('id', ParseIntPipe) id: number, @Body() body: UpdateSchemaDTO) {
    return this.schemas.publish(body.definition, { id, revision: body.revision });
  }
  @Delete(':id')
  remove(@Param('id', ParseIntPipe) id: number, @Query('revision', ParseIntPipe) revision: number) {
    return this.schemas.remove(id, revision);
  }
}
