import { Moon, Sun } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';

interface ThemeToggleButtonProps {
  className?: string;
}

export function ThemeToggleButton({ className = '' }: ThemeToggleButtonProps) {
  const { isDark, toggleTheme } = useTheme();
  const label = isDark ? 'Switch to day mode' : 'Switch to night mode';

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={label}
      aria-pressed={isDark}
      title={label}
      className={`relative w-9 h-9 rounded-full inline-flex items-center justify-center text-[#34312F] hover:bg-[#F8F4F0] transition-colors shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A56572]/40 ${className}`}
    >
      <Sun
        strokeWidth={1.85}
        className={`w-[1.15rem] h-[1.15rem] absolute transition-[opacity,transform] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          isDark
            ? 'opacity-0 rotate-90 scale-75 pointer-events-none'
            : 'opacity-100 rotate-0 scale-100'
        }`}
      />
      <Moon
        strokeWidth={1.85}
        className={`w-[1.1rem] h-[1.1rem] absolute transition-[opacity,transform] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          isDark
            ? 'opacity-100 rotate-0 scale-100'
            : 'opacity-0 -rotate-90 scale-75 pointer-events-none'
        }`}
      />
    </button>
  );
}
