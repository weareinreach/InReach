import { Drawer } from '@mantine/core'
import { describe, expect, it } from 'vitest'

import { expectNoLeakedIdentifiers, render } from './test-utils'

/**
 * Regression coverage for `expectNoLeakedIdentifiers` itself - it shipped a real bug the first time: scanning
 * `container` (the render's own wrapper div) instead of `baseElement`, which silently missed anything Mantine
 * portals to `document.body` (Drawer, Modal, Popover, ...). Confirmed via a deliberate sabotage test during
 * development; this pins the same case down permanently so a future edit can't quietly reintroduce it.
 * `pageHealth.ts` (apps/app/tests/lib) has its own, separate self-test - it never had this specific bug (it
 * already queried `page.locator('body')`, which traverses portaled content fine), but the same "verify a new
 * check in both directions" standard applies there too.
 */
describe('expectNoLeakedIdentifiers', () => {
	it('passes when none of the raw values appear', () => {
		const el = document.createElement('div')
		el.textContent = 'New York - Putnam'
		expect(() => expectNoLeakedIdentifiers(el, ['us-new-york-putnam-county', 'gdst_abc'])).not.toThrow()
	})

	it('throws, naming the leaked value, when a raw id/slug leaks into rendered text', () => {
		const el = document.createElement('div')
		el.textContent = 'us-new-york-putnam-county'
		expect(() => expectNoLeakedIdentifiers(el, ['us-new-york-putnam-county'])).toThrow(
			/us-new-york-putnam-county/
		)
	})

	it('catches a leak inside a Mantine Drawer, which portals outside `container` - the exact bug this guards against', () => {
		const { container, baseElement } = render(
			<Drawer opened onClose={() => undefined} title='Test'>
				gdst_01GW2HJ5A278S2G84AB3N9FCW0
			</Drawer>
		)

		// The regression itself, pinned down directly: `container` never sees portaled content, so
		// checking it alone would silently pass right past a real leak.
		expect(container.textContent ?? '').not.toContain('gdst_01GW2HJ5A278S2G84AB3N9FCW0')
		expect(() => expectNoLeakedIdentifiers(baseElement, ['gdst_01GW2HJ5A278S2G84AB3N9FCW0'])).toThrow(
			/gdst_01GW2HJ5A278S2G84AB3N9FCW0/
		)
	})
})
