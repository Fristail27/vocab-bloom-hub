import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { API_URL } from '../config';
import { pickOption } from '../helpers/select';

test('two tabs keep records, reviews, filters and request fields in their own dictionary', async ({
  page,
  context,
}, info) => {
  test.setTimeout(60000);
  const api = API_URL + '/en/datasets';
  const forms = 'with_cases_' + info.retry;
  const plain = 'without_cases_' + info.retry;
  const text = (id: string) => ({ id, label: id, type: 'text', required: true, many: false, searchable: true });
  for (const name of [forms, plain]) {
    const fields: unknown[] = [text('lemma'), { ...text('proper'), type: 'boolean' }];
    if (name === forms)
      fields.push({
        ...text('cases'),
        type: 'object',
        required: false,
        many: true,
        fields: [
          text('written'),
          {
            ...text('case'),
            type: 'choice',
            options: [
              { id: 'gen', label: 'Genitive' },
              { id: 'dat', label: 'Dative' },
            ],
          },
        ],
      });
    const result = await page.request.post(api, {
      data: {
        name,
        title: name,
        language: 'qya',
        license: { spdx: 'CC0-1.0' },
        attribution: 'Test',
        schema: {
          definition: { name, entities: [{ id: 'word', label: 'Word', fields }] },
          spellings: { headword: 'lemma', ...(name === forms && { form: 'written' }) },
        },
      },
    });
    expect(result.ok(), await result.text()).toBeTruthy();
  }
  await page.goto('/en/managing?dataset=' + forms);
  const other = await context.newPage();
  await other.goto('/en/managing?dataset=' + plain);
  for (const [tab, word] of [
    [page, 'tara'],
    [other, 'another phrase'],
  ] as const) {
    await tab.getByRole('textbox', { name: 'lemma' }).fill(word);
    const add = tab.getByRole('button', { name: 'Add another value' });
    if (tab === page) {
      await add.click();
      await tab.getByRole('textbox', { name: 'written' }).fill('taras');
      await tab.getByRole('combobox', { name: 'case', exact: true }).click();
      await pickOption(tab, 'Genitive');
    } else await expect(add).toHaveCount(0);
    await tab.getByRole('button', { name: 'Save record' }).click();
    await expect(tab.getByRole('checkbox', { name: 'Reviewed' })).toBeVisible();
  }
  const check = page.getByRole('checkbox', { name: 'Reviewed' });
  await check.click();
  await expect(check).toBeChecked();
  await other.reload();
  await other.getByRole('combobox', { name: 'Choose a record' }).click();
  await pickOption(other, 'another phrase · 1');
  await expect(other.getByRole('checkbox', { name: 'Reviewed' })).not.toBeChecked();
  await page.goto('/en/statistics/issues?dataset=' + forms);
  await expect(page.getByText(/Field coverage/)).toContainText('1 record');
  await page.getByLabel('Find a record').first().fill('taras');
  await page.getByLabel('Find a record').first().press('Enter');
  await page.getByRole('combobox', { name: 'Choose a record' }).click();
  await pickOption(page, 'tara · 1');
  await expect(check).toBeChecked();
  await page.getByRole('textbox', { name: 'lemma' }).fill('tari');
  await page.getByRole('button', { name: 'Save record' }).click();
  await expect(check).toBeVisible();
  await expect(check).not.toBeChecked();
  await page.getByText('Record history').click();
  await expect(page.getByText('Take back', { exact: true })).toBeVisible();
  await page.goto('/en/managing/bulk-request?dataset=' + forms);
  await page.getByRole('combobox', { name: 'Field name' }).click();
  await pickOption(page, 'cases · {{field_3}}');
  await page.keyboard.press('Escape');
  await page.getByRole('combobox', { name: 'Choose a record' }).click();
  await pickOption(page, 'tari · 1');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page.getByTestId('bulk-prompt')).toHaveValue('{{field_3}}');
  await page.getByTestId('bulk-prompt').fill('{{field_1}}');
  await expect(page.getByTestId('bulk-next')).toBeDisabled();
  await page.getByTestId('bulk-prompt').fill('{{field_3}}');
  const sent: string[] = [];
  await page.route('https://api.deepseek.com/**', async (route) => {
    const headers = {
      'access-control-allow-origin': '*',
      'access-control-allow-headers': '*',
      'access-control-allow-methods': 'POST, OPTIONS',
    };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    sent.push(route.request().postData() ?? '');
    await route.fulfill({
      headers,
      json: { choices: [{ message: { content: '{"id":999,"quality":"ok"}' } }] },
    });
  });
  await page.getByTestId('bulk-next').click();
  await page.getByTestId('bulk-start').click();
  const download = page.waitForEvent('download');
  await page.getByTestId('bulk-download-results').click();
  const file = info.outputPath('custom.jsonl');
  await (await download).saveAs(file);
  expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({
    dataset: forms,
    entity: 'word',
    id: 1,
    revision: 1,
    result: { id: 999, quality: 'ok' },
  });
  expect(sent).toHaveLength(1);
  expect(sent[0]).toContain('taras');
  expect(sent[0]).not.toMatch(/tari|another phrase/);
  await expect(other.getByRole('textbox', { name: 'lemma' })).toHaveValue('another phrase');
  expect((await other.request.delete(api + '/' + plain)).ok()).toBe(true);
  await other.reload();
  await expect(other.getByTestId('edited-dataset')).toHaveCount(0);
  await expect(other.getByRole('button', { name: 'Save record' })).toHaveCount(0);
  expect((await other.request.delete(api + '/' + forms)).ok()).toBe(true);
  expect((await other.request.delete(api + '/default')).ok()).toBe(true);
  await other.goto('/en/managing');
  await expect(other.getByRole('link', { name: 'Datasets', exact: true }).first()).toBeVisible();
  await expect(other.getByRole('button', { name: 'Save record' })).toHaveCount(0);
});
