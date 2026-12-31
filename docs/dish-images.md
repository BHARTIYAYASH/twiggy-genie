# Dish photography: scope and acceptance

## Problem and options
Discovery and home ideas previously selected nine images using cuisine or a broad keyword. Dishes such as Vada Pav and Pani Puri therefore shared a picture despite being different foods. A live external image search would add latency, licensing, stale links and inaccurate results; storing a separate photo for every repeated restaurant row would be needlessly large. Choose a local, reviewed gallery keyed by exact base dish name.

## Acceptance
- All 3,000 unchanged seed entries and 96 opted-in demo entries resolve to a locally served dish-specific WebP. The 46 seed names and 16 demo names use distinct assets.
- Strip only known final size/marketing labels (Regular, Large, Special, Combo); preserve semantic names, including Veg Thali (Coastal).
- Discovery, compare, plan and home ideas share the same resolver. No cuisine or keyword fallback; an unknown name or failed image displays a neutral unavailable state.
- Assets are generated illustrative menu photography, not photos of any restaurant's actual serving, ingredients, portion or combo contents. No external requests and no changes to inventory, allergens, price, confirmation or MCP contracts.
- Verify every mapping and file, exercise static HTTP delivery and the browser discovery flow. Check Vada Pav, Pani Puri, Gulab Jamun and Chocolate Brownie in particular.

## Walkthrough and operations
Open Discover, search each of the four foods, pin alternatives, then return to Home and inspect its ideas. The picture should depict the named food. Variants across kitchens intentionally reuse the base recipe photograph. Add new dish names to the explicit registry and a reviewed asset together; the catalog-wide test fails if missing. No external provider credentials or runtime generation are required. Redeploy the previous application revision to roll back; no data migration.
