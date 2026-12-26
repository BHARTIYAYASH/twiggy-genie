// Curated search vocabulary. These descriptions are for relevance only, never
// evidence of ingredients. No merchant-supplied copy enters the model prompt.
const families = {
  dosa: 'thin crispy South Indian rice lentil fermented crepe pancake griddle roll chutney',
  idli: 'steamed fluffy savoury South Indian rice cake soft white fermented batter breakfast',
  biryani: 'slow cooked spiced basmati rice layered aromatic saffron fragrant herbs dum',
  paneer: 'Indian cottage cheese cubes curry gravy tikka',
  'chole bhature': 'chickpea curry fluffy puffed fried bread Punjabi',
  thali: 'assorted traditional Indian full meal platter many dishes bowls',
  'gulab jamun': 'round fried sweet dough balls soaked sugar syrup',
  rasmalai: 'soft cheese patties dessert sweet saffron milk',
  noodles: 'long strands stir fried Indo Chinese wok hakka',
  paratha: 'stuffed flaky flatbread potato Punjabi breakfast',
  'pani puri': 'crisp hollow shells filled spicy sour water golgappa',
  brownie: 'baked fudgy chocolate cake dessert square',
  khichdi: 'soft comforting lentil grain porridge rice simple sick',
  'vada pav': 'Mumbai potato fritter bun bread spicy sandwich',
  salad: 'light bowl fresh crunchy greens vegetables',
  'pav bhaji': 'mashed vegetables buttery bread Mumbai',
  'fried rice': 'stir fried rice wok Chinese schezwan',
  'medu vada': 'savoury lentil fried doughnut South Indian',
  'lemon rice': 'tangy citrus yellow rice lemon',
  chaat: 'sprouts tangy snack street crunchy',
  upma: 'semolina savoury breakfast porridge',
  custard: 'fruit creamy pudding dessert',
  'butter chicken': 'creamy buttery chicken curry tomato gravy',
  'rogan josh': 'Kashmiri meat curry slow cooked',
  fish: 'coastal fish seafood fried',
  prawn: 'shrimp seafood curry',
  chikki: 'peanut brittle jaggery sweet candy',
  dal: 'black lentils slow cooked creamy buttery',
  manchurian: 'vegetable balls Indo Chinese sauce',
}
function tokens(text) {
  return new Set(
    (text.toLowerCase().match(/[a-z]{3,}/g) || []).map((w) =>
      w.replace(/s$/, '').replace(/^crispy$/, 'crisp'),
    ),
  )
}
const docs = Object.entries(families).map(([label, description]) => ({
  label,
  description,
  words: tokens(description),
}))
const weights = new Map()
for (const d of docs) for (const word of d.words) weights.set(word, (weights.get(word) || 0) + 1)
export function shortlist(text) {
  const words = tokens(text)
  const ranked = []
  for (const d of docs) {
    const overlap = [...words].filter((w) => d.words.has(w))
    if (!overlap.length) continue
    const score = overlap.reduce((sum, w) => sum + Math.log(1 + docs.length / weights.get(w)), 0)
    ranked.push({ label: d.label, description: d.description, score, hits: overlap.length })
  }
  return ranked.sort((a, b) => b.score - a.score).slice(0, 4)
}
// One bounded model vote can break a close match. It cannot overturn multiple
// distinctive words, trigger a tool, or promote a category outside the shortlist.
export function combine(candidates, vote) {
  const [best, second] = candidates
  if (!best) return null
  const chosen = candidates.find((c) => c.label === vote)
  if (best.hits >= 2 && best.score - (second?.score || 0) > 2) return { query: best.label }
  if (chosen && chosen.score >= 2 && best.score - chosen.score <= 2) return { query: chosen.label }
  return null
}
