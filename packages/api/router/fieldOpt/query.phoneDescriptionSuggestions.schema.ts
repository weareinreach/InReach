import { z } from 'zod'

export const ZPhoneDescriptionSuggestionsSchema = z.object({
	search: z.string().min(3),
})
export type TPhoneDescriptionSuggestionsSchema = z.infer<typeof ZPhoneDescriptionSuggestionsSchema>
