import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { toArray, toBoolean } from '../../EnAdminLists/dto/PaginationQuery.dto';

export class SchemaSearchQueryDTO {
  @ApiPropertyOptional({
    type: [String],
    minItems: 1,
    maxItems: 8,
    description:
      'Repeat filter=FIELD_ID=VALUE for equality on word or matched form fields. Use option IDs for choices. All filters must apply to the same spelling. An invalid or unsupported filter in any selected schema returns 400.',
  })
  @IsOptional()
  @Transform(toArray)
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(8)
  @IsString({ each: true })
  @MaxLength(337, { each: true })
  filter?: string[];

  @ApiPropertyOptional({
    type: Boolean,
    description:
      'Include meta.search_schema and the matching spelling with its fields. Automatic for custom schemas and filtered searches.',
  })
  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  include_schema?: boolean;
}
