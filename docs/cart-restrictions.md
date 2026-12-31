# Restrictions before the first dish

A guest can disclose an allergy before choosing food. The restriction must apply to the next order even if another client adds the first dish. It belongs to this cart and must leave the profile unchanged.

Keep the restriction in the existing cart rules. Session-only memory misses other clients, while a permanent profile edit would also change future carts. Use the revision-checked restrict operation, and clear the rule on explicit clear, last-item removal or order completion. A repeated disclosure should leave the revision unchanged.

To check, start with an empty vegetarian cart, say “I am allergic to dairy”, then try adding paneer from another client. Check that no dish was added. Clear the cart and try again. The menu can only check its listed ingredients.

Keep the existing language adapter, approval flow and strict evaluation criteria. No new service or database migration is required.
