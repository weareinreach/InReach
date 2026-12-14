import { getTRPCMock, type MockHandlerObject } from '~ui/lib/getTrpcMock'

export const orgWebsite = {
	forContactInfo: getTRPCMock({
		path: ['orgWebsite', 'forContactInfo'],
		type: 'query',
		response: async ({ locationOnly }) => {
			const { default: data } = await import('./json/orgWebsite.forContactInfo.json')
			return locationOnly !== undefined
				? data.filter((record) => record.orgLocationOnly === locationOnly)
				: data
		},
	}),
	forEditDrawer: getTRPCMock({
		path: ['orgWebsite', 'forEditDrawer'],
		type: 'query',
		response: async () => {
			const { default: data } = await import('./json/orgWebsite.forEditDrawer.json')
			return {
				description: undefined,
				locations: [],
				...data,
				createdAt: new Date(data.createdAt),
				updatedAt: new Date(data.updatedAt),
			}
		},
	}),
	update: getTRPCMock({
		path: ['orgWebsite', 'update'],
		type: 'mutation',
		response: async ({ data: { orgLocationId: _locId, organizationId: _orgId, ...inputData } }) => {
			const { default: data } = await import('./json/orgWebsite.forEditDrawer.json')
			return { ...data, ...inputData, createdAt: new Date(data.createdAt), updatedAt: new Date(Date.now()) }
		},
	}),
	forContactInfoEdit: getTRPCMock({
		path: ['orgWebsite', 'forContactInfoEdit'],
		type: 'query',
		response: async () => {
			const { default: data } = await import('./json/orgWebsite.forContactInfoEdit.json')
			// Saved before the edit lists gained `linkedFromOrg` (an organization's edit list never flags it).
			return data.map((row) => ({ ...row, linkedFromOrg: false, orgLocationOnly: false }))
		},
	}),
} satisfies MockHandlerObject<'orgWebsite'>
