import { cities } from './db.js'

// Synthetic fixtures. IDs are stable across menu edits and never overlap the seed.
const recipes = [
  [1, 'Classic Veg Burger', 119, 12, 1, ['gluten', 'soy']],
  [2, 'Margherita Pizza', 219, 17, 1, ['gluten', 'dairy']],
  [3, 'Spicy Bean Burger', 139, 13, 4, ['gluten']],
  [4, 'Chilli Corn Pizza', 239, 18, 4, ['gluten', 'dairy']],
  [5, 'Grilled Veg Sandwich', 129, 11, 1, ['gluten']],
  [6, 'Cheese Sandwich', 149, 12, 1, ['gluten', 'dairy']],
  [7, 'French Fries', 89, 8, 0, []],
  [8, 'Lemonade', 59, 4, 0, [], true],
  [9, 'Cold Coffee', 109, 5, 0, ['dairy'], true],
  [10, 'Tomato Pasta', 169, 14, 2, ['gluten']],
  [11, 'Bean Wrap', 129, 10, 2, ['gluten']],
  [12, 'Jain Corn Pizza', 249, 18, 1, ['gluten', 'dairy'], true],
  [13, 'Jain Plantain Burger', 149, 14, 1, ['gluten'], true],
  [14, 'Mango Shake', 119, 6, 0, ['dairy'], true],
  [15, 'Grilled Chicken Burger', 169, 15, 2, ['gluten', 'egg'], false, 'nonveg'],
  [16, 'Chicken Pizza', 279, 19, 3, ['gluten', 'dairy'], false, 'nonveg'],
]
export const kitchens = new Map()
export const specials = []
for (const [index, city] of [
  'Bengaluru',
  'Mumbai',
  'Delhi',
  'Hyderabad',
  'Chennai',
  'Pune',
].entries()) {
  const [lat, lng] = cities[city]
  const id = 'R' + (901 + index)
  kitchens.set(id, {
    id,
    city,
    name: 'Demo Kitchen ' + city,
    cuisine: 'Fast Food',
    rating: 4.4,
    is_open: true,
    lat: lat + 0.01,
    lng: lng + 0.01,
    open_hours: '00:00-23:59',
    price_band: 1,
  })
  for (const [
    n,
    name,
    price,
    prep_minutes,
    spice_level,
    allergens,
    jain_friendly = false,
    veg_type = 'veg',
  ] of recipes) {
    specials.push({
      id: 'D' + (9000 + index * 100 + n),
      restaurant_id: id,
      name,
      price,
      prep_minutes,
      spice_level,
      allergens,
      jain_friendly,
      veg_type,
      rating: n <= 2 ? 4.9 : 4.4,
    })
  }
}
