import { parse, dishTerms } from './food-request.js'

// Only accept an explicit, bounded list. Any modifiers must apply to every line.
export function mealRequest(text, foods) {
  if (
    foods.length < 2 ||
    foods.length > 3 ||
    !/^(show|order|add) /.test(text) ||
    /\bor\b/.test(text)
  )
    return
  const parts = text.split(' and ')
  if (parts.length !== foods.length) return
  const counts = []
  const reduced = []
  for (const [i, part] of parts.entries()) {
    const hits = [...part.matchAll(dishTerms())]
    if (hits.length !== 1 || hits[0][0] !== foods[i]) return
    const prefix = part.slice(0, hits[0].index).replace(/^(show|order|add) /, '')
    const n = prefix.match(/\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten) $/)?.[1]
    const count = n ? parse(n + ' ' + foods[i]).qty : 1
    if (!count || count > 50) return
    counts.push(count)
    reduced.push(
      (n ? prefix.slice(0, -n.length - 1) : prefix) +
        (i ? '' : foods[0]) +
        ' ' +
        part.slice(hits[0].index + foods[i].length),
    )
  }
  const request = parse(reduced.join(' ').replace(/ +/g, ' ').trim())
  if (
    request.uncertain ||
    request.unverified ||
    request.swap ||
    request.multiple ||
    request.qty !== undefined ||
    !request.filters.query
  )
    return
  return { request, counts }
}

// Search responses are already policy filtered. Enumerate at most 3^3
// combinations per venue, retaining the lowest eligible complete price.
export function commonMeal(results, counts, left) {
  let best
  for (const venue of results[0].restaurants) {
    const groups = results.map((r) => r.restaurants.find((v) => v.id === venue.id)?.matches)
    if (groups.some((g) => !g?.length)) continue
    function visit(items, total) {
      if (total > left || (best && total >= best.total)) return
      const index = items.length
      if (index === groups.length) {
        best = { items, total, venue: venue.name }
        return
      }
      for (const dish of groups[index]) {
        if (items.some((item) => item.dish_id === dish.id)) continue
        const quantity = counts[index]
        visit(
          [...items, { dish_id: dish.id, quantity, name: dish.name }],
          total + quantity * dish.price,
        )
      }
    }
    visit([], 0)
  }
  return best
}
