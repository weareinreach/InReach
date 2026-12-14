import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@weareinreach/db', () => ({
	getAuditedClient: vi.fn(),
	generateId: vi.fn((prefix: string) => `${prefix}_generated`),
}))

const { getAuditedClient } = await import('@weareinreach/db')
const { default: updateAttributesBasic } = await import('./mutation.updateAttributesBasic.handler')

const getAuditedClientMock = vi.mocked(getAuditedClient)

const ctx = { actorId: 'user_test000000000000000000' } as unknown as never

const makePrisma = () => {
	const createMany = vi.fn().mockResolvedValue({ count: 0 })
	const deleteMany = vi.fn().mockResolvedValue({ count: 0 })
	getAuditedClientMock.mockReturnValue({
		$transaction: (cb: (tx: unknown) => unknown) => cb({ attributeSupplement: { createMany, deleteMany } }),
	} as never)
	return { createMany, deleteMany }
}

beforeEach(() => {
	vi.clearAllMocks()
})

describe('organization.updateAttributesBasic', () => {
	it('creates the added attributes and deletes the removed ones in one transaction', async () => {
		const { createMany, deleteMany } = makePrisma()
		createMany.mockResolvedValue({ count: 2 })
		deleteMany.mockResolvedValue({ count: 1 })

		const result = await updateAttributesBasic({
			ctx,
			input: { id: 'orgn_test', createdVals: ['attr_a', 'attr_b'], deletedVals: ['attr_old'] },
		} as never)

		expect(createMany).toHaveBeenCalledWith({
			data: [
				{ id: 'attributeSupplement_generated', organizationId: 'orgn_test', attributeId: 'attr_a' },
				{ id: 'attributeSupplement_generated', organizationId: 'orgn_test', attributeId: 'attr_b' },
			],
			skipDuplicates: true,
		})
		expect(deleteMany).toHaveBeenCalledWith({
			where: { organizationId: 'orgn_test', attributeId: { in: ['attr_old'] } },
		})
		expect(result).toEqual({ added: 2, removed: 1 })
	})

	it('does nothing when both lists are null', async () => {
		const { createMany, deleteMany } = makePrisma()

		const result = await updateAttributesBasic({
			ctx,
			input: { id: 'orgn_test', createdVals: null, deletedVals: null },
		} as never)

		expect(createMany).not.toHaveBeenCalled()
		expect(deleteMany).not.toHaveBeenCalled()
		expect(result).toEqual({ added: 0, removed: 0 })
	})
})
