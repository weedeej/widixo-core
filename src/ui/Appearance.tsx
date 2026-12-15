import { Check, Moon, Sun } from 'lucide-react'
import { IconButton } from './editor'
import { setTheme, useTheme } from './theme'

export function ThemeToggle() {
  const next = useTheme() === 'dark' ? 'light' : 'dark'
  return (
    <IconButton label={'Switch to ' + next + ' mode'} onClick={() => setTheme(next)}>
      {next === 'light' ? <Sun /> : <Moon />}
    </IconButton>
  )
}

function ThemeSample({ light }: { light: boolean }) {
  const surface = light ? '#f5f4fc' : '#1a1b21'
  const line = light ? '#dbdae9' : '#393a43'
  const accent = light ? '#6433ef' : '#b19aff'
  return (
    <svg aria-hidden="true" width="100%" viewBox="0 0 216 118">
      <rect width="216" height="118" fill={surface} />
      <path d="M0 17H216M0 80H216M47 17V118M169 17V80" stroke={line} />
      <rect x="7" y="6" width="24" height="5" rx="2" fill={accent} />
      <rect x="184" y="4" width="25" height="9" rx="3" fill={accent} />
      <g fill={line}>
        <rect x="7" y="24" width="33" height="21" rx="3" />
        <rect x="7" y="49" width="33" height="21" rx="3" />
        <rect x="176" y="24" width="33" height="4" rx="2" />
        <rect x="176" y="33" width="22" height="4" rx="2" />
        <rect x="176" y="57" width="33" height="15" rx="3" />
        <rect x="7" y="89" width="28" height="4" rx="2" />
        <rect x="7" y="103" width="24" height="4" rx="2" />
      </g>
      <rect x="56" y="23" width="104" height="51" rx="3" fill="#baa8ff" />
      <circle cx="130" cy="39" r="9" fill="#dbff72" />
      <path d="M56 67L90 37L116 60L138 49L160 66V74H56Z" fill="#7143ed" />
      <path d="M56 62Q87 48 114 60T160 56V74H56Z" fill="#382684" />
      <rect x="55" y="86" width="47" height="10" rx="2" fill={accent} />
      <rect x="105" y="86" width="76" height="10" rx="2" fill="#9882e5" />
      <rect x="55" y="100" width="145" height="10" rx="2" fill={light ? '#34aa96' : '#65dcc1'} />
      <path d="M88 82h8l-3 5v27h-2V87Z" fill="#f45c79" />
    </svg>
  )
}

export function AppearanceSettings() {
  const theme = useTheme()
  return (
    <>
      <h4 id="theme-heading">Editor theme</h4>
      <p>Choose how Widixo looks on this device. Your footage and exports stay the same.</p>
      <div className="theme-choices" role="group" aria-labelledby="theme-heading">
        {(['light', 'dark'] as const).map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={theme === option}
            onClick={() => setTheme(option)}
          >
            <ThemeSample light={option === 'light'} />
            <span className="theme-label">
              {option === 'light' ? <Sun /> : <Moon />}
              {option === 'light' ? 'Light' : 'Dark'}
              {theme === option && <Check />}
            </span>
          </button>
        ))}
      </div>
    </>
  )
}
