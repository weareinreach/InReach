import { Group, Stack } from '@mantine/core'
import { Checkbox } from 'react-hook-form-mantine'

import { Button } from '~ui/components/core/Button'
import { Icon } from '~ui/icon'

interface PublishedDeletedAndUnlinkProps {
	// `any`, not a generic `<TFieldValues>` - every caller's own form schema is shaped differently; this
	// only ever binds the two fields every one of them has in common (`published`/`deleted`).
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	control: any
	/** `null` when there's no location context at all - distinct from "created but not yet saved." */
	hasLocationId: string | null
	onUnlink: () => void
	createNew?: boolean
}

/** Shared across Email/Phone/Website/SocialMedia drawers - previously copy-pasted verbatim in each. */
export const PublishedDeletedAndUnlink = ({
	control,
	hasLocationId,
	onUnlink,
	createNew,
}: PublishedDeletedAndUnlinkProps) => (
	<Group wrap='nowrap' justify='space-between' w='100%'>
		<Stack>
			<Checkbox label='Published' name='published' control={control} />
			<Checkbox label='Deleted' name='deleted' control={control} />
		</Stack>
		{hasLocationId !== null && (
			<Button
				leftIcon={<Icon icon='carbon:unlink' />}
				onClick={onUnlink}
				disabled={createNew}
				// Button's root has `overflow: hidden` (for its loading-state pseudo-element), which
				// zeroes its flexbox automatic minimum size - without this, the surrounding
				// `justify='space-between'` Group was free to shrink it below its label's width, silently
				// clipping the text instead of holding its size.
				style={{ flexShrink: 0 }}
			>
				Unlink from this location
			</Button>
		)}
	</Group>
)
