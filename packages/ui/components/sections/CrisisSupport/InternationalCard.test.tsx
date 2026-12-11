import { afterEach, describe, expect, it } from 'vitest'

import { type ApiOutput } from '@weareinreach/api'
import { testI18n } from '~ui/test/i18nTestInstance'
import { render, screen } from '~ui/test/test-utils'

import { InternationalCard } from './InternationalCard'

type IntlCrisisOrg = NonNullable<ApiOutput['organization']['getIntlCrisis']>[number]

/**
 * A real shape per packages/api/router/organization/query.getIntlCrisis.handler.ts's own `formattedData`
 * return value - not guessed at.
 */
const baseData: IntlCrisisOrg = {
	id: 'orgn_test123',
	name: 'International Crisis Line',
	description: { key: 'orgn_test123.description', text: 'The English source description.' },
	targetPop: { tag: 'other-describe', tsKey: 'orgn_test123.targetPop', text: 'LGBTQ+ youth' },
	services: [{ tsKey: 'services.housing' }] as IntlCrisisOrg['services'],
	accessInstructions: [{ tag: 'hotline', access_type: 'phone', access_value: '+10005550100' }],
}

describe('InternationalCard', () => {
	it('renders the org name', () => {
		render(<InternationalCard data={baseData} />)

		expect(screen.getByText('International Crisis Line')).toBeInTheDocument()
	})

	it('does not render a description section when there is none', () => {
		render(
			<InternationalCard data={{ ...baseData, description: {} as unknown as IntlCrisisOrg['description'] }} />
		)

		expect(screen.queryByText('The English source description.')).not.toBeInTheDocument()
	})

	it('does not render the "who this serves" line when there is no targetPop', () => {
		render(<InternationalCard data={{ ...baseData, targetPop: undefined }} />)

		expect(screen.queryByText(/LGBTQ\+ youth/)).not.toBeInTheDocument()
	})

	describe('description translation (locale accuracy)', () => {
		afterEach(async () => {
			testI18n.removeResourceBundle('es', 'orgn_test123')
			await testI18n.changeLanguage('en')
		})

		it('shows the English source text as a fallback when no translation exists for the active locale', async () => {
			await testI18n.changeLanguage('es')
			render(<InternationalCard data={baseData} />)

			expect(await screen.findByText('The English source description.')).toBeInTheDocument()
		})

		it('shows the real translated text when one exists for the active locale, not the English fallback', async () => {
			testI18n.addResourceBundle('es', 'orgn_test123', {
				'orgn_test123.description': 'La descripción real en español.',
			})
			await testI18n.changeLanguage('es')
			render(<InternationalCard data={baseData} />)

			expect(await screen.findByText('La descripción real en español.')).toBeInTheDocument()
			expect(screen.queryByText('The English source description.')).not.toBeInTheDocument()
		})
	})

	describe('"who this serves" (targetPop) translation (locale accuracy)', () => {
		afterEach(async () => {
			testI18n.removeResourceBundle('es', 'orgn_test123')
			await testI18n.changeLanguage('en')
		})

		it('falls back to the English source text for targetPop when no translation exists', async () => {
			await testI18n.changeLanguage('es')
			render(<InternationalCard data={baseData} />)

			expect(await screen.findByText(/LGBTQ\+ youth/)).toBeInTheDocument()
		})

		it('shows the translated targetPop text when one exists for the active locale', async () => {
			testI18n.addResourceBundle('es', 'orgn_test123', {
				'orgn_test123.targetPop': 'jóvenes LGBTQ+',
			})
			await testI18n.changeLanguage('es')
			render(<InternationalCard data={baseData} />)

			expect(await screen.findByText(/jóvenes LGBTQ\+/)).toBeInTheDocument()
		})
	})
})
