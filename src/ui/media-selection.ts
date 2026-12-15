// Keep the selection ordered independently of the library's filter and sort.
// An existing pick never moves when the range crosses it again.
export function pickMedia(ids: string[], visible: string[], id: string, range = false) {
  const index = visible.indexOf(id)
  if (index < 0) return ids
  if (range && ids.length) {
    const from = visible.indexOf(ids.at(-1)!)
    if (from >= 0 && from !== index) {
      const span =
        from < index ? visible.slice(from + 1, index + 1) : visible.slice(index, from).reverse()
      return [...new Set([...ids, ...span])]
    }
  }
  return ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id]
}

export function toggleVisible(ids: string[], visible: string[]) {
  const picks = new Set(ids)
  if (visible.every((id) => picks.has(id))) {
    for (const id of visible) picks.delete(id)
  } else {
    for (const id of visible) picks.add(id)
  }
  return [...picks]
}
