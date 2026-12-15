import { EDITED_DATASET_COOKIE } from '@/components/EditedDataset/cookie';
import React, { Suspense } from 'react';
import type { Metadata } from 'next';
import { Geist, Geist_Mono } from 'next/font/google';
import { App } from 'antd';
import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';
import { NextIntlClientProvider } from 'next-intl';
import { getMessages } from 'next-intl/server';
import { AntdRegistry } from '@ant-design/nextjs-registry';
import { Footer } from '@/components/Footer';
import { Header } from '@/components/Header';
import { Provider } from '@/components/Provider';
import { EditedDatasetProvider } from '@/components/EditedDataset';
import { ServerEnApi } from '@/core/api/EnApi/ServerEnApi';
import { ServerAuthApi } from '@/core/api/AuthApi/ServerAuthApi';
import { ServerSettingsApi } from '@/core/api/SettingsApi/ServerSettingsApi';
import { getThemeVariablesLink } from '@/helpers/getThemeLink';
import { getUpdateCheck } from '@/helpers/getUpdateCheck';
import { localeDirection } from '@/i18n/direction';
import { routing } from '@/i18n/routing';
import { InterfaceLanguageEnum, ThemeE } from '@/types/common';
import styles from './styles.module.scss';
import './globals.css';

const geistSans = Geist({
  variable: '--font-geist-sans',
  subsets: ['latin'],
});

const geistMono = Geist_Mono({
  variable: '--font-geist-mono',
  subsets: ['latin'],
});

export const metadata: Metadata = {
  title: { default: 'Vocab Bloom Admin panel', template: '%s · Vocab Bloom Admin panel' },
  description: 'The administration panel of this Vocab Bloom Hub instance.',
  // a private tool: never indexed, wherever it is deployed
  robots: { index: false, follow: false },
};

type RootLayoutP = Readonly<{
  children: React.ReactNode;
  params: Promise<{ locale: InterfaceLanguageEnum }>;
}>;

export default async function RootLayout({ children, params }: RootLayoutP) {
  const { locale } = await params;

  if (!routing.locales.includes(locale as InterfaceLanguageEnum)) notFound();
  const messages = await getMessages();

  const isValidTokenRes = await ServerAuthApi.checkToken();
  const isAuth = isValidTokenRes.isValid;
  const cookieStore = await cookies();
  const theme = (cookieStore.get('theme')?.value || ThemeE.light) as ThemeE;
  const themeLink = getThemeVariablesLink(theme);
  const settings = await ServerSettingsApi.getSettings();
  // admin-only on the server: asked only with a session, so the login page stays quiet
  const update = isAuth ? await getUpdateCheck() : null;
  // the datasets the switch of the dataset that is edited offers (issue #540); asked with a session only
  const datasets = isAuth ? await ServerEnApi.getDatasets() : null;
  return (
    <html lang={locale} dir={localeDirection(locale)} className={`${geistSans.variable} ${geistMono.variable}`}>
      <head>
        <link id="variables-link" rel="stylesheet" href={themeLink} />
        <link rel="stylesheet" href="/styles/variables.css" />
      </head>
      <body>
        <AntdRegistry>
          <App className={styles.antdAppContainer}>
            <Provider theme={theme} isAuth={isAuth}>
              <NextIntlClientProvider messages={messages}>
                <Suspense fallback={null}>
                  <EditedDatasetProvider
                    initialChoice={cookieStore.get(EDITED_DATASET_COOKIE)?.value}
                    initial={datasets && !('error' in datasets) ? datasets : undefined}
                  >
                    <Header />
                    <main className={styles.mainContainer}>{children}</main>
                    <Footer settings={settings} update={update} />
                  </EditedDatasetProvider>
                </Suspense>
              </NextIntlClientProvider>
            </Provider>
          </App>
        </AntdRegistry>
      </body>
    </html>
  );
}
