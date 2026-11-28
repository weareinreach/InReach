import { Prisma, prisma } from '@weareinreach/db'
import { handleError } from '~api/lib/errorHandler'
import { type TRPCHandlerParams } from '~api/types/handler'

import { type TPhoneTypeSuggestionsSchema } from './query.phoneTypeSuggestions.schema'

/** Below this trigram similarity score, a suggestion is more likely noise than a genuine near-match. */
const SIMILARITY_THRESHOLD = 0.3
const SUGGESTION_LIMIT = 5

type ExistingTypeRow = { id: string; type: string; score: number }
type FreeTextRow = { text: string; count: bigint; score: number }

export type PhoneTypeSuggestion =
	| { kind: 'existingType'; id: string; label: string; score: number }
	| { kind: 'freeText'; label: string; usageCount: number; score: number }

/**
 * Fuzzy-match suggestions surfaced before `PhoneDrawer` allows auto-creating a new PhoneType - catches typos
 * of real types ("Hotine" -> suggest "Hotline/Helpline") and typos of popular not-yet-promoted free-text
 * values ("Wamline" -> suggest "Warmline, used by 50 other orgs"). This is the safety net the design
 * deliberately relies on instead of a pending/review queue for auto-created types - see
 * docs/Crowdin/README.md's "PhoneDrawer redesign" section.
 */
const phoneTypeSuggestions = async ({ input }: TRPCHandlerParams<TPhoneTypeSuggestionsSchema>) => {
	try {
		const search = input.search.trim()
		if (!search) {
			return []
		}

		const [existingTypes, freeTextMatches] = await Promise.all([
			prisma.$queryRaw<ExistingTypeRow[]>(
				Prisma.sql`
					SELECT id, type, similarity(type, ${search}) AS score
					FROM "PhoneType"
					WHERE active = true AND similarity(type, ${search}) > ${SIMILARITY_THRESHOLD}
					ORDER BY score DESC
					LIMIT ${SUGGESTION_LIMIT}
				`
			),
			prisma.$queryRaw<FreeTextRow[]>(
				Prisma.sql`
					SELECT MIN(tk.text) AS text, COUNT(*) AS count,
						similarity(lower(trim(tk.text)), lower(trim(${search}))) AS score
					FROM "OrgPhone" op
					JOIN "FreeText" ft ON op."descriptionId" = ft.id
					JOIN "TranslationKey" tk ON ft.key = tk.key AND ft.ns = tk.ns
					WHERE op."phoneTypeId" IS NULL
					GROUP BY lower(trim(tk.text))
					HAVING similarity(lower(trim(tk.text)), lower(trim(${search}))) > ${SIMILARITY_THRESHOLD}
					ORDER BY score DESC
					LIMIT ${SUGGESTION_LIMIT}
				`
			),
		])

		const suggestions: PhoneTypeSuggestion[] = [
			...existingTypes.map((row): PhoneTypeSuggestion => ({
				kind: 'existingType',
				id: row.id,
				label: row.type,
				score: row.score,
			})),
			...freeTextMatches.map((row): PhoneTypeSuggestion => ({
				kind: 'freeText',
				label: row.text,
				usageCount: Number(row.count),
				score: row.score,
			})),
		]

		return suggestions.toSorted((a, b) => b.score - a.score).slice(0, SUGGESTION_LIMIT)
	} catch (error) {
		return handleError(error)
	}
}
export default phoneTypeSuggestions
