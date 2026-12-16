import { Group, Modal, Stack, Text } from '@mantine/core'

import { Button } from '~ui/components/core/Button'
import { Icon } from '~ui/icon'

/** Shared across Email/Phone/Website/SocialMedia drawers - previously copy-pasted verbatim in each. */
interface UnsavedChangesModalProps {
	opened: boolean
	onClose: () => void
	onSave: () => void
	onDiscard: () => void
	saving?: boolean
}
export const UnsavedChangesModal = ({
	opened,
	onClose,
	onSave,
	onDiscard,
	saving,
}: UnsavedChangesModalProps) => (
	<Modal opened={opened} onClose={onClose} title='Unsaved Changes' zIndex={10002}>
		<Stack align='center'>
			<Text>You have unsaved changes</Text>
			<Group wrap='nowrap'>
				<Button
					variant='primary-icon'
					leftIcon={<Icon icon='carbon:save' />}
					loading={saving}
					onClick={onSave}
				>
					Save
				</Button>
				<Button variant='secondaryLg' onClick={onDiscard}>
					Discard
				</Button>
			</Group>
		</Stack>
	</Modal>
)
