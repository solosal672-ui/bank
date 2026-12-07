# Aeon Digital Bank - Rules & Knowledge

## Transaction Status UI Logic
When rendering a transaction in UI tables (e.g. Activity page) or PDF exports, **do not** use a binary fallback (i.e., if not 'completed' then 'pending'). 
Always explicitly check for at least three core states:
- \completed\: Render as "Completada" (Green).
- \ailed\: Render as "Rechazada" or "Fallida" (Red).
- \pending\: Render as "Pendiente" (Yellow/Amber).

*Failing to do this will cause rejected transactions to look like they are still pending for the user.*

## Fraud Prevention & Account Freezing
- **Rule:** If a user accumulates 3 external transfers in \pending\ state, their account \status\ must be updated to \rozen\.
- **UI:** The Transfers page must block frozen users from making any further operations.
- **Admin:** Admins have a specific "Descongelar Cuenta" (Unfreeze Account) action in the dashboard that updates the user's status back to \ctive\.

## Firestore Batch Operations
When using \writeBatch\ to insert transaction records, always verify that all \doc()\ references are declared safely at the top of the function. Watch out for closures in React forms (e.g., Modals) capturing outdated state where references might be dropped or undefined.
