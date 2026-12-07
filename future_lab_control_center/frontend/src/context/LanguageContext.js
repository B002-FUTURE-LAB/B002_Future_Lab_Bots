import React, { createContext, useContext } from 'react';
import { translations, translateBackendText } from '../utils/translations';

const LanguageContext = createContext();

export const LanguageProvider = ({ children }) => {
  // Cobot demo dashboard: English only (no language switch).
  const lang = 'en';
  const toggleLanguage = () => {};

  const t = (key) => {
    return translations.en[key] || key;
  };

  const tb = (text) => {
    return translateBackendText(text, lang);
  };

  return (
    <LanguageContext.Provider value={{ lang, toggleLanguage, t, tb }}>
      {children}
    </LanguageContext.Provider>
  );
};

export const useLanguage = () => {
  const context = useContext(LanguageContext);
  if (!context) {
    return {
      lang: 'en',
      toggleLanguage: () => {},
      t: (key) => translations.en[key] || key,
      tb: (text) => text
    };
  }
  return context;
};
