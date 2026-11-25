import { z } from 'zod'

export const ZPhoneTypeSuggestionsSchema = z.object({
	search: z.string().min(2),
})
export type TPhoneTypeSuggestionsSchema = z.infer<typeof ZPhoneTypeSuggestionsSchema>
