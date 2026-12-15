import { DatasetsService } from '../src/modules/DatasetsModule/datasets.service';
import type { SchemaDefinitionT, SchemaFieldT, SchemaTemplateSummaryT } from '../types/dictionary-schema';
import { DATASET_CATALOG } from '../core/constants/dataset_catalog';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { createJwt } from '../core/utils/auth';
import { hashLoginString } from '../core/utils/crypto';
import { AppModule } from '../src/modules/AppModule/app.module';
import { Dataset } from '../src/modules/DatasetsModule/entities/dataset.entity';
import { DatasetSchemaBinding } from '../src/modules/SchemasModule/entities';

describe('dictionary schemas (#690)', () => {
  let app: INestApplication;
  let authorization: string;
  beforeAll(async () => {
    process.env.ADMIN_USERNAME = 'e2e-admin';
    process.env.ADMIN_PASSWORD = 'e2e-password';
    const hash = await hashLoginString('e2e-admin', 'e2e-password');
    authorization = 'Bearer ' + createJwt({ role: 'admin' }, (await hashLoginString('e2e-admin', hash)) + hash);
    app = (await Test.createTestingModule({ imports: [AppModule] }).compile()).createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.listen(0, '127.0.0.1');
    await app.get(DatasetsService).install('default');
  });
  afterAll(async () => {
    await app?.close();
  });

  it('ships five word-based English templates and publishes independent copies through the registry', async () => {
    const http = request(app.getHttpServer());
    const auth = { Authorization: authorization };
    const url = '/api/schemas';
    await http.get(url + '/templates').expect(401);
    await http.get(url + '/templates/opengloss').expect(401);
    await http
      .get(url + '/templates/missing')
      .set(auth)
      .expect(404);
    const { body: templates } = await http
      .get(url + '/templates')
      .set(auth)
      .expect(200);
    expect(templates.map((item: SchemaTemplateSummaryT) => item.key)).toEqual(
      DATASET_CATALOG.filter((dataset) => dataset.language === 'en').map((dataset) => dataset.name),
    );
    for (const template of templates as SchemaTemplateSummaryT[]) {
      const endpoint = url + '/templates/' + template.key;
      const { body } = await http.get(endpoint).set(auth).expect(200);
      const definition: SchemaDefinitionT = body;
      expect(definition.entities.map((entity) => entity.label)).toEqual(template.entities);
      expect(definition.name).toBe(template.name);
      const draft = structuredClone(definition);
      draft.name += ' copy';
      draft.entities[0].fields[0].label = 'Changed locally';
      const { body: saved } = await http.post(url).set(auth).send({ definition: draft }).expect(201);
      expect(saved.revision).toBe(1);
      expect(saved.definition).toEqual(draft);
      await http
        .delete(url + '/' + saved.schema_id + '?revision=1')
        .set(auth)
        .expect(200);
      await http.get(endpoint).set(auth).expect(200, definition);
    }
    await http.get(url).set(auth).expect(200, []);
  });

  it('keeps the same lexical search fields and only source-supported extensions across built-ins', async () => {
    const http = request(app.getHttpServer());
    const read = async (key: string): Promise<SchemaDefinitionT> => {
      const res = await http
        .get('/api/schemas/templates/' + key)
        .set({ Authorization: authorization })
        .expect(200);
      return res.body;
    };
    const reference = await read('default');
    function expectSubset(fields: SchemaFieldT[], full: SchemaFieldT[]) {
      for (const field of fields) {
        const { fields: children, ...properties } = field;
        const canonical = full.find((item) => item.id === field.id);
        expect(canonical).toMatchObject(properties);
        if (children) expectSubset(children, canonical!.fields!);
      }
    }
    for (const key of ['wiktionary', 'wordnet', 'wordnet_princeton', 'opengloss']) {
      const { entities } = await read(key);
      expect(entities[0].id).toBe('words');
      const fieldsOf = (id: string) => entities.find((entity) => entity.id === id)!.fields;
      for (const entity of entities) {
        expectSubset(entity.fields, reference.entities.find((item) => item.id === entity.id)!.fields);
      }
      expect(fieldsOf('words')).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ label: 'word', searchable: true, required: true }),
          expect.objectContaining({ label: 'part_of_speech', type: 'choice' }),
          expect.objectContaining({
            label: 'forms',
            type: 'object',
            many: true,
            fields: expect.arrayContaining([
              expect.objectContaining({ label: 'word', searchable: true }),
              expect.objectContaining({ label: 'form_of_word', type: 'choice' }),
            ]),
          }),
        ]),
      );
      expect(fieldsOf('phrases')).toContainEqual(
        expect.objectContaining({ label: 'phrase', searchable: true }),
      );
      expect(fieldsOf('meanings').map((field) => field.label)).toEqual(
        expect.arrayContaining(['word', 'part_of_speech', 'definition', 'synonyms', 'antonyms']),
      );
      expect(entities.some((entity) => entity.id === 'meaning_translations')).toBe(key === 'wiktionary');
      expect(entities.some((entity) => entity.id === 'meaning_embeddings')).toBe(false);
      expect(fieldsOf('words').some((field) => field.label === 'word_level')).toBe(false);
      expect(fieldsOf('words').some((field) => field.label === 'transcription')).toBe(key !== 'opengloss');
    }
  });

  it('pins historical definitions, validates edits and deletes only unused schemas', async () => {
    const http = request(app.getHttpServer());
    const auth = { Authorization: authorization };
    const url = '/api/schemas';
    await http.get(url).expect(401);
    const flags = { required: true, many: false, searchable: true };
    const definition = {
      name: 'Constructed',
      entities: [
        {
          id: 'word',
          label: 'Word',
          fields: [
            {
              ...flags,
              id: 'class',
              label: 'Class',
              type: 'choice',
              options: [{ id: 'animate', label: 'Animate' }],
            },
            {
              ...flags,
              id: 'examples',
              label: 'Examples',
              type: 'object',
              many: true,
              fields: [{ ...flags, id: 'spoken', label: 'Spoken', type: 'boolean' }],
            },
            { ...flags, id: 'related', label: 'Related', type: 'relation', target: 'word' },
          ],
        },
      ],
    };
    const { body: initial } = await http.post(url).set(auth).send({ definition }).expect(201);
    const id = initial.schema_id;
    const endpoint = url + '/' + id;
    const em = app.get(DataSource).manager;
    const dataset = await em.findOneByOrFail(Dataset, { name: 'default' });
    await em.save(DatasetSchemaBinding, { dataset_id: dataset.id, schema_id: id, revision: 1 });

    const invalid = structuredClone(definition);
    invalid.entities[0].fields[2].target = 'missing';
    await http.put(endpoint).set(auth).send({ revision: 1, definition: invalid }).expect(400);
    await http
      .get(endpoint + '/revisions/2')
      .set(auth)
      .expect(404);
    const edited = structuredClone(definition);
    edited.entities[0].fields[0].label = 'Word class';
    edited.entities[0].fields[0].options![0].label = 'Living';
    const edits = await Promise.all(
      [1, 2].map(() => http.put(endpoint).set(auth).send({ revision: 1, definition: edited })),
    );
    expect(edits.map((res) => res.status).sort()).toEqual([200, 409]);
    await http
      .get(endpoint + '/revisions/1')
      .set(auth)
      .expect(200, initial);
    const current = await http
      .get(endpoint + '/revisions/2')
      .set(auth)
      .expect(200);
    expect(current.body).toEqual({ schema_id: id, revision: 2, definition: edited });
    await http
      .get(url)
      .set(auth)
      .expect(200, [{ id, name: definition.name, revision: 2, datasets: [{ name: 'default', revision: 1 }] }]);
    await http
      .delete(endpoint + '?revision=2')
      .set(auth)
      .expect(409);
    await em.delete(DatasetSchemaBinding, { dataset_id: dataset.id });
    await http
      .delete(endpoint + '?revision=1')
      .set(auth)
      .expect(409);
    await http
      .delete(endpoint + '?revision=2')
      .set(auth)
      .expect(200);
    await http
      .get(endpoint + '/revisions/1')
      .set(auth)
      .expect(404);
  });
});
