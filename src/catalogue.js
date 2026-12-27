import { kitchens, specials } from './demo.js'
import rawRestaurants from '../data/restaurants.json' with { type: 'json' }
import rawDishes from '../data/dishes.json' with { type: 'json' }
import { check, normalize } from './db.js'

export const restaurants = new Map(
  rawRestaurants.map(
    ({ id, name, city, cuisine, rating, is_open, lat, lng, open_hours, price_band }) => [
      id,
      { id, name, city, cuisine, rating, is_open, lat, lng, open_hours, price_band },
    ],
  ),
)
export const venues = new Map([...restaurants, ...kitchens])
const allDishes = [...rawDishes, ...specials]
export const dishes = new Map(rawDishes.map((d) => [d.id, d]))
export const inventory = new Map(allDishes.map((d) => [d.id, d]))
const menus = Map.groupBy(allDishes, (d) => d.restaurant_id)
const known = new Set([...rawDishes.flatMap((d) => d.allergens), 'fish'])
export const cuisines = [...new Set(rawRestaurants.map((r) => r.cuisine))]

export function distance(r, p) {
  const rad = Math.PI / 180
  const a =
    Math.sin(((r.lat - p.lat) * rad) / 2) ** 2 +
    Math.cos(r.lat * rad) * Math.cos(p.lat * rad) * Math.sin(((r.lng - p.lng) * rad) / 2) ** 2
  return 12742 * Math.asin(Math.sqrt(Math.min(1, a)))
}
export function eta(r, p, prep) {
  return prep + Math.ceil((distance(r, p) * 60) / 24)
}
function dietAllows(type, d) {
  return (
    !type ||
    type === 'nonveg' ||
    (type === 'jain'
      ? d.jain_friendly && d.veg_type === 'veg'
      : type === 'eggetarian'
        ? d.veg_type !== 'nonveg'
        : d.veg_type === 'veg')
  )
}
export function restriction(d, p) {
  if (!dietAllows(p.diet, d)) return 'This dish does not fit your ' + p.diet + ' diet.'
  const blocked = p.allergens.find(
    (key) =>
      !known.has(key) || d.allergens.includes(key) || (key === 'fish' && /fish/i.test(d.name)),
  )
  if (blocked)
    return known.has(blocked)
      ? 'This dish contains ' + blocked + '.'
      : 'The menu cannot verify ' + blocked + '.'
}
const contains = (a, b) => a.toLowerCase().includes(b.toLowerCase())
function eligible(p, f = {}, menuId) {
  const visible = p.demo ? venues : restaurants
  if (menuId) check(visible.has(menuId), 'RESTAURANT', 'Unknown restaurant.', 404)
  const hits = []
  const rules = { ...p, allergens: normalize([...p.allergens, ...(f.exclude_allergens || [])]) }
  for (const r of visible.values()) {
    if (menuId && r.id !== menuId) continue
    if (r.city !== p.city || (f.city && !contains(r.city, f.city))) continue
    if (!menuId && !r.is_open && f.open_only !== false) continue
    if (
      (f.restaurant_id && r.id !== f.restaurant_id) ||
      (f.cuisine && !contains(r.cuisine, f.cuisine)) ||
      r.rating < (f.min_rating ?? 0)
    )
      continue
    if (f.meal_only && ['Desserts', 'Street Food'].includes(r.cuisine)) continue
    const query = f.query?.trim()
    const whole =
      !query ||
      (!f.dish_only &&
        (contains(r.name, query) || contains(r.cuisine, query) || r.id === query.toUpperCase()))
    const items = []
    for (const d of menus.get(r.id)) {
      if (!whole && !contains(d.name, query) && d.id !== query.toUpperCase()) continue
      if (
        restriction(d, rules) ||
        !dietAllows(f.diet, d) ||
        (f.veg_only && d.veg_type !== 'veg') ||
        (f.jain_friendly && !d.jain_friendly)
      )
        continue
      if (d.price > Math.min(p.budget, f.max_price ?? Infinity) || d.price < (f.min_price ?? 0))
        continue
      if (d.spice_level < (f.min_spice ?? 0) || d.spice_level > (f.max_spice ?? 5)) continue
      const eta_minutes = eta(r, p, d.prep_minutes)
      if (eta_minutes > (f.max_eta_minutes ?? Infinity)) continue
      items.push({ ...d, eta_minutes })
    }
    // Rank the full eligible menu before limiting the MCP payload to three dishes.
    items.sort((a, b) =>
      (f.sort_by === 'price' ? a.price - b.price :
        f.sort_by === 'eta' ? a.eta_minutes - b.eta_minutes : 0) ||
      b.rating - a.rating || a.price - b.price || a.eta_minutes - b.eta_minutes,
    )
    if (items.length || menuId)
      hits.push({
        ...r,
        distance_km: +distance(r, p).toFixed(2),
        eta_minutes: items.length ? Math.min(...items.map((d) => d.eta_minutes)) : null,
        min_price: items.length ? Math.min(...items.map((d) => d.price)) : null,
        dishes: items,
      })
  }
  hits.sort((a, b) =>
    (f.sort_by === 'price' ? a.min_price - b.min_price :
      f.sort_by === 'eta' ? a.eta_minutes - b.eta_minutes : 0) ||
    b.rating - a.rating || a.eta_minutes - b.eta_minutes,
  )
  if (menuId) {
    check(hits.length, 'LOCATION', 'This restaurant does not deliver to your profile city.', 404)
    return hits[0]
  }
  return hits
}
export function discover(p) {
  return { restaurants: eligible(p) }
}
export function listings(p, f = {}, menuId) {
  const hits = eligible(p, f, menuId)
  if (menuId) return hits
  return {
    restaurants: hits.map(({ dishes, ...r }) => ({
      ...r,
      match_count: dishes.length,
      matches: dishes.slice(0, 3),
    })),
  }
}
export function matchCount(profile) {
  return listings(profile).restaurants.reduce((sum, r) => sum + r.match_count, 0)
}
