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
  });
  afterAll(async () => {
    await app?.close();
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
    await em.insert(DatasetSchemaBinding, { dataset_id: dataset.id, schema_id: id, revision: 1 });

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
