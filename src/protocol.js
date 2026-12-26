import { z } from 'zod'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { diet, allergens, Problem } from './db.js'

const str = z.string().trim().min(1).max(120),
  int = z.int().nonnegative(),
  num = z.number(),
  bool = z.boolean()
const restaurant_id = z.string().regex(/^R\d{3}$/),
  dish_id = z.string().regex(/^D\d{4}$/)
const spice = z.int().min(0).max(5)
const dish = {
  id: dish_id,
  restaurant_id,
  name: str,
  veg_type: z.enum(['veg', 'egg', 'nonveg']),
  jain_friendly: bool,
  spice_level: spice,
  allergens,
  price: int,
  prep_minutes: int,
  rating: num,
  eta_minutes: int,
}
const restaurant = {
  id: restaurant_id,
  name: str,
  city: str,
  cuisine: str,
  rating: num,
  is_open: bool,
  lat: num,
  lng: num,
  open_hours: str,
  price_band: int,
  distance_km: num,
  eta_minutes: int.nullable(),
  min_price: int.nullable(),
}
const cart = {
  items: z.array(z.object({ ...dish, quantity: int, subtotal: int })),
  revision: int,
  total: int,
  eta_minutes: int,
  restaurant: str.nullable(),
  restaurant_details: z.object({
    rating: num, cuisine: str, open_hours: str, price_band: int, distance_km: num,
  }).nullable().optional(),
  profile_budget: int.optional(),
  city: str,
  address: z.string(),
  budget: int,
  requires_double_confirmation: bool,
  request_restrictions: z.object({ diet: diet.optional(), exclude_allergens: allergens }).optional(),
  restriction_conflicts: z.array(z.object({
    code: z.enum(['RESTRICTED', 'BUDGET']),
    message: z.string(),
    dish_id: dish_id.optional(),
  })).optional(),
}
const order = {
  ...cart,
  order_id: str,
  status: z.enum(['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED']),
  created_at: str,
  cancel_until: str.nullable(),
  simulator_step_ms: int,
}
const filters = {
  query: str,
  dish_only: bool,
  meal_only: bool,
  cuisine: str,
  city: str,
  restaurant_id,
  veg_only: bool,
  diet,
  jain_friendly: bool,
  exclude_allergens: allergens,
  min_rating: num.min(0).max(5),
  min_price: int,
  max_price: int,
  min_spice: spice,
  max_spice: spice,
  max_eta_minutes: int,
  open_only: bool,
}
function tool(description, input, output, readOnlyHint = false) {
  return {
    description,
    inputSchema: z.strictObject(input),
    outputSchema: z.object(output),
    annotations: { readOnlyHint, destructiveHint: !readOnlyHint, openWorldHint: false },
  }
}
export const tools = {
  search_restaurants: tool(
    'Search your city by dish name, restaurant or cuisine. Optional filters narrow your profile. Rupees and minutes are inclusive. Each restaurant has up to 3 matching dishes. Open only by default.',
    z.object(filters).partial().shape,
    {
      restaurants: z.array(
        z.object({ ...restaurant, match_count: int, matches: z.array(z.object(dish)) }),
      ),
    },
    true,
  ),
  get_menu: tool(
    'Read available menu details for a restaurant in your city. Profile diet, allergens and budget always apply. Check is_open.',
    { restaurant_id },
    { ...restaurant, dishes: z.array(z.object(dish)) },
    true,
  ),
  add_to_cart: tool(
    'Add a dish by dish_id, set quantity, remove it, swap replace_dish_id for dish_id, or clear the cart. Use repeat to atomically re-add the latest non-cancelled order to an empty cart, revalidating every dish and total. Use restrict without dish_id to record tighter diet, exclusions, or spending limit even on an empty cart. Existing conflicts stay visible and prevent checkout until fixed. Clear resets temporary constraints. Other edits require dish_id. Invalidates previews.',
    {
      dish_id: dish_id.optional(),
      quantity: z.int().min(1).max(50).optional(),
      operation: z.enum(['add', 'set', 'remove', 'swap', 'clear', 'restrict', 'repeat']).optional(),
      replace_dish_id: dish_id.optional(),
      expected_revision: int.optional(),
      max_total: int.optional(),
      diet: diet.optional(),
      exclude_allergens: allergens.optional(),
    },
    cart,
  ),
  view_cart: tool('Show the current cart, delivery details and total in rupees.', {}, cart, true),
  preview_order: tool(
    'Create a single-use five-minute preview. Show all items, address and total and wait for an explicit yes. Replaces any previous confirmation.',
    {},
    { ...cart, confirmation_id: str, expires_at: str },
  ),
  place_order: tool(
    'Only after an explicit yes to the preview. For totals above ₹2,000 the first call returns SECOND_CONFIRMATION. Ask for a second yes before retrying with confirm_high_value true.',
    { confirmation_id: str, confirm_high_value: bool.optional() },
    order,
  ),
  track_order: tool(
    'Show your order status or the most recent order if no ID is supplied.',
    { order_id: str.optional() },
    order,
    true,
  ),
  cancel_order: tool('Cancel your specified order before preparation starts.', { order_id: str }, order),
}
export async function handleMcp(req, res, body, service, owner) {
  const server = new McpServer({ name: 'twiggy-commerce', version: '1.0.0' })
  for (const [name, definition] of Object.entries(tools)) {
    server.registerTool(name, definition, async (args) => {
      try {
        const result = service.invoke(owner, name, args)
        return { content: [{ type: 'text', text: JSON.stringify(result) }], structuredContent: result }
      } catch (e) {
        if (!(e instanceof Problem)) throw e
        return {
          isError: true,
          content: [{ type: 'text', text: JSON.stringify({ code: e.code, message: e.message }) }],
        }
      }
    })
  }
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  })
  res.on('close', () => server.close().catch(() => {}))
  await server.connect(transport)
  await transport.handleRequest(req, res, body)
}
export async function withClient(endpoint, token, trace, run) {
  const client = new Client({ name: 'Genie', version: '1.0.0' })
  try {
    await client.connect(
      new StreamableHTTPClientTransport(new URL(endpoint), {
        requestInit: { headers: { Authorization: 'Bearer ' + token } },
      }),
    )
    async function call(name, args = {}) {
      const start = performance.now()
      const response = await client.callTool({ name, arguments: args })
      const data = response.structuredContent
      const summary = {
        search_restaurants: () => data.restaurants.length + ' restaurants',
        get_menu: () => data.dishes.length + ' dishes at ' + data.name,
        place_order: () => data.status,
        track_order: () => data.status,
        cancel_order: () => data.status,
      }
      let error
      if (response.isError) {
        try { error = JSON.parse(response.content[0].text) } catch { /* malformed tool response */ }
      }
      trace({
        name,
        ...(name === 'add_to_cart' ? { operation: args.operation ?? 'add' } : {}),
        ms: Math.round(performance.now() - start),
        ok: !response.isError,
        ...(error?.code ? { code: error.code } : {}),
        detail: response.isError ? (error?.message || 'Blocked') : (summary[name]?.() ?? '₹' + data.total),
      })
      if (response.isError) throw new Problem(error?.code || 'INPUT', error?.message || 'Please check your request.')
      return data
    }
    return await run(call)
  } finally {
    await client.close()
  }
}
