# Request-level cart safety

The profile always protects every user's diet, allergens and spending budget. A
request may impose stricter limits without changing the saved account profile.
They are persisted per cart and combine conservatively: the stricter diet, union
of allergen exclusions and lower spending cap win. A restriction cannot be
loosened by omission or by passing a weaker value.

The existing `add_to_cart` tool accepts optional `diet`, `exclude_allergens`
and `max_total` on edits. To record new constraints without adding or deleting
food, call the same tool with `operation: "restrict"` and at least one explicit
constraint (omit dish and quantity):

```json
{"operation":"restrict","diet":"veg","exclude_allergens":["dairy"],"max_total":300}
```

If provided, `expected_revision` prevents racing another client's edit. Every
successful restriction increments the revision and invalidates any earlier
preview. It persists on an empty cart, across clients and server restarts.
Removing the last item or an automatic profile-driven cart clear does not
discard it. Use explicit `operation: "clear"` to reset a temporary request; a
successful checkout also resets it. Neither resets the account profile.

The current cart contains optional `request_restrictions` and
`restriction_conflicts`. Conflicts are visible rather than silently deleting
existing items. A conflict may have a specific `dish_id` or may be a budget
conflict for the whole cart. While conflicts exist, new additions, unsafe edits,
group contributions, previews and checkout are rejected. Removing dishes,
clearing the cart, or a corrective swap/quantity reduction that cannot worsen
the conflicting bill or introduce a new restricted dish lets users resolve
the conflicts. Check the returned cart again before asking for confirmation.
After each successful edit or restriction change a fresh preview is required.

Known exclusions use catalogue metadata. The catalogue cannot verify unknown
ingredients: any unrecognized exclusion blocks additions, conservatively. If repeated requests accumulate more exclusions than the MCP schema permits, an unverified-ingredient marker blocks all additions until explicit clear rather than truncating the constraints or leaving the cart unreadable.
Allergen labels do not prove cross-contact safety. No model or browser code
can override these server-side checks.
