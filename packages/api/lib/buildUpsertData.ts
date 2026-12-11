/**
 * Guarantees a set of scalar fields lands in BOTH the create and update branches of an upsert-shaped
 * mutation. The recurring bug this closes off: a scalar field (the email address, the website url, the
 * social-media username) gets pulled out of the main input object so it can also help build a relation that
 * differs between create and update (e.g. `locations: { create: {...} }` vs `locations: { upsert: {...} }`)
 *
 * - And once it's pulled out, it's easy to forget re-adding it to one of the two branches, since each branch
 *   used to be built from its own separately-assembled object. Passing the same `scalars` object into both
 *   makes that drop structurally impossible - confirmed as the root cause behind real bugs in
 *   orgEmail/orgWebsite/orgSocialMedia's update paths, where the edited value silently never saved.
 */
export const buildUpsertData = <
	TScalars extends Record<string, unknown>,
	TCreateRelations extends Record<string, unknown>,
	TUpdateRelations extends Record<string, unknown>,
>(
	scalars: TScalars,
	relations: { create: TCreateRelations; update: TUpdateRelations }
): { create: TScalars & TCreateRelations; update: TScalars & TUpdateRelations } => ({
	create: { ...scalars, ...relations.create },
	update: { ...scalars, ...relations.update },
})
