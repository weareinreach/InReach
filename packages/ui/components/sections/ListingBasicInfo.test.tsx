import { afterEach, describe, expect, it, vi } from 'vitest'

import { testI18n } from '~ui/test/i18nTestInstance'
import { render, screen } from '~ui/test/test-utils'

const ORG_ID = 'organization_test'

vi.mock('~ui/hooks/useOrgInfo', () => ({
	useOrgInfo: () => ({ id: ORG_ID, slug: 'mock-org-slug' }),
}))

const { ListingBasicInfo } = await import('./ListingBasicInfo')

const leaderAttribute = {
	id: 'atts_leader1',
	attribute: {
		tsKey: 'attribute.leader-identity',
		tsNs: 'attribute',
		icon: '👑',
		iconBg: '#FFF',
		categories: [{ category: { tag: 'organization-leadership' } }],
		_count: { parents: 0 },
	},
}

const communityAttribute = {
	id: 'atts_community1',
	attribute: {
		tsKey: 'attribute.lgbtq-plus',
		tsNs: 'attribute',
		icon: '🏳️‍🌈',
		iconBg: '#FFF',
		categories: [{ category: { tag: 'service-focus' } }],
		_count: { parents: 0 },
	},
}

const baseData = {
	name: 'Legal Aid Clinic',
	id: ORG_ID,
	slug: 'mock-org-slug',
	lastVerified: null,
	attributes: [leaderAttribute, communityAttribute],
	description: {
		key: `${ORG_ID}.description`,
		tsKey: { text: 'The English source description.' },
	},
	locations: [],
	isClaimed: false,
} as unknown as ComponentData

type ComponentData = Parameters<typeof ListingBasicInfo>[0]['data']

describe('ListingBasicInfo (display)', () => {
	it('renders the org name', () => {
		render(<ListingBasicInfo data={baseData} />)

		expect(screen.getByText('Legal Aid Clinic')).toBeInTheDocument()
	})

	it('does not render a description section when there is none', () => {
		render(<ListingBasicInfo data={{ ...baseData, description: null }} />)

		expect(screen.queryByText('The English source description.')).not.toBeInTheDocument()
	})

	describe('description translation (locale accuracy)', () => {
		afterEach(async () => {
			testI18n.removeResourceBundle('es', ORG_ID)
			await testI18n.changeLanguage('en')
		})

		it('shows the English source text as a fallback when no translation exists for the active locale', async () => {
			await testI18n.changeLanguage('es')
			render(<ListingBasicInfo data={baseData} />)

			expect(await screen.findByText('The English source description.')).toBeInTheDocument()
		})

		it('shows the real translated text when one exists for the active locale, not the English fallback', async () => {
			testI18n.addResourceBundle('es', ORG_ID, {
				[`${ORG_ID}.description`]: 'La descripción real en español.',
			})
			await testI18n.changeLanguage('es')
			render(<ListingBasicInfo data={baseData} />)

			expect(await screen.findByText('La descripción real en español.')).toBeInTheDocument()
			expect(screen.queryByText('The English source description.')).not.toBeInTheDocument()
		})
	})
})
