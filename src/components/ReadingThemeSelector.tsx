import { Check, Palette } from 'lucide-react';
import { useTheme, type ReadingTheme } from '../context/ThemeContext';

const READING_THEME_OPTIONS: Array<{
  id: ReadingTheme;
  label: string;
  description: string;
  swatchClass: string;
  checkClass: string;
}> = [
  {
    id: 'default',
    label: 'Default',
    description: 'Follow site light/dark theme',
    swatchClass: 'bg-[#FDFBF7] border-[#D8CBBB]',
    checkClass: 'text-[#34312F]',
  },
  {
    id: 'sepia',
    label: 'Sepia',
    description: 'Cozy warm parchment paper',
    swatchClass: 'bg-[#EFE0C2] border-[#C9AE80]',
    checkClass: 'text-[#4A3825]',
  },
  {
    id: 'rose',
    label: 'Rose',
    description: 'Soft blush editorial paper',
    swatchClass: 'bg-[#F4D9DF] border-[#CFA1AC]',
    checkClass: 'text-[#5A303C]',
  },
  {
    id: 'dark',
    label: 'Dark',
    description: 'Warm espresso night mode',
    swatchClass: 'bg-[#26201D] border-[#4F433D]',
    checkClass: 'text-[#F3EDE7]',
  },
];

export function ReadingThemeSelector() {
  const { readingTheme, setReadingTheme } = useTheme();

  return (
    <div
      role="group"
      aria-label="Reading session background theme"
      className="mb-4 px-3.5 py-2.5 rounded-2xl bg-[#FFFDFA] border border-[#EAE1D8] flex flex-wrap items-center justify-between gap-2"
    >
      <div className="inline-flex items-center gap-1.5 text-[11px] uppercase tracking-wider font-medium text-[#8C715B]">
        <Palette className="w-3.5 h-3.5 text-[#A56572]" strokeWidth={1.85} aria-hidden="true" />
        <span>Reading Mode</span>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {READING_THEME_OPTIONS.map((option) => {
          const active = readingTheme === option.id;
          return (
            <button
              key={option.id}
              type="button"
              aria-pressed={active}
              title={option.description}
              onClick={() => setReadingTheme(option.id)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-medium transition-all duration-200 cursor-pointer whitespace-nowrap ${
                active
                  ? 'bg-[#A56572] border-[#A56572] text-white matte-shadow-xs'
                  : 'bg-[#FAF7F4] border-[#EAE1D8] text-[#5E5751] hover:border-[#A56572] hover:text-[#34312F]'
              }`}
            >
              <span
                aria-hidden="true"
                className={`w-3.5 h-3.5 rounded-full border inline-flex items-center justify-center shrink-0 ${option.swatchClass}`}
              >
                {active && (
                  <Check
                    className={`w-2.5 h-2.5 ${option.checkClass}`}
                    strokeWidth={3}
                  />
                )}
              </span>
              <span>{option.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
