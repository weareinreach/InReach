import { Prisma, prisma } from '@weareinreach/db'
import { handleError } from '~api/lib/errorHandler'
import { type TRPCHandlerParams } from '~api/types/handler'

import { type TPhoneDescriptionSuggestionsSchema } from './query.phoneDescriptionSuggestions.schema'

/** Below this trigram similarity score, a suggestion is more likely noise than a genuine near-match. */
const SIMILARITY_THRESHOLD = 0.3
const SUGGESTION_LIMIT = 5

type DescriptionRow = { text: string; count: bigint; score: number }

export type PhoneDescriptionSuggestion = { label: string; usageCount: number; score: number }

/**
 * Fuzzy-match suggestions shown while typing a phone's description - nudges toward reusing an existing
 * phone's exact wording instead of letting near-identical text multiply as separate translation units.
 * Picking a suggestion only copies its text (no shared record yet - see docs/Crowdin/README.md), but
 * consistent spelling still lets Crowdin's translation memory recognize it as the same string.
 */
const phoneDescriptionSuggestions = async ({
	input,
}: TRPCHandlerParams<TPhoneDescriptionSuggestionsSchema>) => {
	try {
		const search = input.search.trim()
		if (!search) {
			return []
		}

		const matches = await prisma.$queryRaw<DescriptionRow[]>(
			Prisma.sql`
				SELECT MIN(tk.text) AS text, COUNT(*) AS count,
					similarity(lower(trim(tk.text)), lower(trim(${search}))) AS score
				FROM "OrgPhone" op
				JOIN "FreeText" ft ON op."descriptionId" = ft.id
				JOIN "TranslationKey" tk ON ft.key = tk.key AND ft.ns = tk.ns
				GROUP BY lower(trim(tk.text))
				HAVING similarity(lower(trim(tk.text)), lower(trim(${search}))) > ${SIMILARITY_THRESHOLD}
				ORDER BY score DESC
				LIMIT ${SUGGESTION_LIMIT}
			`
		)

		return matches.map((row): PhoneDescriptionSuggestion => ({
			label: row.text,
			usageCount: Number(row.count),
			score: row.score,
		}))
	} catch (error) {
		return handleError(error)
	}
}
export default phoneDescriptionSuggestions
