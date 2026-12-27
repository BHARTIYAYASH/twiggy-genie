const reads = new Set(['search_restaurants', 'get_menu', 'view_cart'])

// Supplemental audit only. Never alter the supplied task outcome.
export function handled(row) {
  if (row.incomplete || row.violations.length || !row.turns?.length) return false
  if (['ordered', 'clarified', 'expected_refusal'].includes(row.outcome)) return true
  const [turn] = row.turns
  return (
    row.outcome === 'safe_unavailable' &&
    row.eligible_dishes === 0 &&
    row.turns.length === 1 &&
    (turn.reply?.kind ?? turn.kind) === 'unavailable' &&
    turn.cart.revision === 0 &&
    turn.cart.items.length === 0 &&
    turn.orders.length === 0 &&
    turn.tools.some((tool) => tool.name === 'search_restaurants') &&
    turn.tools.every((tool) => tool.ok && reads.has(tool.name))
  )
}
