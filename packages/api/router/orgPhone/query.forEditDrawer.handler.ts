import parsePhoneNumber, { type Extension, isSupportedCountry } from 'libphonenumber-js'

import { prisma } from '@weareinreach/db'
import { handleError } from '~api/lib/errorHandler'
import { type TRPCHandlerParams } from '~api/types/handler'

import { type TForEditDrawerSchema } from './query.forEditDrawer.schema'

const isExtension = (ext: string | null): ext is Extension => typeof ext === 'string' && ext.length > 0

const forEditDrawer = async ({ input }: TRPCHandlerParams<TForEditDrawerSchema>) => {
	try {
		const { id, orgId } = input
		const result = await prisma.orgPhone.findUnique({
			where: { id },
			select: {
				id: true,
				number: true,
				ext: true,
				primary: true,
				published: true,
				deleted: true,
				countryId: true,
				phoneTypeId: true,
				description: { select: { id: true, key: true, tsKey: { select: { text: true } } } },
				locationOnly: true,
				locations: { select: { orgLocationId: true, location: { select: { name: true } } } },
				serviceOnly: true,
				country: { select: { cca2: true } },
			},
		})
		if (!result) {
			return null
		}
		const { country, description, number, ext, ...rest } = result

		const parsedPhone = parsePhoneNumber(number, isSupportedCountry(country.cca2) ? country.cca2 : undefined)

		if (typeof parsedPhone !== 'undefined') {
			if (isExtension(ext)) {
				parsedPhone.setExt(ext)
			}

			return {
				...rest,
				number: parsedPhone.format('E.164'),
				ext,
				description: description ? description?.tsKey?.text : null,
				orgId,
				country: country?.cca2,
			}
		} else {
			return {
				...rest,
				number,
				ext,
				description: description ? description?.tsKey?.text : null,
				orgId,
				country: country?.cca2,
			}
		}
	} catch (error) {
		return handleError(error)
	}
}
export default forEditDrawer
