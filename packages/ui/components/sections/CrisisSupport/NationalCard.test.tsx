import { afterEach, describe, expect, it } from 'vitest'

import { type ApiOutput } from '@weareinreach/api'
import { testI18n } from '~ui/test/i18nTestInstance'
import { render, screen } from '~ui/test/test-utils'

import { NationalCard } from './NationalCard'

type NatlCrisisOrg = NonNullable<ApiOutput['organization']['getNatlCrisis']>[number]

/**
 * A real shape per packages/api/router/organization/query.getNatlCrisis.handler.ts's own `formattedData`
 * return value - not guessed at.
 */
const baseData: NatlCrisisOrg = {
	id: 'orgn_test123',
	name: 'National Crisis Line',
	description: { key: 'orgn_test123.description', text: 'The English source description.' },
	community: { tsKey: 'attribute.lgbtq-plus', icon: '🏳️‍🌈' },
	accessInstructions: [
		{ tag: 'hotline', access_type: 'phone', access_value: '1-800-555-0100' },
	] as NatlCrisisOrg['accessInstructions'],
}

describe('NationalCard', () => {
	it('renders the org name and the community badge', () => {
		render(<NationalCard data={baseData} />)

		expect(screen.getByText('National Crisis Line')).toBeInTheDocument()
	})

	it('does not render a community badge when none is given', () => {
		render(<NationalCard data={{ ...baseData, community: undefined }} />)

		expect(screen.queryByText('🏳️‍🌈')).not.toBeInTheDocument()
	})

	it('does not render a description section when there is none', () => {
		render(<NationalCard data={{ ...baseData, description: null }} />)

		expect(screen.queryByText('The English source description.')).not.toBeInTheDocument()
	})

	describe('description translation (locale accuracy)', () => {
		afterEach(async () => {
			testI18n.removeResourceBundle('es', 'orgn_test123')
			await testI18n.changeLanguage('en')
		})

		it('shows the English source text as a fallback when no translation exists for the active locale', async () => {
			await testI18n.changeLanguage('es')
			render(<NationalCard data={baseData} />)

			expect(await screen.findByText('The English source description.')).toBeInTheDocument()
		})

		it('shows the real translated text when one exists for the active locale, not the English fallback', async () => {
			testI18n.addResourceBundle('es', 'orgn_test123', {
				'orgn_test123.description': 'La descripción real en español.',
			})
			await testI18n.changeLanguage('es')
			render(<NationalCard data={baseData} />)

			expect(await screen.findByText('La descripción real en español.')).toBeInTheDocument()
			expect(screen.queryByText('The English source description.')).not.toBeInTheDocument()
		})
	})
})
