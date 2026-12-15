import icon from '../../assets/icon.svg?inline'
import lettering from '../../assets/wordmark.svg?inline'

export function Brand({ size = 26 }: { size?: number }) {
  return <img src={icon} alt="" width={size} height={size} draggable={false} style={{ flexShrink: 0 }} />
}

/** Pair the icon with our outlined lettering at the same optical scale on each surface. */
export function Wordmark({ size = 26 }: { size?: number }) {
  const height = Math.round(size * 0.56)
  return (
    <>
      <Brand size={size} />
      <img
        src={lettering}
        alt="Widixo"
        width={Math.round((height * 177) / 46)}
        height={height}
        draggable={false}
      />
    </>
  )
}
