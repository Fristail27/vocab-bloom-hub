import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiTags, OmitType } from '@nestjs/swagger';
import { PublicSearchWordV1T } from '../../../../../types';
import { AdminGuard } from '../../../AuthModule/guards/admin.guard';
import { SearchV1QueryDTO } from '../../../PublicApiModule/dto/SearchV1Query.dto';
import { EnSearchService } from './enSearch.service';
import { ApiDatasetQuery } from '../../../DatasetsModule/api-dataset-query';

// The scope middleware validates and consumes the admin selector.
class AdminSearchQueryDTO extends OmitType(SearchV1QueryDTO, ['dataset'] as const) {}
@ApiTags('En_Words')
// the dataset the request works on (issue #540)
@ApiDatasetQuery()
@Controller('/api/en/search')
export class EnSearchController {
  constructor(private readonly enSearchService: EnSearchService) {}

  @UseGuards(AdminGuard)
  @Get()
  async search(@Query() query: AdminSearchQueryDTO): Promise<PublicSearchWordV1T[]> {
    return (await this.enSearchService.searchFlat(query)).items;
  }
}
