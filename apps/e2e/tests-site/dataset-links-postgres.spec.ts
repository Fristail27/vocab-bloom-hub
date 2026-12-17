import { expect, test } from '@playwright/test';

import type { SchemaFieldT } from '../../server/types/dictionary-schema';
import { createJwt } from '../../server/core/utils/auth';
import { hashLoginString } from '../../server/core/utils/crypto';
import { E2E_PASSWORD, E2E_USERNAME, SITE_API_URL } from '../config';

async function adminHeaders() {
  const hash = await hashLoginString(E2E_USERNAME, E2E_PASSWORD);
  const secret = await hashLoginString(E2E_USERNAME, hash);
  return { Authorization: `Bearer ${createJwt({ role: 'admin' }, secret + hash)}` };
}

test('dataset links read real isolated PostgreSQL datasets, history and visibility', async ({
  page,
  request,
}) => {
  test.skip(!process.env.SITE_E2E_POSTGRES_URL, 'Run with playwright.site-postgres.config.ts');
  const headers = await adminHeaders();
  const name = 'shared_links';
  const word = 'linkfixture';
  const createWord = async (dataset: string, description: string) => {
    const response = await request.post(`${SITE_API_URL}/en/add/word?dataset=${dataset}`, {
      headers,
      data: {
        word,
        description,
        transcription: dataset === 'default' ? '/first/' : '/selected/',
        part_of_speech: 'noun',
        form_of_word: 'base_form',
        area_variant: 'common',
        meanings: [],
      },
    });
    expect(response.ok(), await response.text()).toBe(true);
    return (await response.json()).id as number;
  };
  const created = await request.post(`${SITE_API_URL}/en/datasets`, {
    headers,
    data: {
      name,
      title: 'Shared links fixture',
      license: { spdx: 'CC0-1.0' },
      attribution: 'Dataset link fixture authors',
    },
  });
  expect(created.ok(), await created.text()).toBe(true);
  const activeId = await createWord('default', 'The active dataset definition.');
  try {
    const id = await createWord(name, 'Before the selected edit.');
    const edited = await request.patch(`${SITE_API_URL}/en/common-info/${id}?dataset=${name}`, {
      headers,
      data: { description: 'The selected dataset definition.' },
    });
    expect(edited.ok(), await edited.text()).toBe(true);
    const visibility = async (is_public: boolean) => {
      const response = await request.patch(`${SITE_API_URL}/en/datasets/${name}/visibility`, {
        headers,
        data: { is_public },
      });
      expect(response.ok(), await response.text()).toBe(true);
    };
    await visibility(true);
    // Discovery through real selected/grouped search keeps the origin in every link (#652).
    await page.goto(`/en/word?q=${word}&dataset=${name}`);
    await expect(page.getByRole('status')).toHaveText('1 result shown.');
    const found = page.getByRole('link', { name: word, exact: true });
    await expect(found).toHaveAttribute('href', `/en/word/${word}?dataset=${name}`);
    await found.click();
    await expect(page.getByRole('tab', { name: 'Shared links fixture' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await page.goto(`/en/word?q=${word}&datasets=default&datasets=${name}`);
    await expect(page.getByRole('status')).toHaveText('2 results shown.');
    await expect(
      page.getByRole('region', { name: 'Shared links fixture' }).getByRole('link', { name: word, exact: true }),
    ).toHaveAttribute('href', `/en/word/${word}?dataset=${name}`);
    await expect(
      page
        .getByRole('region', { name: 'Vocab Bloom Hub English dataset' })
        .getByRole('link', { name: word, exact: true }),
    ).toHaveAttribute('href', `/en/word/${word}?dataset=default`);
    const link = `/en/word/${word}?dataset=${name}`;
    // Check the response before JavaScript can select or fetch another panel.
    const rendered = await request.get(link);
    const html = await rendered.text();
    expect(rendered.status()).toBe(200);
    expect(html).toContain('The selected dataset definition.');
    expect(html).toContain('Before the selected edit.');
    expect(html).toContain('Dataset link fixture authors');
    expect(html).toContain('/selected/');
    expect(html).not.toContain('The active dataset definition.');
    expect(html).not.toContain('/first/');
    await page.goto(link);
    await expect(page.getByRole('tab', { name: 'Shared links fixture' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expect(page.locator('meta[name="description"]')).toHaveAttribute(
      'content',
      'The selected dataset definition.',
    );
    const history = page.getByTestId('word-history');
    await history.locator('summary').click();
    await expect(history.locator('del')).toHaveText('Before the selected edit.');
    await expect(history.locator('ins')).toHaveText('The selected dataset definition.');
    await page.reload();
    await expect(page.getByRole('tab', { name: 'Shared links fixture' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await page.getByRole('tab', { name: 'Vocab Bloom Hub English dataset' }).click();
    await expect(page.getByText('The active dataset definition.')).toBeVisible();
    await page.goBack();
    await expect(page.getByText('The selected dataset definition.').first()).toBeVisible();
    // The form sends the actual inactive dataset and its local entry IDs (#651).
    await page.getByRole('button', { name: 'Report a mistake' }).click();
    let form = page.getByRole('form', { name: 'Report a mistake' });
    await expect(form).toContainText('Dataset: Shared links fixture');
    await expect(form).toContainText('CC0');
    await form.getByRole('button', { name: 'Edit the entry' }).click();
    await form.getByLabel('Description').fill('A reader correction for the selected dataset.');
    const sent = page.waitForRequest((req) => req.url().endsWith('/v1/suggestions') && req.method() === 'POST');
    await form.getByRole('button', { name: 'Suggest the changes' }).click();
    expect((await sent).postDataJSON()).toMatchObject({
      dataset: name,
      headword: word,
      edits: [{ target_type: 'word', target_id: id }],
    });
    await expect(page.getByText('Thank you — the proposal is in the moderation queue.')).toBeVisible();
    const queue = await request.get(`${SITE_API_URL}/en/suggestions?dataset=${name}`, { headers });
    expect(await queue.text()).toContain('A reader correction for the selected dataset.');
    const activeQueue = await request.get(`${SITE_API_URL}/en/suggestions?dataset=default`, { headers });
    expect(await activeQueue.text()).not.toContain('A reader correction for the selected dataset.');
    await page.reload();
    await page.getByRole('button', { name: 'Report a mistake' }).click();
    form = page.getByRole('form', { name: 'Report a mistake' });
    await form.getByRole('textbox', { name: 'What is wrong' }).fill('A report from an already opened page.');
    await visibility(false);
    await form.getByRole('button', { name: 'Send the report' }).click();
    await expect(form).toContainText('This dataset or entry is no longer available for reports.');
    await page.reload();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Dataset entry unavailable');
    await expect(page.getByText('Shared links fixture')).toHaveCount(0);
    await expect(page.getByText('The selected dataset definition.')).toHaveCount(0);
    await visibility(true);
    await page.reload();
    await expect(page.getByRole('tab', { name: 'Shared links fixture' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    const removed = await request.delete(`${SITE_API_URL}/en/datasets/${name}`, { headers });
    expect(removed.ok(), await removed.text()).toBe(true);
    await page.reload();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Dataset entry unavailable');
  } finally {
    await request.delete(`${SITE_API_URL}/en/datasets/${name}`, { headers });
    await request.delete(`${SITE_API_URL}/en/${activeId}?dataset=default`, { headers });
  }
});

test('word and form fields follow the selected public schema and its spelling mapping', async ({
  page,
  request,
}) => {
  test.skip(!process.env.SITE_E2E_POSTGRES_URL, 'Run with playwright.site-postgres.config.ts');
  const headers = await adminHeaders();
  const base = `${SITE_API_URL}/en/datasets`;
  const field = (id: string, label: string, type: SchemaFieldT['type']) => ({
    id,
    label,
    type,
    required: true,
    many: false,
    searchable: false,
  });
  const lemma = field('lemma', 'Headword', 'text');
  const cases = {
    ...field('inflections', 'Case forms', 'object'),
    many: true,
    fields: [
      field('written', 'Spelling', 'text'),
      {
        ...field('number', 'Number', 'choice'),
        searchable: true,
        options: [
          { id: 'sg', label: 'Singular' },
          { id: 'pl', label: 'Plural' },
        ],
      },
      {
        ...field('case', 'Case', 'choice'),
        searchable: true,
        options: [
          { id: 'dat', label: 'Dative' },
          { id: 'gen', label: 'Genitive' },
        ],
      },
    ],
  };
  const usage = {
    ...field('usage', 'Usage', 'object'),
    fields: [
      field('proper', 'Proper noun', 'boolean'),
      field('rank', 'Rank', 'integer'),
      { ...field('examples', 'Examples', 'text'), many: true },
    ],
  };
  const dictionaries = [
    {
      name: 'tal',
      title: 'Tal grammar',
      spellings: { headword: 'lemma', form: 'written' },
      fields: [lemma, field('note', 'Origin', 'text'), usage, cases],
      values: {
        lemma: 'tara',
        note: 'Old Tal',
        usage: { proper: false, rank: 0, examples: ['tara vel', 'ara tara'] },
        inflections: [
          { written: 'taras', case: 'gen', number: 'sg' },
          { written: 'tarai', case: 'dat', number: 'pl' },
        ],
      },
    },
    {
      name: 'tal_short',
      title: 'Short Tal',
      spellings: { headword: 'lemma' },
      fields: [lemma, field('note', 'Gloss', 'text')],
      values: { lemma: 'tara', note: 'a star' },
    },
  ];
  try {
    for (const { name, title, spellings, fields, values } of dictionaries) {
      const definition = { name: title, entities: [{ id: 'lexeme', label: 'Word', fields }] };
      const created = await request.post(base, {
        headers,
        data: {
          name,
          title,
          language: 'qya',
          attribution: 'Tal authors',
          license: { spdx: 'CC0-1.0' },
          schema: { definition, spellings },
        },
      });
      expect(created.ok(), await created.text()).toBe(true);
      const record = await request.post(`${base}/${name}/records/lexeme`, { headers, data: { values } });
      expect(record.ok(), await record.text()).toBe(true);
      const visible = await request.patch(`${base}/${name}/visibility`, { headers, data: { is_public: true } });
      expect(visible.ok(), await visible.text()).toBe(true);
    }

    await page.goto('/en/word?q=taras&dataset=tal');
    const result = page
      .getByRole('listitem')
      .filter({ has: page.getByRole('link', { name: 'tara', exact: true }) });
    await expect(result).toContainText('Matched form taras');
    await expect(result).toContainText('Case · Genitive');
    await expect(result).toContainText('Number · Singular');
    const search = page.getByRole('search');
    await search.locator('summary').filter({ hasText: 'Filters' }).click();
    await search.getByRole('combobox', { name: 'Case' }).selectOption('gen');
    await search.getByRole('combobox', { name: 'Number' }).selectOption('pl');
    const submit = search.getByRole('button', { name: 'Search', exact: true });
    await submit.click();
    await expect(page.getByRole('status')).toHaveText('Nothing found.');
    await search.getByRole('combobox', { name: 'Number' }).selectOption('sg');
    await submit.click();
    await expect(result.getByRole('link')).toHaveAttribute('href', '/en/word/tara?dataset=tal');
    await search.locator('summary').filter({ hasText: 'Dictionaries' }).click();
    await search.getByRole('checkbox', { name: 'Short Tal' }).check();
    await submit.click();
    await expect(search.getByRole('alert')).toContainText('Some filters are invalid');
    expect(new URL(page.url()).searchParams.getAll('filter')).toEqual(['case=gen', 'number=sg']);
    await search.getByRole('button', { name: 'Clear filters' }).click();
    await submit.click();
    await expect(page.getByRole('region', { name: 'Tal grammar' })).toContainText('Case · Genitive');
    await expect(search.locator('summary').filter({ hasText: 'Filters' })).toHaveCount(0);
    await expect(search).toContainText('no filters in common');
    await search.getByRole('checkbox', { name: 'Tal grammar' }).uncheck();
    await search.getByRole('searchbox').fill('tara');
    await submit.click();
    await expect(page.getByRole('status')).toHaveText('1 result shown.');
    await expect(result.getByRole('link')).toHaveAttribute('href', '/en/word/tara?dataset=tal_short');
    await expect(result).not.toContainText('Matched form');
    await expect(search.locator('legend').filter({ hasText: 'Matched form' })).toHaveCount(0);

    for (const word of ['taras', 'tara']) {
      await page.goto(`/en/word/${word}?dataset=tal`);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('tara');
      await expect(page.getByText('Case forms', { exact: true })).toBeVisible();
      const forms = page.getByRole('listitem').filter({ hasText: /taras|tarai/ });
      await expect(forms).toHaveCount(2);
      await expect(forms.first().getByText('Spelling', { exact: true })).toBeVisible();
      await expect(forms.first()).toContainText('taras');
      await expect(forms.first().getByText('Case', { exact: true })).toBeVisible();
      await expect(forms.first().getByText('Genitive')).toBeVisible();
      await expect(forms.last()).toContainText('tarai');
      await expect(forms.last().getByText('Dative')).toBeVisible();
    }
    const panel = page.getByRole('tabpanel');
    await expect(panel.getByText('Headword', { exact: true })).toBeVisible();
    await expect(panel.getByText('Origin', { exact: true })).toBeVisible();
    await expect(panel.getByText('Old Tal')).toBeVisible();
    await expect(panel.getByText('Usage', { exact: true })).toBeVisible();
    await expect(panel.locator('dt').filter({ hasText: 'Proper noun' }).locator('+ dd')).toHaveText('no');
    await expect(panel.locator('dt').filter({ hasText: 'Rank' }).locator('+ dd')).toHaveText('0');
    await expect(panel.locator('dd ol li')).toHaveText(['tara vel', 'ara tara']);
    await page.getByRole('tab', { name: 'Short Tal' }).click();
    await expect(panel.getByText('Gloss', { exact: true })).toBeVisible();
    await expect(panel.getByText('a star', { exact: true })).toBeVisible();
    await expect(panel.getByText('Old Tal')).toHaveCount(0);
    await expect(panel.getByText(/^(Case forms|Forms|Genitive|taras)$/)).toHaveCount(0);
    await page.getByRole('tab', { name: 'Tal grammar' }).click();
    await expect(panel.getByText('Genitive')).toBeVisible();
    await expect(panel.getByText('Gloss', { exact: true })).toHaveCount(0);

    await page.setViewportSize({ width: 390, height: 850 });
    await page.goto('/ar/word/taras?dataset=tal');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByText('Genitive')).toBeVisible();
    await expect(page.locator('dt').filter({ hasText: 'Proper noun' }).locator('+ dd')).toHaveText('لا');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  } finally {
    for (const { name } of dictionaries) await request.delete(`${base}/${name}`, { headers });
  }
});
