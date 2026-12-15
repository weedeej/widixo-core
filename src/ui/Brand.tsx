import icon from '../../assets/icon.svg?inline'
import lightIcon from '../../assets/icon-light.svg?inline'
import lettering from '../../assets/wordmark.svg?inline'
import lightLettering from '../../assets/wordmark-light.svg?inline'
import { useTheme } from './theme'

export function Brand({ size = 26 }: { size?: number }) {
  const source = useTheme() === 'light' ? lightIcon : icon
  return <img src={source} alt="" width={size} height={size} draggable={false} style={{ flexShrink: 0 }} />
}

/** Pair the icon with our outlined lettering at the same optical scale on each surface. */
export function Wordmark({ size = 26 }: { size?: number }) {
  const height = Math.round(size * 0.56)
  const source = useTheme() === 'light' ? lightLettering : lettering
  return (
    <>
      <Brand size={size} />
      <img
        src={source}
        alt="Widixo"
        width={Math.round((height * 177) / 46)}
        height={height}
        draggable={false}
      />
    </>
  )
}
