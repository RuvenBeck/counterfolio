import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';

void i18n.use(initReactI18next).init({
  fallbackLng: 'en', interpolation: { escapeValue: false },
  resources: {
    en: { translation: {
      dashboard: 'Dashboard', inventory: 'Inventory', portfolios: 'Portfolios', planner: 'Trade planner', accounts: 'Accounts', review: 'Review queue', settings: 'Settings',
      totalValue: 'Portfolio value', costBasis: 'Cost basis', unrealized: 'Unrealized P&L', coverage: 'Cost coverage', sync: 'Sync now', export: 'Export',
      welcome: 'Your CS2 portfolio, finally under control.', empty: 'No data yet', addAccount: 'Add account', publicWatch: 'Public watch account', qrLogin: 'Connect own account',
      valueHistory: 'Value history', allocation: 'Allocation', topPositions: 'Top positions', activity: 'Recent activity', search: 'Search inventory…'
    }},
    de: { translation: {
      dashboard: 'Übersicht', inventory: 'Inventar', portfolios: 'Portfolios', planner: 'Trade-Planer', accounts: 'Accounts', review: 'Prüfliste', settings: 'Einstellungen',
      totalValue: 'Portfolio-Wert', costBasis: 'Kostenbasis', unrealized: 'Unrealisierte P&L', coverage: 'Kostenabdeckung', sync: 'Jetzt synchronisieren', export: 'Exportieren',
      welcome: 'Dein CS2-Portfolio, endlich unter Kontrolle.', empty: 'Noch keine Daten', addAccount: 'Account hinzufügen', publicWatch: 'Öffentlicher Watch-Account', qrLogin: 'Eigenen Account verbinden',
      valueHistory: 'Wertentwicklung', allocation: 'Verteilung', topPositions: 'Größte Positionen', activity: 'Letzte Aktivitäten', search: 'Inventar durchsuchen…'
    }}
  }
});
