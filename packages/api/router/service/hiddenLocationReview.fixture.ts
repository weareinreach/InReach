export const hiddenLocationReview = {
	id: 'orvw_test',
	rating: 5,
	reviewText: 'Helpful',
	user: {
		name: 'Jane Doe',
		image: 'https://example.org/jane.png',
		fieldVisibility: {
			name: true,
			image: true,
			currentCity: false,
			currentGovDist: false,
			currentCountry: false,
		},
		permissions: [],
	},
	language: null,
	langConfidence: null,
	translatedText: [],
	lcrCity: 'Springfield',
	lcrGovDist: { tsKey: 'gov.il', tsNs: 'gov-dist' },
	lcrCountry: { tsNs: 'country', tsKey: 'country.us' },
	createdAt: new Date('2026-01-01'),
}
