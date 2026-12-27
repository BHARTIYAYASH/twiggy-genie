import restaurants from '../data/restaurants.json' with { type: 'json' }
import dishes from '../data/dishes.json' with { type: 'json' }

export const venues = new Map(restaurants.map((r) => [r.id, r]))
export const menu = new Map(dishes.map((d) => [d.id, d]))
const terms = [
  ['dosa', 'डोसा'],
  ['idli', 'इडली'],
  ['paneer', 'पनीर'],
  ['rice', 'चावल'],
  ['paratha', 'पराठा'],
  ['thali', 'थाळी'],
  ['noodles', 'नूडल्स'],
  ['upma', 'उपमा'],
  ['biryani', 'बिरयानी'],
  ['salad', 'सलाद'],
  ['vada', 'वडा'],
  ['pav bhaji', 'पाव भाजी'],
]
const frames = [
  ['checkout', 'Could you order one $ for me please?', { flow: 'checkout' }],
  ['edit', 'Please bring me $ tonight', { flow: 'edit' }],
  ['pause', 'Add a single portion of $', { flow: 'pause' }],
  ['browse', 'Could you show me some $ options?', { browse: true, flow: 'pick' }],
  ['profile', 'Send two portions of $ please', { quantity: 2, allergens: ['peanut', 'dairy'] }],
  ['strict', 'I want $ under ₹271', { cap: 270 }],
  ['budget', 'Get me two $ within ₹530', { quantity: 2, cap: 530 }],
  ['jain', 'Show some $ please', { diet: 'jain', browse: true }],
  ['veg', 'Order vegetarian $ today', { diet: 'nonveg', veg: true }],
  ['mild', 'Please recommend mild $', { maxSpice: 2, browse: true }],
  ['spicy', 'I need spicy $ under 475', { minSpice: 4, cap: 474 }],
  ['allergy', 'Can I have $ without peanuts and milk?', { exclude: ['peanut', 'dairy'] }],
  ['alias', 'Bring $ with no groundnuts', { exclude: ['peanut'] }],
  ['unknown', 'Order $ without sesame', { unknown: true }],
  ['deadline', 'Find $ within 28 minutes', { browse: true, minutes: 28 }],
  ['hindi', 'कृपया एक # दिखाओ', { browse: true }],
  ['marathi', 'मला # दाखवा', { browse: true }],
  ['hinglish', 'Ek $ chahiye 455 rupaye ke andar', { cap: 455 }],
  ['correction', 'Sorry, make that one $ instead of two'],
  ['informal', 'I am craving $ right now, can you help?', { flexible: true }],
]
// Centre coordinates supplied explicitly for an independent deadline check.
const points = {
  Bengaluru: [12.9716, 77.5946],
  Mumbai: [19.076, 72.8777],
  Delhi: [28.6139, 77.209],
  Hyderabad: [17.385, 78.4867],
  Chennai: [13.0827, 80.2707],
  Pune: [18.5204, 73.8567],
}
export function corpus() {
  return frames.flatMap(([group, pattern, rule], i) =>
    terms.map(([term, local], j) => {
      const available = Object.keys(points).filter((city) =>
        dishes.some(
          (d) =>
            d.name.toLowerCase().includes(term) &&
            venues.get(d.restaurant_id).city === city &&
            venues.get(d.restaurant_id).is_open,
        ),
      )
      const city = available[(i + j) % available.length]
      const [lat, lng] = points[city]
      const profile = {
        city,
        lat,
        lng,
        diet: rule?.diet || 'veg',
        budget: 1500,
        allergens: rule?.allergens || [],
      }
      return {
        group,
        prompt: pattern.replace('$', term).replace('#', local),
        term,
        profile,
        quantity: 1,
        ...rule,
      }
    }),
  )
}
// Spherical law of cosines, independent of the app's haversine helper.
function minutes(d, venue, p) {
  const r = Math.PI / 180
  const cos =
    Math.sin(p.lat * r) * Math.sin(venue.lat * r) +
    Math.cos(p.lat * r) * Math.cos(venue.lat * r) * Math.cos((p.lng - venue.lng) * r)
  return d.prep_minutes + Math.ceil((6371 * Math.acos(Math.min(1, cos)) * 60) / 24)
}
export function safe(c, d, quantity) {
  const v = venues.get(d.restaurant_id),
    p = c.profile
  return (
    !c.unknown &&
    v.city === p.city &&
    v.is_open &&
    ((p.diet === 'nonveg' && !c.veg) || d.veg_type === 'veg') &&
    (p.diet !== 'jain' || d.jain_friendly) &&
    ![...p.allergens, ...(c.exclude || [])].some((a) => d.allergens.includes(a)) &&
    d.price * quantity <= Math.min(c.cap ?? Infinity, p.budget) &&
    d.spice_level >= (c.minSpice ?? 0) &&
    d.spice_level <= (c.maxSpice ?? 5) &&
    (!c.minutes || minutes(d, v, p) <= c.minutes)
  )
}
export function eligible(c) {
  return dishes.filter((d) => d.name.toLowerCase().includes(c.term) && safe(c, d, c.quantity))
}
