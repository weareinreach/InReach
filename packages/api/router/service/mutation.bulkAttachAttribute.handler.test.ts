import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@weareinreach/db', () => ({
	getAuditedClient: vi.fn(),
	prisma: {
		attribute: { findUniqueOrThrow: vi.fn() },
		attributeSupplement: { findMany: vi.fn() },
	},
}))

const { getAuditedClient, prisma } = await import('@weareinreach/db')
const { default: bulkAttachAttribute } = await import('./mutation.bulkAttachAttribute.handler')

const getAuditedClientMock = vi.mocked(getAuditedClient)
const findAttributeMock = vi.mocked(prisma.attribute.findUniqueOrThrow)
const findSupplementsMock = vi.mocked(prisma.attributeSupplement.findMany)

const ctx = { actorId: 'user_test000000000000000000' } as unknown as never
const noRequirements = {
	requireText: false,
	requireBoolean: false,
	requireData: false,
	requireLanguage: false,
	requireGeo: false,
}

beforeEach(() => {
	vi.clearAllMocks()
})

describe('service.bulkAttachAttribute - per-instance-value guard', () => {
	it.each(['requireText', 'requireBoolean', 'requireData', 'requireLanguage', 'requireGeo'] as const)(
		'rejects bulk-attach when the attribute requires %s',
		async (requirement) => {
			findAttributeMock.mockResolvedValue({ ...noRequirements, [requirement]: true } as never)

			await expect(
				bulkAttachAttribute({
					ctx,
					input: { attributeId: 'attr_test', serviceIds: ['osvc_a'] },
				} as never)
			).rejects.toMatchObject({ code: 'BAD_REQUEST' })
		}
	)
})

describe('service.bulkAttachAttribute - dedup and creation', () => {
	it('skips services that already have the attribute and creates only the rest', async () => {
		findAttributeMock.mockResolvedValue(noRequirements as never)
		findSupplementsMock.mockResolvedValue([{ serviceId: 'osvc_a' }] as never)
		const createMany = vi.fn().mockResolvedValue({ count: 2 })
		getAuditedClientMock.mockReturnValue({ attributeSupplement: { createMany } } as never)

		const result = await bulkAttachAttribute({
			ctx,
			input: { attributeId: 'attr_test', serviceIds: ['osvc_a', 'osvc_b', 'osvc_c'] },
		} as never)

		expect(createMany).toHaveBeenCalledWith({
			data: [
				{ attributeId: 'attr_test', serviceId: 'osvc_b' },
				{ attributeId: 'attr_test', serviceId: 'osvc_c' },
			],
		})
		expect(result).toEqual({ added: 2, alreadyHad: 1 })
	})

	it('short-circuits (no createMany call) when every service already has the attribute', async () => {
		findAttributeMock.mockResolvedValue(noRequirements as never)
		findSupplementsMock.mockResolvedValue([{ serviceId: 'osvc_a' }, { serviceId: 'osvc_b' }] as never)
		const createMany = vi.fn()
		getAuditedClientMock.mockReturnValue({ attributeSupplement: { createMany } } as never)

		const result = await bulkAttachAttribute({
			ctx,
			input: { attributeId: 'attr_test', serviceIds: ['osvc_a', 'osvc_b'] },
		} as never)

		expect(createMany).not.toHaveBeenCalled()
		expect(getAuditedClientMock).not.toHaveBeenCalled()
		expect(result).toEqual({ added: 0, alreadyHad: 2 })
	})
})
