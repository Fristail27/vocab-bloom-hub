import cookies from 'js-cookie';

// A preference for the first visit only. Requests must never read a shared cookie.
export const EDITED_DATASET_COOKIE = 'edited_dataset';

const YEAR_DAYS = 365;

/** Keeps the choice; undefined clears the browser selection */
export const writeEditedDataset = (name: string | undefined): void => {
  if (name) cookies.set(EDITED_DATASET_COOKIE, name, { path: '/', sameSite: 'lax', expires: YEAR_DAYS });
  else cookies.remove(EDITED_DATASET_COOKIE, { path: '/' });
};
