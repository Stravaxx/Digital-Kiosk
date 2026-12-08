import { Languages } from 'lucide-react';
import { useState } from 'react';
import { getLocaleMetadata } from '../../../../../localization/runtime'
import { useLocale } from '../../../../../localization/react';

interface LanguageSelectorProps {
  language: 'fr' | 'en';
  onLanguageChange: (lang: 'fr' | 'en') => void;
}

export function LanguageSelector({ language, onLanguageChange }: LanguageSelectorProps) {
  const [isOpen, setIsOpen] = useState(false);
  const { t } = useLocale();

  const languages = getLocaleMetadata('electron').map((item) => ({
    code: item.locale === 'fr-FR' ? 'fr' as const : 'en' as const,
    label: item.nativeName,
  }));

  const currentLanguage = languages.find(lang => lang.code === language);

  return (
    <div className="relative">
      <button
        type="button"
        aria-label={t('electron.chooseLanguage')}
        aria-expanded={isOpen}
        onClick={() => setIsOpen(!isOpen)}
        className="flex min-h-10 items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 transition-colors hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
      >
        <Languages aria-hidden="true" className="size-4 text-cyan-300" />
        <span className="text-sm font-medium text-slate-100">{currentLanguage?.label}</span>
      </button>

      {isOpen && (
        <>
          <div
            className="fixed inset-0 z-10"
            onClick={() => setIsOpen(false)}
          />
          <div className="absolute right-0 z-20 mt-2 w-48 overflow-hidden rounded-xl border border-slate-700 bg-slate-900 shadow-xl">
            {languages.map((lang) => (
              <button
                key={lang.code}
                type="button"
                aria-current={language === lang.code ? 'true' : undefined}
                onClick={() => {
                  onLanguageChange(lang.code);
                  setIsOpen(false);
                }}
                className={`flex min-h-11 w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-cyan-300 ${
                  language === lang.code ? 'border-l-2 border-cyan-300 bg-slate-800' : ''
                }`}
              >
                <span aria-hidden="true" className="w-8 font-mono text-xs font-semibold text-cyan-200">{lang.code.toUpperCase()}</span>
                <span className={`text-sm font-medium ${language === lang.code ? 'text-cyan-200' : 'text-slate-100'}`}>
                  {lang.label}
                </span>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
