import { DatasetsService } from '../src/modules/DatasetsModule/datasets.service';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';

import { AppModule } from '../src/modules/AppModule/app.module';
import { AllExceptionsFilter } from '../src/core/filters/all-exceptions.filter';
import { hashLoginString } from '../core/utils/crypto';
import { createJwt } from '../core/utils/auth';
import { EnPartOfSpeechE, EnWordFormsE } from '../types';

const E2E_USERNAME = 'e2e-admin';
const E2E_PASSWORD = 'e2e-password';

const ENV_KEYS = [
  'PUBLIC_API_ENABLED',
  'ADMIN_API_ENABLED',
  'PUBLIC_API_RATE_LIMIT',
  'INTERNAL_API_TOKEN',
] as const;

// The public, read-only prefix (issue #271): no auth, the { data, meta }
// envelope, one error shape, the version header, the rate limit and the
// PUBLIC_API_ENABLED / ADMIN_API_ENABLED switches. The whole AppModule is
// booted so the surface middleware and the global filter are in place.
describe('public API /api/v1 (e2e, issue #271)', () => {
  let app: INestApplication<App>;
  const auth = { Authorization: '' };
  const server = () => app.getHttpServer();
  const saved: Partial<Record<(typeof ENV_KEYS)[number], string | undefined>> = {};

  beforeAll(async () => {
    for (const key of ENV_KEYS) {
      saved[key] = process.env[key];
      delete process.env[key];
    }
    process.env.ADMIN_USERNAME = E2E_USERNAME;
    process.env.ADMIN_PASSWORD = E2E_PASSWORD;
    const hashByEnv = await hashLoginString(E2E_USERNAME, E2E_PASSWORD);
    const secretHash = await hashLoginString(E2E_USERNAME, hashByEnv);
    auth.Authorization = `Bearer ${createJwt({ role: 'admin' }, secretHash + hashByEnv)}`;

    const moduleFixture: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    // the throttler keys its counters by client ip: trusting X-Forwarded-For
    // lets each scenario below run with an ip of its own
    (app.getHttpAdapter().getInstance() as { set: (k: string, v: unknown) => void }).set('trust proxy', true);
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    app.useGlobalFilters(new AllExceptionsFilter(app.get(HttpAdapterHost).httpAdapter));
    await app.listen(0, '127.0.0.1');
    await app.get(DatasetsService).install('default');

    await request(server())
      .post('/api/en/add/word?dataset=default')
      .set(auth)
      .send({
        word: 'flicker',
        part_of_speech: EnPartOfSpeechE.verb,
        form_of_word: EnWordFormsE.base_form,
        meanings: [
          {
            title: 'to shine unsteadily',
            definition: 'to burn or shine with an unsteady light',
            is_obsolete: false,
            sort_order: 1,
            examples: [],
            area_variant: 'common',
            translations: [],
          },
        ],
      })
      .expect(201);
    // a phrasal verb and its base: the search items promise `base_phrasal` (issue #392)
    for (const body of [
      { word: 'glow', part_of_speech: EnPartOfSpeechE.verb, form_of_word: EnWordFormsE.base_form },
      {
        word: 'glow up',
        part_of_speech: EnPartOfSpeechE.verb,
        form_of_word: EnWordFormsE.base_form,
        verb___is_phrasal: true,
        base_phrasal: 'glow',
      },
    ]) {
      await request(server()).post('/api/en/add/word?dataset=default').set(auth).send(body).expect(201);
    }
  });

  afterAll(async () => {
    for (const key of ENV_KEYS) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
    await app.close();
  });

  afterEach(() => {
    for (const key of ENV_KEYS) delete process.env[key];
  });

  it('answers the search without auth, in the { data, meta } envelope, with the version header', async () => {
    const res = await request(server()).get('/api/v1/search?search=flick&dataset=default').expect(200);
    expect(res.headers['x-api-version']).toBe('1');
    expect(res.body.meta).toEqual({ dataset: 'default', count: 1, fuzzy: false, short_term: false });
    expect(res.body.data).toEqual([expect.objectContaining({ word: 'flicker' })]);
    // the flat item is the public projection (issue #392): no editorial state, no joins
    for (const internal of [
      'generated',
      'generated_by_model',
      'version',
      'user_modified',
      'meanings',
      'phrasal_variants',
    ]) {
      expect(res.body.data[0]).not.toHaveProperty(internal);
    }

    const detailed = await request(server())
      .get('/api/v1/search/detailed?search=flicker&with_meanings=true&dataset=default')
      .expect(200);
    expect(detailed.headers['x-api-version']).toBe('1');
    expect(detailed.body.meta).toEqual({
      dataset: 'default',
      page: 1,
      limit: 10,
      has_more: false,
      fuzzy: false,
      short_term: false,
    });
    expect(detailed.body.data[0].meanings).toEqual([expect.objectContaining({ title: 'to shine unsteadily' })]);
  });

  it('serves the search as GET only: the fields in the query string, the POST forms gone (issues #396, #440)', async () => {
    const got = await request(server()).get('/api/v1/search?search=flick&limit=5&dataset=default').expect(200);
    expect(got.headers['x-api-version']).toBe('1');
    expect(got.body.meta).toEqual({ dataset: 'default', count: 1, fuzzy: false, short_term: false });

    const detailed = await request(server())
      .get(
        '/api/v1/search/detailed?search=flicker&with_meanings=true&translation_languages=ru&limit=5&page=1&dataset=default',
      )
      .expect(200);
    expect(detailed.body.meta).toEqual({
      dataset: 'default',
      page: 1,
      limit: 5,
      has_more: false,
      fuzzy: false,
      short_term: false,
    });
    expect(detailed.body.data[0].meanings).toEqual([expect.objectContaining({ title: 'to shine unsteadily' })]);

    // the POST forms of the alpha answer 404 like any unknown route, in the public error shape
    const posted = await request(server())
      .post('/api/v1/search?dataset=default')
      .send({ search: 'flick' })
      .expect(404);
    expect(posted.body).toEqual({ statusCode: 404, message: expect.any(String), error: true });
    await request(server())
      .post('/api/v1/search/detailed?dataset=default')
      .send({ search: 'flick' })
      .expect(404);

    // the query is validated like a body would be: numbers and booleans arrive as text
    await request(server()).get('/api/v1/search?dataset=default').expect(400);
    await request(server()).get('/api/v1/search?search=&dataset=default').expect(400);
    await request(server()).get('/api/v1/search?search=x&limit=many&dataset=default').expect(400);
    await request(server()).get('/api/v1/search?search=x&type=nope&dataset=default').expect(400);
    await request(server()).get('/api/v1/search?search=x&page=2&dataset=default').expect(400);
    await request(server()).get('/api/v1/search/detailed?search=x&limit=21&dataset=default').expect(400);
    await request(server())
      .get('/api/v1/search/detailed?search=x&with_meanings=maybe&dataset=default')
      .expect(400);
    await request(server())
      .get('/api/v1/search/detailed?search=x&translation_languages=xx&dataset=default')
      .expect(400);
  });

  it('answers base_phrasal on search and list items like the headword read does', async () => {
    const flat = await request(server()).get('/api/v1/search?search=glow%20up&dataset=default').expect(200);
    expect(
      flat.body.data.map((w: { word: string; base_phrasal: string | null }) => [w.word, w.base_phrasal]),
    ).toEqual([['glow up', 'glow']]);
    const detailed = await request(server())
      .get('/api/v1/search/detailed?search=glow%20up&dataset=default')
      .expect(200);
    expect(detailed.body.data[0]).toMatchObject({ word: 'glow up', base_phrasal: 'glow' });
    const list = await request(server()).get('/api/v1/words?search=glow%20up&dataset=default').expect(200);
    expect(list.body.data[0]).toMatchObject({ word: 'glow up', base_phrasal: 'glow' });
    const single = await request(server()).get('/api/v1/words/glow%20up?dataset=default').expect(200);
    expect(single.body.data[0].base_phrasal).toBe('glow');
  });

  it('rejects an empty translation_languages list on the detailed search', async () => {
    await request(server())
      .get('/api/v1/search/detailed?search=flick&translation_languages=&dataset=default')
      .expect(400);
    // omitting the key means every language
    await request(server()).get('/api/v1/search/detailed?search=flick&dataset=default').expect(200);
  });

  it('drops the session cookie on logout without a valid token (issue #398)', async () => {
    const res = await request(server()).post('/api/auth/logout').expect(201);
    expect(res.body).toEqual({ success: true });
    expect(String(res.headers['set-cookie'])).toMatch(/bearer=;/);
  });

  it('rejects an empty and an oversized search term (issue #345)', async () => {
    await request(server()).get('/api/v1/search?search=&dataset=default').expect(400);
    const long = await request(server())
      .get(`/api/v1/search?search=${'x'.repeat(257)}`)
      .query({ dataset: 'default' })
      .expect(400);
    expect(long.body).toEqual({ statusCode: 400, message: expect.stringContaining('256'), error: true });
    await request(server())
      .get(`/api/v1/search/detailed?search=${'x'.repeat(257)}`)
      .query({ dataset: 'default' })
      .expect(400);
  });

  it('reports every error under the prefix in the ErrorResT shape', async () => {
    // validation
    const bad = await request(server()).get('/api/v1/search?search=x&limit=many&dataset=default').expect(400);
    expect(bad.headers['x-api-version']).toBe('1');
    expect(bad.body).toEqual({ statusCode: 400, message: expect.stringContaining('limit'), error: true });
    // unknown route
    const missing = await request(server()).get('/api/v1/nope').expect(404);
    expect(missing.headers['x-api-version']).toBe('1');
    expect(missing.body).toEqual({ statusCode: 404, message: expect.any(String), error: true });
    // the admin prefixes keep Nest's default error body
    const admin = await request(server()).get('/api/en/check-word/run?dataset=default').expect(401);
    expect(admin.headers['x-api-version']).toBeUndefined();
    expect(admin.body.error).not.toBe(true);
  });

  it('rate-limits the whole prefix per PUBLIC_API_RATE_LIMIT', async () => {
    process.env.PUBLIC_API_RATE_LIMIT = '2/60';
    // a fresh ip: the budget counts every request under the prefix, whichever route
    const ip = { 'X-Forwarded-For': '203.0.113.7' };
    await request(server()).get('/api/v1/search?search=a&dataset=default').set(ip).expect(200);
    await request(server()).get('/api/v1/search/detailed?search=a&dataset=default').set(ip).expect(200);
    const limited = await request(server()).get('/api/v1/search?search=a&dataset=default').set(ip).expect(429);
    expect(limited.body).toEqual({ statusCode: 429, message: 'too_many_requests', error: true });
    expect(limited.headers['x-api-version']).toBe('1');
  });

  it("does not count requests carrying INTERNAL_API_TOKEN — the website's own traffic", async () => {
    process.env.PUBLIC_API_RATE_LIMIT = '2/60';
    process.env.INTERNAL_API_TOKEN = 'e2e-internal-token-0123456789';
    const ip = { 'X-Forwarded-For': '203.0.113.9' };
    const internal = { ...ip, 'X-Internal-Token': 'e2e-internal-token-0123456789' };
    for (let i = 0; i < 4; i += 1) {
      const res = await request(server())
        .get('/api/v1/search?search=a&dataset=default')
        .set(internal)
        .expect(200);
      expect(res.headers['x-ratelimit-remaining']).toBeUndefined();
    }
    // the same address without the token, or with a wrong one, is a public client
    await request(server()).get('/api/v1/search?search=a&dataset=default').set(ip).expect(200);
    await request(server())
      .get('/api/v1/search?search=a&dataset=default')
      .set({ ...ip, 'X-Internal-Token': 'not-the-token-but-long-enough' })
      .expect(200);
    await request(server()).get('/api/v1/search?search=a&dataset=default').set(ip).expect(429);
    // …while the exemption holds after that address's budget is gone
    await request(server()).get('/api/v1/search?search=a&dataset=default').set(internal).expect(200);
  });

  it('no longer serves the pre-public-API search aliases (removed in the beta, issue #395)', async () => {
    await request(server()).post('/api/en/search?dataset=default').send({ search: 'flick' }).expect(404);
    await request(server())
      .post('/api/en/search/detailed?dataset=default')
      .send({ search: 'flick' })
      .expect(404);
  });

  it('hides the public prefix when PUBLIC_API_ENABLED=false', async () => {
    process.env.PUBLIC_API_ENABLED = 'false';
    const res = await request(server()).get('/api/v1/search?search=flick&dataset=default').expect(404);
    expect(res.body).toEqual({ statusCode: 404, message: expect.any(String), error: true });
    // the admin surface is untouched
    await request(server()).get('/api/auth/check-token').expect(200);
  });

  it('hides the admin surface when ADMIN_API_ENABLED=false', async () => {
    process.env.ADMIN_API_ENABLED = 'false';
    await request(server()).get('/api/auth/check-token').expect(404);
    await request(server()).get('/api/en/check-word/run?dataset=default').set(auth).expect(404);
    await request(server()).get('/api/settings/all').set(auth).expect(404);
    // the public prefix keeps answering
    await request(server())
      .get('/api/v1/search?search=flick&dataset=default')
      .set({ 'X-Forwarded-For': '203.0.113.8' })
      .expect(200);
  });
});
