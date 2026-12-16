import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@weareinreach/db', () => ({
	getAuditedClient: vi.fn(),
}))
vi.mock('@weareinreach/crowdin/api', () => ({
	removeSingleKey: vi.fn(),
}))
vi.mock('@weareinreach/util/logger', () => ({
	createLoggerInstance: () => ({ error: vi.fn() }),
}))

const { removeSingleKey } = await import('@weareinreach/crowdin/api')
const { getAuditedClient } = await import('@weareinreach/db')
const { default: AttributeEditWrapper } = await import('./mutation.AttributeEditWrapper.handler')

const removeSingleKeyMock = vi.mocked(removeSingleKey)
const getAuditedClientMock = vi.mocked(getAuditedClient)

const ctx = { actorId: 'user_test000000000000000000' } as unknown as never

beforeEach(() => {
	vi.clearAllMocks()
})

describe('component.AttributeEditWrapper - delete must not orphan a custom-text attribute', () => {
	/**
	 * Deleting an AttributeSupplement that has custom text used to call attributeSupplement.delete() directly -
	 * leaving its linked FreeText/TranslationKey row (and the Crowdin string it points at) orphaned, the same
	 * bug class as the 2,143-row orphan cleanup already documented in docs/Crowdin/README.md. Fix: delete the
	 * TranslationKey instead, which cascades (TranslationKey -> FreeText -> AttributeSupplement, per the
	 * schema's onDelete: Cascade chain) to remove all three rows together, then best-effort clean up the
	 * Crowdin string too.
	 */
	it('deletes via the TranslationKey (cascading to FreeText + AttributeSupplement) when there is custom text', async () => {
		const findUniqueOrThrow = vi.fn().mockResolvedValue({
			text: { key: 'orgn_test.attr.text', ns: 'org-data', tsKey: { crowdinId: 999 } },
		})
		const translationKeyDelete = vi.fn().mockResolvedValue({ key: 'orgn_test.attr.text', ns: 'org-data' })
		const attributeSupplementDelete = vi.fn()
		getAuditedClientMock.mockReturnValue({
			attributeSupplement: { findUniqueOrThrow, delete: attributeSupplementDelete },
			translationKey: { delete: translationKeyDelete },
		} as never)

		await AttributeEditWrapper({ ctx, input: { id: 'atts_test', action: 'delete' } } as never)

		expect(translationKeyDelete).toHaveBeenCalledWith({
			where: { ns_key: { ns: 'org-data', key: 'orgn_test.attr.text' } },
		})
		expect(attributeSupplementDelete).not.toHaveBeenCalled()
		expect(removeSingleKeyMock).toHaveBeenCalledWith({ crowdinId: 999, isDatabaseString: true })
	})

	it('falls back to deleting the AttributeSupplement directly when there is no custom text', async () => {
		const findUniqueOrThrow = vi.fn().mockResolvedValue({ text: null })
		const translationKeyDelete = vi.fn()
		const attributeSupplementDelete = vi.fn().mockResolvedValue({ id: 'atts_test' })
		getAuditedClientMock.mockReturnValue({
			attributeSupplement: { findUniqueOrThrow, delete: attributeSupplementDelete },
			translationKey: { delete: translationKeyDelete },
		} as never)

		const result = await AttributeEditWrapper({ ctx, input: { id: 'atts_test', action: 'delete' } } as never)

		expect(attributeSupplementDelete).toHaveBeenCalledWith({ where: { id: 'atts_test' } })
		expect(translationKeyDelete).not.toHaveBeenCalled()
		expect(removeSingleKeyMock).not.toHaveBeenCalled()
		expect(result).toEqual({ id: 'atts_test' })
	})

	it('does not fail the whole delete if the Crowdin cleanup call itself throws', async () => {
		const findUniqueOrThrow = vi.fn().mockResolvedValue({
			text: { key: 'orgn_test.attr.text', ns: 'org-data', tsKey: { crowdinId: 999 } },
		})
		const translationKeyDelete = vi.fn().mockResolvedValue({ key: 'orgn_test.attr.text', ns: 'org-data' })
		getAuditedClientMock.mockReturnValue({
			attributeSupplement: { findUniqueOrThrow, delete: vi.fn() },
			translationKey: { delete: translationKeyDelete },
		} as never)
		removeSingleKeyMock.mockRejectedValue(new Error('Crowdin unreachable'))

		const result = await AttributeEditWrapper({ ctx, input: { id: 'atts_test', action: 'delete' } } as never)

		expect(result).toEqual({ key: 'orgn_test.attr.text', ns: 'org-data' })
	})
})
