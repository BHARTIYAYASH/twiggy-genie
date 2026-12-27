// Reviewed, local illustrative food photography. Only known recipe names resolve.
// Portion/marketing suffixes do not change the underlying recipe identity.
const names = [
  "Aloo Paratha",
  "Bean Wrap",
  "Bhel Puri",
  "Butter Chicken",
  "Cheese Sandwich",
  "Chettinad Chicken",
  "Chicken Kathi Roll",
  "Chicken Pizza",
  "Chilli Corn Pizza",
  "Chilli Paneer",
  "Chocolate Brownie",
  "Chole Bhature",
  "Classic Veg Burger",
  "Cold Coffee",
  "Crab Masala",
  "Dabeli",
  "Dal Makhani",
  "Egg Biryani",
  "Egg Fried Rice",
  "Fish Fry",
  "French Fries",
  "Fruit Custard",
  "Grilled Chicken Bowl",
  "Grilled Chicken Burger",
  "Grilled Veg Sandwich",
  "Gulab Jamun",
  "Hyderabadi Chicken Biryani",
  "Idli Sambar",
  "Jain Corn Pizza",
  "Jain Plantain Burger",
  "Jeera Rice",
  "Kadai Paneer",
  "Kung Pao Chicken",
  "Lemon Rice",
  "Lemonade",
  "Mango Shake",
  "Margherita Pizza",
  "Masala Dosa",
  "Medu Vada",
  "Millet Khichdi",
  "Mutton Biryani",
  "Mysore Masala Dosa",
  "Paneer Biryani",
  "Paneer Butter Masala",
  "Paneer Tikka Salad",
  "Pani Puri",
  "Pav Bhaji",
  "Peanut Chikki",
  "Prawn Curry",
  "Quinoa Salad",
  "Rasmalai",
  "Rava Upma",
  "Rogan Josh",
  "Schezwan Fried Rice",
  "Spicy Bean Burger",
  "Sprouts Chaat",
  "Tomato Pasta",
  "Vada Pav",
  "Veg Dum Biryani",
  "Veg Hakka Noodles",
  "Veg Manchurian",
  "Veg Thali (Coastal)"
]
const slug = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/-$/, '')
const paths = new Map(names.map((name) => [name.toLowerCase(), '/dish-images/' + slug(name) + '.webp']))
export const dishImagePaths = Object.freeze([...paths.values()])

export function dishImagePath(name) {
  if (typeof name !== 'string') return null
  const key = name.trim().replace(/\s+/g, ' ').replace(/ \((Regular|Large|Special|Combo)\)$/i, '').toLowerCase()
  return paths.get(key) ?? null
}

const unavailable = '<span class="dish-photo-empty">Photo unavailable</span>'
export function dishImageMarkup(name) {
  const path = dishImagePath(name)
  return path ? '<img data-dish-photo src="' + path + '" alt="" title="Illustrative dish image" loading="lazy" decoding="async">' : unavailable
}

// Use a neutral placeholder instead of showing another food or a broken image.
export function handleDishImageError(event) {
  if (!event.target?.matches?.('img[data-dish-photo]')) return
  const placeholder = event.target.ownerDocument.createElement('span')
  placeholder.className = 'dish-photo-empty'
  placeholder.textContent = 'Photo unavailable'
  event.target.replaceWith(placeholder)
}
