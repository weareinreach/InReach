import { TRPCError } from '@trpc/server'
import { getBounds, getCenterOfBounds } from 'geolib'

import { prisma, PrismaEnums } from '@weareinreach/db'
import { handleError } from '~api/lib'
import { globalWhere } from '~api/selects/global'
import { type TRPCHandlerParams } from '~api/types/handler'

import { type TForGoogleMapsSchema } from './query.forGoogleMaps.schema'
import { DATA_PORTAL_PERMISSIONS } from '../organization/lib/createOrgSuggestion'

const getBoundary = (coords: { latitude: number; longitude: number }[]): google.maps.LatLngBoundsLiteral => {
	const bounds = getBounds(coords)
	return {
		north: bounds.maxLat,
		east: bounds.maxLng,
		south: bounds.minLat,
		west: bounds.minLng,
	}
}
const getCenter = (coords: { latitude: number; longitude: number }[]): google.maps.LatLngLiteral => {
	const center = getCenterOfBounds(coords)
	return { lat: center.latitude, lng: center.longitude }
}

const forGoogleMaps = async ({ input, ctx }: TRPCHandlerParams<TForGoogleMapsSchema>) => {
	try {
		const { locationIds, isEditMode } = input
		// Previously `!!ctx.session?.user?.permissions` - true for any logged-in user regardless of whether
		// they held any actual permission, since `permissions` is always a (possibly empty) array.
		const canSeeAll = Boolean(
			isEditMode && ctx.session?.user?.permissions.some((p) => DATA_PORTAL_PERMISSIONS.includes(p))
		)
		const result = await prisma.orgLocation.findMany({
			where: {
				...(!canSeeAll && globalWhere.isPublicWithOrg()),
				id: { in: locationIds },
				AND: [
					{ latitude: { not: 0 } },
					{ longitude: { not: 0 } },
					{
						addressVisibility: PrismaEnums.AddressVisibility.FULL,
					},
				],
			},
			select: {
				id: true,
				name: true,
				latitude: true,
				longitude: true,
			},
		})
		if (!result.length) {
			throw new TRPCError({ code: 'NOT_FOUND' })
		}
		const coordsForBounds: { latitude: number; longitude: number }[] = []

		for (const { latitude, longitude } of result) {
			if (latitude && longitude) {
				coordsForBounds.push({ latitude, longitude })
			}
		}
		const bounds = result.length > 1 ? getBoundary(coordsForBounds) : null
		const singleLat = result.at(0)?.latitude
		const singleLon = result.at(0)?.longitude

		const center =
			result.length === 1 && singleLat && singleLon
				? ({ lat: singleLat, lng: singleLon } satisfies google.maps.LatLngLiteral)
				: getCenter(coordsForBounds)
		const zoom = result.length === 1 ? 17 : null

		return {
			locations: result,
			bounds,
			center,
			zoom,
		}
	} catch (e) {
		return handleError(e)
	}
}
export default forGoogleMaps
