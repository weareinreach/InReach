import { Button, Group, Modal, Stack, Text } from '@mantine/core'
import { useDisclosure } from '@mantine/hooks'
import { useCallback, useRef } from 'react'

import { useCustomVariant } from '~ui/hooks/useCustomVariant'

interface LinkedLocation {
	location: { name: string | null }
}

/**
 * Shared across Email/Phone/Website/SocialMedia drawers: a contact item linked to one or more locations is
 * the same underlying row shown in multiple places - saving a change to it changes it everywhere it's linked,
 * with nothing today warning the person making the edit. `guardedSave` only intercepts a save that's actually
 * about to happen (the caller's own dirty-check already gates whether save is reachable at all), so this
 * never fires for a no-op save.
 */
export const useLinkedItemSaveWarning = (locations: LinkedLocation[] | undefined) => {
	const [opened, handler] = useDisclosure(false)
	const pendingSave = useRef<(() => void) | null>(null)
	const locationNames = (locations ?? [])
		.map(({ location }) => location.name)
		.filter((name): name is string => Boolean(name))
	const isLinked = locationNames.length > 0

	const guardedSave = useCallback(
		(save: () => void) => {
			if (isLinked) {
				pendingSave.current = save
				handler.open()
				return
			}
			save()
		},
		[isLinked, handler]
	)
	const confirm = useCallback(() => {
		pendingSave.current?.()
		pendingSave.current = null
		handler.close()
	}, [handler])
	const cancel = useCallback(() => {
		pendingSave.current = null
		handler.close()
	}, [handler])

	return { opened, locationNames, guardedSave, confirm, cancel }
}

interface LinkedItemSaveWarningModalProps {
	opened: boolean
	locationNames: string[]
	onConfirm: () => void
	onCancel: () => void
	saving?: boolean
}
export const LinkedItemSaveWarningModal = ({
	opened,
	locationNames,
	onConfirm,
	onCancel,
	saving,
}: LinkedItemSaveWarningModalProps) => {
	const variant = useCustomVariant()
	const message =
		locationNames.length === 1
			? `This is also linked to ${locationNames[0]}. Saving will change it there too.`
			: `This is also linked to ${locationNames.length} other locations (${locationNames.join(', ')}). Saving will change it everywhere it's linked.`

	return (
		<Modal opened={opened} onClose={onCancel} title='Shared contact info' zIndex={10002}>
			<Stack align='center'>
				<Text ta='center'>{message}</Text>
				<Group wrap='nowrap'>
					<Button variant={variant.Button.primaryLg} onClick={onConfirm} loading={saving}>
						Save
					</Button>
					<Button variant={variant.Button.secondaryLg} onClick={onCancel}>
						Cancel
					</Button>
				</Group>
			</Stack>
		</Modal>
	)
}
