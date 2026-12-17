import { acknowledgeSourceEditing } from '../helpers/acknowledge-source';
import { expect, test } from '@playwright/test';

import { API_URL } from '../config';
import { seedWord } from '../helpers/seed';

test.describe('word management', () => {
  test('search finds a seeded word with its forms', async ({ page, request }) => {
    await seedWord(request, 'blossom');

    await page.goto('/en/managing');
    await page.getByRole('textbox').fill('blossom');

    await expect(page.getByText('blossom', { exact: true })).toBeVisible();
    // the word form tag rendered next to the base word
    await expect(page.getByText('blossomed', { exact: true })).toBeVisible();
    await expect(page.getByText('verb').first()).toBeVisible();
  });

  test('editing a search result stays on its dictionary when another tab changes the preference', async ({
    page,
    request,
  }) => {
    const id = await seedWord(request, 'meander');
    await page.goto('/en/managing');
    await page.getByRole('textbox').fill('meander');
    await page.getByRole('link', { name: 'Edit word', exact: true }).click();
    await expect(page).toHaveURL(new RegExp('/en/managing/edit-word/' + id + '\\?dataset=default$'));
    await page.getByRole('button', { name: 'Edit Common Data' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByPlaceholder('Word Description').fill('to follow a winding course');

    // SQLite supports one dictionary. Reproduce the shared cookie write of a second tab.
    const other = await page.context().newPage();
    await other.goto('/en/managing/datasets');
    await other.evaluate(() => {
      document.cookie = 'edited_dataset=other; path=/';
    });
    await other.close();
    const saving = page.waitForRequest(
      (req) => req.method() === 'PATCH' && req.url().includes('/en/common-info/'),
    );
    await dialog.getByRole('button', { name: 'OK' }).click();
    expect(new URL((await saving).url()).searchParams.get('dataset')).toBe('default');
    await expect(dialog).toBeHidden();
    const response = await request.get(API_URL + '/en/' + id + '?dataset=default');
    expect((await response.json()).description).toBe('to follow a winding course');
  });

  test('shows the card of an existing word on the edit page', async ({ page, request }) => {
    const id = await seedWord(request, 'wander');

    await page.goto(`/en/managing/edit-word/${id}`);

    await expect(page.getByText('wander').first()).toBeVisible();
    await expect(page.getByText('wander meaning')).toBeVisible();
    await expect(page.getByText('перевод wander').first()).toBeVisible();
  });

  test('deletes a word from the search results together with its data', async ({ page, request }) => {
    const id = await seedWord(request, 'vanish');

    await page.goto('/en/managing');
    await page.getByRole('textbox').fill('vanish');
    await expect(page.getByText('vanish', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'delete' }).click();
    await page.getByRole('button', { name: 'Delete word' }).click();

    await expect(page.getByText('Word deleted successfully')).toBeVisible();
    await expect(page.getByText('vanish', { exact: true })).toHaveCount(0);

    // the API no longer serves the word — the delete really cascaded
    const res = await request.get(`${API_URL}/en/${id}?dataset=default`);
    expect(res.status()).toBe(404);
  });
});

test.beforeEach(async ({ page }) => {
  await acknowledgeSourceEditing(page);
});
