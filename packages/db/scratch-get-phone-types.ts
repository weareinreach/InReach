import { prisma } from '~db/client'

const main = async () => {
	const types = await prisma.phoneType.findMany({
		select: { id: true, type: true, active: true, descriptionRequired: true },
		orderBy: { type: 'asc' },
	})
	console.log(JSON.stringify(types, null, 2))
	await prisma.$disconnect()
}
main()
