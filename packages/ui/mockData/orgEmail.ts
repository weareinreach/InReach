import { getTRPCMock, type MockHandlerObject } from '~ui/lib/getTrpcMock'

export const orgEmail = {
	get: getTRPCMock({
		path: ['orgEmail', 'get'],
		response: async () => {
			const { default: data } = await import('./json/orgEmail.get.json')
			return data
		},
	}),
	upsertMany: getTRPCMock({
		path: ['orgEmail', 'upsertMany'],
		type: 'mutation',
		response: () => [],
	}),
	forContactInfo: getTRPCMock({
		path: ['orgEmail', 'forContactInfo'],
		type: 'query',
		response: async ({ locationOnly, serviceOnly }) => {
			const { default: data } = await import('./json/orgEmail.forContactInfo.json')
			if (locationOnly !== undefined && serviceOnly !== undefined) {
				return data.filter(
					(record) => record.locationOnly === locationOnly && record.serviceOnly === serviceOnly
				)
			}
			if (locationOnly !== undefined) {
				return data.filter((record) => record.locationOnly === locationOnly)
			}
			if (serviceOnly !== undefined) {
				return data.filter((record) => record.serviceOnly === serviceOnly)
			}
			return data
		},
	}),
	forContactInfoEdit: getTRPCMock({
		path: ['orgEmail', 'forContactInfoEdit'],
		type: 'query',
		response: async () => {
			const { default: data } = await import('./json/orgEmail.forContactInfoEdit.json')
			// Saved before the edit lists gained `linkedFromOrg` (an organization's edit list never flags it).
			return data.map((row) => ({ ...row, linkedFromOrg: false }))
		},
	}),
	forEditDrawer: getTRPCMock({
		path: ['orgEmail', 'forEditDrawer'],
		type: 'query',
		response: async () => {
			const { default: data } = await import('./json/orgEmail.forEditDrawer.json')
			return { ...data, locations: [] }
		},
	}),
	update: getTRPCMock({
		path: ['orgEmail', 'update'],
		type: 'mutation',
		response: async (input) => {
			const { default: data } = await import('./json/orgEmail.forEditDrawer.json')
			return { ...data, locations: [], ...input }
		},
	}),
} satisfies MockHandlerObject<'orgEmail'>
